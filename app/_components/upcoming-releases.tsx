'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  LayoutGrid,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { initialsOf } from '@/lib/format'
import { cn } from '@/lib/utils'
import { addDays, daysBetween, fmtVN, parseYmd, todayVN, weekStart } from '@/lib/week'

type UpcomingRelease = {
  project: string
  projectName: string
  version: string
  releaseDate: string
  description: string
  lead: string
  done: number
  toDo?: number
  inProgress?: number
  unmapped?: number
  total: number
}

type UpcomingResponse = {
  team?: 'emails' | 'category'
  from?: string
  releases?: UpcomingRelease[]
}

type ReleaseFilter = 'all' | '7d' | 'risk' | 'pinned'
type ViewMode = 'cards' | 'timeline'
type RiskLevel = 'ready' | 'high' | 'warn' | 'on_track' | 'empty'

const DEFAULT_VISIBLE = 4

function breakdownOf(r: UpcomingRelease) {
  const done = Math.max(0, Number(r.done ?? 0) || 0)
  const inProgress = Math.max(0, Number(r.inProgress ?? 0) || 0)
  const unmapped = Math.max(0, Number(r.unmapped ?? 0) || 0)
  const rawToDo = r.toDo !== undefined ? Math.max(0, Number(r.toDo) || 0) : Math.max(0, r.total - done - inProgress - unmapped)
  const total = Math.max(r.total ?? 0, done + inProgress + rawToDo + unmapped)
  return { done, inProgress, toDo: rawToDo, unmapped, pending: rawToDo + unmapped, total }
}

function getReleaseRisk(daysLeft: number, done: number, total: number): RiskLevel {
  if (total <= 0) return 'empty'
  const pct = Math.round((done / total) * 100)
  if (done >= total) return 'ready'
  if (daysLeft <= 0 || (daysLeft <= 3 && pct < 70)) return 'high'
  if (daysLeft <= 7 && pct < 80) return 'warn'
  return 'on_track'
}

function formatDateWithWeekday(ymd: string, lang: Lang): string {
  const d = parseYmd(ymd)
  if (!d) return fmtVN(ymd)
  if (lang === 'vi') {
    const dow = d.getUTCDay()
    const weekday = dow === 0 ? 'CN' : `T${dow + 1}`
    return `${weekday}, ${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`
  }
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(d)
}

function riskBorderClass(risk: RiskLevel): string {
  switch (risk) {
    case 'high':
      return 'border-l-rose-500 dark:border-l-rose-400'
    case 'warn':
      return 'border-l-amber-500 dark:border-l-amber-400'
    case 'ready':
      return 'border-l-emerald-500 dark:border-l-emerald-400'
    case 'empty':
      return 'border-l-muted-foreground/35'
    default:
      return 'border-l-primary/55'
  }
}

function StackedProgressBar({
  done,
  inProgress,
  pending,
  total,
  className,
}: {
  done: number
  inProgress: number
  pending: number
  total: number
  className?: string
}) {
  if (total <= 0) return null
  const donePct = (done / total) * 100
  const inProgPct = (inProgress / total) * 100
  const pendingPct = (pending / total) * 100
  return (
    <div className={cn('flex h-1.5 w-full overflow-hidden rounded-full bg-muted/90', className)} aria-hidden="true">
      {donePct > 0 && <div className="h-full bg-emerald-500 transition-[width] duration-300" style={{ width: `${donePct}%` }} />}
      {inProgPct > 0 && <div className="h-full bg-blue-500 transition-[width] duration-300 dark:bg-sky-400" style={{ width: `${inProgPct}%` }} />}
      {pendingPct > 0 && <div className="h-full bg-slate-400/50 transition-[width] duration-300 dark:bg-slate-500/45" style={{ width: `${pendingPct}%` }} />}
    </div>
  )
}

