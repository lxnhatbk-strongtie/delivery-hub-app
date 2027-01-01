'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowRight, BarChart3, ChevronDown, Flame, Info, Trophy } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'
import type { WeeklyFocusResponse, WeeklyProjectStat } from '@/app/api/jira/weekly-focus/route'

type WeekMode = 'last' | 'current'
type MetricMode = 'done' | 'focus'

const EXPANDED_KEY = 'delivery-hub-weekly-focus-expanded'
const SLOW_CLOSE_MIN_FOCUS = 3
const SLOW_CLOSE_MAX_PCT = 30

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

function isSlowToClose(p: WeeklyProjectStat | undefined): boolean {
  return !!p && p.focusCount >= SLOW_CLOSE_MIN_FOCUS && p.closeRatePct < SLOW_CLOSE_MAX_PCT
}

export function WeeklyFocusCard({ lang }: { lang: Lang }) {
  const vi = lang === 'vi'
  const [week, setWeek] = useState<WeekMode>('last')
  const [metric, setMetric] = useState<MetricMode>('done')
  const [expanded, setExpanded] = useState(false)
  const [data, setData] = useState<WeeklyFocusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  // Restore saved expand/collapse preference (defaults to compact/collapsed)
  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (!alive) return
      try {
        if (localStorage.getItem(EXPANDED_KEY) === '1') setExpanded(true)
      } catch {
        // ignore storage errors
      }
    })
    return () => { alive = false }
  }, [])

  const toggleExpanded = useCallback(() => {
    setExpanded((prev) => {
      const next = !prev
      try {
        localStorage.setItem(EXPANDED_KEY, next ? '1' : '0')
      } catch {
        // ignore storage errors
      }
      return next
    })
  }, [])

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

  const effectiveMetric: MetricMode =
    metric === 'done' && (data?.totalDone ?? 0) === 0 && (data?.totalFocus ?? 0) > 0 ? 'focus' : metric

  const sortedActive = useMemo(() => {
    const list = (data?.projects ?? []).filter((p) => p.focusCount > 0 || p.done > 0)
    return [...list].sort((a, b) => {
      if (effectiveMetric === 'done') {
        if (b.done !== a.done) return b.done - a.done
        return b.focusCount - a.focusCount
      }
      if (b.focusCount !== a.focusCount) return b.focusCount - a.focusCount
      return b.done - a.done
    })
  }, [data?.projects, effectiveMetric])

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

  const topCompletedHref =
    data && data.topCompleted
      ? `/report?mode=week&start=${encodeURIComponent(data.period.start)}&projects=${encodeURIComponent(data.topCompleted.keys.join(','))}`
      : reportAllHref

  const topFocusedHref =
    data && data.topFocused
      ? `/report?mode=week&start=${encodeURIComponent(data.period.start)}&projects=${encodeURIComponent(data.topFocused.keys.join(','))}`
      : reportAllHref

  const topFocusedSlow = !!data?.topFocused && data.topFocused.keys.length === 1 && isSlowToClose(topFocusedLead)

  const activeTotal = effectiveMetric === 'done' ? (data?.totalDone ?? 0) : (data?.totalFocus ?? 0)
  const barSegments = sortedActive.filter((p) => (effectiveMetric === 'done' ? p.done : p.focusCount) > 0)

  return (
    <section className="rounded-lg border bg-card p-3 shadow-sm sm:px-4 sm:py-3">
      {/* Compact Header */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <h2 className="flex items-center gap-1.5 font-display text-sm font-semibold text-foreground">
            <BarChart3 className="h-4 w-4 shrink-0 text-primary" />
            <span className="truncate">{vi ? 'Hoàn thành & Focus' : 'Completion & Focus'}</span>
          </h2>
          {data && (
            <span className="hidden rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:inline-flex">
              W{data.period.isoWeek} · {shortDate(data.period.start)}–{shortDate(data.period.end)}
            </span>
          )}
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={vi ? 'Giải thích cách tính' : 'How metrics are calculated'}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 p-3 text-xs leading-relaxed">
              <p className="font-semibold text-foreground">
                {vi ? 'Cách tính thống kê tuần' : 'Weekly Metric Guide'}
              </p>
              <ul className="mt-1.5 space-y-1 text-[11px] text-muted-foreground">
                <li>
                  <strong className="text-foreground">{vi ? 'Hoàn thành:' : 'Completed:'}</strong>{' '}
                  {vi
                    ? 'Ticket chuyển sang Done (hoặc Ready to Launch) trong Thứ 2 – Chủ Nhật.'
                    : 'Tickets moved to Done (or Ready to Launch) during Mon–Sun.'}
                </li>
                <li>
                  <strong className="text-foreground">{vi ? 'Focus:' : 'Focus:'}</strong>{' '}
                  {vi
                    ? 'Tổng ticket duy nhất có hoạt động trong tuần (hoàn thành, chuyển trạng thái, tạo mới hoặc cập nhật).'
                    : 'Unique tickets with activity that week (done, status changed, created, or updated).'}
                </li>
                <li>
                  <strong className="text-amber-600 dark:text-amber-400">{vi ? 'Chậm chốt:' : 'Low close:'}</strong>{' '}
                  {vi
                    ? `Dự án có từ ${SLOW_CLOSE_MIN_FOCUS} ticket hoạt động trở lên nhưng tỷ lệ hoàn thành dưới ${SLOW_CLOSE_MAX_PCT}%.`
                    : `Projects with ${SLOW_CLOSE_MIN_FOCUS}+ active tickets and under ${SLOW_CLOSE_MAX_PCT}% close rate.`}
                </li>
              </ul>
            </PopoverContent>
          </Popover>
        </div>

        <div className="flex items-center gap-1.5">
          <div
            className="inline-flex rounded-md border bg-muted/40 p-0.5"
            role="tablist"
            aria-label={vi ? 'Chọn tuần' : 'Select week'}
          >
            {(
              [
                { id: 'last', label: vi ? 'Tuần trước' : 'Last wk' },
                { id: 'current', label: vi ? 'Tuần này' : 'This wk' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={week === tab.id}
                onClick={() => setWeek(tab.id)}
                className={cn(
                  'rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                  week === tab.id
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={toggleExpanded}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          >
            <span>{expanded ? (vi ? 'Thu gọn' : 'Hide') : (vi ? 'Chi tiết' : 'Details')}</span>
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', expanded && 'rotate-180')} />
          </button>
        </div>
      </div>

      {data && (
        <div className="mb-2 text-[10px] font-mono text-muted-foreground sm:hidden">
          W{data.period.isoWeek} · {shortDate(data.period.start)}–{shortDate(data.period.end)}
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Skeleton className="h-[60px] w-full rounded-lg" />
            <Skeleton className="h-[60px] w-full rounded-lg" />
          </div>
          <Skeleton className="h-1 w-full rounded-full" />
        </div>
      ) : !data ? null : data.totalFocus === 0 && data.totalDone === 0 ? (
        <div className="rounded-lg border border-dashed bg-muted/20 px-3 py-3 text-center text-xs text-muted-foreground">
          {vi
            ? `Chưa có ticket hoàn thành hoặc hoạt động nào trong W${data.period.isoWeek} (${shortDate(data.period.start)}–${shortDate(data.period.end)}).`
            : `No completed or active tickets recorded in W${data.period.isoWeek} (${shortDate(data.period.start)}–${shortDate(data.period.end)}).`}
        </div>
      ) : (
        <div className={cn('space-y-2.5 transition-opacity', loading && 'opacity-60')}>
          {/* 2 Compact Clickable Hero Cards — 2 columns on both mobile & desktop */}
          <div className="grid grid-cols-2 gap-2">
            {/* Most Completed */}
            <Link
              href={topCompletedHref}
              className="group flex min-w-0 flex-col justify-between gap-1 rounded-lg border bg-emerald-500/[0.04] px-2.5 py-2 transition-colors hover:border-emerald-500/50 hover:bg-emerald-500/[0.08] sm:flex-row sm:items-center sm:gap-3 sm:px-3.5 sm:py-2 dark:bg-emerald-500/[0.07]"
              title={vi ? 'Bấm để xem báo cáo tuần của dự án này' : 'Click to open weekly report for this project'}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1 text-[10px] font-medium text-emerald-700 sm:text-[11px] dark:text-emerald-400">
                  <Trophy className="h-3 w-3 shrink-0" />
                  <span className="truncate">{vi ? 'Hoàn thành nhất' : 'Most Completed'}</span>
                </div>
                {data.topCompleted ? (
                  <>
                    <div className="flex items-baseline justify-between gap-1.5 sm:justify-start">
                      <span className="truncate font-mono text-sm font-bold text-foreground group-hover:text-emerald-700 dark:group-hover:text-emerald-400">
                        {data.topCompleted.keys.join(', ')}
                      </span>
                      <span className="font-mono text-base font-bold leading-none text-emerald-600 sm:hidden dark:text-emerald-400">
                        {data.topCompleted.sharePct}%
                      </span>
                      {data.topCompleted.keys.length === 1 && topCompletedLead && topCompletedLead.name !== topCompletedLead.key && (
                        <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">
                          {topCompletedLead.name}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[10px] text-muted-foreground sm:text-[11px]">
                      {topCompletedLead?.releaseGain && data.topCompleted.keys.length === 1
                        ? `${topCompletedLead.releaseGain.name} +${topCompletedLead.releaseGain.gainPct}% (${topCompletedLead.releaseGain.currentPct}%)`
                        : `${data.topCompleted.done}/${data.totalDone} ${vi ? 'ticket xong' : 'done'}`}
                    </p>
                  </>
                ) : (
                  <p className="truncate text-[11px] text-muted-foreground">
                    {vi ? 'Chưa có ticket xong' : 'None yet'}
                  </p>
                )}
              </div>
              {data.topCompleted && (
                <div className="hidden shrink-0 text-right sm:block">
                  <div className="font-mono text-lg font-bold leading-none text-emerald-600 dark:text-emerald-400">
                    {data.topCompleted.sharePct}%
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                    {data.topCompleted.done}/{data.totalDone} {vi ? 'xong' : 'done'}
                  </div>
                </div>
              )}
            </Link>

            {/* Most Focused */}
            <Link
              href={topFocusedHref}
              className="group flex min-w-0 flex-col justify-between gap-1 rounded-lg border bg-blue-500/[0.04] px-2.5 py-2 transition-colors hover:border-blue-500/50 hover:bg-blue-500/[0.08] sm:flex-row sm:items-center sm:gap-3 sm:px-3.5 sm:py-2 dark:bg-blue-500/[0.07]"
              title={vi ? 'Bấm để xem báo cáo tuần của dự án này' : 'Click to open weekly report for this project'}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex min-w-0 items-center gap-1 text-[10px] font-medium text-blue-700 sm:text-[11px] dark:text-blue-400">
                    <Flame className="h-3 w-3 shrink-0" />
                    <span className="truncate">{vi ? 'Focus nhiều nhất' : 'Most Focused'}</span>
                  </div>
                  {topFocusedSlow && (
                    <span
                      className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/15 px-1 py-px text-[9px] font-semibold text-amber-700 sm:text-[10px] dark:text-amber-400"
                      title={
                        vi
                          ? `Hoạt động cao (${topFocusedLead?.focusCount}) nhưng tỷ lệ chốt thấp (${topFocusedLead?.closeRatePct}%)`
                          : `High activity (${topFocusedLead?.focusCount}) with low close rate (${topFocusedLead?.closeRatePct}%)`
                      }
                    >
                      <AlertTriangle className="h-2.5 w-2.5" />
                      <span className="hidden sm:inline">{vi ? 'Chậm chốt' : 'Low close'}</span>
                    </span>
                  )}
                </div>
                {data.topFocused ? (
                  <>
                    <div className="flex items-baseline justify-between gap-1.5 sm:justify-start">
                      <span className="truncate font-mono text-sm font-bold text-foreground group-hover:text-blue-700 dark:group-hover:text-blue-400">
                        {data.topFocused.keys.join(', ')}
                      </span>
                      <span className="font-mono text-base font-bold leading-none text-blue-600 sm:hidden dark:text-blue-400">
                        {data.topFocused.sharePct}%
                      </span>
                      {data.topFocused.keys.length === 1 && topFocusedLead && topFocusedLead.name !== topFocusedLead.key && (
                        <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">
                          {topFocusedLead.name}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[10px] text-muted-foreground sm:text-[11px]">
                      {topFocusedLead && data.topFocused.keys.length === 1
                        ? vi
                          ? `${topFocusedLead.done} xong · ${topFocusedLead.moved} đẩy · ${topFocusedLead.created} mới`
                          : `${topFocusedLead.done} done · ${topFocusedLead.moved} moved · ${topFocusedLead.created} new`
                        : `${data.topFocused.focusCount}/${data.totalFocus} ${vi ? 'ticket' : 'issues'}`}
                    </p>
                  </>
                ) : (
                  <p className="truncate text-[11px] text-muted-foreground">
                    {vi ? 'Chưa có hoạt động' : 'None yet'}
                  </p>
                )}
              </div>
              {data.topFocused && (
                <div className="hidden shrink-0 text-right sm:block">
                  <div className="font-mono text-lg font-bold leading-none text-blue-600 dark:text-blue-400">
                    {data.topFocused.sharePct}%
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                    {data.topFocused.focusCount}/{data.totalFocus} {vi ? 'ticket' : 'issues'}
                  </div>
                </div>
              )}
            </Link>
          </div>

          {/* Mini 4px proportional bar (always visible when collapsed; expands to 10px inside details) */}
          {!expanded && (
            <div className="flex h-1 w-full gap-[2px] overflow-hidden rounded-full bg-muted">
              {activeTotal > 0 &&
                barSegments.map((p) => {
                  const val = effectiveMetric === 'done' ? p.done : p.focusCount
                  const pct = (val / activeTotal) * 100
                  const c = colorByKey.get(p.key) ?? PALETTE[0]
                  return (
                    <div
                      key={p.key}
                      className={cn('h-full transition-all first:rounded-l-full last:rounded-r-full', c.bar)}
                      style={{ width: `${Math.max(pct, 2)}%` }}
                      title={`${p.key} (${p.name}): ${val}/${activeTotal} (${Math.round(pct)}%)`}
                    />
                  )
                })}
            </div>
          )}

          {/* Expandable Details */}
          {expanded && (
            <div className="space-y-3 border-t pt-3">
              {/* Metric Toggle + Weekly Report Link */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className="inline-flex rounded-md border bg-muted/40 p-0.5"
                    role="tablist"
                    aria-label={vi ? 'Chỉ số hiển thị' : 'Metric view'}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={effectiveMetric === 'done'}
                      onClick={() => setMetric('done')}
                      className={cn(
                        'rounded px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                        effectiveMetric === 'done'
                          ? 'bg-background text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {vi ? `Tỷ trọng hoàn thành (${data.totalDone})` : `Completion Share (${data.totalDone})`}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={effectiveMetric === 'focus'}
                      onClick={() => setMetric('focus')}
                      className={cn(
                        'rounded px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                        effectiveMetric === 'focus'
                          ? 'bg-background text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {vi ? `Mức độ Focus (${data.totalFocus})` : `Focus Share (${data.totalFocus})`}
                    </button>
                  </div>

                  <Link
                    href={reportAllHref}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    {vi ? 'Mở báo cáo tuần' : 'Open Weekly Report'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {/* Stacked distribution bar */}
                <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-muted">
                  {activeTotal > 0 ? (
                    barSegments.map((p) => {
                      const val = effectiveMetric === 'done' ? p.done : p.focusCount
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
                  const primaryPct = effectiveMetric === 'done' ? p.doneSharePct : p.focusSharePct
                  const primaryVal = effectiveMetric === 'done' ? p.done : p.focusCount
                  const slow = isSlowToClose(p)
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
                          {slow && (
                            <span
                              className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/15 px-1 py-px text-[9px] font-semibold text-amber-700 dark:text-amber-400"
                              title={
                                vi
                                  ? `${p.focusCount} ticket hoạt động nhưng chỉ chốt ${p.closeRatePct}%`
                                  : `${p.focusCount} active tickets with only ${p.closeRatePct}% close rate`
                              }
                            >
                              <AlertTriangle className="h-2.5 w-2.5" />
                              {vi ? 'Chậm chốt' : 'Low close'}
                            </span>
                          )}
                          {p.name !== p.key && !slow && (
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
                        {effectiveMetric === 'done' ? (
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
        </div>
      )}
    </section>
  )
}
