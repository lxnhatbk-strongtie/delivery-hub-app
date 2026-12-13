import { NextResponse } from 'next/server';
import { clearCacheFor, countIssues, errorResponse, getJiraConfig, getVersions, isReadyToLaunchStatus, mapLimit, searchIssues, JiraIssue, JiraVersion } from '@/lib/jira';
import { classifyStage, emptyCounts, Stage, STAGES } from '@/lib/stages';
import { addDays, parseYmd, todayVN, toYmd, weekStart } from '@/lib/week';
import { cumulativeBetween, defaultCumulativeFrom, firstCreated, parseScope, releaseStartDate } from '@/lib/report-query';

export const dynamic = 'force-dynamic';

const BLOCK_RE = /block|hold|imped|stuck|waiting|chặn|tạm dừng/i;

function slim(i: JiraIssue) {
  return {
    key: i.key, summary: i.summary, status: i.status, stage: classifyStage(i.status, i.statusCategory), priority: i.priority,
    assignee: i.assignee, dueDate: i.dueDate, project: i.project, issueType: i.issueType,
    doneAt: i.statusChanged ?? i.updated, statusChanged: i.statusChanged, updated: i.updated, created: i.created,
    fixVersions: i.fixVersions, parent: i.parent,
  };
}

function monthRange(ymd: string): { start: string; end: string } {
  const d = parseYmd(ymd) ?? new Date();
  const start = toYmd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
  const end = toYmd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)));
  return { start, end };
}

const changedOn = (i: JiraIssue) => (i.statusChanged ?? i.updated ?? '').slice(0, 10);

