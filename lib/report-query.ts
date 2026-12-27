import { countIssues, escapeJqlString, getJiraConfig, getVersions, isValidProjectKey, jiraFetch, isReadyToLaunchStatus, jqlKeys, mapLimit, searchIssues, JiraIssue, JiraVersion } from '@/lib/jira';
import { STAGES, Stage, classifyStage } from '@/lib/stages';
import { addDays, parseYmd, toYmd } from '@/lib/week';

export type Mode = 'week' | 'month' | 'release';
export type ReleasePair = { project: string; version: string };
type Cfg = Awaited<ReturnType<typeof getJiraConfig>>;

export function parseScope(sp: URLSearchParams): { mode: Mode; releases: ReleasePair[]; keys: string[]; base: string } | { error: string } {
  const mode: Mode = sp.get('mode') === 'month' ? 'month' : sp.get('mode') === 'release' ? 'release' : 'week';
  const releases = sp.getAll('rel')
    .map((r: string) => {
      const at = r.indexOf('::');
      return at > 0 ? { project: r.slice(0, at).trim().toUpperCase(), version: r.slice(at + 2).trim().slice(0, 120) } : null;
    })
    .filter((r): r is ReleasePair => !!r && isValidProjectKey(r.project) && !!r.version)
    .slice(0, 30);
  const keys = mode === 'release'
    ? Array.from(new Set(releases.map((r) => r.project)))
    : (sp.get('projects') ?? '').split(',').map((k: string) => k.trim().toUpperCase()).filter((k) => isValidProjectKey(k)).slice(0, 30);
  if (mode === 'release' && releases.length === 0) return { error: 'Vui lòng chọn dự án và Fix Version.' };
  if (keys.length === 0) return { error: 'Vui lòng chọn ít nhất một project.' };
  const q = (v: string) => `"${escapeJqlString(v)}"`;
  const base = mode === 'release'
    ? `(${releases.map((r) => `(project = ${jqlKeys([r.project])} AND fixVersion = ${q(r.version)})`).join(' OR ')})`
    : `project in (${jqlKeys(keys)})`;
  return { mode, releases, keys, base };
}

const changedOn = (i: JiraIssue) => (i.statusChanged ?? i.updated ?? '').slice(0, 10);

export async function firstCreated(cfg: Cfg, base: string): Promise<string | null> {
  const first = await searchIssues(cfg, `${base} ORDER BY created ASC`, 1, ['created']).catch(() => [] as JiraIssue[]);
  return first[0]?.created?.slice(0, 10) ?? null;
}

/** Earliest Start date among the selected releases (falls back to null when none of them has one). */
export async function releaseStartDate(cfg: Cfg, releases: ReleasePair[]): Promise<string | null> {
  const projects = Array.from(new Set(releases.map((r) => r.project)));
  const lists = await mapLimit(projects, 5, async (p: string) => ({ p, vs: await getVersions(cfg, p).catch(() => [] as JiraVersion[]) }));
  const starts = releases
    .map((r) => lists.find((l) => l.p === r.project)?.vs.find((v) => v.name === r.version)?.startDate ?? null)
    .filter((d): d is string => !!d)
    .sort();
  return starts[0] ?? null;
}

export async function readyToLaunchIssues(cfg: Cfg, base: string): Promise<JiraIssue[]> {
  const open = await searchIssues(cfg, `${base} AND statusCategory != Done AND status != "Open"`, 3000, ['status', 'statuscategorychangedate', 'updated']).catch(() => [] as JiraIssue[]);
  return open.filter((i) => isReadyToLaunchStatus(i.status));
}

