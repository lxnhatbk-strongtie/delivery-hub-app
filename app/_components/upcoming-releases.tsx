'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { ArrowRight, Bell, CalendarClock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { cn } from '@/lib/utils'
import { fmtVN, todayVN } from '@/lib/week'

type UpcomingRelease = {
  project: string
  projectName: string
  version: string
  releaseDate: string
  description: string
  lead: string
  done: number
  total: number
}

export function UpcomingReleases({ lang }: { lang: Lang }) {
  const vi = lang === 'vi'
  const [items, setItems] = useState<UpcomingRelease[] | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [hidden, setHidden] = useState(0)
  const rowRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    fetchJson<{ releases: UpcomingRelease[] }>('/api/jira/releases/upcoming')
      .then((r) => alive && setItems(r?.releases ?? []))
      .catch(() => alive && setItems([]))
    return () => { alive = false }
  }, [])

  useGlobalRefresh(() => {
    fetchJson<{ releases: UpcomingRelease[] }>('/api/jira/releases/upcoming')
      .then((r) => setItems(r?.releases ?? []))
      .catch(() => {})
  })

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

  if (items && items.length === 0) return null
  const days = (d: string) =>
    Math.round((new Date(`${d}T00:00:00Z`).getTime() - new Date(`${todayVN()}T00:00:00Z`).getTime()) / 86400000)

  return (
    <section className="rounded-lg border bg-card p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-sm font-semibold">
          <CalendarClock className="h-4 w-4 text-primary" />
          {vi ? 'Release sắp tới · Engineering Technology' : 'Upcoming releases · Engineering Technology'}
          {items && (
            <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
              {items.length}
            </span>
          )}
        </h2>
        <Link
          href="/report?mode=release"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          {vi ? 'Báo cáo release' : 'Release Report'}
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      {!items ? (
        <div className="flex gap-2 overflow-hidden">
          <Skeleton className="h-[116px] w-[200px] shrink-0" />
          <Skeleton className="h-[116px] w-[200px] shrink-0" />
          <Skeleton className="h-[116px] w-[200px] shrink-0" />
        </div>
      ) : (
        <div className="flex items-start gap-2">
          <div ref={rowRef} className={cn('flex min-w-0 flex-1 flex-wrap gap-2', !expanded && 'h-[116px] overflow-hidden')}>
            {items.map((r) => {
              const n = days(r.releaseDate)
              const pct = r.total > 0 ? Math.round((r.done / r.total) * 100) : null
              const risk = pct === null || pct >= 100 ? 'none' : n <= 3 && pct < 50 ? 'high' : n <= 7 ? 'warn' : 'none'
              return (
                <Link
                  key={`${r.project}::${r.version}`}
                  href={`/report?mode=release&rel=${encodeURIComponent(`${r.project}::${r.version}`)}`}
                  title={`${r.description || (vi ? 'Không có mô tả' : 'No description')}${pct !== null ? `\n${r.done}/${r.total} ${vi ? 'issue hoàn thành' : 'issues Done'} (${pct}%)` : ''}${risk !== 'none' ? `\n${vi ? 'Cảnh báo: sắp release nhưng chưa xong' : 'Warning: release is near but work is not done'}` : ''}`}
                  className={cn(
                    'flex h-[116px] w-[200px] shrink-0 flex-col justify-between rounded-lg border bg-muted/40 px-3 py-2 text-xs transition-colors hover:bg-accent',
                    risk === 'warn' && 'border-orange-400 bg-orange-500/5',
                    risk === 'high' && 'border-red-500 bg-red-500/5',
                  )}
                >
                  <div className="truncate text-sm font-bold text-primary">{r.project} - {r.version}</div>
                  <div className="truncate font-medium">{r.projectName}</div>
                  <div className="truncate text-muted-foreground">{r.lead || '—'}</div>
                  <div className="flex items-center gap-1.5">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn('h-full rounded-full', risk === 'high' ? 'bg-red-500' : risk === 'warn' ? 'bg-orange-500' : 'bg-green-600')}
                        style={{ width: `${pct ?? 0}%` }}
                      />
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground">{pct === null ? '—' : `${r.done}/${r.total}`}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span className="truncate">{fmtVN(r.releaseDate)}</span>
                    {n <= 0 ? (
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
                    ) : (
                      <span className={cn('shrink-0 font-mono font-semibold', n <= 7 && 'text-destructive')}>
                        {vi ? `còn ${n} ngày` : `${n}d left`}
                      </span>
                    )}
                  </div>
                </Link>
              )
            })}
          </div>
          {(hidden > 0 || expanded) && (
            <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => setExpanded((e) => !e)}>
              {expanded ? (vi ? 'Thu gọn' : 'Less') : (vi ? `Xem thêm (+${hidden})` : `More (+${hidden})`)}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