export async function GET(req: Request) {
  try {
    const cfg = await getJiraConfig();
    const sp = new URL(req.url).searchParams;
    const scope = parseScope(sp);
    if ('error' in scope) return NextResponse.json({ error: scope.error }, { status: 400 });
    if (sp.get('refresh') === '1') clearCacheFor(cfg.ownerKey);
    const { mode, releases, keys, base } = scope;

    const today = todayVN();
    const ref = parseYmd(sp.get('start')) ? (sp.get('start') as string) : today;
    const range = mode === 'month' ? monthRange(ref) : { start: weekStart(ref), end: addDays(weekStart(ref), 7) };
    const overdueRef = mode !== 'release' && range.end <= today ? range.end : today;

    const doneJql = mode === 'release'
      ? `${base} AND statusCategory = Done ORDER BY statusCategoryChangedDate DESC`
      : `${base} AND statusCategory = Done AND statusCategoryChangedDate >= "${range.start}" AND statusCategoryChangedDate < "${range.end}" ORDER BY statusCategoryChangedDate DESC`;

    const uatBase = `${base} AND summary ~ "UAT"`;
    const uatDoneJql = mode === 'release'
      ? `${uatBase} AND statusCategory = Done ORDER BY statusCategoryChangedDate DESC`
      : `${uatBase} AND statusCategory = Done AND statusCategoryChangedDate >= "${range.start}" AND statusCategoryChangedDate < "${range.end}" ORDER BY statusCategoryChangedDate DESC`;
    const isUat = (i: JiraIssue) => /uat/i.test(i.summary);

    const [rawDone, rawOpen, openStatusCount, openStatusSample, createdCount, versionsPerProject, uatDoneRaw, uatOpenRaw] = await Promise.all([
      searchIssues(cfg, doneJql, 1000),
      searchIssues(cfg, `${base} AND statusCategory != Done AND status != "Open" ORDER BY priority DESC, duedate ASC`, 3000),
      countIssues(cfg, `${base} AND statusCategory != Done AND status = "Open"`),
      searchIssues(cfg, `${base} AND statusCategory != Done AND status = "Open" ORDER BY priority DESC, updated DESC`, 300),
      mode === 'release' ? Promise.resolve(null) : countIssues(cfg, `${base} AND created >= "${range.start}" AND created < "${range.end}"`),
      mapLimit(keys, 5, async (k: string) => (await getVersions(cfg, k).catch(() => [] as JiraVersion[])).map((v: JiraVersion) => ({ ...v, project: k }))),
      searchIssues(cfg, uatDoneJql, 500).catch(() => [] as JiraIssue[]),
      searchIssues(cfg, `${uatBase} AND statusCategory != Done ORDER BY priority DESC, duedate ASC`, 1000).catch(() => [] as JiraIssue[]),
    ]);

    const rtl = rawOpen.filter((i) => isReadyToLaunchStatus(i.status));
    const rtlCounted = mode === 'release' ? rtl : rtl.filter((i) => changedOn(i) >= range.start && changedOn(i) < range.end);
    const pool = rawOpen.filter((i) => !isReadyToLaunchStatus(i.status));
    const doneMap = new Map<string, JiraIssue>();
    for (const i of [...rawDone, ...rtlCounted]) if (!doneMap.has(i.key)) doneMap.set(i.key, i);

    const lists = Object.fromEntries(STAGES.map((s) => [s.id, [] as ReturnType<typeof slim>[]])) as Record<Stage, ReturnType<typeof slim>[]>;
    for (const i of pool) lists[classifyStage(i.status, i.statusCategory)].push(slim(i));
    lists.done = Array.from(doneMap.values()).map(slim);
    const stages = emptyCounts();
    for (const s of STAGES) stages[s.id] = lists[s.id].length;
    stages.open += openStatusCount;
    lists.open.push(...openStatusSample.map(slim));

    const uatMap = new Map<string, JiraIssue>();
    const uatRtl = uatOpenRaw.filter((i) => isReadyToLaunchStatus(i.status));
    const uatRtlCounted = mode === 'release' ? uatRtl : uatRtl.filter((i) => changedOn(i) >= range.start && changedOn(i) < range.end);
    for (const i of [...uatDoneRaw, ...uatRtlCounted]) if (isUat(i) && !uatMap.has(i.key)) uatMap.set(i.key, i);
    const uatLists = Object.fromEntries(STAGES.map((s) => [s.id, [] as ReturnType<typeof slim>[]])) as Record<Stage, ReturnType<typeof slim>[]>;
    for (const i of uatOpenRaw) if (isUat(i) && !isReadyToLaunchStatus(i.status)) uatLists[classifyStage(i.status, i.statusCategory)].push(slim(i));
    uatLists.done = Array.from(uatMap.values()).map(slim);
    const uatStages = emptyCounts();
    for (const s of STAGES) uatStages[s.id] = uatLists[s.id].length;

    const relStart = mode === 'release' ? await releaseStartDate(cfg, releases) : null;
    const cumFrom = defaultCumulativeFrom(mode, today, mode === 'release' && !relStart ? await firstCreated(cfg, base) : null, relStart);
    const cumulative = await cumulativeBetween(cfg, base, cumFrom, today, rtl).catch(() => []);

    const blockers = [...pool, ...openStatusSample]
      .map((i) => {
        const reasons: string[] = [];
        if (BLOCK_RE.test(i.status) || i.labels.some((l) => BLOCK_RE.test(l))) reasons.push('Bị chặn');
        if (/blocker/i.test(i.priority)) reasons.push('Ưu tiên Blocker');
        if (i.dueDate && i.dueDate < overdueRef) reasons.push('Quá hạn');
        return { ...slim(i), reasons };
      })
      .filter((i) => i.reasons.length > 0)
      .slice(0, 100);

    const versions = versionsPerProject.flat();
    const rtlAll = rtl;
    const withPct = (v: JiraVersion & { project: string }) => {
      const vDone = v.done + rtlAll.filter((i) => i.project === v.project && i.fixVersions.includes(v.name)).length;
      return { name: v.name, project: v.project, releaseDate: v.releaseDate, released: v.released, overdue: !v.released && !!v.releaseDate && v.releaseDate < today, done: vDone, total: v.total, pct: v.total ? vDone / v.total : 0 };
    };
    const horizon = addDays(range.end, 14);
    const upcoming = mode === 'release'
      ? versions.filter((v) => releases.some((r) => r.project === v.project && r.version === v.name)).map(withPct)
      : versions
        .filter((v) => !v.released && !v.archived && v.releaseDate && v.releaseDate < horizon)
        .sort((a, b) => (a.releaseDate ?? '').localeCompare(b.releaseDate ?? ''))
        .map(withPct);
    const released = mode === 'release'
      ? []
      : versions.filter((v) => v.released && v.releaseDate && v.releaseDate >= range.start && v.releaseDate < range.end).map(withPct);

    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      projects: keys,
      period: { mode, start: range.start, end: addDays(range.end, -1), version: mode === 'release' ? releases.map((r) => `${r.project}: ${r.version}`).join(', ') : null },
      releases: mode === 'release' ? releases : [],
      stages,
      lists,
      uat: { stages: uatStages, lists: uatLists },
      cumulative,
      cumulativeFrom: cumFrom,
      stats: { blockers: blockers.length, created: createdCount },
      blockers,
      upcoming,
      released,
      baseUrl: cfg.baseUrl,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
