import { NextResponse } from 'next/server';
import { countIssues, errorResponse, getJiraConfig, getVersions, isReadyToLaunchStatus, isValidProjectKey, jqlKeys, searchIssues, JiraIssue, JiraVersion } from '@/lib/jira';
import { classifyStage, emptyCounts, totalOf, StageCounts } from '@/lib/stages';
import { addDays, todayVN } from '@/lib/week';

export const dynamic = 'force-dynamic';

export type VersionStat = {
  name: string;
  released: boolean;
  releaseDate: string | null;
  total: number;
  stages: StageCounts;
  overdue: number;
  doneWeek: number;
  activeDevQa: number;
};

const FIELDS = ['status', 'duedate', 'statuscategorychangedate', 'updated', 'fixVersions'];

function stageCounts(open: JiraIssue[], doneBase: number, openTotal = open.length): StageCounts {
  const c = emptyCounts();
  for (const i of open) c[classifyStage(i.status, i.statusCategory)]++;
  c.open += Math.max(0, openTotal - open.length);
  c.done += doneBase;
  return c;
}

export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    const { key: rawKey } = await params;
    const key = String(rawKey ?? '').trim().toUpperCase();
    if (!isValidProjectKey(key)) return NextResponse.json({ error: 'Project key không hợp lệ.' }, { status: 400 });
    const cfg = await getJiraConfig();
    const base = `project = ${jqlKeys([key])}`;
    const today = todayVN();
    const sevenDaysAgo = addDays(today, -7);

    const [rawDone, rawDoneWeek, openCount, openIssues, overdueIssues, doneWeekIssues, versions] = await Promise.all([
      countIssues(cfg, `${base} AND statusCategory = Done`),
      countIssues(cfg, `${base} AND statusCategory = Done AND statusCategoryChangedDate >= -7d`),
      countIssues(cfg, `${base} AND statusCategory != Done`),
      searchIssues(cfg, `${base} AND statusCategory != Done AND status != "Open"`, 3000, FIELDS),
      searchIssues(cfg, `${base} AND statusCategory != Done AND duedate < startOfDay()`, 1000, FIELDS),
      searchIssues(cfg, `${base} AND statusCategory = Done AND statusCategoryChangedDate >= -7d`, 500, FIELDS).catch(() => [] as JiraIssue[]),
      getVersions(cfg, key).catch(() => [] as JiraVersion[]),
    ]);

    const rtl = openIssues.filter((i) => isReadyToLaunchStatus(i.status));
    const overdueList = overdueIssues.filter((i) => !isReadyToLaunchStatus(i.status));
    const rtlWeek = rtl.filter((i) => (i.statusChanged ?? i.updated ?? '').slice(0, 10) >= sevenDaysAgo);

    const stages = stageCounts(openIssues, rawDone, openCount);
    const overdue = overdueList.length;
    const doneWeek = rawDoneWeek + rtlWeek.length;

    const versionStats: VersionStat[] = versions.filter((v) => !v.archived).map((v) => {
      const inVer = (i: JiraIssue) => i.fixVersions.includes(v.name);
      const vOpen = openIssues.filter(inVer);
      const vStages = stageCounts(vOpen, v.done, Math.max(vOpen.length, v.toDo + v.inProgress));
      return {
        name: v.name,
        released: v.released,
        releaseDate: v.releaseDate,
        total: totalOf(vStages),
        stages: vStages,
        overdue: overdueList.filter(inVer).length,
        doneWeek: doneWeekIssues.filter(inVer).length + rtlWeek.filter(inVer).length,
        activeDevQa: vStages.in_dev + vStages.ready_qa,
      };
    });

    let defaultVersion = 'all';
    const sorted = [...versionStats].sort((a, b) => {
      if (b.activeDevQa !== a.activeDevQa) return b.activeDevQa - a.activeDevQa;
      if (a.released !== b.released) return a.released ? 1 : -1;
      return b.total - a.total;
    });
    if (sorted[0] && (sorted[0].total > 0 || !sorted[0].released)) defaultVersion = sorted[0].name;

    return NextResponse.json({
      key,
      total: totalOf(stages),
      stages,
      overdue,
      doneWeek,
      defaultVersion,
      versions: versionStats,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
