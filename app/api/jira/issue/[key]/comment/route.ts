import { NextResponse } from 'next/server';
import { clearCacheFor, errorResponse, getJiraConfig, jiraFetch } from '@/lib/jira';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await ctx.params;
    if (!/^[A-Z][A-Z0-9_]*-\d+$/i.test(key)) return NextResponse.json({ error: 'Issue key không hợp lệ.' }, { status: 400 });
    const b = (await req.json().catch(() => null)) as { body?: string } | null;
    const text = String(b?.body ?? '').trim();
    if (!text) return NextResponse.json({ error: 'Comment không được để trống.' }, { status: 400 });
    const cfg = await getJiraConfig();
    const content = text.split(/\r?\n/).map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] }));
    await jiraFetch(cfg, `/rest/api/3/issue/${encodeURIComponent(key)}/comment`, {
      method: 'POST',
      body: { body: { type: 'doc', version: 1, content } },
      cacheable: false,
    });
    clearCacheFor(cfg.ownerKey);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
