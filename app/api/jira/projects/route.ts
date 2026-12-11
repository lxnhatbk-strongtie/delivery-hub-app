import { NextResponse } from 'next/server';
import { errorResponse, getJiraConfig, listProjects, myProjectKeys, JiraProject } from '@/lib/jira';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const cfg = await getJiraConfig();
    const scope = new URL(req.url).searchParams.get('scope') ?? 'all';
    const all = await listProjects(cfg);
    let projects: JiraProject[] = all;
    if (scope === 'pinned') {
      const set = new Set(cfg.pinnedProjects ?? []);
      projects = all.filter((p: JiraProject) => set.has(p.key));
    } else if (scope === 'mine') {
      const keys = await myProjectKeys(cfg);
      const byKey = new Map(all.map((p: JiraProject) => [p.key, p]));
      projects = keys.map((k: string) => byKey.get(k)).filter((p): p is JiraProject => !!p);
    }
    return NextResponse.json({ scope, projects, pinned: cfg.pinnedProjects ?? [], totalAll: all.length });
  } catch (e) {
    return errorResponse(e);
  }
}
