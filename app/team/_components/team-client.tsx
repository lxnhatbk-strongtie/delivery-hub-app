'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Clock, Crown, MessageSquare, Search, Users } from 'lucide-react'
import { PageHeader } from '@/components/layouts/page-header'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { RefreshButton } from '@/components/refresh-button'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { useLanguage } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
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

function tzOf(location: string): string | null {
  const l = location.toLowerCase()
  if (/hcm|saigon|vietnam|\bvn\b/.test(l)) return 'Asia/Ho_Chi_Minh'
  if (/\b(cst|texas|tx|chicago|dallas)\b/.test(l)) return 'America/Chicago'
  if (/\b(est|new york|ny|atlanta)\b/.test(l)) return 'America/New_York'
  if (/\b(usa|us|pst|pleasanton|california|ca|san francisco)\b/.test(l)) return 'America/Los_Angeles'
  return null
}

function localTime(tz: string, now: Date): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' }).format(now)
}

function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(date) - Date.parse(today)) / 86400000)
}

function activeDays(iso: string | null, now: Date): number | null {
  if (!iso) return null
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

function initials(name: string): string {
  const p = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean)
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?'
}

function Avatar({ m }: { m: Member }) {
  const [bad, setBad] = useState(false)
  if (m.avatar && !bad) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={m.avatar} alt={m.name} className="h-11 w-11 rounded-full object-cover" onError={() => setBad(true)} />
  }
  return <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">{initials(m.name)}</div>
}

function Card({ m, vi, now, today }: { m: Member; vi: boolean; now: Date; today: string }) {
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
          <div className="mt-0.5 truncate text-xs text-muted-foreground" title={m.email}>{m.email}</div>
          {(m.location || tz) && (
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              {m.location && <span>{m.location}</span>}
              {tz && <span className="inline-flex items-center gap-0.5" title={tz}><Clock className="h-3 w-3" />{localTime(tz, now)}</span>}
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
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{vi ? `Dự án (${m.projects.length})` : `Projects (${m.projects.length})`}</div>
            {m.projects.length === 0 ? (
              <span className="text-xs text-muted-foreground">{vi ? 'Không có dự án nào có version đang hoạt động' : 'No projects with an active version'}</span>
            ) : (
              <ul className="space-y-1">
                {m.projects.map((p) => (
                  <li key={p.key} className="flex items-center gap-2 text-xs">
                    <span className="shrink-0 rounded border bg-background px-1.5 py-0.5 font-semibold">{p.key}</span>
                    {p.isLead && <span title={vi ? 'Project lead' : 'Project lead'} className="shrink-0 text-amber-500"><Crown className="h-3.5 w-3.5" /></span>}
                    <span className="min-w-0 flex-1 truncate text-muted-foreground" title={p.name}>{p.name}</span>
                    {p.version && (() => {
                      const v = p.version
                      const d = v.releaseDate ? daysUntil(v.releaseDate, today) : null
                      const tone = d === null ? '' : d < 0 ? 'text-red-600 dark:text-red-400' : d <= 7 ? 'text-orange-600 dark:text-orange-400' : 'text-muted-foreground'
                      return (
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span className="rounded bg-muted px-1.5 py-0.5 font-medium">{v.name}</span>
                          {v.releaseDate && d !== null && <span className={cn('tabular-nums', tone)} title={v.releaseDate}>{fmtVN(v.releaseDate)} · {d < 0 ? (vi ? `trễ ${-d}d` : `${-d}d late`) : d === 0 ? (vi ? 'hôm nay' : 'today') : `${d}d`}</span>}
                        </span>
                      )
                    })()}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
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
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t) }, [])
  const today = todayVN()

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    fetchJson<Data>('/api/jira/team?refresh=1').then(setData).catch(setError).finally(() => setLoading(false))
  }, [])
  useEffect(() => {
    let alive = true
    fetchJson<Data>('/api/jira/team').then((d) => alive && setData(d)).catch((e) => alive && setError(e)).finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [])

  const members = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (data?.members ?? []).filter((m) => !s || m.name.toLowerCase().includes(s) || m.email.includes(s) || m.projects.some((p) => p.key.toLowerCase().includes(s)))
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

  return (
    <div className="space-y-6">
      <PageHeader
        title={vi ? 'Đội ngũ ET' : 'ET Team'}
        description={vi ? 'Thành viên trong Settings, dữ liệu lấy từ JIRA' : 'Members from Settings, data from JIRA'}
        actions={
          <>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={vi ? 'Tìm thành viên, dự án...' : 'Search member, project...'} className="w-64 pl-8" />
            </div>
            <RefreshButton onRefresh={load} loading={loading} label={vi ? 'Làm mới' : 'Refresh'} />
          </>
        }
      />
      {error ? (
        <StatusMessage error={error} onRetry={load} />
      ) : !data ? (
        <LoadingState />
      ) : !data.configured ? (
        <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-lg bg-card p-10 text-center shadow-sm">
          <Users className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{vi ? 'Chưa có thành viên nào. Thêm email ở Cài đặt → ET team.' : 'No members yet. Add emails in Settings → ET team.'}</p>
          <Button asChild size="sm"><Link href="/settings">{vi ? 'Mở Cài đặt' : 'Open Settings'}</Link></Button>
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.name} className="space-y-3">
              {groups.length > 1 && <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{g.name || (vi ? 'Chưa rõ vị trí' : 'Unspecified')} <span className="font-normal">({g.items.length})</span></h2>}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {g.items.map((m) => <Card key={m.email} m={m} vi={vi} now={now} today={today} />)}
              </div>
            </section>
          ))}
          {members.length === 0 && <p className="text-sm text-muted-foreground">{vi ? 'Không có kết quả.' : 'No results.'}</p>}
        </div>
      )}
    </div>
  )
}