function CountdownBadge({ daysLeft, risk, lang }: { daysLeft: number; risk: RiskLevel; lang: Lang }) {
  const vi = lang === 'vi'
  if (risk === 'ready') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" />
        {daysLeft <= 0 ? (vi ? 'Hôm nay · Sẵn sàng' : 'Today · Ready') : (vi ? 'Sẵn sàng' : 'Ready')}
      </span>
    )
  }
  if (daysLeft <= 0) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-500 motion-safe:animate-pulse dark:bg-rose-400" aria-hidden="true" />
        {vi ? 'Hôm nay' : 'Today'}
      </span>
    )
  }
  if (risk === 'high') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
        <AlertTriangle className="h-3 w-3" />
        {vi ? `${daysLeft} ngày` : `${daysLeft}d left`}
      </span>
    )
  }
  if (risk === 'warn') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
        <AlertTriangle className="h-3 w-3" />
        {vi ? `${daysLeft} ngày` : `${daysLeft}d left`}
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-background/70 px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground ring-1 ring-inset ring-border/70">
      {vi ? `còn ${daysLeft} ngày` : `${daysLeft}d left`}
    </span>
  )
}

function ReleaseDetailPopover({
  release: r,
  daysLeft,
  risk,
  lang,
}: {
  release: UpcomingRelease
  daysLeft: number
  risk: RiskLevel
  lang: Lang
}) {
  const vi = lang === 'vi'
  const counts = breakdownOf(r)
  const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : null
  const reportHref = `/report?mode=release&rel=${encodeURIComponent(`${r.project}::${r.version}`)}`
  const projectHref = `/project/${encodeURIComponent(r.project)}`

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={vi ? `Chi tiết ${r.project} ${r.version}` : `Details for ${r.project} ${r.version}`}
          title={vi ? 'Xem ghi chú & phân bổ issue' : 'View notes & issue breakdown'}
          className="relative z-10 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3 p-3.5 text-xs">
        <div className="space-y-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="mr-1.5 inline-flex items-center rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                {r.project}
              </span>
              <span className="font-display text-sm font-semibold text-foreground">{r.version}</span>
            </div>
            <CountdownBadge daysLeft={daysLeft} risk={risk} lang={lang} />
          </div>
          <p className="text-muted-foreground">{r.projectName}</p>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-md border bg-muted/30 p-2.5">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {vi ? 'Ngày release' : 'Release date'}
            </div>
            <div className="mt-0.5 font-mono font-medium text-foreground">{fmtVN(r.releaseDate)}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Lead</div>
            <div className="mt-0.5 truncate font-medium text-foreground">{r.lead || '—'}</div>
          </div>
        </div>

        {counts.total > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-foreground">
                {vi ? 'Tiến độ issue' : 'Issue progress'}
              </span>
              <span className="font-mono font-semibold text-foreground">
                {pct}% · {counts.done}/{counts.total}
              </span>
            </div>
            <StackedProgressBar
              done={counts.done}
              inProgress={counts.inProgress}
              pending={counts.pending}
              total={counts.total}
              className="h-2"
            />
            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
              <div className="rounded bg-emerald-500/10 px-2 py-1">
                <div className="text-[10px] text-emerald-700 dark:text-emerald-300">{vi ? 'Xong' : 'Done'}</div>
                <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">{counts.done}</div>
              </div>
              <div className="rounded bg-blue-500/10 px-2 py-1">
                <div className="text-[10px] text-blue-700 dark:text-sky-300">{vi ? 'Đang làm' : 'In Prog.'}</div>
                <div className="font-mono font-semibold text-blue-700 dark:text-sky-300">{counts.inProgress}</div>
              </div>
              <div className="rounded bg-muted px-2 py-1">
                <div className="text-[10px] text-muted-foreground">{vi ? 'Chờ làm' : 'To Do'}</div>
                <div className="font-mono font-semibold text-foreground">{counts.pending}</div>
              </div>
            </div>
          </div>
        ) : (
          <p className="rounded-md border border-dashed px-2.5 py-2 text-center italic text-muted-foreground">
            {vi ? 'Chưa có issue nào được gắn vào version này.' : 'No issues are linked to this version yet.'}
          </p>
        )}

        {r.description.trim() && (
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {vi ? 'Ghi chú release' : 'Release notes'}
            </div>
            <p className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 px-2.5 py-1.5 text-[11px] leading-relaxed text-foreground/90">
              {r.description.trim()}
            </p>
          </div>
        )}

        <div className="flex items-center gap-2 border-t pt-2.5">
          <Button size="xs" className="flex-1" asChild>
            <Link href={reportHref}>
              {vi ? 'Báo cáo release' : 'Release report'}
              <ArrowUpRight className="ml-1 h-3 w-3" />
            </Link>
          </Button>
          <Button size="xs" variant="outline" asChild>
            <Link href={projectHref}>{vi ? 'Trang dự án' : 'Project'}</Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function ReleaseCard({
  release: r,
  today,
  lang,
}: {
  release: UpcomingRelease
  today: string
  lang: Lang
}) {
  const vi = lang === 'vi'
  const daysLeft = daysBetween(today, r.releaseDate)
  const counts = breakdownOf(r)
  const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : null
  const risk = getReleaseRisk(daysLeft, counts.done, counts.total)
  const reportHref = `/report?mode=release&rel=${encodeURIComponent(`${r.project}::${r.version}`)}`
  const leadInitials = r.lead ? initialsOf(r.lead, '') : ''

  return (
    <article
      className={cn(
        'group relative flex min-h-[132px] flex-col justify-between gap-2.5 rounded-lg border border-l-[3px] bg-muted/25 p-3 text-xs transition-colors hover:border-border hover:bg-accent/55 dark:bg-muted/20 dark:hover:bg-accent/65',
        riskBorderClass(risk),
      )}
    >
      <Link
        href={reportHref}
        aria-label={`${r.project} ${r.version} — ${r.projectName}`}
        className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />

      {/* Header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 rounded border bg-background/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground/90">
            {r.project}
          </span>
          <span className="truncate font-display text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
            {r.version}
          </span>
        </div>
        <CountdownBadge daysLeft={daysLeft} risk={risk} lang={lang} />
      </div>

      {/* Project & lead */}
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="truncate font-medium text-foreground/85">{r.projectName}</span>
        {r.lead && (
          <span className="inline-flex shrink-0 items-center gap-1" title={r.lead}>
            {leadInitials && (
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary/15 text-[9px] font-bold text-primary">
                {leadInitials}
              </span>
            )}
            <span className="hidden max-w-[92px] truncate sm:inline">{r.lead.split(' ')[0]}</span>
          </span>
        )}
      </div>

      {/* Progress */}
      <div className="space-y-1.5">
        {counts.total > 0 ? (
          <>
            <StackedProgressBar
              done={counts.done}
              inProgress={counts.inProgress}
              pending={counts.pending}
              total={counts.total}
            />
            <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
              <span className="truncate">
                {risk === 'ready'
                  ? (vi ? 'Hoàn tất 100%' : 'All issues done')
                  : [
                      counts.inProgress > 0 ? (vi ? `${counts.inProgress} đang làm` : `${counts.inProgress} in prog.`) : '',
                      counts.pending > 0 ? (vi ? `${counts.pending} chờ` : `${counts.pending} to do`) : '',
                    ]
                      .filter(Boolean)
                      .join(' · ') || (vi ? 'Đang cập nhật' : 'Updating')}
              </span>
              <span className="shrink-0 font-mono font-semibold text-foreground/90">
                {pct}% · {counts.done}/{counts.total}
              </span>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-1.5 rounded border border-dashed border-border/80 bg-background/30 px-2 py-1 text-[10px] italic text-muted-foreground">
            {vi ? 'Chưa gắn issue vào version này' : 'No issues linked yet'}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
        <span className="truncate font-mono text-[10px]">{formatDateWithWeekday(r.releaseDate, lang)}</span>
        <div className="flex items-center gap-1">
          <ReleaseDetailPopover release={r} daysLeft={daysLeft} risk={risk} lang={lang} />
          <ArrowUpRight className="h-3.5 w-3.5 opacity-40 transition-all group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary group-hover:opacity-100" />
        </div>
      </div>
    </article>
  )
}

function ReleaseTimelineRow({
  release: r,
  today,
  lang,
}: {
  release: UpcomingRelease
  today: string
  lang: Lang
}) {
  const vi = lang === 'vi'
  const daysLeft = daysBetween(today, r.releaseDate)
  const counts = breakdownOf(r)
  const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : null
  const risk = getReleaseRisk(daysLeft, counts.done, counts.total)
  const reportHref = `/report?mode=release&rel=${encodeURIComponent(`${r.project}::${r.version}`)}`

  return (
    <div
      className={cn(
        'group relative flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-l-[3px] bg-muted/20 px-3 py-2 text-xs transition-colors hover:bg-accent/55 sm:flex-nowrap',
        riskBorderClass(risk),
      )}
    >
      <Link
        href={reportHref}
        aria-label={`${r.project} ${r.version} — ${r.projectName}`}
        className="absolute inset-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="w-[82px] shrink-0 font-mono text-[11px] text-muted-foreground">
        {formatDateWithWeekday(r.releaseDate, lang)}
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="shrink-0 rounded border bg-background/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold">
          {r.project}
        </span>
        <span className="truncate font-semibold text-foreground transition-colors group-hover:text-primary">
          {r.version}
        </span>
        <span className="hidden truncate text-[11px] text-muted-foreground md:inline">
          · {r.projectName}
        </span>
      </div>
      <div className="flex w-full items-center gap-2 sm:w-44 sm:shrink-0">
        {counts.total > 0 ? (
          <>
            <StackedProgressBar
              done={counts.done}
              inProgress={counts.inProgress}
              pending={counts.pending}
              total={counts.total}
              className="flex-1"
            />
            <span className="w-[62px] shrink-0 text-right font-mono text-[10px] font-semibold text-foreground/90">
              {pct}% · {counts.done}/{counts.total}
            </span>
          </>
        ) : (
          <span className="text-[10px] italic text-muted-foreground">
            {vi ? 'Chưa gắn issue' : 'No issues'}
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <CountdownBadge daysLeft={daysLeft} risk={risk} lang={lang} />
        <ReleaseDetailPopover release={r} daysLeft={daysLeft} risk={risk} lang={lang} />
      </div>
    </div>
  )
}

export function UpcomingReleases({
  lang,
  pinned = [],
}: {
  lang: Lang
  pinned?: readonly string[]
}) {
  const vi = lang === 'vi'
  const [items, setItems] = useState<UpcomingRelease[] | null>(null)
  const [teamSource, setTeamSource] = useState<'emails' | 'category' | null>(null)
  const [fromDate, setFromDate] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const [filter, setFilter] = useState<ReleaseFilter>('all')
  const [viewMode, setViewMode] = useState<ViewMode>('cards')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await fetchJson<UpcomingResponse>('/api/jira/releases/upcoming')
      setItems(r?.releases ?? [])
      setTeamSource(r?.team ?? null)
      setFromDate(r?.from ?? todayVN())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setItems(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (alive) void load()
    })
    return () => {
      alive = false
    }
  }, [load])

  const today = fromDate || todayVN()
  const pinnedSet = useMemo(() => new Set(pinned), [pinned])

  const enriched = useMemo(() => {
    return (items ?? []).map((r) => {
      const daysLeft = daysBetween(today, r.releaseDate)
      const counts = breakdownOf(r)
      const risk = getReleaseRisk(daysLeft, counts.done, counts.total)
      return { r, daysLeft, counts, risk }
    })
  }, [items, today])

  const summary = useMemo(() => {
    let todayCount = 0
    let todayIncomplete = 0
    let highRiskCount = 0
    let warnCount = 0
    let next7Count = 0
    let pinnedCount = 0
    for (const entry of enriched) {
      if (entry.daysLeft <= 0) {
        todayCount++
        if (entry.risk !== 'ready') todayIncomplete++
      }
      if (entry.daysLeft <= 7) next7Count++
      if (entry.risk === 'high') highRiskCount++
      if (entry.risk === 'warn') warnCount++
      if (pinnedSet.has(entry.r.project)) pinnedCount++
    }
    return {
      total: enriched.length,
      todayCount,
      todayIncomplete,
      highRiskCount,
      riskTotal: highRiskCount + warnCount,
      next7Count,
      pinnedCount,
    }
  }, [enriched, pinnedSet])

  const effectiveFilter: ReleaseFilter = filter === 'pinned' && pinnedSet.size === 0 ? 'all' : filter

  const filtered = useMemo(() => {
    return enriched.filter((entry) => {
      if (effectiveFilter === '7d') return entry.daysLeft <= 7
      if (effectiveFilter === 'risk') return entry.risk === 'high' || entry.risk === 'warn'
      if (effectiveFilter === 'pinned') return pinnedSet.has(entry.r.project)
      return true
    })
  }, [enriched, effectiveFilter, pinnedSet])

  const timelineGroups = useMemo(() => {
    const endOfThisWeek = addDays(weekStart(today), 6)
    const endOfNextWeek = addDays(endOfThisWeek, 7)
    const buckets: { id: string; label: string; items: typeof filtered }[] = [
      { id: 'today', label: vi ? 'Hôm nay' : 'Today', items: [] },
      { id: 'this_week', label: vi ? 'Trong tuần này' : 'This week', items: [] },
      { id: 'next_week', label: vi ? 'Tuần sau' : 'Next week', items: [] },
      { id: 'later', label: vi ? 'Xa hơn' : 'Later', items: [] },
    ]
    for (const entry of filtered) {
      if (entry.daysLeft <= 0) buckets[0].items.push(entry)
      else if (entry.r.releaseDate <= endOfThisWeek) buckets[1].items.push(entry)
      else if (entry.r.releaseDate <= endOfNextWeek) buckets[2].items.push(entry)
      else buckets[3].items.push(entry)
    }
    return buckets.filter((b) => b.items.length > 0)
  }, [filtered, today, vi])

  // Keep dashboard clean when there genuinely are no upcoming releases.
  if (!loading && !error && items && items.length === 0) return null

  const hiddenCount = viewMode === 'cards' && !expanded ? Math.max(0, filtered.length - DEFAULT_VISIBLE) : 0
  const visibleCards = viewMode === 'cards' && !expanded ? filtered.slice(0, DEFAULT_VISIBLE) : filtered

  const filterChips: { id: ReleaseFilter; label: string; count: number }[] = [
    { id: 'all', label: vi ? 'Tất cả' : 'All', count: summary.total },
    { id: '7d', label: vi ? '7 ngày tới' : 'Next 7d', count: summary.next7Count },
    { id: 'risk', label: vi ? 'Cần chú ý' : 'At risk', count: summary.riskTotal },
    ...(pinnedSet.size > 0
      ? [{ id: 'pinned' as const, label: vi ? 'Đã ghim' : 'Pinned', count: summary.pinnedCount }]
      : []),
  ]

  const scopeLabel = teamSource === 'emails'
    ? (vi ? 'Dự án team' : 'Team projects')
    : teamSource === 'category'
      ? 'Engineering'
      : ''

  return (
    <section className="rounded-lg border bg-card p-4 shadow-sm">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 font-display text-base font-semibold">
            <CalendarClock className="h-4 w-4 shrink-0 text-primary" />
            <span>{vi ? 'Release sắp tới' : 'Upcoming releases'}</span>
          </h2>
          {scopeLabel && (
            <span className="rounded-full border bg-muted/50 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
              {scopeLabel}
            </span>
          )}
          {!loading && !error && summary.total > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium">
              {summary.todayCount > 0 && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5',
                    summary.todayIncomplete > 0
                      ? 'bg-rose-500/15 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                      : 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
                  )}
                >
                  {summary.todayIncomplete > 0 && (
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-500 motion-safe:animate-pulse dark:bg-rose-400" aria-hidden="true" />
                  )}
                  {vi ? `${summary.todayCount} hôm nay` : `${summary.todayCount} today`}
                </span>
              )}
              {summary.highRiskCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                  <AlertTriangle className="h-2.5 w-2.5" />
                  {vi ? `${summary.highRiskCount} rủi ro cao` : `${summary.highRiskCount} high risk`}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right controls */}
        {!loading && !error && summary.total > 0 && (
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="group" aria-label={vi ? 'Kiểu hiển thị' : 'View mode'}>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                aria-pressed={viewMode === 'cards'}
                title={vi ? 'Dạng thẻ' : 'Cards view'}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors',
                  viewMode === 'cards'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{vi ? 'Thẻ' : 'Cards'}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('timeline')}
                aria-pressed={viewMode === 'timeline'}
                title={vi ? 'Dạng timeline theo tuần' : 'Timeline view'}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors',
                  viewMode === 'timeline'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <CalendarRange className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Timeline</span>
              </button>
            </div>

            {viewMode === 'cards' && (hiddenCount > 0 || expanded) && filtered.length > DEFAULT_VISIBLE && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setExpanded((prev) => !prev)}
                className="gap-1"
              >
                {expanded ? (
                  <>
                    <ChevronUp className="h-3 w-3" />
                    {vi ? 'Thu gọn' : 'Less'}
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3 w-3" />
                    {vi ? `Xem thêm (+${hiddenCount})` : `More (+${hiddenCount})`}
                  </>
                )}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Filter chips row */}
      {!loading && !error && summary.total > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={vi ? 'Lọc release sắp tới' : 'Filter upcoming releases'}>
            {filterChips.map((chip) => {
              const active = effectiveFilter === chip.id
              return (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(chip.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                    active
                      ? 'border-primary/50 bg-primary/15 text-primary'
                      : 'border-border bg-muted/25 text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  <span>{chip.label}</span>
                  <span
                    className={cn(
                      'rounded-full px-1.5 font-mono text-[10px]',
                      active ? 'bg-primary/15 text-primary' : 'bg-background/70 text-muted-foreground',
                    )}
                  >
                    {chip.count}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="hidden items-center gap-3 text-[10px] text-muted-foreground lg:flex">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {vi ? 'Xong' : 'Done'}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-500 dark:bg-sky-400" />
              {vi ? 'Đang làm' : 'In Prog.'}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-400/70 dark:bg-slate-500/70" />
              {vi ? 'Chờ làm' : 'To Do'}
            </span>
          </div>
        </div>
      )}

      {/* Body */}
      <div className="mt-3">
        {loading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-[132px] w-full rounded-lg" />
            ))}
          </div>
        ) : error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                {vi ? 'Không tải được danh sách release sắp tới: ' : 'Could not load upcoming releases: '}
                {error}
              </span>
            </div>
            <Button type="button" variant="outline" size="xs" onClick={() => void load()} className="gap-1">
              <RefreshCw className="h-3 w-3" />
              {vi ? 'Thử lại' : 'Retry'}
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed px-3.5 py-4 text-xs text-muted-foreground">
            <span>
              {vi
                ? 'Không có release nào khớp với bộ lọc hiện tại.'
                : 'No upcoming releases match the current filter.'}
            </span>
            <Button type="button" variant="outline" size="xs" onClick={() => setFilter('all')}>
              {vi ? 'Xem tất cả' : 'Reset filter'}
            </Button>
          </div>
        ) : viewMode === 'cards' ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visibleCards.map(({ r }) => (
              <ReleaseCard key={`${r.project}::${r.version}`} release={r} today={today} lang={lang} />
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {timelineGroups.map((group) => (
              <div key={group.id} className="space-y-1.5">
                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <span>{group.label}</span>
                  <span className="font-mono text-[10px] font-normal">({group.items.length})</span>
                  <span className="h-px flex-1 bg-border/60" />
                </div>
                <div className="space-y-1.5">
                  {group.items.map(({ r }) => (
                    <ReleaseTimelineRow
                      key={`${r.project}::${r.version}`}
                      release={r}
                      today={today}
                      lang={lang}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
