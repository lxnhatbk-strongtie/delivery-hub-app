import { NextResponse } from 'next/server';
import { clearCacheFor, errorResponse, getJiraConfig, jiraFetch } from '@/lib/jira';

export const dynamic = 'force-dynamic';

type MentionInput = { accountId: string; name: string }
type ReplyToInput = { id?: string; author?: string; excerpt?: string }
const COMMENT_ID_RE = /^\d+$/

function buildParagraphContent(line: string, mentions: MentionInput[]): Record<string, unknown>[] {
  if (!line) return []
  const valid = mentions
    .filter((m) => m && typeof m.accountId === 'string' && m.accountId.trim() && typeof m.name === 'string' && m.name.trim())
    .sort((a, b) => b.name.length - a.name.length)

  if (valid.length === 0) return [{ type: 'text', text: line }]

  const nodes: Record<string, unknown>[] = []
  let cursor = 0
  while (cursor < line.length) {
    let bestIdx = -1
    let bestMention: MentionInput | null = null
    for (const m of valid) {
      const token = `@${m.name}`
      const idx = line.indexOf(token, cursor)
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx
        bestMention = m
      }
    }
    if (bestIdx === -1 || !bestMention) {
      nodes.push({ type: 'text', text: line.slice(cursor) })
      break
    }
    if (bestIdx > cursor) {
      nodes.push({ type: 'text', text: line.slice(cursor, bestIdx) })
    }
    const token = `@${bestMention.name}`
    nodes.push({
      type: 'mention',
      attrs: {
        id: bestMention.accountId.trim(),
        text: token,
        accessLevel: '',
      },
    })
    cursor = bestIdx + token.length
  }
  return nodes
}

export async function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await ctx.params;
    if (!/^[A-Z][A-Z0-9_]*-\d+$/i.test(key)) return NextResponse.json({ error: 'Issue key không hợp lệ.' }, { status: 400 });
    const b = (await req.json().catch(() => null)) as { body?: unknown; mentions?: unknown; replyTo?: ReplyToInput | null } | null;
    if (!b || typeof b !== 'object' || Array.isArray(b) || typeof b.body !== 'string') {
      return NextResponse.json({ error: 'Comment không hợp lệ.' }, { status: 400 });
    }
    const text = b.body.trim();
    if (!text) return NextResponse.json({ error: 'Comment không được để trống.' }, { status: 400 });
    if (text.length > 32_000) return NextResponse.json({ error: 'Comment vượt quá độ dài tối đa (32.000 ký tự).' }, { status: 400 });
    const mentions: MentionInput[] = Array.isArray(b.mentions)
      ? (b.mentions as MentionInput[])
          .filter((m) => m && typeof m.accountId === 'string' && m.accountId.trim().length > 0 && m.accountId.length <= 128 && typeof m.name === 'string' && m.name.trim().length > 0 && m.name.length <= 120)
          .slice(0, 50)
      : [];
    const cfg = await getJiraConfig();
    const content: Record<string, unknown>[] = [];
    const replyToId = typeof b.replyTo?.id === 'string' && COMMENT_ID_RE.test(b.replyTo.id.trim())
      ? b.replyTo.id.trim()
      : '';
    const replyAuthor = typeof b.replyTo?.author === 'string' ? b.replyTo.author.trim().slice(0, 120) : '';
    const replyExcerpt = typeof b.replyTo?.excerpt === 'string' ? b.replyTo.excerpt.replace(/\s+/g, ' ').trim().slice(0, 180) : '';
    if (replyAuthor || replyExcerpt) {
      const quoteNodes: Record<string, unknown>[] = [];
      if (replyAuthor) quoteNodes.push({ type: 'text', text: `${replyAuthor}: `, marks: [{ type: 'strong' }] });
      if (replyExcerpt) quoteNodes.push({ type: 'text', text: replyExcerpt });
      content.push({
        type: 'blockquote',
        content: [{ type: 'paragraph', content: quoteNodes }],
      });
    }
    for (const line of text.split(/\r?\n/).slice(0, 500)) {
      content.push({ type: 'paragraph', content: buildParagraphContent(line, mentions) });
    }
    const created = await jiraFetch<{ id?: string | number }>(cfg, `/rest/api/3/issue/${encodeURIComponent(key)}/comment`, {
      method: 'POST',
      body: { body: { type: 'doc', version: 1, content } },
      cacheable: false,
    });
    const createdId = created?.id != null ? String(created.id).trim() : '';
    if (replyToId && COMMENT_ID_RE.test(createdId)) {
      await jiraFetch(cfg, `/rest/api/3/comment/${encodeURIComponent(createdId)}/properties/delivery-hub-reply-to`, {
        method: 'PUT',
        body: { parentId: replyToId },
        cacheable: false,
      }).catch(() => {});
    }
    clearCacheFor(cfg.ownerKey);
    return NextResponse.json({ ok: true, id: createdId || null });
  } catch (e) {
    return errorResponse(e);
  }
}
