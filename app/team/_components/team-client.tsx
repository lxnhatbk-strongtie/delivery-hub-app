'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, BarChart2, ChevronDown, Clock, Crown, LayoutGrid, MessageSquare, PanelRightOpen, Search, Users } from 'lucide-react'
import { PageHeader } from '@/components/layouts/page-header'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { useLanguage } from '@/components/language-provider'
import { IssueKeyLink } from '@/components/issue-key-link'
import { IssueDetailDrawer } from '@/components/issue-detail-drawer'
import { fetchJson } from '@/lib/api-client'
import { formatTimeShort, formatTimestamp, initialsOf } from '@/lib/format'
import { cn } from '@/lib/utils'
import { fmtVN, todayVN } from '@/lib/week'

type Member = {
  email: string; title: string; location: string; accountId: string; name: string; avatar: string | null; active: boolean
  open: number; inProgress: number; overdue: number; doneMonth: number
  projects: { key: string; name: string; isLead: boolean; version: { name: string; releaseDate: string | null; overdue: boolean } | null }[]
  current: { key: string; summary: string; status: string; project: string }[]
  lastActive: string | null
}
type Data = { configured: boolean; baseUrl?: string; members: Member[] }
type ViewMode = 'cards' | 'workload'

function tzOf(location: string): string | null {
  const l = location.toLowerCase()
  if (/hcm|saigon|vietnam|\bvn\b/.test(l)) return 'Asia/Ho_Chi_Minh'
  if (/\b(cst|texas|tx|chicago|dallas)\b/.test(l)) return 'America/Chicago'
  if (/\b(est|new york|ny|atlanta)\b/.test(l)) return 'America/New_York'
  if (/\b(usa|us|pst|pleasanton|california|ca|san francisco)\b/.test(l)) return 'America/Los_Angeles'
  return null
}

function localTime(tz: string, now: Date, vi: boolean): string {
  return new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' }).format(now)
}

function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(date) - Date.parse(today)) / 86400000)
}

function activeDays(iso: string | null, now: Date | null): number | null {
  if (!iso || !now) return null
  return Math.floor((now.getTime() - Date.parse(iso)) / 86400000)
}

function activeTone(d: number | null): { pill: string; dot: string } {
  if (d === null) return { pill: 'border-border bg-muted text-muted-foreground', dot: 'bg-muted-foreground/60' }
  if (d <= 1) return { pill: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', dot: 'bg-emerald-500' }
  if (d <= 7) return { pill: 'border-sky-500/30 bg-sky-500/15 text-sky-700 dark:text-sky-300', dot: 'bg-sky-500' }
  return { pill: 'border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300', dot: 'bg-amber-500' }
}

function ago(d: number | null, vi: boolean): string {
  if (d === null) return vi ? 'chưa có' : 'none'
  if (d <= 0) return vi ? 'hôm nay' : 'today'
  if (d === 1) return vi ? 'hôm qua' : 'yesterday'
  return vi ? `${d} ngày trước` : `${d}d ago`
}

function Avatar({ m, size = 'md' }: { m: Member; size?: 'sm' | 'md' }) {
  const [bad, setBad] = useState(false)
  const cls = size === 'sm' ? 'h-8 w-8 text-xs' : 'h-11 w-11 text-sm'
  if (m.avatar && !bad) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={m.avatar} alt={m.name} className={cn('shrink-0 rounded-full object-cover', cls)} onError={() => setBad(true)} />
  }
  return <div className={cn('flex shrink-0 items-center justify-center rounded-full bg-primary/15 font-semibold text-primary', cls)}>{initialsOf(m.name)}</div>
}

