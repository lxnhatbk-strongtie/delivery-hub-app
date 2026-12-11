'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink, Loader2, Paperclip, RotateCcw, Search } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layouts/page-header'
import { Button } from '@/components/ui/button'
import { RefreshButton } from '@/components/refresh-button'
import { Input } from '@/components/ui/input'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { useLanguage } from '@/components/language-provider'
import { IssueKeyLink } from '@/components/issue-key-link'
import { fetchJson } from '@/lib/api-client'
import { FEEDBACK_STATUSES, FeedbackStatus } from '@/lib/feedback-apps'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

type Attachment = { id: number; name: string; sizeKb: number | null; mime: string }
type Item = {
  id: string; appId: string; app: string; title: string; status: string; stage: FeedbackStatus; rowId: number; attachments: Attachment[]; submittedBy: string; assignedTo: string
  date: string | null; jiraKey: string | null; version: string; type: string; priority: string; country: string; notes: string; link: string
}
type App = { id: string; name: string; code: string; url?: string; total: number; error?: string }
type Data = { apps: App[]; items: Item[]; baseUrl: string; error?: string; code?: string }

const PAGE = 50

export function FeedbackClient() {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [appId, setAppId] = useState<string>('all')
  const [stage, setStage] = useState<FeedbackStatus | undefined>()
  const [q, setQ] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(0)
  const [saving, setSaving] = useState<string | null>(null)

  const load = useCallback((refresh: boolean) => {
    setLoading(true)
    setError(null)
    fetchJson<Data>(`/api/feedback${refresh ? '?refresh=1' : ''}`)
      .then((d) => setData(d))
      .catch(setError)
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    queueMicrotask(() => load(false))
  }, [load])

  const items = useMemo(() => data?.items ?? [], [data])
  const appUrl = useMemo(() => new Map((data?.apps ?? []).map((a) => [a.id, a.url])), [data])
  const byApp = useMemo(() => items.filter((i) => appId === 'all' || i.appId === appId), [items, appId])
  const counts = useMemo(() => {
    const c: Record<FeedbackStatus, number> = { open: 0, in_dev: 0, done: 0 }
    byApp.forEach((i) => { c[i.stage] += 1 })
    return c
  }, [byApp])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return byApp.filter((i) => {
      if (stage && i.stage !== stage) return false
      if (from && (!i.date || i.date < from)) return false
      if (to && (!i.date || i.date > to)) return false
      if (!needle) return true
      return [i.id, i.title, i.notes, i.submittedBy, i.jiraKey ?? '', i.country].some((s) => s.toLowerCase().includes(needle))
    })
  }, [byApp, stage, q, from, to])

  const changeStatus = async (i: Item, next: FeedbackStatus) => {
    if (next === i.stage) return
    const k = `${i.appId}-${i.rowId}`
    setSaving(k)
    try {
      const res = await fetchJson<{ value: string }>('/api/feedback/status', { method: 'POST', body: JSON.stringify({ appId: i.appId, rowId: i.rowId, status: next }) })
      setData((d) => (d ? { ...d, items: d.items.map((x) => (x.appId === i.appId && x.rowId === i.rowId ? { ...x, stage: next, status: res.value } : x)) } : d))
      toast.success(vi ? `${i.id}: đã cập nhật "${res.value}" lên Smartsheet.` : `${i.id}: set to "${res.value}" in Smartsheet.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(null)
    }
  }

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE))
  const cur = Math.min(page, pages - 1)
  const rows = filtered.slice(cur * PAGE, (cur + 1) * PAGE)
  const reset = () => { setStage(undefined); setQ(''); setFrom(''); setTo(''); setPage(0) }
  const dirty = !!(stage || q || from || to)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          className="pb-0"
          title={vi ? 'Phản hồi khách hàng' : 'Customer Feedback'}
          description={vi ? 'Theo dõi toàn bộ feedback từ các sheet Smartsheet, nhóm theo tên ứng dụng.' : 'Track all feedback from the Smartsheet sheets, grouped by application.'}
        />
        <RefreshButton onRefresh={() => load(true)} loading={loading} label={vi ? 'Làm mới' : 'Refresh'} />
      </div>

      {loading && !data ? (
        <LoadingState label={vi ? 'Đang tải feedback từ Smartsheet…' : 'Loading feedback from Smartsheet…'} />
      ) : error ? (
        <StatusMessage error={error} onRetry={() => load(false)} />
      ) : data?.error ? (
        <p className="rounded-lg bg-card p-5 text-sm text-muted-foreground shadow-sm">{data.error}</p>
      ) : (
        <>
          <div className="print-card space-y-4 rounded-lg bg-card p-5 shadow-sm">
            <div className="flex flex-wrap gap-2">
              {[{ id: 'all', name: vi ? 'Tất cả' : 'All', code: '', total: items.length, error: undefined as string | undefined }, ...(data?.apps ?? [])].map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => { setAppId(a.id); setPage(0) }}
                  title={a.error}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    appId === a.id ? 'border-primary bg-primary/10 text-primary' : 'bg-background text-muted-foreground hover:border-primary hover:text-foreground',
                    a.error && 'border-destructive/50',
                  )}
                >
                  {a.name}{a.code && <span className="font-mono text-[10px] opacity-70">{a.code}</span>}
                  <span className="rounded-full bg-muted px-1.5 font-mono text-[11px] text-foreground">{a.error ? '!' : a.total}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {FEEDBACK_STATUSES.map((st) => {
                const total = byApp.length
                const on = stage === st.id
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => { setStage((p) => (p === st.id ? undefined : st.id)); setPage(0) }}
                    className={cn('relative overflow-hidden rounded-md px-3 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', on ? cn('-translate-y-0.5 shadow-md ring-2 ring-current', st.soft) : 'bg-muted/60 hover:-translate-y-0.5 hover:bg-accent', stage && !on && 'opacity-60 hover:opacity-100')}
                  >
                    {on && <span className={cn('absolute inset-x-0 bottom-0 h-1', st.bar)} />}
                    <div className="flex items-center gap-1.5">
                      <span className={cn('h-2 w-2 rounded-full', st.bar)} />
                      <span className={cn('text-xs', on ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{st.label[lang]}</span>
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-1.5">
                      <span className={cn('font-mono text-xl font-semibold', st.text)}>{counts[st.id].toLocaleString()}</span>
                      <span className="font-mono text-xs text-muted-foreground">{total ? Math.round((counts[st.id] / total) * 1000) / 10 : 0}%</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="print-card space-y-3 rounded-lg bg-card p-5 shadow-sm">
            <div className="no-print flex flex-wrap items-end gap-2 text-xs">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} placeholder={vi ? 'Tìm ID, nội dung, người gửi, JIRA key…' : 'Search ID, text, submitter, JIRA key…'} className="h-9 w-72 pl-8" />
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-muted-foreground">{vi ? 'Từ ngày' : 'From'}</span>
                <Input type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(0) }} className="h-9 w-40" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-muted-foreground">{vi ? 'Đến ngày' : 'To'}</span>
                <Input type="date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(0) }} className="h-9 w-40" />
              </label>
              {dirty && (
                <Button variant="ghost" size="sm" className="h-9" onClick={reset}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />{vi ? 'Xóa lọc' : 'Clear'}</Button>
              )}
              <span className="ml-auto pb-2 text-muted-foreground">{filtered.length.toLocaleString()} / {byApp.length.toLocaleString()} feedback</span>
            </div>

            {rows.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{vi ? 'Không có feedback phù hợp.' : 'No matching feedback.'}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1100px] text-left text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="py-2 pr-3 font-medium">ID</th>
                      <th className="py-2 pr-3 font-medium">{vi ? 'Nội dung' : 'Feedback'}</th>
                      <th className="py-2 pr-3 font-medium">{vi ? 'Ứng dụng' : 'Application'}</th>
                      <th className="py-2 pr-3 font-medium">{vi ? 'Trạng thái' : 'Status'}</th>
                      <th className="py-2 pr-3 font-medium">{vi ? 'Người gửi' : 'Submitted by'}</th>
                      <th className="py-2 pr-3 font-medium">{vi ? 'Quốc gia' : 'Country'}</th>
                      <th className="py-2 pr-3 font-medium">{vi ? 'Ngày gửi' : 'Date'}</th>
                      <th className="py-2 pr-3 font-medium">JIRA</th>
                      <th className="py-2 font-medium">{vi ? 'Đính kèm' : 'Attachments'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((i) => (
                      <tr key={`${i.appId}-${i.id}`} className="border-b border-border/50 align-top last:border-0 hover:bg-muted/40">
                        <td className="whitespace-nowrap py-2 pr-3 font-mono text-xs text-muted-foreground">
                          {i.link ? (
                            <a href={i.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-primary hover:underline" title={vi ? 'Mở trong Smartsheet' : 'Open in Smartsheet'}>
                              {i.id}<ExternalLink className="h-3 w-3" />
                            </a>
                          ) : i.id}
                        </td>
                        <td className="max-w-md py-2 pr-3">
                          <div className="font-medium">{i.title || '—'}</div>
                          {i.notes && <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground" title={i.notes}>{i.notes}</div>}
                          {(i.version || i.type) && (
                            <div className="mt-0.5 text-[11px] text-muted-foreground">{[i.type, i.version && `v${i.version}`].filter(Boolean).join(' · ')}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-2 pr-3 text-xs">
                          {appUrl.get(i.appId) ? (
                            <a href={appUrl.get(i.appId)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline" title={appUrl.get(i.appId)}>
                              {i.app}<ExternalLink className="h-3 w-3" />
                            </a>
                          ) : i.app}
                        </td>
                        <td className="whitespace-nowrap py-2 pr-3">
                          <span className="inline-flex items-center gap-1.5">
                            <select
                              value={i.stage}
                              disabled={saving === `${i.appId}-${i.rowId}`}
                              onChange={(e) => changeStatus(i, e.target.value as FeedbackStatus)}
                              title={i.status ? `Smartsheet: ${i.status}` : undefined}
                              aria-label={vi ? 'Đổi trạng thái' : 'Change status'}
                              className={cn('cursor-pointer rounded px-1.5 py-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60', FEEDBACK_STATUSES.find((x) => x.id === i.stage)?.soft)}
                            >
                              {FEEDBACK_STATUSES.map((st) => <option key={st.id} value={st.id} className="bg-card text-foreground">{st.label[lang]}</option>)}
                            </select>
                            {saving === `${i.appId}-${i.rowId}` && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                          </span>
                        </td>
                        <td className="min-w-[160px] break-words py-2 pr-3 text-xs">{i.submittedBy || '—'}</td>
                        <td className="whitespace-nowrap py-2 pr-3 text-xs">{i.country}</td>
                        <td className="whitespace-nowrap py-2 pr-3 text-xs">{i.date ? fmtVN(i.date) : '—'}</td>
                        <td className="whitespace-nowrap py-2 pr-3">
                          {i.jiraKey && data?.baseUrl ? <IssueKeyLink baseUrl={data.baseUrl} issueKey={i.jiraKey} /> : i.jiraKey ? <span className="font-mono text-xs">{i.jiraKey}</span> : <span className="text-xs text-muted-foreground">—</span>}
                        </td>
                        <td className="py-2 text-xs">
                          {i.attachments.length === 0 ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <ul className="space-y-0.5">
                              {i.attachments.map((a) => (
                                <li key={a.id}>
                                  <a href={`/api/feedback/attachment?app=${encodeURIComponent(i.appId)}&id=${a.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-[200px] items-center gap-1 text-primary hover:underline" title={a.name}>
                                    <Paperclip className="h-3 w-3 shrink-0" /><span className="truncate">{a.name}</span>
                                  </a>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {pages > 1 && (
              <div className="no-print flex items-center justify-between pt-2 text-xs text-muted-foreground">
                <Button variant="outline" size="sm" disabled={cur === 0} onClick={() => setPage(cur - 1)}>{vi ? 'Trước' : 'Previous'}</Button>
                <span>{vi ? 'Trang' : 'Page'} {cur + 1} / {pages}</span>
                <Button variant="outline" size="sm" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>{vi ? 'Sau' : 'Next'}</Button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
