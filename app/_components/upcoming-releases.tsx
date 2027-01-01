'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { ArrowRight, Bell, CalendarClock, ClipboardCopy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { releasePct, releaseRisk, RISK_ORDER, type RiskLevel } from '@/lib/release-risk'
import { cn } from '@/lib/utils'
import { fmtVN, todayVN } from '@/lib/week'
import { buildReleaseSummary, copyText, ReleaseDrawer, type DrawerRelease } from './release-drawer'

type UpcomingRelease = {
  project: string
  projectName: string
  version: string
  releaseDate: string
  description: string
  lead: string
  done: number
  inProgress: number
  toDo: number
  total: number
  overdueIssues: number
  blocked: number
  unassigned: number
}

type Filter = 'all' | 'week' | 'risk'

const RISK_STYLE: Record<RiskLevel, { card: string; dot: string; label: { vi: string; en: string } }> = {
  off: { card: 'border-red-500 bg-red-500/5', dot: 'bg-red-500', label: { vi: 'Trễ tiến độ', en: 'Off track' } },
  risk: { card: 'border-orange-400 bg-orange-500/5', dot: 'bg-orange-500', label: { vi: 'Có rủi ro', en: 'At risk' } },
  ok: { card: '', dot: 'bg-green-600', label: { vi: 'Ổn', en: 'On track' } },
}

const DESKTOP_LIMIT = 6
const MOBILE_LIMIT = 2

function daysUntil(d: string): number {
  return Math.round((new Date(`${d}T00:00:00Z`).getTime() - new Date(`${todayVN()}T00:00:00Z`).getTime()) / 86400000)
}

