import { NextResponse } from 'next/server';
import { errorResponse, getJiraConfig, jiraFetch, listProjects, mapLimit, teamProjectKeys } from '@/lib/jira';
import { todayVN } from '@/lib/week';

export const dynamic = 'force-dynamic';

const MAX_ITEMS = 60;

export async function GET() {
  try {
    const cfg = await getJiraConfig();
    const today = todayVN();
    const all = await listProjects(cfg);
    const team = await teamProjectKeys(cfg, all);
    const keep = new Set(team.keys);
    const projects = all.filter((p) => keep.has(p.key));
    const lists = await mapLimit(projects, 6, async (p) => {
      const res = await jiraFetch<{ values?: any[] }>(cfg, `/rest/api/3/project/${encodeURIComponent(p.key)}/version?expand=issuesstatus&maxResults=100&orderBy=-releaseDate`).catch(() => null);
      return (res?.values ?? [])
        .filter((v: any) => !v?.released && !v?.archived && typeof v?.releaseDate === 'string' && v.releaseDate >= today)
        .map((v: any) => {
          const st = v?.issuesStatusForFixVersion ?? {};
          const toDo = Number(st?.toDo ?? 0) || 0;
          const inProgress = Number(st?.inProgress ?? 0) || 0;
          const unmapped = Number(st?.unmapped ?? 0) || 0;
          const done = Number(st?.done ?? 0) || 0;
          const total = toDo + unmapped + inProgress + done;
          return {
            done,
            toDo,
            inProgress,
            unmapped,
            total,
            project: p.key,
            projectName: p.name,
            version: String(v.name ?? ''),
            releaseDate: v.releaseDate as string,
            description: String(v.description ?? ''),
            lead: p.lead,
          };
        });
    });
    const releases = lists.flat().sort((a, b) => a.releaseDate.localeCompare(b.releaseDate) || a.project.localeCompare(b.project)).slice(0, MAX_ITEMS);
    return NextResponse.json({ team: team.source, from: today, releases });
  } catch (e) {
    return errorResponse(e);
  }
}
