import { NextResponse } from 'next/server';
import {
  errorResponse,
  escapeJqlString,
  getJiraConfig,
  isReadyToLaunchStatus,
  jiraFetch,
  listProjects,
  mapLimit,
  searchIssues,
  teamProjectKeys,
  type JiraIssue,
} from '@/lib/jira';
import { BLOCK_RE } from '@/lib/release-risk';
import { classifyStage } from '@/lib/stages';
import { addDays, todayVN } from '@/lib/week';

export const dynamic = 'force-dynamic';

const MAX_ITEMS = 60;
const OVERDUE_LOOKBACK_DAYS = 90;
const ISSUE_FIELDS = ['status', 'assignee', 'duedate', 'labels', 'fixVersions', 'project'];

export type UpcomingRelease = {
  project: string;
  projectName: string;
  version: string;
  releaseDate: string;
  description: string;
  lead: string;
  done: number;
  inProgress: number;
  toDo: number;
  total: number;
  overdueIssues: number;
  blocked: number;
  unassigned: number;
};

export async function GET() {
  try {
    const cfg = await getJiraConfig();
    const today = todayVN();
    const oldest = addDays(today, -OVERDUE_LOOKBACK_DAYS);
    const all = await listProjects(cfg);
    const team = await teamProjectKeys(cfg, all);
    const keep = new Set(team.keys);
    const projects = all.filter((p) => keep.has(p.key));

    const lists = await mapLimit(projects, 6, async (p) => {
      const res = await jiraFetch<{ values?: any[] }>(cfg, `/rest/api/3/project/${encodeURIComponent(p.key)}/version?expand=issuesstatus&maxResults=100&orderBy=-releaseDate`).catch(() => null);
      const versions = (res?.values ?? []).filter(
        (v: any) => !v?.released && !v?.archived && typeof v?.releaseDate === 'string' && v.releaseDate >= oldest,
      );
      if (versions.length === 0) return [] as UpcomingRelease[];

      const names: string[] = versions.map((v: any) => String(v.name ?? '')).filter(Boolean);
      const jqlNames = names.map((n) => `"${escapeJqlString(n)}"`).join(', ');
      const open: JiraIssue[] = names.length
        ? await searchIssues(cfg, `project = "${escapeJqlString(p.key)}" AND fixVersion in (${jqlNames}) AND statusCategory != Done`, 800, ISSUE_FIELDS).catch(() => [] as JiraIssue[])
        : [];

      return versions.map((v: any): UpcomingRelease => {
        const name = String(v.name ?? '');
        const st = v?.issuesStatusForFixVersion ?? {};
        const mine = open.filter((i) => i.fixVersions.includes(name));
        const rtl = mine.filter((i) => isReadyToLaunchStatus(i.status));
        const pending = mine.filter((i) => !isReadyToLaunchStatus(i.status));
        const done = (st?.done ?? 0) + rtl.length;
        const toDo = pending.filter((i) => ['open', 'analysis'].includes(classifyStage(i.status, i.statusCategory))).length;
        const inProgress = pending.length - toDo;
        const jiraTotal = (st?.toDo ?? 0) + (st?.unmapped ?? 0) + (st?.inProgress ?? 0) + (st?.done ?? 0);
        const total = Math.max(jiraTotal, done + pending.length);
        return {
          project: p.key,
          projectName: p.name,
          version: name,
          releaseDate: v.releaseDate as string,
          description: String(v.description ?? ''),
          lead: p.lead,
          done,
          inProgress,
          toDo: Math.max(0, total - done - inProgress),
          total,
          overdueIssues: pending.filter((i) => i.dueDate && i.dueDate < today).length,
          blocked: pending.filter((i) => BLOCK_RE.test(i.status) || i.labels.some((l) => BLOCK_RE.test(l))).length,
          unassigned: pending.filter((i) => i.assignee === 'Chưa giao').length,
        };
      });
    });

    const releases = lists
      .flat()
      .sort((a, b) => a.releaseDate.localeCompare(b.releaseDate) || a.project.localeCompare(b.project))
      .slice(0, MAX_ITEMS);
    return NextResponse.json({ team: team.source, from: today, releases });
  } catch (e) {
    return errorResponse(e);
  }
}
