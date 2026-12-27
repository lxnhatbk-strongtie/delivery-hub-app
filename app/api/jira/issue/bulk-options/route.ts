import { NextResponse } from 'next/server';
import { errorResponse, getJiraConfig, jiraFetch, listProjectAssignees, mapLimit } from '@/lib/jira';

export const dynamic = 'force-dynamic';

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i;

export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => null)) as { keys?: unknown } | null;
    if (!b || !Array.isArray(b.keys)) return NextResponse.json({ error: 'Danh sách issue không hợp lệ.' }, { status: 400 });
    const keys = Array.from(new Set(b.keys.map((k) => String(k).trim().toUpperCase()).filter((k) => KEY_RE.test(k)))).slice(0, 200);
    if (keys.length === 0) return NextResponse.json({ error: 'Chưa chọn issue nào.' }, { status: 400 });
    const cfg = await getJiraConfig();
    const projects = Array.from(new Set(keys.map((k) => k.replace(/-\d+$/, ''))));

    const projectList = projects.map((p) => `"${p.replace(/"/g, '')}"`).join(',');
    const [transitionLists, users, prios, parentRes] = await Promise.all([
      mapLimit(keys, 6, async (k: string) => {
        const tr = await jiraFetch<{ transitions?: any[] }>(cfg, `/rest/api/3/issue/${encodeURIComponent(k)}/transitions`, { cacheable: false }).catch(() => null);
        return [k, (tr?.transitions ?? []).map((t: any) => ({ id: String(t.id), name: String(t.to?.name ?? t.name), statusCategory: t.to?.statusCategory?.key ?? null }))] as const;
      }),
      listProjectAssignees(cfg, projects).catch(() => []),
      jiraFetch<any[]>(cfg, '/rest/api/3/priority').catch(() => []),
      jiraFetch<{ issues?: { key?: string; fields?: { summary?: string } }[] }>(
        cfg,
        '/rest/api/3/search/jql',
        { method: 'POST', body: { jql: `project in (${projectList}) AND issuetype = Epic ORDER BY updated DESC`, fields: ['summary'], maxResults: 100 }, cacheable: false },
      ).catch(() => ({ issues: [] })),
    ]);

    const transitionsByKey = Object.fromEntries(transitionLists);
    const statusNames = Array.from(new Set(transitionLists.flatMap(([, list]) => list.map((t) => t.name))));
    const statuses = statusNames.map((name) => ({ name, available: transitionLists.filter(([, list]) => list.some((t) => t.name === name)).length }));
    const parents = (parentRes?.issues ?? [])
      .filter((i) => i?.key)
      .map((i) => ({ key: String(i.key), summary: String(i.fields?.summary ?? '') }));

    return NextResponse.json({
      transitionsByKey,
      statuses,
      users,
      priorities: (prios ?? []).map((p: any) => p.name),
      parents,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
