import { NextResponse } from 'next/server';
import {
  clearCacheFor,
  errorResponse,
  getJiraConfig,
  getVersions,
  isReadyToLaunchStatus,
  isValidProjectKey,
  jqlKeys,
  listProjects,
  mapLimit,
  myProjectKeys,
  searchIssues,
  type JiraIssue,
  type JiraVersion,
} from '@/lib/jira';
import { addDays, isoWeek, todayVN, weekStart } from '@/lib/week';

export const dynamic = 'force-dynamic';

const MIN_FIELDS = ['project', 'status', 'statuscategorychangedate', 'updated', 'created', 'fixVersions'];

export type WeeklyProjectReleaseGain = {
  name: string;
  doneInWeek: number;
  total: number;
  gainPct: number;
  currentPct: number;
  released: boolean;
};

export type WeeklyProjectStat = {
  key: string;
  name: string;
  done: number;
  doneSharePct: number;
  focusCount: number;
  focusSharePct: number;
  moved: number;
  created: number;
  touchedOther: number;
  closeRatePct: number;
  releaseGain: WeeklyProjectReleaseGain | null;
};

export type WeeklyFocusResponse = {
  generatedAt: string;
  week: 'last' | 'current';
  scope: 'pinned' | 'mine';
  period: {
    start: string;
    end: string;
    isoWeek: number;
  };
  totalDone: number;
  totalFocus: number;
  totalCreated: number;
  topCompleted: {
    keys: string[];
    done: number;
    sharePct: number;
  } | null;
  topFocused: {
    keys: string[];
    focusCount: number;
    sharePct: number;
  } | null;
  projects: WeeklyProjectStat[];
};

function changedOn(i: JiraIssue): string {
  return (i.statusChanged ?? i.updated ?? '').slice(0, 10);
}

