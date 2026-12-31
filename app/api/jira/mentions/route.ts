import { NextResponse } from 'next/server';
import { countRepliesByCommentId, extractCommentParentId } from '@/lib/comment-threads';
import { errorResponse, getJiraConfig, jiraFetch, JiraError, mapLimit } from '@/lib/jira';

export const dynamic = 'force-dynamic';

type MentionComment = {
  id: string;
  parentId?: unknown;
  properties?: unknown;
  author: { accountId?: string; displayName?: string; accountType?: string };
  body?: unknown;
  renderedBody?: string;
  created?: string;
  updated?: string;
};

function extractMentionNames(value: unknown, out: Set<string>): void {
  if (!value) return
  if (Array.isArray(value)) {
    for (const item of value) extractMentionNames(item, out)
    return
  }
  if (typeof value !== 'object') return
  const node = value as { type?: string; attrs?: { text?: unknown }; content?: unknown }
  if (node.type === 'mention' && typeof node.attrs?.text === 'string') {
    const clean = node.attrs.text.trim().replace(/^@+/, '').trim()
    if (clean) out.add(clean)
  }
  extractMentionNames(node.content, out)
}

function plainText(value: unknown): string {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value
      .map(plainText)
      .filter(Boolean)
      .join(' ')
      .replace(/\s+([.,!?;:])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim()
  }
  if (typeof value === 'object') {
    const node = value as { type?: string; text?: string; attrs?: Record<string, unknown>; content?: unknown }
    if (node.type === 'mention') {
      const raw = typeof node.attrs?.text === 'string' ? node.attrs.text.trim() : ''
      if (!raw) return ''
      return raw.startsWith('@') ? raw : `@${raw}`
    }
    if (node.type === 'emoji') {
      const raw = typeof node.attrs?.text === 'string' ? node.attrs.text : typeof node.attrs?.shortName === 'string' ? node.attrs.shortName : ''
      return raw.trim()
    }
    if (node.type === 'inlineCard' || node.type === 'blockCard') {
      const url = typeof node.attrs?.url === 'string' ? node.attrs.url.trim() : ''
      const m = /\/browse\/([A-Z][A-Z0-9_]*-\d+)/i.exec(url)
      return m?.[1] ? m[1].toUpperCase() : url
    }
    if (node.type === 'hardBreak') return ' '
    return [node.text ?? '', plainText(node.content)].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
  }
  return ''
}

function findMentions(value: unknown, accountId: string): boolean {
  if (!value) return false;
  if (Array.isArray(value)) return value.some((item) => findMentions(item, accountId));
  if (typeof value !== 'object') return false;
  const node = value as { type?: string; attrs?: { id?: string }; content?: unknown };
  if (node.type === 'mention' && node.attrs?.id === accountId) return true;
  return findMentions(node.content, accountId);
}

function renderedText(html?: string): string {
  if (!html) return '';
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

export async function GET() {
  try {
    const cfg = await getJiraConfig();
    const me = await jiraFetch<{ accountId?: string; displayName?: string; emailAddress?: string }>(cfg, '/rest/api/3/myself', { cacheable: true });
    const accountId = me.accountId ?? '';
    if (!accountId) throw new JiraError('Không xác định được tài khoản JIRA hiện tại.', 502);

    const candidates = await jiraFetch<{ issues?: { key?: string; fields?: { summary?: string; status?: { name?: string; statusCategory?: { key?: string } }; issuetype?: { name?: string }; project?: { key?: string }; updated?: string } }[] }>(
      cfg,
      '/rest/api/3/search/jql',
      {
        method: 'POST',
        body: {
          jql: 'comment ~ currentUser() AND updated >= -30d ORDER BY updated DESC',
          fields: ['summary', 'status', 'issuetype', 'project', 'updated'],
          maxResults: 50,
        },
        cacheable: false,
      },
    );

    const mentions = await mapLimit(candidates.issues ?? [], 8, async (issue) => {
      const key = issue.key ?? '';
      if (!key) return [];
      const comments = await jiraFetch<{ comments?: MentionComment[] }>(
        cfg,
        `/rest/api/3/issue/${encodeURIComponent(key)}/comment?orderBy=-created&maxResults=100&expand=renderedBody,properties`,
        { cacheable: false },
      ).catch(() => ({ comments: [] as MentionComment[] }));

      const allComments = comments.comments ?? [];
      const replyCounts = countRepliesByCommentId(allComments);

      return allComments
        .filter((comment) => {
          if (comment.author?.accountId === accountId) return false;
          return findMentions(comment.body, accountId);
        })
        .map((comment) => {
          const nameSet = new Set<string>()
          extractMentionNames(comment.body, nameSet)
          const adfText = plainText(comment.body)
          return {
            id: comment.id,
            parentId: extractCommentParentId(comment),
            replyCount: replyCounts.get(String(comment.id)) ?? 0,
            key,
            summary: issue.fields?.summary ?? key,
            status: issue.fields?.status?.name ?? '',
            statusCategory: issue.fields?.status?.statusCategory?.key ?? '',
            issueType: issue.fields?.issuetype?.name ?? '',
            project: issue.fields?.project?.key ?? '',
            author: comment.author?.displayName ?? 'JIRA user',
            created: comment.created ?? comment.updated ?? null,
            text: adfText || renderedText(comment.renderedBody),
            mentionedNames: Array.from(nameSet),
          }
        });
    });

    const flat = mentions
      .flat()
      .sort((a, b) => String(b.created ?? '').localeCompare(String(a.created ?? '')));

    return NextResponse.json({ baseUrl: cfg.baseUrl, mentions: flat }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}
