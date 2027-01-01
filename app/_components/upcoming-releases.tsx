'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { ArrowRight, Bell, CalendarClock, ClipboardCopy } from 'lucide-react'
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

const RISK_STYLE: Record<RiskLevel, { pill: string; dot: string; label: { vi: string; en: string } }> = {
  off: { pill: 'border-red-500/70 bg-red-500/5', dot: 'bg-red-500', label: { vi: 'Trễ tiến độ', en: 'Off track' } },
  risk: { pill: 'border-orange-400/80 bg-orange-500/5', dot: 'bg-orange-500', label: { vi: 'Có rủi ro', en: 'At risk' } },
  ok: { pill: 'bg-muted/30', dot: 'bg-green-600', label: { vi: 'Ổn', en: 'On track' } },
}

function daysUntil(d: string): number {
  return Math.round((new Date(`${d}T00:00:00Z`).getTime() - new Date(`${todayVN()}T00:00:00Z`).getTime()) / 86400000)
}

export function UpcomingReleases({ lang, onOpenIssue }: { lang: Lang; onOpenIssue?: (key: string) => void }) {
  const vi = lang === 'vi'
  const [items, setItems] = useState<UpcomingRelease[] | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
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
    { id: 'week', label: vi ? '7 ngày' : '7d' },
    { id: 'risk', label: vi ? `Rủi ro${riskCount ? ` ${riskCount}` : ''}` : `Risk${riskCount ? ` ${riskCount}` : ''}` },
  ]

  return (
    <section className="rounded-lg border bg-card px-3 py-2.5 shadow-sm sm:px-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-3">
        <div className="flex shrink-0 items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold">
            <CalendarClock className="h-4 w-4 text-primary" />
            <span className="whitespace-nowrap">{vi ? 'Release sắp tới' : 'Upcoming releases'}</span>
            {items && (
              <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">{items.length}</span>
            )}
          </h2>
          <div className="flex items-center gap-1.5 lg:hidden">
            <Controls filters={FILTERS} filter={filter} setFilter={setFilter} onCopy={() => copyAll(filtered, vi)} disabled={filtered.length === 0} vi={vi} />
          </div>
        </div>

        <div className="relative min-w-0 flex-1">
          {!items ? (
            <div className="flex gap-2 overflow-hidden">
              <Skeleton className="h-8 w-40 shrink-0" />
              <Skeleton className="h-8 w-40 shrink-0" />
              <Skeleton className="hidden h-8 w-40 shrink-0 sm:block" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {filter === 'risk' ? (vi ? 'Không có release nào đang rủi ro 🎉' : 'No releases at risk 🎉') : vi ? 'Không có release phù hợp.' : 'No matching releases.'}
            </p>
          ) : (
            <div className="scrollbar-none flex snap-x gap-2 overflow-x-auto pr-6">
              {filtered.map((r) => {
                const pct = releasePct(r.done, r.total)
                const style = RISK_STYLE[r.risk]
                const flagged = r.blocked + r.overdueIssues
                const when = r.daysLeft === 0 ? (vi ? 'Hôm nay' : 'Today') : r.daysLeft < 0 ? (vi ? `quá ${-r.daysLeft} ngày` : `${-r.daysLeft}d over`) : vi ? `còn ${r.daysLeft} ngày` : `${r.daysLeft}d left`
                const tip = [
                  `${r.project} ${r.version} · ${r.projectName}${r.lead ? ` · ${r.lead}` : ''}`,
                  `${fmtVN(r.releaseDate)} · ${style.label[lang]}`,
                  `${r.done} done · ${r.inProgress} in progress · ${r.toDo} to do`,
                  r.blocked ? `${r.blocked} ${vi ? 'bị chặn' : 'blocked'}` : '',
                  r.overdueIssues ? `${r.overdueIssues} ${vi ? 'quá hạn' : 'overdue'}` : '',
                  r.unassigned ? `${r.unassigned} ${vi ? 'chưa giao' : 'unassigned'}` : '',
                ].filter(Boolean).join('\n')
                return (
                  <button
                    key={`${r.project}::${r.version}`}
                    type="button"
                    onClick={() => openDrawer(r)}
                    title={tip}
                    className={cn(
                      'flex h-8 shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs transition-colors hover:bg-accent',
                      style.pill,
                    )}
                  >
                    <span className={cn('h-2 w-2 shrink-0 rounded-full', style.dot)} />
                    <span className="font-bold text-primary">{r.project} {r.version}</span>
                    {r.lead && <span className="max-w-[9rem] truncate text-muted-foreground">· {shortName(r.lead)}</span>}
                    <span className="font-mono text-[11px] text-muted-foreground">{pct === null ? '—' : `${pct}%`}</span>
                    {flagged > 0 && (
                      <span className="rounded bg-red-500/15 px-1 font-mono text-[11px] font-semibold text-red-600 dark:text-red-400">⚠{flagged}</span>
                    )}
                    {r.daysLeft === 0 ? (
                      <span className="flex items-center gap-1 text-[11px] font-bold text-destructive">
                        <motion.span
                          className="inline-flex origin-top"
                          animate={{ rotate: [0, 22, -22, 18, -18, 10, -10, 0] }}
                          transition={{ duration: 1.1, repeat: Infinity, repeatDelay: 1.2 }}
                        >
                          <Bell className="h-3 w-3 fill-current" />
                        </motion.span>
                        {when}
                      </span>
                    ) : (
                      <span className={cn('font-mono text-[11px]', r.daysLeft <= 7 ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{when}</span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
          <div className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-card to-transparent" />
        </div>

        <div className="hidden shrink-0 items-center gap-1.5 lg:flex">
          <Controls filters={FILTERS} filter={filter} setFilter={setFilter} onCopy={() => copyAll(filtered, vi)} disabled={filtered.length === 0} vi={vi} />
          <Link href="/report?mode=release" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            {vi ? 'Báo cáo' : 'Report'}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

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

type Row = { project: string; version: string; releaseDate: string; done: number; total: number; daysLeft: number }

function copyAll(rows: Row[], vi: boolean) {
  void copyText(
    rows.map((r) => `• ${buildReleaseSummary({ project: r.project, version: r.version, releaseDate: r.releaseDate, done: r.done, total: r.total, daysLeft: r.daysLeft }, vi)}`).join('\n'),
    vi ? 'Đã copy tóm tắt' : 'Summary copied',
  )
}

function Controls({
  filters,
  filter,
  setFilter,
  onCopy,
  disabled,
  vi,
}: {
  filters: { id: Filter; label: string }[]
  filter: Filter
  setFilter: (f: Filter) => void
  onCopy: () => void
  disabled: boolean
  vi: boolean
}) {
  return (
    <>
      <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="tablist">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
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
        disabled={disabled}
        onClick={onCopy}
        className="inline-flex h-6 w-6 items-center justify-center rounded-md border text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
      >
        <ClipboardCopy className="h-3.5 w-3.5" />
      </button>
    </>
  )
}

// Compact display name: given name (last word) for Vietnamese-style names, full text when single word.
function shortName(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean)
  return parts.length <= 1 ? full.trim() : parts[parts.length - 1]
}