export async function GET(req: Request) {
  try {
    const cfg = await getJiraConfig();
    const sp = new URL(req.url).searchParams;
    const week: 'last' | 'current' = sp.get('week') === 'current' ? 'current' : 'last';
    if (sp.get('refresh') === '1') clearCacheFor(cfg.ownerKey);

    const today = todayVN();
    const thisMon = weekStart(today);
    const start = week === 'current' ? thisMon : addDays(thisMon, -7);
    const endExclusive = addDays(start, 7);
    const endInclusive = addDays(start, 6);
    const period = { start, end: endInclusive, isoWeek: isoWeek(start) };

    const pinned = Array.from(
      new Set((cfg.pinnedProjects ?? []).map((k) => k.trim().toUpperCase()).filter(isValidProjectKey)),
    );
    let scope: 'pinned' | 'mine' = 'pinned';
    let keys = pinned;
    if (keys.length === 0) {
      scope = 'mine';
      const mine = await myProjectKeys(cfg).catch(() => [] as string[]);
      keys = Array.from(new Set(mine.map((k) => k.trim().toUpperCase()).filter(isValidProjectKey))).slice(0, 12);
    }

    if (keys.length === 0) {
      const empty: WeeklyFocusResponse = {
        generatedAt: new Date().toISOString(),
        week,
        scope,
        period,
        totalDone: 0,
        totalFocus: 0,
        totalCreated: 0,
        topCompleted: null,
        topFocused: null,
        projects: [],
      };
      return NextResponse.json(empty);
    }

    const base = `project in (${jqlKeys(keys)})`;
    const keySet = new Set(keys);
    const orderIdx = new Map(keys.map((k, idx) => [k, idx]));

    const [allProjects, doneRaw, nonDoneChangedRaw, statusChangedRaw, createdRaw, updatedRaw] = await Promise.all([
      listProjects(cfg).catch(() => []),
      searchIssues(
        cfg,
        `${base} AND statusCategory = Done AND statusCategoryChangedDate >= "${start}" AND statusCategoryChangedDate < "${endExclusive}"`,
        1000,
        MIN_FIELDS,
      ),
      searchIssues(
        cfg,
        `${base} AND statusCategory != Done AND statusCategoryChangedDate >= "${start}" AND statusCategoryChangedDate < "${endExclusive}"`,
        500,
        MIN_FIELDS,
      ).catch(() => [] as JiraIssue[]),
      searchIssues(
        cfg,
        `${base} AND status CHANGED DURING ("${start} 00:00", "${endInclusive} 23:59")`,
        1500,
        MIN_FIELDS,
      ).catch(() => [] as JiraIssue[]),
      searchIssues(
        cfg,
        `${base} AND created >= "${start}" AND created < "${endExclusive}"`,
        1000,
        MIN_FIELDS,
      ).catch(() => [] as JiraIssue[]),
      searchIssues(
        cfg,
        `${base} AND updated >= "${start}" AND updated < "${endExclusive}"`,
        1000,
        MIN_FIELDS,
      ).catch(() => [] as JiraIssue[]),
    ]);

    const nameMap = new Map(allProjects.map((p) => [p.key.toUpperCase(), p.name]));

    type Bucket = {
      done: Map<string, JiraIssue>;
      statusChanged: Set<string>;
      created: Set<string>;
      updated: Set<string>;
    };
    const buckets = new Map<string, Bucket>();
    for (const k of keys) {
      buckets.set(k, {
        done: new Map(),
        statusChanged: new Set(),
        created: new Set(),
        updated: new Set(),
      });
    }

    const bucketFor = (i: JiraIssue): Bucket | undefined => {
      const k = i.project.toUpperCase();
      return keySet.has(k) ? buckets.get(k) : undefined;
    };

    for (const i of doneRaw) {
      const b = bucketFor(i);
      if (b && i.key) b.done.set(i.key, i);
    }
    for (const i of nonDoneChangedRaw) {
      if (!isReadyToLaunchStatus(i.status)) continue;
      const d = changedOn(i);
      if (d < start || d >= endExclusive) continue;
      const b = bucketFor(i);
      if (b && i.key) b.done.set(i.key, i);
    }
    for (const i of statusChangedRaw) {
      const b = bucketFor(i);
      if (b && i.key) b.statusChanged.add(i.key);
    }
    for (const i of createdRaw) {
      const b = bucketFor(i);
      if (b && i.key) b.created.add(i.key);
    }
    for (const i of updatedRaw) {
      const b = bucketFor(i);
      if (b && i.key) b.updated.add(i.key);
    }

    // Fetch versions (cached 90s in jiraFetch) only for projects with completed tickets
    // to compute how much % of their primary release was completed in this week.
    const keysWithDone = keys.filter((k) => (buckets.get(k)?.done.size ?? 0) > 0);
    const versionsList = await mapLimit(keysWithDone, 5, async (k: string) => ({
      key: k,
      versions: await getVersions(cfg, k).catch(() => [] as JiraVersion[]),
    }));
    const versionsByProject = new Map(versionsList.map((entry) => [entry.key, entry.versions]));

    const rawStats = keys.map((k) => {
      const b = buckets.get(k)!;
      const focusKeys = new Set<string>();
      for (const id of b.done.keys()) focusKeys.add(id);
      for (const id of b.statusChanged) focusKeys.add(id);
      for (const id of b.created) focusKeys.add(id);
      for (const id of b.updated) focusKeys.add(id);

      let moved = 0;
      for (const id of b.statusChanged) {
        if (!b.done.has(id)) moved++;
      }
      let touchedOther = 0;
      for (const id of b.updated) {
        if (!b.done.has(id) && !b.statusChanged.has(id) && !b.created.has(id)) touchedOther++;
      }

      // Match completed tickets against project versions to compute release progress gain
      let releaseGain: WeeklyProjectReleaseGain | null = null;
      if (b.done.size > 0) {
        const versions = (versionsByProject.get(k) ?? []).filter((v) => !v.archived && v.total > 0);
        if (versions.length > 0) {
          const verDoneCounts = new Map<string, number>();
          for (const issue of b.done.values()) {
            for (const vn of issue.fixVersions) {
              verDoneCounts.set(vn, (verDoneCounts.get(vn) ?? 0) + 1);
            }
          }
          const matched = versions
            .map((v) => ({ v, doneInWeek: verDoneCounts.get(v.name) ?? 0 }))
            .filter((x) => x.doneInWeek > 0)
            .sort((a, bItem) => {
              if (bItem.doneInWeek !== a.doneInWeek) return bItem.doneInWeek - a.doneInWeek;
              if (a.v.released !== bItem.v.released) return a.v.released ? 1 : -1;
              return bItem.v.total - a.v.total;
            });
          const best = matched[0];
          if (best) {
            const gainPct = Math.min(100, Math.round((best.doneInWeek / best.v.total) * 100));
            const currentDone = Math.max(best.v.done, best.doneInWeek);
            const currentPct = Math.min(100, Math.round((currentDone / best.v.total) * 100));
            releaseGain = {
              name: best.v.name,
              doneInWeek: best.doneInWeek,
              total: best.v.total,
              gainPct,
              currentPct,
              released: best.v.released,
            };
          }
        }
      }

      const done = b.done.size;
      const focusCount = focusKeys.size;
      return {
        key: k,
        name: nameMap.get(k) ?? k,
        done,
        focusCount,
        moved,
        created: b.created.size,
        touchedOther,
        closeRatePct: focusCount > 0 ? Math.round((done / focusCount) * 100) : 0,
        releaseGain,
      };
    });

    const totalDone = rawStats.reduce((sum, p) => sum + p.done, 0);
    const totalFocus = rawStats.reduce((sum, p) => sum + p.focusCount, 0);
    const totalCreated = rawStats.reduce((sum, p) => sum + p.created, 0);

    const projects: WeeklyProjectStat[] = rawStats
      .map((p) => ({
        ...p,
        doneSharePct: totalDone > 0 ? Math.round((p.done / totalDone) * 100) : 0,
        focusSharePct: totalFocus > 0 ? Math.round((p.focusCount / totalFocus) * 100) : 0,
      }))
      .sort((a, b) => {
        if (b.done !== a.done) return b.done - a.done;
        if (b.focusCount !== a.focusCount) return b.focusCount - a.focusCount;
        return (orderIdx.get(a.key) ?? 999) - (orderIdx.get(b.key) ?? 999);
      });

    const maxDone = Math.max(0, ...projects.map((p) => p.done));
    const topCompleted =
      maxDone > 0
        ? {
            keys: projects.filter((p) => p.done === maxDone).map((p) => p.key),
            done: maxDone,
            sharePct: totalDone > 0 ? Math.round((maxDone / totalDone) * 100) : 0,
          }
        : null;

    const maxFocus = Math.max(0, ...projects.map((p) => p.focusCount));
    const topFocused =
      maxFocus > 0
        ? {
            keys: projects.filter((p) => p.focusCount === maxFocus).map((p) => p.key),
            focusCount: maxFocus,
            sharePct: totalFocus > 0 ? Math.round((maxFocus / totalFocus) * 100) : 0,
          }
        : null;

    const payload: WeeklyFocusResponse = {
      generatedAt: new Date().toISOString(),
      week,
      scope,
      period,
      totalDone,
      totalFocus,
      totalCreated,
      topCompleted,
      topFocused,
      projects,
    };

    return NextResponse.json(payload);
  } catch (e) {
    return errorResponse(e);
  }
}
