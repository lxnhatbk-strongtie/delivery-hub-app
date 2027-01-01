'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, BarChart3, Flame, Trophy } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'
import type { WeeklyFocusResponse, WeeklyProjectStat } from '@/app/api/jira/weekly-focus/route'

type WeekMode = 'last' | 'current'
type MetricMode = 'done' | 'focus'

const PALETTE = [
  { bar: 'bg-blue-500', dot: 'bg-blue-500' },
  { bar: 'bg-emerald-500', dot: 'bg-emerald-500' },
  { bar: 'bg-violet-500', dot: 'bg-violet-500' },
  { bar: 'bg-amber-500', dot: 'bg-amber-500' },
  { bar: 'bg-rose-500', dot: 'bg-rose-500' },
  { bar: 'bg-cyan-500', dot: 'bg-cyan-500' },
  { bar: 'bg-indigo-500', dot: 'bg-indigo-500' },
  { bar: 'bg-teal-500', dot: 'bg-teal-500' },
]

function shortDate(ymd: string): string {
  // dd/MM
  return fmtVN(ymd).slice(0, 5)
}

export function WeeklyFocusCard({ lang }: { lang: Lang }) {
  const vi = lang === 'vi'
  const [week, setWeek] = useState<WeekMode>('last')
  const [metric, setMetric] = useState<MetricMode>('done')
  const [data, setData] = useState<WeeklyFocusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async (w: WeekMode, forceRefresh = false) => {
    setLoading(true)
    setFailed(false)
    try {
      const url = `/api/jira/weekly-focus?week=${w}${forceRefresh ? '&refresh=1' : ''}`
      const res = await fetchJson<WeeklyFocusResponse>(url)
      setData(res)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (alive) void load(week)
    })
    return () => { alive = false }
  }, [week, load])

  useGlobalRefresh(() => {
    void load(week, true)
  })

  // Stable color assignment per project key regardless of sort order
  const colorByKey = useMemo(() => {
    const map = new Map<string, { bar: string; dot: string }>()
    const keys = [...(data?.projects ?? [])].sort((a, b) => a.key.localeCompare(b.key)).map((p) => p.key)
    keys.forEach((k, idx) => map.set(k, PALETTE[idx % PALETTE.length]))
    return map
  }, [data?.projects])

  const projectMap = useMemo(() => {
    return new Map((data?.projects ?? []).map((p) => [p.key, p]))
  }, [data?.projects])

  const sortedActive = useMemo(() => {
    const list = (data?.projects ?? []).filter((p) => p.focusCount > 0 || p.done > 0)
    return [...list].sort((a, b) => {
      if (metric === 'done') {
        if (b.done !== a.done) return b.done - a.done
        return b.focusCount - a.focusCount
      }
      if (b.focusCount !== a.focusCount) return b.focusCount - a.focusCount
      return b.done - a.done
    })
  }, [data?.projects, metric])

  const zeroProjects = useMemo(() => {
    return (data?.projects ?? []).filter((p) => p.focusCount === 0 && p.done === 0)
  }, [data?.projects])

  if (failed && !data) return null
  if (!loading && data && data.projects.length === 0) return null

  const reportAllHref = data
    ? `/report?mode=week&start=${encodeURIComponent(data.period.start)}&projects=${encodeURIComponent(data.projects.map((p) => p.key).join(','))}`
    : '/report?mode=week'

  const topCompletedLead: WeeklyProjectStat | undefined = data?.topCompleted
    ? projectMap.get(data.topCompleted.keys[0])
    : undefined
  const topFocusedLead: WeeklyProjectStat | undefined = data?.topFocused
    ? projectMap.get(data.topFocused.keys[0])
    : undefined

  const activeTotal = metric === 'done' ? (data?.totalDone ?? 0) : (data?.totalFocus ?? 0)
  const barSegments = sortedActive.filter((p) => (metric === 'done' ? p.done : p.focusCount) > 0)

  return (
    <section className="rounded-lg border bg-card p-4 shadow-sm">
      {/* Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-foreground">
            <BarChart3 className="h-4 w-4 text-primary" />
            <span>{vi ? 'Thống kê hoàn thành & mức độ Focus' : 'Weekly Completion & Focus'}</span>
          </h2>
          {data && (
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
              W{data.period.isoWeek} · {shortDate(data.period.start)} – {shortDate(data.period.end)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="tablist" aria-label={vi ? 'Chọn tuần' : 'Select week'}>
            {(
              [
                { id: 'last', label: vi ? 'Tuần trước' : 'Last week' },
                { id: 'current', label: vi ? 'Tuần này' : 'This week' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={week === tab.id}
                onClick={() => setWeek(tab.id)}
                className={cn(
                  'rounded px-2.5 py-1 text-[11px] font-medium transition-colors',
                  week === tab.id
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <Link
            href={reportAllHref}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {vi ? 'Báo cáo tuần' : 'Weekly Report'}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {loading && !data ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Skeleton className="h-[78px] w-full rounded-lg" />
            <Skeleton className="h-[78px] w-full rounded-lg" />
          </div>
          <Skeleton className="h-2.5 w-full rounded-full" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-[68px] w-full rounded-lg" />
            <Skeleton className="h-[68px] w-full rounded-lg" />
            <Skeleton className="h-[68px] w-full rounded-lg" />
          </div>
        </div>
      ) : !data ? null : data.totalFocus === 0 && data.totalDone === 0 ? (
        <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
          {vi
            ? `Chưa có ticket hoàn thành hoặc hoạt động nào trong W${data.period.isoWeek} (${shortDate(data.period.start)} – ${shortDate(data.period.end)}).`
            : `No completed or active tickets recorded in W${data.period.isoWeek} (${shortDate(data.period.start)} – ${shortDate(data.period.end)}).`}
        </div>
      ) : (
        <div className={cn('space-y-3.5 transition-opacity', loading && 'opacity-60')}>
          {/* Top 2 KPI Hero Cards */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {/* Top Completed */}
            <div className="flex items-start justify-between gap-3 rounded-lg border bg-emerald-500/[0.04] px-3.5 py-2.5 dark:bg-emerald-500/[0.07]">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  <Trophy className="h-3.5 w-3.5 shrink-0" />
                  <span>{vi ? 'Hoàn thành nhiều nhất' : 'Most Completed'}</span>
                </div>
                {data.topCompleted ? (
                  <>
                    <div className="flex flex-wrap items-baseline gap-1.5">
                      <span className="font-mono text-sm font-bold text-foreground">
                        {data.topCompleted.keys.join(', ')}
                      </span>
                      {data.topCompleted.keys.length === 1 && topCompletedLead && topCompletedLead.name !== topCompletedLead.key && (
                        <span className="truncate text-xs text-muted-foreground">{topCompletedLead.name}</span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {topCompletedLead?.releaseGain && data.topCompleted.keys.length === 1
                        ? vi
                          ? `Release ${topCompletedLead.releaseGain.name}: +${topCompletedLead.releaseGain.gainPct}% trong tuần (đạt ${topCompletedLead.releaseGain.currentPct}%)`
                          : `Release ${topCompletedLead.releaseGain.name}: +${topCompletedLead.releaseGain.gainPct}% this week (now ${topCompletedLead.releaseGain.currentPct}%)`
                        : vi
                          ? `${data.topCompleted.done}/${data.totalDone} ticket hoàn thành · Tỷ lệ chốt ${topCompletedLead?.closeRatePct ?? 0}%`
                          : `${data.topCompleted.done}/${data.totalDone} completed tickets · ${topCompletedLead?.closeRatePct ?? 0}% close rate`}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {vi ? 'Chưa có ticket hoàn thành' : 'No completed tickets yet'}
                  </p>
                )}
              </div>
              {data.topCompleted && (
                <div className="shrink-0 text-right">
                  <div className="font-mono text-xl font-bold leading-none text-emerald-600 dark:text-emerald-400">
                    {data.topCompleted.sharePct}%
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-muted-foreground">
                    {data.topCompleted.done}/{data.totalDone} {vi ? 'xong' : 'done'}
                  </div>
                </div>
              )}
            </div>

            {/* Most Focused */}
            <div className="flex items-start justify-between gap-3 rounded-lg border bg-blue-500/[0.04] px-3.5 py-2.5 dark:bg-blue-500/[0.07]">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-blue-700 dark:text-blue-400">
                  <Flame className="h-3.5 w-3.5 shrink-0" />
                  <span>{vi ? 'Focus nhiều nhất' : 'Most Focused'}</span>
                </div>
                {data.topFocused ? (
                  <>
                    <div className="flex flex-wrap items-baseline gap-1.5">
                      <span className="font-mono text-sm font-bold text-foreground">
                        {data.topFocused.keys.join(', ')}
                      </span>
                      {data.topFocused.keys.length === 1 && topFocusedLead && topFocusedLead.name !== topFocusedLead.key && (
                        <span className="truncate text-xs text-muted-foreground">{topFocusedLead.name}</span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {topFocusedLead && data.topFocused.keys.length === 1
                        ? vi
                          ? `${topFocusedLead.done} xong · ${topFocusedLead.moved} chuyển trạng thái · ${topFocusedLead.created} tạo mới`
                          : `${topFocusedLead.done} done · ${topFocusedLead.moved} moved · ${topFocusedLead.created} created`
                        : vi
                          ? `${data.topFocused.focusCount}/${data.totalFocus} ticket có hoạt động`
                          : `${data.topFocused.focusCount}/${data.totalFocus} active tickets`}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {vi ? 'Chưa có hoạt động' : 'No activity yet'}
                  </p>
                )}
              </div>
              {data.topFocused && (
                <div className="shrink-0 text-right">
                  <div className="font-mono text-xl font-bold leading-none text-blue-600 dark:text-blue-400">
                    {data.topFocused.sharePct}%
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-muted-foreground">
                    {data.topFocused.focusCount}/{data.totalFocus} {vi ? 'ticket' : 'issues'}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Metric Toggle + Stacked Proportional Bar */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="tablist" aria-label={vi ? 'Chỉ số hiển thị' : 'Metric view'}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={metric === 'done'}
                  onClick={() => setMetric('done')}
                  className={cn(
                    'rounded px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                    metric === 'done'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {vi ? `Tỷ trọng hoàn thành (${data.totalDone})` : `Completion Share (${data.totalDone})`}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={metric === 'focus'}
                  onClick={() => setMetric('focus')}
                  className={cn(
                    'rounded px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                    metric === 'focus'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {vi ? `Mức độ Focus (${data.totalFocus})` : `Focus Share (${data.totalFocus})`}
                </button>
              </div>
              <span className="text-[11px] text-muted-foreground">
                {vi
                  ? 'Bấm dự án để xem chi tiết ticket trong tuần'
                  : 'Click any project to inspect weekly tickets'}
              </span>
            </div>

            {/* Stacked distribution bar */}
            <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-muted">
              {activeTotal > 0 ? (
                barSegments.map((p) => {
                  const val = metric === 'done' ? p.done : p.focusCount
                  const pct = (val / activeTotal) * 100
                  const c = colorByKey.get(p.key) ?? PALETTE[0]
                  return (
                    <div
                      key={p.key}
                      className={cn('h-full transition-all first:rounded-l-full last:rounded-r-full', c.bar)}
                      style={{ width: `${Math.max(pct, 1.5)}%` }}
                      title={`${p.key} (${p.name}): ${val}/${activeTotal} (${Math.round(pct)}%)`}
                    />
                  )
                })
              ) : (
                <div className="h-full w-full bg-muted" />
              )}
            </div>
          </div>

          {/* Per-Project Breakdown Cards */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {sortedActive.map((p) => {
              const c = colorByKey.get(p.key) ?? PALETTE[0]
              const primaryPct = metric === 'done' ? p.doneSharePct : p.focusSharePct
              const primaryVal = metric === 'done' ? p.done : p.focusCount
              const href = `/report?mode=week&start=${encodeURIComponent(data.period.start)}&projects=${encodeURIComponent(p.key)}`
              return (
                <Link
                  key={p.key}
                  href={href}
                  className="group flex flex-col gap-1.5 rounded-lg border bg-muted/25 px-3 py-2 text-xs transition-colors hover:border-primary/40 hover:bg-accent/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className={cn('h-2 w-2 shrink-0 rounded-full', c.dot)} />
                      <span className="font-mono font-bold text-foreground group-hover:text-primary">{p.key}</span>
                      {p.name !== p.key && (
                        <span className="truncate text-[11px] text-muted-foreground">{p.name}</span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-baseline gap-1 font-mono">
                      <span className="text-xs font-bold text-foreground">{primaryPct}%</span>
                      <span className="text-[10px] text-muted-foreground">({primaryVal})</span>
                    </div>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn('h-full rounded-full transition-all', c.bar)}
                      style={{ width: `${primaryPct}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
                    {metric === 'done' ? (
                      <>
                        <span>
                          {vi
                            ? `${p.done} xong · Focus ${p.focusCount} (${p.focusSharePct}%)`
                            : `${p.done} done · Focus ${p.focusCount} (${p.focusSharePct}%)`}
                        </span>
                        {p.releaseGain ? (
                          <span
                            className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono font-medium text-emerald-700 dark:text-emerald-400"
                            title={
                              vi
                                ? `Hoàn thành thêm ${p.releaseGain.doneInWeek}/${p.releaseGain.total} ticket (+${p.releaseGain.gainPct}%) của ${p.releaseGain.name} · hiện đạt ${p.releaseGain.currentPct}%`
                                : `Completed +${p.releaseGain.doneInWeek}/${p.releaseGain.total} (+${p.releaseGain.gainPct}%) of ${p.releaseGain.name} · now ${p.releaseGain.currentPct}%`
                            }
                          >
                            {p.releaseGain.name} +{p.releaseGain.gainPct}%
                          </span>
                        ) : (
                          <span className="font-mono">
                            {vi ? `Chốt ${p.closeRatePct}%` : `${p.closeRatePct}% closed`}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span>
                          {vi
                            ? `${p.done} xong · ${p.moved} đẩy · ${p.created} mới`
                            : `${p.done} done · ${p.moved} moved · ${p.created} new`}
                        </span>
                        <span className="font-mono">
                          {vi ? `Chốt ${p.closeRatePct}%` : `${p.closeRatePct}% closed`}
                        </span>
                      </>
                    )}
                  </div>
                </Link>
              )
            })}
          </div>

          {/* Untouched pinned projects */}
          {zeroProjects.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5 text-[11px] text-muted-foreground">
              <span>{vi ? 'Chưa có hoạt động trong tuần:' : 'No activity this week:'}</span>
              {zeroProjects.map((p) => (
                <Link
                  key={p.key}
                  href={`/projects/${encodeURIComponent(p.key)}`}
                  title={p.name}
                  className="rounded-md border bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  {p.key}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
