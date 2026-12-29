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

function plainText(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(plainText).filter(Boolean).join(' ').trim();
  if (typeof value === 'object') {
    const node = value as { text?: string; content?: unknown };
    return [node.text ?? '', plainText(node.content)].filter(Boolean).join(' ').trim();
  }
  return '';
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
        .map((comment) => ({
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
          text: renderedText(comment.renderedBody) || plainText(comment.body),
        }));
    });

    const flat = mentions
      .flat()
      .sort((a, b) => String(b.created ?? '').localeCompare(String(a.created ?? '')));

    return NextResponse.json({ baseUrl: cfg.baseUrl, mentions: flat }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}
