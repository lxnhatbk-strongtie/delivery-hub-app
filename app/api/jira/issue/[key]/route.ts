import { NextResponse } from 'next/server';
import { clearCacheFor, errorResponse, escapeJqlString, getJiraConfig, jiraFetch, listProjectAssignees } from '@/lib/jira';

export const dynamic = 'force-dynamic';

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i;
const TRANSITION_ID_RE = /^\d{1,12}$/;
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
    const proj = escapeJqlString((meta?.fields?.project?.key ?? projectKey).trim());
    const isSubtask = !!meta?.fields?.issuetype?.subtask;
    const parentJql = isSubtask
      ? `project = "${proj}" AND issuetype not in subTaskIssueTypes() AND issuetype != Epic ORDER BY updated DESC`
      : `project = "${proj}" AND issuetype = Epic ORDER BY updated DESC`;
    const [users, parentRes] = await Promise.all([
      listProjectAssignees(cfg, [meta?.fields?.project?.key ?? projectKey]).catch(() => []),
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
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== 'object' || Array.isArray(b)) return bad('Dữ liệu không hợp lệ.');
    const cfg = await getJiraConfig();
    const k = encodeURIComponent(key);

    const fields: Record<string, unknown> = {};
    if (b.summary !== undefined) {
      if (typeof b.summary !== 'string') return bad('Summary không hợp lệ.');
      const s = b.summary.trim();
      if (!s || s.length > 255) return bad('Summary phải từ 1 đến 255 ký tự.');
      fields.summary = s;
    }
    if (b.priority !== undefined) {
      if (typeof b.priority !== 'string' || !b.priority.trim() || b.priority.length > 80) return bad('Priority không hợp lệ.');
      fields.priority = { name: b.priority.trim() };
    }
    if (b.assignee !== undefined) {
      if (b.assignee !== null && (typeof b.assignee !== 'string' || b.assignee.length > 128)) return bad('Assignee không hợp lệ.');
      fields.assignee = { accountId: b.assignee };
    }
    if (b.parent !== undefined) {
      if (b.parent === null || (typeof b.parent === 'string' && b.parent.trim() === '')) {
        fields.parent = null;
      } else if (typeof b.parent === 'string') {
        const pk = b.parent.trim().toUpperCase();
        if (!KEY_RE.test(pk)) return bad('Parent key không hợp lệ.');
        fields.parent = { key: pk };
      } else {
        return bad('Parent key không hợp lệ.');
      }
    }
    let transitionId = '';
    if (b.transitionId !== undefined) {
      const tid = String(b.transitionId ?? '').trim();
      if (tid && !TRANSITION_ID_RE.test(tid)) return bad('Transition ID không hợp lệ.');
      transitionId = tid;
    }

    let mutated = false;
    try {
      if (Object.keys(fields).length) {
        await jiraFetch(cfg, `/rest/api/3/issue/${k}`, { method: 'PUT', body: { fields }, cacheable: false });
        mutated = true;
      }
      if (transitionId) {
        await jiraFetch(cfg, `/rest/api/3/issue/${k}/transitions`, { method: 'POST', body: { transition: { id: transitionId } }, cacheable: false });
        mutated = true;
      }
    } finally {
      if (mutated) clearCacheFor(cfg.ownerKey);
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