export function UpcomingReleases({ lang, onOpenIssue }: { lang: Lang; onOpenIssue?: (key: string) => void }) {
  const vi = lang === 'vi'
  const [items, setItems] = useState<UpcomingRelease[] | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [showAll, setShowAll] = useState(false)
  const [drawer, setDrawer] = useState<DrawerRelease | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetchJson<{ releases: UpcomingRelease[] }>('/api/jira/releases/upcoming')
      setItems(r?.releases ?? [])
    } catch {
      setItems((cur) => cur ?? [])
    }
  }, [])

  useEffect(() => {
    queueMicrotask(() => void load())
  }, [load])

  useGlobalRefresh(() => void load())

  const rows = useMemo(() => {
    return (items ?? [])
      .map((r) => {
        const daysLeft = daysUntil(r.releaseDate)
        const risk = releaseRisk({ daysLeft, done: r.done, total: r.total, blocked: r.blocked })
        return { ...r, daysLeft, risk }
      })
      .sort((a, b) => RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || a.releaseDate.localeCompare(b.releaseDate) || a.project.localeCompare(b.project))
  }, [items])

  const riskCount = rows.filter((r) => r.risk !== 'ok').length
  const filtered = rows.filter((r) => (filter === 'week' ? r.daysLeft <= 7 : filter === 'risk' ? r.risk !== 'ok' : true))

  const openDrawer = useCallback((r: (typeof rows)[number]) => {
    setDrawer({ project: r.project, version: r.version, releaseDate: r.releaseDate, done: r.done, total: r.total, daysLeft: r.daysLeft })
  }, [])

  if (items && items.length === 0) return null

  const FILTERS: { id: Filter; label: string }[] = [
    { id: 'all', label: vi ? 'Tất cả' : 'All' },
    { id: 'week', label: vi ? '7 ngày tới' : 'Next 7d' },
    { id: 'risk', label: vi ? `Rủi ro${riskCount ? ` (${riskCount})` : ''}` : `At risk${riskCount ? ` (${riskCount})` : ''}` },
  ]
  const hiddenDesktop = Math.max(0, filtered.length - DESKTOP_LIMIT)
  const hiddenMobile = Math.max(0, filtered.length - MOBILE_LIMIT)

  return (
    <section className="rounded-lg border bg-card p-3 shadow-sm sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-sm font-semibold">
          <CalendarClock className="h-4 w-4 text-primary" />
          <span className="truncate">{vi ? 'Release sắp tới' : 'Upcoming releases'}</span>
          {items && (
            <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">{items.length}</span>
          )}
          {riskCount > 0 && (
            <span className="rounded-full bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-orange-600 dark:text-orange-400">
              ⚠ {riskCount}
            </span>
          )}
        </h2>
        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="tablist">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => { setFilter(f.id); setShowAll(false) }}
                className={cn(
                  'rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                  filter === f.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            title={vi ? 'Copy tóm tắt các release đang hiển thị' : 'Copy summary of listed releases'}
            aria-label={vi ? 'Copy tóm tắt' : 'Copy summary'}
            disabled={filtered.length === 0}
            onClick={() =>
              copyText(
                filtered.map((r) => `• ${buildReleaseSummary({ project: r.project, version: r.version, releaseDate: r.releaseDate, done: r.done, total: r.total, daysLeft: r.daysLeft }, vi)}`).join('\n'),
                vi ? 'Đã copy tóm tắt' : 'Summary copied',
              )
            }
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
          >
            <ClipboardCopy className="h-3.5 w-3.5" />
          </button>
          <Link href="/report?mode=release" className="hidden items-center gap-1 text-xs font-medium text-primary hover:underline sm:inline-flex">
            {vi ? 'Báo cáo' : 'Report'}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {!items ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-[104px] w-full" />
          <Skeleton className="hidden h-[104px] w-full sm:block" />
          <Skeleton className="hidden h-[104px] w-full lg:block" />
        </div>
      ) : filtered.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-muted/20 px-3 py-4 text-center text-xs text-muted-foreground">
          {filter === 'risk' ? (vi ? 'Không có release nào đang rủi ro 🎉' : 'No releases at risk 🎉') : vi ? 'Không có release phù hợp.' : 'No matching releases.'}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((r, idx) => {
              const pct = releasePct(r.done, r.total)
              const style = RISK_STYLE[r.risk]
              const chips = [
                r.blocked > 0 && { t: vi ? `${r.blocked} bị chặn` : `${r.blocked} blocked`, c: 'bg-red-500/15 text-red-600 dark:text-red-400' },
                r.overdueIssues > 0 && { t: vi ? `${r.overdueIssues} quá hạn` : `${r.overdueIssues} overdue`, c: 'bg-orange-500/15 text-orange-600 dark:text-orange-400' },
                r.unassigned > 0 && { t: vi ? `${r.unassigned} chưa giao` : `${r.unassigned} unassigned`, c: 'bg-muted text-muted-foreground' },
              ].filter(Boolean) as { t: string; c: string }[]
              const seg = (n: number) => (r.total > 0 ? `${(n / r.total) * 100}%` : '0%')
              return (
                <button
                  key={`${r.project}::${r.version}`}
                  type="button"
                  onClick={() => openDrawer(r)}
                  title={r.description || undefined}
                  className={cn(
                    'flex min-w-0 flex-col gap-1.5 rounded-lg border bg-muted/30 px-3 py-2 text-left text-xs transition-colors hover:bg-accent',
                    style.card,
                    !showAll && idx >= MOBILE_LIMIT && 'hidden sm:flex',
                    !showAll && idx >= DESKTOP_LIMIT && 'sm:hidden',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold text-primary">{r.project} - {r.version}</span>
                    <span className="flex shrink-0 items-center gap-1 text-[10px] font-medium text-muted-foreground">
                      <span className={cn('h-2 w-2 rounded-full', style.dot)} />
                      {style.label[lang]}
                    </span>
                  </div>
                  <div className="truncate text-muted-foreground">{r.projectName}{r.lead ? ` · ${r.lead}` : ''}</div>
                  <div className="flex items-center gap-1.5">
                    <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-muted" title={`${r.done} done · ${r.inProgress} in progress · ${r.toDo} to do`}>
                      <div className="h-full bg-green-600" style={{ width: seg(r.done) }} />
                      <div className="h-full bg-blue-500" style={{ width: seg(r.inProgress) }} />
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground">{pct === null ? '—' : `${pct}% · ${r.done}/${r.total}`}</span>
                  </div>
                  {chips.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {chips.slice(0, 3).map((c) => (
                        <span key={c.t} className={cn('rounded px-1.5 py-px text-[10px] font-medium', c.c)}>{c.t}</span>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span className="truncate">{fmtVN(r.releaseDate)}</span>
                    {r.daysLeft === 0 ? (
                      <span className="flex shrink-0 items-center gap-1 font-bold text-destructive">
                        <motion.span
                          className="inline-flex origin-top"
                          animate={{ rotate: [0, 22, -22, 18, -18, 10, -10, 0] }}
                          transition={{ duration: 1.1, repeat: Infinity, repeatDelay: 1.2 }}
                        >
                          <Bell className="h-3.5 w-3.5 fill-current" />
                        </motion.span>
                        {vi ? 'Hôm nay' : 'Today'}
                      </span>
                    ) : r.daysLeft < 0 ? (
                      <span className="shrink-0 font-mono font-semibold text-destructive">{vi ? `quá hạn ${-r.daysLeft} ngày` : `${-r.daysLeft}d overdue`}</span>
                    ) : (
                      <span className={cn('shrink-0 font-mono font-semibold', r.daysLeft <= 7 && 'text-destructive')}>
                        {vi ? `còn ${r.daysLeft} ngày` : `${r.daysLeft}d left`}
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
          {(hiddenMobile > 0 || showAll) && (
            <div className="mt-2 flex justify-center">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowAll((s) => !s)} className={cn(hiddenDesktop === 0 && !showAll && 'sm:hidden')}>
                {showAll
                  ? vi ? 'Thu gọn' : 'Less'
                  : vi
                    ? <>Xem thêm <span className="ml-1 sm:hidden">(+{hiddenMobile})</span><span className="ml-1 hidden sm:inline">(+{hiddenDesktop})</span></>
                    : <>More <span className="ml-1 sm:hidden">(+{hiddenMobile})</span><span className="ml-1 hidden sm:inline">(+{hiddenDesktop})</span></>}
              </Button>
            </div>
          )}
        </>
      )}

      <ReleaseDrawer
        release={drawer}
        lang={lang}
        onClose={() => setDrawer(null)}
        onOpenIssue={(key) => {
          setDrawer(null)
          onOpenIssue?.(key)
        }}
      />
    </section>
  )
}