/** Cumulative created / completed counts at the end of each sampled day between from and to (inclusive). */
export async function cumulativeBetween(cfg: Cfg, base: string, from: string, to: string, rtl: JiraIssue[], maxPoints = 24) {
  const fromDate = parseYmd(from);
  const toDate = parseYmd(to);
  if (!fromDate || !toDate) return [];
  const safeFrom = toYmd(fromDate);
  const safeTo = toYmd(toDate);
  const span = Math.max(0, Math.round((toDate.getTime() - fromDate.getTime()) / 86400000));
  const step = Math.max(1, Math.ceil(span / Math.max(1, maxPoints - 1)));
  const days: string[] = [];
  for (let d = 0; d < span; d += step) days.push(addDays(safeFrom, d));
  days.push(safeTo);
  const unique = Array.from(new Set(days));
  return mapLimit(unique, 6, async (day: string) => {
    const next = addDays(day, 1);
    const [created, done] = await Promise.all([
      countIssues(cfg, `${base} AND created < "${next}"`),
      countIssues(cfg, `${base} AND statusCategory = Done AND statusCategoryChangedDate < "${next}"`),
    ]);
    return { date: day, created, completed: done + rtl.filter((i) => changedOn(i) < next).length };
  });
}

export function defaultCumulativeFrom(mode: Mode, today: string, first: string | null, releaseStart: string | null = null): string {
  if (mode === 'week') return addDays(today, -7 * 12);
  if (mode === 'month') {
    const d = parseYmd(today) ?? new Date();
    return toYmd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 11, 1)));
  }
  if (releaseStart && releaseStart < today) return releaseStart;
  return first && first < today ? first : addDays(today, -7 * 12);
}

export type FlowPoint = { date: string; counts: Record<Stage, number> };

/** Distinct status names of the given projects, grouped by pipeline stage. */
export async function statusNamesByStage(cfg: Cfg, projects: string[]): Promise<Record<Stage, string[]>> {
  const out = Object.fromEntries(STAGES.map((s) => [s.id, new Set<string>()])) as Record<Stage, Set<string>>;
  const category = new Map<string, string>();
  const lists = await mapLimit(projects, 5, (p: string) =>
    jiraFetch<{ statuses?: { name?: string; statusCategory?: { key?: string } }[] }[]>(cfg, `/rest/api/3/project/${encodeURIComponent(p)}/statuses`).catch(() => []),
  );
  for (const types of lists) for (const t of types ?? []) for (const st of t.statuses ?? []) {
    const name = String(st.name ?? '').trim();
    if (!name) continue;
    if (st.statusCategory?.key === 'done' || !category.has(name)) category.set(name, st.statusCategory?.key ?? '');
  }
  category.forEach((cat, name) => out[classifyStage(name, cat)].add(name));
  return Object.fromEntries(STAGES.map((s) => [s.id, Array.from(out[s.id])])) as Record<Stage, string[]>;
}

/** Number of issues in each stage at the end of each sampled day between from and to (inclusive). */
export async function flowBetween(cfg: Cfg, base: string, projects: string[], from: string, to: string, maxPoints = 16): Promise<FlowPoint[]> {
  const fromDate = parseYmd(from);
  const toDate = parseYmd(to);
  if (!fromDate || !toDate) return [];
  const safeFrom = toYmd(fromDate);
  const safeTo = toYmd(toDate);
  const byStage = await statusNamesByStage(cfg, projects);
  const span = Math.max(0, Math.round((toDate.getTime() - fromDate.getTime()) / 86400000));
  const step = Math.max(1, Math.ceil(span / Math.max(1, maxPoints - 1)));
  const days: string[] = [];
  for (let d = 0; d < span; d += step) days.push(addDays(safeFrom, d));
  days.push(safeTo);
  const q = (v: string) => `"${escapeJqlString(v)}"`;
  return mapLimit(Array.from(new Set(days)), 3, async (day: string) => {
    const counts = Object.fromEntries(STAGES.map((s) => [s.id, 0])) as Record<Stage, number>;
    await Promise.all(STAGES.map(async (s) => {
      const names = byStage[s.id];
      if (names.length === 0) return;
      counts[s.id] = await countIssues(cfg, `${base} AND status WAS IN (${names.map(q).join(',')}) ON "${day} 23:59"`).catch(() => 0);
    }));
    return { date: day, counts };
  });
}
