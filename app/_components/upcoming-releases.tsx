'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Bell, CalendarClock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { releasePct, releaseRisk, RISK_ORDER, type RiskLevel } from '@/lib/release-risk'
import { cn } from '@/lib/utils'
import { fmtVN, todayVN } from '@/lib/week'
import { ReleaseDrawer, type DrawerRelease } from './release-drawer'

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

const RISK_STYLE: Record<RiskLevel, { card: string; dot: string; label: { vi: string; en: string } }> = {
  off: { card: 'border-red-500/70 bg-red-500/5', dot: 'bg-red-500', label: { vi: 'Trễ tiến độ', en: 'Off track' } },
  risk: { card: 'border-orange-400/80 bg-orange-500/5', dot: 'bg-orange-500', label: { vi: 'Có rủi ro', en: 'At risk' } },
  ok: { card: 'bg-muted/30', dot: 'bg-green-600', label: { vi: 'Ổn', en: 'On track' } },
}

const CARD_H = 52

function daysUntil(d: string): number {
  return Math.round((new Date(`${d}T00:00:00Z`).getTime() - new Date(`${todayVN()}T00:00:00Z`).getTime()) / 86400000)
}

// Compact display name: given name (last word) for Vietnamese-style names, full text when single word.
function shortName(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean)
  return parts.length <= 1 ? full.trim() : parts[parts.length - 1]
}

export function UpcomingReleases({ lang, onOpenIssue }: { lang: Lang; onOpenIssue?: (key: string) => void }) {
  const vi = lang === 'vi'
  const [items, setItems] = useState<UpcomingRelease[] | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [hidden, setHidden] = useState(0)
  const [drawer, setDrawer] = useState<DrawerRelease | null>(null)
  const rowRef = useRef<HTMLDivElement>(null)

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
      .sort((a, b) => a.releaseDate.localeCompare(b.releaseDate) || RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || a.project.localeCompare(b.project))
  }, [items])

  useEffect(() => {
    const el = rowRef.current
    if (!el || !items) return
    const measure = () => {
      const kids = Array.from(el.children) as HTMLElement[]
      const top = kids[0]?.offsetTop ?? 0
      setHidden(kids.filter((k) => k.offsetTop > top + 4).length)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [items, expanded])

  const openDrawer = useCallback((r: (typeof rows)[number]) => {
    setDrawer({ project: r.project, version: r.version, releaseDate: r.releaseDate, done: r.done, total: r.total, daysLeft: r.daysLeft })
  }, [])

  if (items && items.length === 0) return null
  const riskCount = rows.filter((r) => r.risk !== 'ok').length

  return (
    <section className="rounded-lg border bg-card p-3 shadow-sm sm:px-4">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="flex items-center gap-2 font-display text-sm font-semibold">
          <CalendarClock className="h-4 w-4 text-primary" />
          <span>{vi ? 'Release sắp tới' : 'Upcoming releases'}</span>
          {items && (
            <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">{items.length}</span>
          )}
          {riskCount > 0 && (
            <span className="rounded-full bg-orange-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-orange-600 dark:text-orange-400">⚠ {riskCount}</span>
          )}
        </h2>
      </div>

      {!items ? (
        <div className="flex gap-2 overflow-hidden">
          <Skeleton className="h-[52px] w-[210px] shrink-0" />
          <Skeleton className="h-[52px] w-[210px] shrink-0" />
          <Skeleton className="hidden h-[52px] w-[210px] shrink-0 sm:block" />
        </div>
      ) : (
        <div className="flex items-start gap-2">
          <div
            ref={rowRef}
            className={cn('flex min-w-0 flex-1 flex-wrap gap-2', !expanded && 'overflow-hidden')}
            style={!expanded ? { height: CARD_H } : undefined}
          >
            {rows.map((r) => {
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
                  style={{ height: CARD_H }}
                  className={cn(
                    'flex w-[210px] shrink-0 flex-col justify-center gap-0.5 rounded-lg border px-2.5 text-left transition-colors hover:bg-accent',
                    style.card,
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className={cn('h-2 w-2 shrink-0 rounded-full', style.dot)} />
                      <span className="truncate font-bold text-primary">{r.project} {r.version}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 font-mono text-[11px] text-muted-foreground">
                      {flagged > 0 && <span className="font-semibold text-red-600 dark:text-red-400">⚠{flagged}</span>}
                      {pct === null ? '—' : `${pct}%`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span className="truncate">{r.lead ? `${shortName(r.lead)} · ` : ''}{fmtVN(r.releaseDate).slice(0, 5)}</span>
                    {r.daysLeft === 0 ? (
                      <span className="flex shrink-0 items-center gap-1 font-bold text-destructive">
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
                      <span className={cn('shrink-0 font-mono', r.daysLeft < 0 || r.daysLeft <= 7 ? 'font-semibold text-destructive' : '')}>{when}</span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
          {(hidden > 0 || expanded) && (
            <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => setExpanded((e) => !e)}>
              {expanded ? (vi ? 'Thu gọn' : 'Less') : vi ? `Xem thêm (+${hidden})` : `More (+${hidden})`}
            </Button>
          )}
        </div>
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
