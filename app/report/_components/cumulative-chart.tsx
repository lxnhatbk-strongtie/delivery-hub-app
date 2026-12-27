'use client'

import { useEffect, useState } from 'react'
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Loader2, RotateCcw, TrendingUp } from 'lucide-react'
import { Lang } from '@/components/language-provider'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { fetchJson } from '@/lib/api-client'
import { fmtVN, todayVN } from '@/lib/week'

export type CumulativePoint = { date: string; created: number; completed: number }


export function CumulativeChart({ points: initialPoints, defaultFrom: serverFrom, scopeQuery, lang, collapsible }: { points: CumulativePoint[]; defaultFrom?: string; scopeQuery: string; lang: Lang; collapsible?: (body: React.ReactNode, header: React.ReactNode) => React.ReactNode }) {
  const vi = lang === 'vi'
  const today = todayVN()
  const defaultFrom = serverFrom ?? initialPoints[0]?.date ?? today
  const [range, setRange] = useState<{ from: string; to: string } | null>(null)
  const [fetched, setFetched] = useState<{ key: string; points: CumulativePoint[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const from = range?.from ?? defaultFrom
  const to = range?.to ?? today
  const reqKey = range ? `${scopeQuery}&from=${range.from}&to=${range.to}` : null

  useEffect(() => {
    if (!reqKey) return
    let alive = true
    queueMicrotask(() => { if (alive) { setLoading(true); setError(null) } })
    fetchJson<{ points: CumulativePoint[] }>(`/api/jira/report/cumulative?${reqKey}`)
      .then((res) => alive && setFetched({ key: reqKey, points: res?.points ?? [] }))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [reqKey])

  const points = reqKey && fetched?.key === reqKey ? fetched.points : initialPoints
  const changeFrom = (v: string) => v && setRange({ from: v > to ? to : v, to })
  const changeTo = (v: string) => v && setRange({ from: from > v ? v : from, to: v > today ? today : v })

  const last = points[points.length - 1]
  const gap = last ? last.created - last.completed : 0
  const createdLabel = vi ? 'Tổng tạo mới (cộng dồn)' : 'Total Created (cumulative)'
  const completedLabel = vi ? 'Tổng hoàn thành (cộng dồn)' : 'Total Completed (cumulative)'
  const locale = vi ? 'vi-VN' : 'en-US'

  const header = (
    <h2 className="flex items-center gap-2 font-display text-base font-semibold">
      <span className="rounded-md bg-primary/10 p-1.5 text-primary"><TrendingUp className="h-4 w-4" /></span>
      {vi ? 'Tổng Issue tạo mới so với hoàn thành (cộng dồn)' : 'Total Issues Created vs. Completed (cumulative)'}
    </h2>
  )

  const body = (
    <>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="no-print flex flex-wrap items-end gap-2 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground">{vi ? 'Từ ngày' : 'From'}</span>
            <Input type="date" value={from} max={to} onChange={(e) => changeFrom(e.target.value)} className="h-8 w-40" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground">{vi ? 'Đến ngày' : 'To'}</span>
            <Input type="date" value={to} min={from} max={today} onChange={(e) => changeTo(e.target.value)} className="h-8 w-40" />
          </label>
          {range && (
            <Button variant="ghost" size="sm" className="h-8" onClick={() => setRange(null)} title={vi ? 'Về mặc định' : 'Reset'}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />{vi ? 'Mặc định' : 'Reset'}
            </Button>
          )}
          {loading && <Loader2 className="mb-2 h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
        <p className="hidden text-xs text-muted-foreground print:block">{fmtVN(from)} – {fmtVN(to)}</p>
        {last && (
          <div className="flex gap-4 text-right text-xs">
            <div><div className="text-muted-foreground">{vi ? 'Tạo mới' : 'Created'}</div><div className="font-mono text-lg font-semibold text-primary">{last.created.toLocaleString(locale)}</div></div>
            <div><div className="text-muted-foreground">{vi ? 'Hoàn thành' : 'Completed'}</div><div className="font-mono text-lg font-semibold text-emerald-600 dark:text-emerald-400">{last.completed.toLocaleString(locale)}</div></div>
            <div><div className="text-muted-foreground">{vi ? 'Còn lại' : 'Remaining'}</div><div className="font-mono text-lg font-semibold">{gap.toLocaleString(locale)}</div></div>
          </div>
        )}
      </div>
      <p className="mb-2 text-xs text-muted-foreground">{vi ? 'Hoàn thành gồm Done và Ready to Launch.' : 'Completed includes Done and Ready to Launch.'}</p>
      {error ? (
        <p className="py-8 text-center text-sm text-destructive">{error}</p>
      ) : points.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{vi ? 'Không có dữ liệu.' : 'No data.'}</p>
      ) : (
        <div className={loading ? 'h-72 w-full opacity-50 transition-opacity' : 'h-72 w-full transition-opacity'}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="cumCreated" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="cumCompleted" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#10b981" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="date" tickFormatter={(d: string) => fmtVN(d)} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} minTickGap={32} />
              <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} width={48} allowDecimals={false} />
              <Tooltip
                labelFormatter={(d) => fmtVN(String(d))}
                formatter={(v, name) => [Number(v).toLocaleString(locale), name]}
                contentStyle={{ background: 'hsl(var(--popover))', color: 'hsl(var(--popover-foreground))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }}
                itemStyle={{ color: 'hsl(var(--popover-foreground))' }}
                labelStyle={{ color: 'hsl(var(--popover-foreground))' }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area type="monotone" dataKey="created" name={createdLabel} stroke="hsl(var(--primary))" strokeWidth={2} fill="url(#cumCreated)" />
              <Area type="monotone" dataKey="completed" name={completedLabel} stroke="#10b981" strokeWidth={2} fill="url(#cumCompleted)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </>
  )

  return <>{collapsible ? collapsible(body, header) : (<section className="print-card rounded-lg bg-card p-5 shadow-sm">{header}{body}</section>)}</>
}
