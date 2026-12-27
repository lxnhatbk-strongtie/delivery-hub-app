import { NextResponse } from 'next/server';
import {
  clearCacheFor, countIssues, errorResponse, getJiraConfig, getVersions, isReadyToLaunchStatus, isValidProjectKey, jiraFetch, jqlKeys, searchIssues,
  JiraIssue, JiraVersion,
} from '@/lib/jira';
import { classifyStage, emptyCounts, totalOf, STAGES, Stage, StageCounts } from '@/lib/stages';
import { addDays, daysBetween, fmtVN, todayVN, weekStart } from '@/lib/week';

export const dynamic = 'force-dynamic';

function stageCounts(open: JiraIssue[], doneBase: number, openTotal = open.length): StageCounts {
  const c = emptyCounts();
  for (const i of open) c[classifyStage(i.status, i.statusCategory)]++;
  c.open += Math.max(0, openTotal - open.length);
  c.done += doneBase;
  return c;
}

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    const { key: rawKey } = await params;
    const key = String(rawKey ?? '').trim().toUpperCase();
    if (!isValidProjectKey(key)) return NextResponse.json({ error: 'Project key không hợp lệ.' }, { status: 400 });
    const requestedVersion = new URL(req.url).searchParams.get('version');
    const cfg = await getJiraConfig();
    if (new URL(req.url).searchParams.get('refresh') === '1') clearCacheFor(cfg.ownerKey);
    const base = `project = ${jqlKeys([key])}`;
    const today = todayVN();
    const sevenDaysAgo = addDays(today, -7);
    const thisWeek = weekStart(today);
    const firstWeek = addDays(thisWeek, -7 * 7);

    const [project, rawDone, rawDoneWeek, openCount, createdWeek, nonOpenIssues, openSample, createdRecent, resolvedRecent, versions] = await Promise.all([
      jiraFetch<{ key?: string; name?: string; lead?: { displayName?: string }; description?: string }>(cfg, `/rest/api/3/project/${encodeURIComponent(key)}`),
      countIssues(cfg, `${base} AND statusCategory = Done`),
      countIssues(cfg, `${base} AND statusCategory = Done AND statusCategoryChangedDate >= -7d`),
      countIssues(cfg, `${base} AND statusCategory != Done`),
      countIssues(cfg, `${base} AND created >= -7d`),
      searchIssues(cfg, `${base} AND statusCategory != Done AND status != "Open" ORDER BY priority DESC, updated DESC`, 3000),
      searchIssues(cfg, `${base} AND statusCategory != Done ORDER BY priority DESC, updated DESC`, 2000),
      searchIssues(cfg, `${base} AND created >= "${firstWeek}"`, 1000, ['created', 'fixVersions']),
      searchIssues(cfg, `${base} AND statusCategory = Done AND statusCategoryChangedDate >= "${firstWeek}"`, 1000, ['statuscategorychangedate', 'fixVersions']),
      getVersions(cfg, key).catch(() => [] as JiraVersion[]),
    ]);

    const pool = new Map<string, JiraIssue>();
    for (const i of [...nonOpenIssues, ...openSample]) if (!pool.has(i.key)) pool.set(i.key, i);
    const rawOpenIssues = Array.from(pool.values());
    // Ready to Launch issues are considered Done
    const rtlIssues = rawOpenIssues.filter((i: JiraIssue) => isReadyToLaunchStatus(i.status));
    const allOpenIssues = rawOpenIssues.filter((i: JiraIssue) => !isReadyToLaunchStatus(i.status));

    const nonArchivedVersions = versions.filter((v: JiraVersion) => !v.archived);
    const versionOptions = nonArchivedVersions.map((v: JiraVersion) => {
      const vOpen = nonOpenIssues.filter((i: JiraIssue) => i.fixVersions.includes(v.name));
      const vStages = stageCounts(vOpen, v.done, Math.max(vOpen.length, v.toDo + v.inProgress));
      return {
        name: v.name,
        released: v.released,
        releaseDate: v.releaseDate,
        total: totalOf(vStages),
        stages: vStages,
        activeDevQa: vStages.in_dev + vStages.ready_qa,
      };
    });

    let defaultVersion = 'all';
    if (versionOptions.length > 0) {
      const sorted = [...versionOptions].sort((a, b) => {
        if (b.activeDevQa !== a.activeDevQa) return b.activeDevQa - a.activeDevQa;
        if (a.released !== b.released) return a.released ? 1 : -1;
        return b.total - a.total;
      });
      if (sorted[0] && (sorted[0].total > 0 || !sorted[0].released)) {
        defaultVersion = sorted[0].name;
      }
    }

    const selectedVersion = requestedVersion && (requestedVersion === 'all' || versionOptions.some((v) => v.name === requestedVersion))
      ? requestedVersion
      : defaultVersion;

    const filterByVer = (i: JiraIssue) => selectedVersion === 'all' || i.fixVersions.includes(selectedVersion);
    const openIssues = allOpenIssues.filter(filterByVer);
    const rtlFiltered = rtlIssues.filter(filterByVer);
    const createdRecentFiltered = createdRecent.filter(filterByVer);
    const resolvedRecentFiltered = [
      ...resolvedRecent.filter(filterByVer),
      ...rtlFiltered.filter((i) => (i.statusChanged ?? i.updated ?? '').slice(0, 10) >= firstWeek),
    ];

    const selectedVerObj = selectedVersion !== 'all' ? versionOptions.find((v) => v.name === selectedVersion) : null;
    const stages = selectedVerObj ? selectedVerObj.stages : stageCounts(nonOpenIssues, rawDone, openCount);
    const total = totalOf(stages);
    const done = stages.done;
    const overdueCount = openIssues.filter((i: JiraIssue) => i.dueDate && i.dueDate < today).length;
    const doneWeek = selectedVerObj
      ? resolvedRecentFiltered.filter((i: JiraIssue) => (i.statusChanged ?? i.updated ?? '').slice(0, 10) >= sevenDaysAgo).length
      : rawDoneWeek + rtlFiltered.filter((i: JiraIssue) => (i.statusChanged ?? i.updated ?? '').slice(0, 10) >= sevenDaysAgo).length;
    const createdWeekVal = selectedVerObj
      ? createdRecentFiltered.filter((i: JiraIssue) => (i.created ?? '').slice(0, 10) >= sevenDaysAgo).length
      : createdWeek;

    // weekly trend: created vs completed over the last 8 weeks
    const weeks = Array.from({ length: 8 }, (_v: unknown, i: number) => addDays(firstWeek, i * 7));
    const trend = weeks.map((w: string) => ({ week: w, created: 0, resolved: 0 }));
    const idx = new Map(weeks.map((w: string, i: number) => [w, i]));
    createdRecentFiltered.forEach((i: JiraIssue) => { const k = idx.get(weekStart((i.created ?? '').slice(0, 10))); if (k !== undefined && trend[k]) trend[k].created++; });
    resolvedRecentFiltered.forEach((i: JiraIssue) => { const k = idx.get(weekStart((i.statusChanged ?? i.updated ?? '').slice(0, 10))); if (k !== undefined && trend[k]) trend[k].resolved++; });

    const activeVersions = versions.filter((v: JiraVersion) => !v.archived && (!v.released || (v.releaseDate && daysBetween(v.releaseDate, today) <= 60)));
    const versionRows = activeVersions
      .sort((a: JiraVersion, b: JiraVersion) => (a.releaseDate ?? '9999').localeCompare(b.releaseDate ?? '9999'))
      .map((v: JiraVersion) => {
        const vs = versionOptions.find((o) => o.name === v.name)?.stages ?? emptyCounts();
        const vTotal = totalOf(vs);
        const status = v.released ? 'Đã phát hành' : !v.releaseDate ? 'Chưa có ngày' : v.releaseDate < today ? 'Quá hạn' : daysBetween(today, v.releaseDate) <= 14 ? 'Trong 2 tuần' : 'Đúng kế hoạch';
        const share = (n: number) => (vTotal ? n / vTotal : 0);
        return {
          version: v.name, release_date: fmtVN(v.releaseDate), status, total: vTotal,
          p_open: share(vs.open), p_analysis: share(vs.analysis), p_in_dev: share(vs.in_dev), p_ready_qa: share(vs.ready_qa), p_in_qa: share(vs.in_qa), p_ready_uat: share(vs.ready_uat), p_in_uat: share(vs.in_uat),
          pct: share(vs.done),
        };
      });

    const overdueIssues = openIssues
      .filter((i: JiraIssue) => i.dueDate && i.dueDate < today)
      .sort((a: JiraIssue, b: JiraIssue) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));

    const workload = new Map<string, number>();
    openIssues.forEach((i: JiraIssue) => workload.set(i.assignee, (workload.get(i.assignee) ?? 0) + 1));

    const pctDone = total ? done / total : 0;
    const kpis = [
      { metric: 'total', label: 'Tổng số issue', value: total, format: 'integer', delta: createdWeekVal, delta_label: 'mới tạo trong 7 ngày', good_when: 'up', spark: trend.map((t) => t.created) },
      { metric: 'done', label: 'Done', value: pctDone, format: 'percent', delta: doneWeek, delta_label: 'issue xong trong 7 ngày', good_when: 'up', spark: trend.map((t) => t.resolved) },
      { metric: 'overdue', label: 'Quá hạn', value: overdueCount, format: 'integer', delta: overdueIssues.length, delta_label: 'issue trễ due date', good_when: 'down' },
    ];

    const statusMap = new Map<string, { status: string; stage: Stage; count: number }>();
    [...openIssues, ...rtlFiltered].forEach((i: JiraIssue) => {
      const st = classifyStage(i.status, i.statusCategory);
      const cur = statusMap.get(i.status) ?? { status: i.status, stage: st, count: 0 };
      cur.count++;
      statusMap.set(i.status, cur);
    });
    const issueRow = (i: JiraIssue) => ({
      key: i.key, summary: i.summary, assignee: i.assignee, priority: i.priority, status: i.status,
      stage: classifyStage(i.status, i.statusCategory), type: i.issueType, due: i.dueDate, updated: i.updated,
      parent: i.parent,
    });

    return NextResponse.json({
      data_as_of: new Date().toISOString(),
      project: { key: project?.key ?? key, name: project?.name ?? key, lead: project?.lead?.displayName ?? '' },
      selectedVersion,
      defaultVersion,
      versionOptions,
      summary: { total, stages, overdue: overdueCount, doneWeek, createdWeek: createdWeekVal, pctDone, openFetched: openIssues.length },
      baseUrl: cfg.baseUrl,
      data: {
        kpis,
        stage_mix: STAGES.map((st) => ({ category: st.label.en, value: stages[st.id] })),
        trend,
        version_progress: versionRows.filter((v) => v.status !== 'Đã phát hành').slice(0, 10).map((v) => ({ category: v.version, value: v.pct, status: v.status })),
        versions: versionRows,
        workload: Array.from(workload.entries()).map(([category, value]: [string, number]) => ({ category, value })).sort((a, b) => b.value - a.value).slice(0, 12),
      },
      statuses: Array.from(statusMap.values()).sort((a, b) => b.count - a.count),
      issues: {
        open: openIssues.slice(0, 500).map(issueRow),
        overdue: overdueIssues.slice(0, 100).map((i: JiraIssue) => ({ ...issueRow(i), days_late: daysBetween(i.dueDate ?? today, today) })),
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
