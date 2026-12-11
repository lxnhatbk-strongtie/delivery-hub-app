import { NextResponse } from 'next/server';
import { clearCacheFor, errorResponse, getJiraConfig, jiraFetch, listProjectAssignees } from '@/lib/jira';

export const dynamic = 'force-dynamic';

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i;
const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

export async function GET(_req: Request, ctx: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await ctx.params;
    if (!KEY_RE.test(key)) return bad('Issue key không hợp lệ.');
    const cfg = await getJiraConfig();
    const k = encodeURIComponent(key);
    const projectKey = key.split('-')[0].toUpperCase();
    const [tr, prios, meta] = await Promise.all([
      jiraFetch<{ transitions?: any[] }>(cfg, `/rest/api/3/issue/${k}/transitions`, { cacheable: false }),
      jiraFetch<any[]>(cfg, '/rest/api/3/priority').catch(() => []),
      jiraFetch<{ fields?: { issuetype?: { subtask?: boolean }; project?: { key?: string } } }>(cfg, `/rest/api/3/issue/${k}?fields=issuetype,project`, { cacheable: false }).catch(() => null),
    ]);
    const proj = (meta?.fields?.project?.key ?? projectKey).replace(/"/g, '');
    const isSubtask = !!meta?.fields?.issuetype?.subtask;
    const parentJql = isSubtask
      ? `project = "${proj}" AND issuetype not in subTaskIssueTypes() AND issuetype != Epic ORDER BY updated DESC`
      : `project = "${proj}" AND issuetype = Epic ORDER BY updated DESC`;
    const [users, parentRes] = await Promise.all([
      listProjectAssignees(cfg, [proj]).catch(() => []),
      jiraFetch<{ issues?: { key?: string; fields?: { summary?: string } }[] }>(
        cfg,
        '/rest/api/3/search/jql',
        { method: 'POST', body: { jql: parentJql, fields: ['summary'], maxResults: 100 }, cacheable: false },
      ).catch(() => ({ issues: [] })),
    ]);
    const parents = (parentRes?.issues ?? [])
      .filter((i) => i?.key && i.key.toUpperCase() !== key.toUpperCase())
      .map((i) => ({ key: String(i.key), summary: String(i.fields?.summary ?? '') }));
    return NextResponse.json({
      transitions: (tr?.transitions ?? []).map((t: any) => ({ id: t.id, name: t.to?.name ?? t.name, statusCategory: t.to?.statusCategory?.key ?? null })),
      users,
      priorities: (prios ?? []).map((p: any) => p.name),
      parents,
      isSubtask,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await ctx.params;
    if (!KEY_RE.test(key)) return bad('Issue key không hợp lệ.');
    const b = (await req.json().catch(() => null)) as { summary?: string; priority?: string; assignee?: string | null; transitionId?: string; parent?: string | null } | null;
    if (!b) return bad('Dữ liệu không hợp lệ.');
    const cfg = await getJiraConfig();
    const k = encodeURIComponent(key);

    const fields: Record<string, unknown> = {};
    if (b.summary !== undefined) {
      const s = String(b.summary).trim();
      if (!s) return bad('Summary không được để trống.');
      fields.summary = s;
    }
    if (b.priority !== undefined) fields.priority = { name: String(b.priority) };
    if (b.assignee !== undefined) fields.assignee = { accountId: b.assignee };
    if (b.parent !== undefined) {
      if (b.parent === null || String(b.parent).trim() === '') {
        fields.parent = null;
      } else {
        const pk = String(b.parent).trim().toUpperCase();
        if (!KEY_RE.test(pk)) return bad('Parent key không hợp lệ.');
        fields.parent = { key: pk };
      }
    }
    if (Object.keys(fields).length) await jiraFetch(cfg, `/rest/api/3/issue/${k}`, { method: 'PUT', body: { fields }, cacheable: false });
    if (b.transitionId) await jiraFetch(cfg, `/rest/api/3/issue/${k}/transitions`, { method: 'POST', body: { transition: { id: String(b.transitionId) } }, cacheable: false });

    clearCacheFor(cfg.ownerKey);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