function WorkloadBar({ m, vi }: { m: Member; vi: boolean }) {
  const total = m.open + m.doneMonth
  const inProgPct = total > 0 ? Math.min(100, Math.round((m.inProgress / total) * 100)) : 0
  const otherOpen = Math.max(0, m.open - m.inProgress)
  const otherOpenPct = total > 0 ? Math.min(100 - inProgPct, Math.round((otherOpen / total) * 100)) : 0
  const donePct = total > 0 ? Math.max(0, 100 - inProgPct - otherOpenPct) : 0
  const overloaded = m.inProgress >= 5 || m.overdue >= 3

  return (
    <div className="space-y-1.5 rounded-md bg-muted/40 p-2.5">
      <div className="grid grid-cols-4 gap-1 text-center">
        <div className="rounded bg-background/80 px-1 py-1">
          <div className="font-mono text-sm font-bold text-foreground">{m.open}</div>
          <div className="text-[10px] text-muted-foreground">{vi ? 'Đang mở' : 'Open'}</div>
        </div>
        <div className={cn('rounded px-1 py-1', m.inProgress >= 5 ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-blue-500/10 text-blue-700 dark:text-blue-300')}>
          <div className="font-mono text-sm font-bold">{m.inProgress}</div>
          <div className="text-[10px] opacity-80">{vi ? 'Đang làm' : 'In Prog'}</div>
        </div>
        <div className={cn('rounded px-1 py-1', m.overdue > 0 ? 'bg-destructive/15 text-destructive' : 'bg-background/80 text-muted-foreground')}>
          <div className="font-mono text-sm font-bold">{m.overdue}</div>
          <div className="text-[10px] opacity-80">{vi ? 'Quá hạn' : 'Overdue'}</div>
        </div>
        <div className="rounded bg-emerald-500/10 px-1 py-1 text-emerald-700 dark:text-emerald-300">
          <div className="font-mono text-sm font-bold">{m.doneMonth}</div>
          <div className="text-[10px] opacity-80">{vi ? 'Xong 30 ngày' : 'Done 30d'}</div>
        </div>
      </div>
      {total > 0 && (
        <div
          className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted"
          title={vi ? `Đang làm: ${m.inProgress} · Đang mở khác: ${otherOpen} · Xong 30 ngày: ${m.doneMonth}` : `In Progress: ${m.inProgress} · Other Open: ${otherOpen} · Done 30d: ${m.doneMonth}`}
        >
          {inProgPct > 0 && <div className="bg-blue-500" style={{ width: `${inProgPct}%` }} />}
          {otherOpenPct > 0 && <div className="bg-slate-400" style={{ width: `${otherOpenPct}%` }} />}
          {donePct > 0 && <div className="bg-emerald-500" style={{ width: `${donePct}%` }} />}
        </div>
      )}
      {overloaded && (
        <div className="flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          {vi ? 'Tải cao / có nhiều việc quá hạn' : 'High WIP / multiple overdue issues'}
        </div>
      )}
    </div>
  )
}

function Card({ m, vi, now, today, baseUrl, onOpenDetail }: { m: Member; vi: boolean; now: Date | null; today: string; baseUrl: string; onOpenDetail: (key: string) => void }) {
  const notFound = !m.accountId
  const tz = tzOf(m.location)
  const actDays = activeDays(m.lastActive, now)
  const actTone = activeTone(actDays)
  return (
    <div className={cn('flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm', notFound && 'opacity-70')}>
      <div className="flex items-start gap-3">
        <Avatar m={m} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-semibold">{m.name}</span>
            {!notFound && (
              <span
                title={vi ? 'Hoạt động gần nhất trên JIRA' : 'Last active on JIRA'}
                className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none', actTone.pill)}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', actTone.dot)} />
                {ago(actDays, vi)}
              </span>
            )}
          </div>
          {m.title && <div className="mt-0.5 truncate text-xs font-medium text-foreground/80" title={m.title}>{m.title}</div>}
          <div className="mt-0.5 truncate text-xs text-muted-foreground" title={m.email}>{m.email}</div>
          {(m.location || tz) && (
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              {m.location && <span>{m.location}</span>}
              {tz && now && <span className="inline-flex items-center gap-0.5" title={tz}><Clock className="h-3 w-3" />{localTime(tz, now, vi)}</span>}
            </div>
          )}
        </div>
        <div className="ml-auto flex shrink-0 gap-1">
          <a href={`https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(m.email)}`} target="_blank" rel="noreferrer" title="Teams" className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-primary"><MessageSquare className="h-4 w-4" /></a>
        </div>
      </div>
      {notFound ? (
        <p className="text-xs text-muted-foreground">{vi ? 'Không tìm thấy tài khoản JIRA khớp email này.' : 'No JIRA account matches this email.'}</p>
      ) : (
        <>
          <WorkloadBar m={m} vi={vi} />

          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{vi ? `Dự án (${m.projects.length})` : `Projects (${m.projects.length})`}</div>
            {m.projects.length === 0 ? (
              <span className="text-xs text-muted-foreground">{vi ? 'Không có dự án nào có version đang hoạt động' : 'No projects with an active version'}</span>
            ) : (
              <ul className="space-y-1.5">
                {m.projects.map((p) => {
                  const href = p.version
                    ? `/report?mode=release&rel=${encodeURIComponent(`${p.key}::${p.version.name}`)}`
                    : `/project/${encodeURIComponent(p.key)}`
                  return (
                    <li key={p.key} className="text-xs">
                      <Link
                        href={href}
                        className="group flex flex-wrap items-center gap-x-2 gap-y-1 rounded px-1.5 py-1 transition-colors hover:bg-accent"
                        title={vi ? `Mở báo cáo ${p.key}${p.version ? ` · ${p.version.name}` : ''}` : `Open report ${p.key}${p.version ? ` · ${p.version.name}` : ''}`}
                      >
                        <span className="shrink-0 rounded border bg-background px-1.5 py-0.5 font-mono font-semibold group-hover:border-primary group-hover:text-primary">{p.key}</span>
                        {p.isLead && <span title={vi ? 'Trưởng dự án' : 'Project lead'} className="shrink-0 text-amber-500"><Crown className="h-3.5 w-3.5" /></span>}
                        <span className="min-w-0 flex-1 truncate text-muted-foreground group-hover:text-foreground" title={p.name}>{p.name}</span>
                        {p.version && (() => {
                          const v = p.version
                          const d = v.releaseDate ? daysUntil(v.releaseDate, today) : null
                          const tone = d === null ? '' : d < 0 ? 'text-red-600 dark:text-red-400' : d <= 7 ? 'text-orange-600 dark:text-orange-400' : 'text-muted-foreground'
                          return (
                            <span className="flex shrink-0 flex-wrap items-center gap-1.5">
                              <span className="rounded bg-muted px-1.5 py-0.5 font-medium group-hover:bg-primary/10 group-hover:text-primary">{v.name}</span>
                              {v.releaseDate && d !== null && <span className={cn('text-[11px] tabular-nums', tone)} title={v.releaseDate}>{fmtVN(v.releaseDate)} · {d < 0 ? (vi ? `trễ ${-d} ngày` : `${-d}d late`) : d === 0 ? (vi ? 'hôm nay' : 'today') : (vi ? `${d} ngày` : `${d}d`)}</span>}
                            </span>
                          )
                        })()}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {m.current.length > 0 && (
            <div className="border-t pt-2.5">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {vi ? `Việc đang làm (${m.current.length})` : `Current work (${m.current.length})`}
              </div>
              <ul className="space-y-1.5">
                {m.current.map((c) => (
                  <li key={c.key} className="group/item">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(c.key)}
                      className="flex w-full items-start gap-2 rounded-md px-1.5 py-1.5 text-left text-xs transition-colors hover:bg-accent"
                    >
                      <span className="shrink-0 font-mono font-semibold text-primary">{c.key}</span>
                      <span className="line-clamp-2 min-w-0 flex-1 leading-snug text-foreground/90 sm:line-clamp-1" title={c.summary}>{c.summary}</span>
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{c.status}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function WorkloadMatrix({ members, vi, baseUrl, onOpenDetail }: { members: Member[]; vi: boolean; baseUrl: string; onOpenDetail: (key: string) => void }) {
  const [sortBy, setSortBy] = useState<'inProgress' | 'open' | 'overdue' | 'doneMonth'>('inProgress')
  const [expandedEmail, setExpandedEmail] = useState<string | null>(null)
  const activeMembers = useMemo(() => members.filter((m) => !!m.accountId), [members])
  const sorted = useMemo(
    () => [...activeMembers].sort((a, b) => b[sortBy] - a[sortBy] || b.open - a.open || a.name.localeCompare(b.name)),
    [activeMembers, sortBy],
  )
  const maxOpen = Math.max(1, ...activeMembers.map((m) => m.open))
  const totals = useMemo(() => activeMembers.reduce(
    (acc, m) => ({ open: acc.open + m.open, inProgress: acc.inProgress + m.inProgress, overdue: acc.overdue + m.overdue, doneMonth: acc.doneMonth + m.doneMonth }),
    { open: 0, inProgress: 0, overdue: 0, doneMonth: 0 },
  ), [activeMembers])

  const sortOptions: { id: 'inProgress' | 'open' | 'overdue' | 'doneMonth'; label: string }[] = [
    { id: 'inProgress', label: vi ? 'Đang làm' : 'In Progress' },
    { id: 'open', label: vi ? 'Đang mở' : 'Open' },
    { id: 'overdue', label: vi ? 'Quá hạn' : 'Overdue' },
    { id: 'doneMonth', label: vi ? 'Xong 30d' : 'Done 30d' },
  ]

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <div className="rounded-lg border bg-card p-3 shadow-sm sm:p-3.5">
          <div className="text-xs text-muted-foreground">{vi ? 'Tổng Open' : 'Total Open'}</div>
          <div className="mt-1 font-mono text-xl font-bold sm:text-2xl">{totals.open}</div>
        </div>
        <div className="rounded-lg border bg-card p-3 shadow-sm sm:p-3.5">
          <div className="text-xs text-muted-foreground">{vi ? 'Đang làm (WIP)' : 'In Progress (WIP)'}</div>
          <div className="mt-1 font-mono text-xl font-bold text-blue-600 dark:text-blue-400 sm:text-2xl">{totals.inProgress}</div>
        </div>
        <div className="rounded-lg border bg-card p-3 shadow-sm sm:p-3.5">
          <div className="text-xs text-muted-foreground">{vi ? 'Quá hạn' : 'Overdue'}</div>
          <div className={cn('mt-1 font-mono text-xl font-bold sm:text-2xl', totals.overdue > 0 ? 'text-destructive' : 'text-foreground')}>{totals.overdue}</div>
        </div>
        <div className="rounded-lg border bg-card p-3 shadow-sm sm:p-3.5">
          <div className="text-xs text-muted-foreground">{vi ? 'Hoàn thành (30 ngày)' : 'Completed (30d)'}</div>
          <div className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400 sm:text-2xl">{totals.doneMonth}</div>
        </div>
      </div>

      {/* Mobile responsive workload cards (replaces 780px horizontal table on phones) */}
      <div className="space-y-3 md:hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs">
          <span className="shrink-0 text-[11px] font-medium text-muted-foreground">{vi ? 'Sắp xếp:' : 'Sort:'}</span>
          {sortOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSortBy(opt.id)}
              className={cn(
                'shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                sortBy === opt.id
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-card text-muted-foreground',
              )}
            >
              {opt.label}{sortBy === opt.id ? ' ↓' : ''}
            </button>
          ))}
        </div>

        {sorted.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{vi ? 'Không có kết quả.' : 'No results.'}</p>
        ) : (
          <div className="space-y-2.5">
            {sorted.map((m) => {
              const barW = Math.round((m.open / maxOpen) * 100)
              const wipShare = m.open > 0 ? Math.round((m.inProgress / m.open) * 100) : 0
              const overloaded = m.inProgress >= 5 || m.overdue >= 3
              const expanded = expandedEmail === m.email
              const hasDetails = m.current.length > 0 || m.projects.length > 0
              return (
                <div key={m.email} className="overflow-hidden rounded-lg border bg-card shadow-sm">
                  <button
                    type="button"
                    onClick={() => hasDetails && setExpandedEmail((cur) => (cur === m.email ? null : m.email))}
                    className="flex w-full flex-col gap-2.5 p-3 text-left"
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar m={m} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-semibold text-sm">
                          <span className="truncate">{m.name}</span>
                          {overloaded && (
                            <span title={vi ? 'Tải cao' : 'High load'} className="shrink-0 text-amber-600 dark:text-amber-400">
                              <AlertTriangle className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {[m.title, m.location].filter(Boolean).join(' · ') || m.email}
                        </div>
                      </div>
                      {hasDetails && (
                        <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
                      )}
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 text-center">
                      <div className={cn('rounded px-1.5 py-1', m.inProgress >= 5 ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-blue-500/10 text-blue-700 dark:text-blue-300')}>
                        <div className="font-mono text-sm font-bold">{m.inProgress}</div>
                        <div className="text-[10px] opacity-80">{vi ? 'Đang làm' : 'WIP'}</div>
                      </div>
                      <div className="rounded bg-muted/60 px-1.5 py-1">
                        <div className="font-mono text-sm font-bold text-foreground">{m.open}</div>
                        <div className="text-[10px] text-muted-foreground">{vi ? 'Đang mở' : 'Open'}</div>
                      </div>
                      <div className={cn('rounded px-1.5 py-1', m.overdue > 0 ? 'bg-destructive/15 text-destructive' : 'bg-muted/60 text-muted-foreground')}>
                        <div className="font-mono text-sm font-bold">{m.overdue}</div>
                        <div className="text-[10px] opacity-80">{vi ? 'Quá hạn' : 'Overdue'}</div>
                      </div>
                      <div className="rounded bg-emerald-500/10 px-1.5 py-1 text-emerald-700 dark:text-emerald-300">
                        <div className="font-mono text-sm font-bold">{m.doneMonth}</div>
                        <div className="text-[10px] opacity-80">{vi ? 'Xong 30d' : 'Done'}</div>
                      </div>
                    </div>

                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div className="flex h-full overflow-hidden rounded-full" style={{ width: `${barW}%` }}>
                        <div className={cn('h-full', overloaded ? 'bg-amber-500' : 'bg-blue-500')} style={{ width: `${wipShare}%` }} />
                        <div className="h-full flex-1 bg-slate-400/70" />
                      </div>
                    </div>

                    {m.projects.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        {m.projects.slice(0, 4).map((p) => (
                          <Link
                            key={p.key}
                            href={p.version ? `/report?mode=release&rel=${encodeURIComponent(`${p.key}::${p.version.name}`)}` : `/project/${encodeURIComponent(p.key)}`}
                            className="rounded border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground/90 hover:border-primary hover:text-primary"
                          >
                            {p.key}{p.version ? `:${p.version.name}` : ''}
                          </Link>
                        ))}
                      </div>
                    )}
                  </button>

                  {expanded && (
                    <div className="space-y-2.5 border-t bg-muted/20 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {vi ? `Việc đang làm (${m.current.length})` : `Current work (${m.current.length})`}
                        </span>
                        <Button variant="outline" size="sm" className="h-7 px-2 text-xs" asChild>
                          <a href={`https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(m.email)}`} target="_blank" rel="noreferrer">
                            <MessageSquare className="mr-1 h-3 w-3" />Teams
                          </a>
                        </Button>
                      </div>
                      {m.current.length === 0 ? (
                        <p className="text-xs text-muted-foreground">{vi ? 'Không có issue đang mở.' : 'No open issues.'}</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {m.current.map((c) => (
                            <li key={c.key}>
                              <button
                                type="button"
                                onClick={() => onOpenDetail(c.key)}
                                className="flex w-full items-start gap-2 rounded-md border bg-background px-2.5 py-2 text-left text-xs transition-colors hover:border-primary/40 hover:bg-accent"
                              >
                                <span className="shrink-0 font-mono font-semibold text-primary">{c.key}</span>
                                <span className="line-clamp-2 min-w-0 flex-1 leading-snug text-foreground">{c.summary}</span>
                                <span className="shrink-0 rounded border bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{c.status}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Desktop workload matrix table */}
      <div className="hidden overflow-x-auto rounded-lg border bg-card shadow-sm md:block">
        <table className="w-full min-w-[780px] text-left text-sm">
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">{vi ? 'Thành viên' : 'Member'}</th>
              <th className="px-3 py-2.5 font-medium" aria-sort={sortBy === 'inProgress' ? 'descending' : 'none'}>
                <button type="button" onClick={() => setSortBy('inProgress')} className={cn('hover:text-foreground', sortBy === 'inProgress' && 'font-bold text-primary')}>
                  {vi ? 'Đang làm' : 'In Progress'}{sortBy === 'inProgress' ? ' ↓' : ''}
                </button>
              </th>
              <th className="px-3 py-2.5 font-medium" aria-sort={sortBy === 'open' ? 'descending' : 'none'}>
                <button type="button" onClick={() => setSortBy('open')} className={cn('hover:text-foreground', sortBy === 'open' && 'font-bold text-primary')}>
                  {vi ? 'Đang mở' : 'Open'}{sortBy === 'open' ? ' ↓' : ''}
                </button>
              </th>
              <th className="px-3 py-2.5 font-medium" aria-sort={sortBy === 'overdue' ? 'descending' : 'none'}>
                <button type="button" onClick={() => setSortBy('overdue')} className={cn('hover:text-foreground', sortBy === 'overdue' && 'font-bold text-primary')}>
                  {vi ? 'Quá hạn' : 'Overdue'}{sortBy === 'overdue' ? ' ↓' : ''}
                </button>
              </th>
              <th className="px-3 py-2.5 font-medium" aria-sort={sortBy === 'doneMonth' ? 'descending' : 'none'}>
                <button type="button" onClick={() => setSortBy('doneMonth')} className={cn('hover:text-foreground', sortBy === 'doneMonth' && 'font-bold text-primary')}>
                  {vi ? 'Xong 30 ngày' : 'Done 30d'}{sortBy === 'doneMonth' ? ' ↓' : ''}
                </button>
              </th>
              <th className="w-56 px-3 py-2.5 font-medium">{vi ? 'Phân bổ tải' : 'Load Distribution'}</th>
              <th className="px-3 py-2.5 font-medium">{vi ? 'Dự án / Đang làm' : 'Projects / Top WIP'}</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((m) => {
              const barW = Math.round((m.open / maxOpen) * 100)
              const wipShare = m.open > 0 ? Math.round((m.inProgress / m.open) * 100) : 0
              const overloaded = m.inProgress >= 5 || m.overdue >= 3
              const expanded = expandedEmail === m.email
              const hasDetails = m.current.length > 0 || m.projects.length > 0
              return (
                <Fragment key={m.email}>
                  <tr
                    onClick={() => hasDetails && setExpandedEmail((cur) => (cur === m.email ? null : m.email))}
                    className={cn('border-b last:border-0 hover:bg-muted/30', hasDetails && 'cursor-pointer', expanded && 'bg-muted/20')}
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        {hasDetails ? (
                          <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform', !expanded && '-rotate-90')} />
                        ) : (
                          <span className="w-3.5 shrink-0" />
                        )}
                        <Avatar m={m} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-medium">
                            <span className="truncate">{m.name}</span>
                            {overloaded && (
                              <span title={vi ? 'Tải cao' : 'High load'} className="text-amber-600 dark:text-amber-400">
                                <AlertTriangle className="h-3.5 w-3.5" />
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">{[m.title, m.location].filter(Boolean).join(' · ') || m.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold text-blue-600 dark:text-blue-400">{m.inProgress}</td>
                    <td className="px-3 py-2.5 font-mono font-semibold">{m.open}</td>
                    <td className={cn('px-3 py-2.5 font-mono font-semibold', m.overdue > 0 ? 'text-destructive' : 'text-muted-foreground')}>{m.overdue}</td>
                    <td className="px-3 py-2.5 font-mono font-semibold text-emerald-600 dark:text-emerald-400">{m.doneMonth}</td>
                    <td className="px-3 py-2.5">
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                        <div className="flex h-full overflow-hidden rounded-full" style={{ width: `${barW}%` }}>
                          <div className={cn('h-full', overloaded ? 'bg-amber-500' : 'bg-blue-500')} style={{ width: `${wipShare}%` }} />
                          <div className="h-full flex-1 bg-slate-400/70" />
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs" onClick={(e) => e.stopPropagation()}>
                      <div className="flex flex-wrap items-center gap-1">
                        {m.projects.slice(0, 3).map((p) => (
                          <Link
                            key={p.key}
                            href={p.version ? `/report?mode=release&rel=${encodeURIComponent(`${p.key}::${p.version.name}`)}` : `/project/${encodeURIComponent(p.key)}`}
                            className="rounded border bg-background px-1.5 py-0.5 font-mono text-[11px] hover:border-primary hover:text-primary"
                          >
                            {p.key}{p.version ? `:${p.version.name}` : ''}
                          </Link>
                        ))}
                        {m.current[0] && baseUrl && (
                          <button
                            type="button"
                            onClick={() => onOpenDetail(m.current[0].key)}
                            className="inline-flex items-center gap-0.5 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] text-primary hover:underline"
                            title={m.current[0].summary}
                          >
                            {m.current[0].key}<PanelRightOpen className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {expanded && (
                    <tr className="border-b bg-muted/20">
                      <td colSpan={7} className="px-10 py-3">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                              {vi ? `Việc đang làm (${m.current.length})` : `Current work (${m.current.length})`}
                            </div>
                            {m.current.length === 0 ? (
                              <p className="text-xs text-muted-foreground">{vi ? 'Không có issue đang mở.' : 'No open issues.'}</p>
                            ) : (
                              <ul className="space-y-1">
                                {m.current.map((c) => (
                                  <li key={c.key} className="flex items-center gap-2 text-xs">
                                    {baseUrl ? <IssueKeyLink baseUrl={baseUrl} issueKey={c.key} /> : <span className="font-mono font-semibold text-primary">{c.key}</span>}
                                    <button
                                      type="button"
                                      onClick={() => onOpenDetail(c.key)}
                                      className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-primary"
                                      aria-label={vi ? `Xem chi tiết ${c.key}` : `View details ${c.key}`}
                                    >
                                      <PanelRightOpen className="h-3.5 w-3.5" />
                                    </button>
                                    <span className="min-w-0 flex-1 truncate text-foreground">{c.summary}</span>
                                    <span className="shrink-0 rounded bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground border">{c.status}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                              <a href={`https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(m.email)}`} target="_blank" rel="noreferrer">
                                <MessageSquare className="mr-1.5 h-3.5 w-3.5" />Teams
                              </a>
                            </Button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function TeamClient() {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [view, setView] = useState<ViewMode>('workload')
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null)
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => {
    const sync = () => setNow(new Date())
    queueMicrotask(sync)
    const t = setInterval(sync, 60000)
    return () => clearInterval(t)
  }, [])
  const today = todayVN()

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    fetchJson<Data>('/api/jira/team?refresh=1')
      .then((d) => { setData(d); setFetchedAt(new Date()) })
      .catch(setError)
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => {
    let alive = true
    fetchJson<Data>('/api/jira/team')
      .then((d) => { if (alive) { setData(d); setFetchedAt(new Date()) } })
      .catch((e) => alive && setError(e))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [])

  const members = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (data?.members ?? []).filter((m) => !s || m.name.toLowerCase().includes(s) || m.email.toLowerCase().includes(s) || m.title.toLowerCase().includes(s) || m.projects.some((p) => p.key.toLowerCase().includes(s)))
  }, [data, q])

  const groups = useMemo(() => {
    const out: { name: string; items: Member[] }[] = []
    members.forEach((m) => {
      const name = m.location.trim()
      const g = out.find((x) => x.name.toLowerCase() === name.toLowerCase())
      if (g) g.items.push(m)
      else out.push({ name, items: [m] })
    })
    return out
  }, [members])

  const baseUrl = data?.baseUrl ?? ''

  useGlobalRefresh(load)

  return (
    <div className="space-y-6">
      <PageHeader
        title={vi ? 'Đội ngũ ET' : 'ET Team'}
        description={vi ? 'Thành viên, tải công việc (workload) và dự án đang tham gia từ JIRA' : 'Members, workload, and active projects from JIRA'}
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <div className="inline-flex w-full rounded-md border bg-muted/50 p-0.5 sm:w-auto">
              <button
                type="button"
                onClick={() => setView('workload')}
                className={cn('inline-flex flex-1 items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:flex-none sm:py-1', view === 'workload' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
              >
                <BarChart2 className="h-3.5 w-3.5" />{vi ? 'Tải công việc' : 'Workload'}
              </button>
              <button
                type="button"
                onClick={() => setView('cards')}
                className={cn('inline-flex flex-1 items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:flex-none sm:py-1', view === 'cards' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
              >
                <LayoutGrid className="h-3.5 w-3.5" />{vi ? 'Thẻ' : 'Cards'}
              </button>
            </div>
            <div className="relative w-full sm:w-auto">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} aria-label={vi ? 'Tìm thành viên' : 'Search team members'} placeholder={vi ? 'Tìm thành viên, chức danh, dự án...' : 'Search member, title, project...'} className="h-10 w-full pl-8 text-base sm:h-9 sm:w-64 sm:text-xs" />
            </div>
            {fetchedAt && (
              <span className="hidden text-xs text-muted-foreground sm:inline" title={formatTimestamp(fetchedAt, lang)}>
                {vi ? 'Lúc' : 'At'} {formatTimeShort(fetchedAt, lang)}
              </span>
            )}
          </div>
        }
      />
      {error ? (
        <StatusMessage error={error} onRetry={load} />
      ) : !data ? (
        <LoadingState />
      ) : !data.configured ? (
        <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-lg bg-card p-10 text-center shadow-sm">
          <Users className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{vi ? 'Chưa có thành viên nào. Thêm email ở Cài đặt → Đội ngũ.' : 'No members yet. Add emails in Settings → Team.'}</p>
          <Button asChild size="sm"><Link href="/settings">{vi ? 'Mở Cài đặt' : 'Open Settings'}</Link></Button>
        </div>
      ) : view === 'workload' ? (
        <WorkloadMatrix members={members} vi={vi} baseUrl={baseUrl} onOpenDetail={setDetailKey} />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.name} className="space-y-3">
              {groups.length > 1 && <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{g.name || (vi ? 'Chưa rõ vị trí' : 'Unspecified')} <span className="font-normal">({g.items.length})</span></h2>}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {g.items.map((m) => <Card key={m.email} m={m} vi={vi} now={now} today={today} baseUrl={baseUrl} onOpenDetail={setDetailKey} />)}
              </div>
            </section>
          ))}
          {members.length === 0 && <p className="text-sm text-muted-foreground">{vi ? 'Không có kết quả.' : 'No results.'}</p>}
        </div>
      )}
      <IssueDetailDrawer issueKey={detailKey} onClose={() => setDetailKey(null)} lang={lang} />
    </div>
  )
}
