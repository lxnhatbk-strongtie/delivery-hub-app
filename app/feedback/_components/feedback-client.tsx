'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, AlignJustify, ArrowRightLeft, ExternalLink, Link2, Loader2, PanelRightOpen, Paperclip, Plus, RotateCcw, Search, SlidersHorizontal, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layouts/page-header'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Input } from '@/components/ui/input'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { HIDDEN_SHEETS_EVENT, syncPrefsPatch } from '@/lib/prefs-sync'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { useLanguage } from '@/components/language-provider'
import { useTableDensity } from '@/components/use-table-density'
import { IssueKeyLink } from '@/components/issue-key-link'
import { IssueDetailDrawer } from '@/components/issue-detail-drawer'
import { CreateJiraModal } from '@/components/create-jira-modal'
import { FeedbackDetailDrawer, type FeedbackEmailMode } from './feedback-detail-drawer'
import { LinkJiraForm, type LinkedJiraResult } from './link-jira-inline'
import { ApiError, fetchJson } from '@/lib/api-client'
import { FEEDBACK_STATUSES, FeedbackStatus } from '@/lib/feedback-apps'
import { Stage, safeHttpUrl, statusColor } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

type Attachment = { id: string; name: string; sizeKb: number | null; mime: string }
type Item = {
  id: string; appId: string; app: string; title: string; status: string; stage: FeedbackStatus; rowId: number; attachments: Attachment[]; submittedBy: string; assignedTo: string
  date: string | null; jiraKey: string | null; version: string; type: string; priority: string; country: string; notes: string; link: string
}
type JiraStatusInfo = { status: string; statusCategory: string; stage: Stage; summary: string }
type App = { id: string; name: string; code: string; sheetId?: string; url?: string; total: number; error?: string }
type SheetSummary = { id: string; name: string; code: string; sheetId: string }
type Data = { apps: App[]; allApps?: SheetSummary[]; items: Item[]; baseUrl: string; replyCc?: string; teamEmails?: string[]; jiraStatuses?: Record<string, JiraStatusInfo>; fetchedAt?: string; error?: string; code?: string }

const PAGE = 50
const HIDDEN_SHEETS_KEY = 'dh:feedback:hiddenSheets'
const SHEET_ID_RE = /^\d{6,20}$/

function readHiddenSheetIds(): string[] {
  try {
    const raw = window.localStorage.getItem(HIDDEN_SHEETS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return Array.from(new Set(parsed.map((x) => String(x).trim()).filter((id) => SHEET_ID_RE.test(id))))
  } catch {
    return []
  }
}

function writeHiddenSheetIds(ids: string[]): void {
  try {
    if (ids.length === 0) window.localStorage.removeItem(HIDDEN_SHEETS_KEY)
    else window.localStorage.setItem(HIDDEN_SHEETS_KEY, JSON.stringify(ids))
  } catch {
    // ignore storage errors
  }
}

function suggestedFeedbackStage(jira?: JiraStatusInfo): FeedbackStatus | null {
  if (!jira) return null
  if (jira.stage === 'done' || jira.statusCategory === 'done') return 'done'
  if (['in_dev', 'ready_qa', 'in_qa', 'ready_uat', 'in_uat'].includes(jira.stage)) return 'in_dev'
  return 'open'
}

export function FeedbackClient() {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [appId, setAppId] = useState<string>('all')
  const [stage, setStage] = useState<FeedbackStatus | undefined>()
  const [jiraFilter, setJiraFilter] = useState<'all' | 'drift' | 'missing'>('all')
  const [q, setQ] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(0)
  const [saving, setSaving] = useState<string | null>(null)
  const [syncProgress, setSyncProgress] = useState<{ done: number; total: number } | null>(null)
  const [createTarget, setCreateTarget] = useState<Item | null>(null)
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [activeFeedbackRef, setActiveFeedbackRef] = useState<{ appId: string; rowId: number; mode?: FeedbackEmailMode } | null>(null)
  const [linkingRowKey, setLinkingRowKey] = useState<string | null>(null)
  const [hiddenSheetIds, setHiddenSheetIds] = useState<string[]>([])
  const [sheetMenuOpen, setSheetMenuOpen] = useState(false)
  const [draftHidden, setDraftHidden] = useState<string[]>([])
  const { compact, toggleCompact } = useTableDensity()

  const load = useCallback((refresh: boolean, hiddenOverride?: string[]) => {
    const excluded = hiddenOverride ?? hiddenSheetIds
    const params = new URLSearchParams()
    if (refresh) params.set('refresh', '1')
    if (excluded.length > 0) params.set('excludeSheetIds', excluded.join(','))
    const qs = params.toString()
    setLoading(true)
    setError(null)
    fetchJson<Data>(`/api/feedback${qs ? `?${qs}` : ''}`)
      .then((d) => setData(d))
      .catch(setError)
      .finally(() => setLoading(false))
  }, [hiddenSheetIds])

  useEffect(() => {
    const initialHidden = readHiddenSheetIds()
    setHiddenSheetIds(initialHidden)
    setDraftHidden(initialHidden)
    const openParam = new URLSearchParams(window.location.search).get('open')?.trim()
    if (openParam) {
      const sep = openParam.lastIndexOf(':')
      if (sep > 0) {
        const targetAppId = openParam.slice(0, sep)
        const targetRowId = Number(openParam.slice(sep + 1))
        if (targetAppId && Number.isSafeInteger(targetRowId) && targetRowId > 0) {
          setActiveFeedbackRef({ appId: targetAppId, rowId: targetRowId, mode: 'reply' })
        }
      }
    }
    queueMicrotask(() => load(false, initialHidden))
    const onSynced = () => {
      const next = readHiddenSheetIds()
      setHiddenSheetIds(next)
      setDraftHidden(next)
      load(false, next)
    }
    const onOpenFeedback = (e: Event) => {
      const detail = (e as CustomEvent<{ appId?: string; rowId?: number }>).detail
      if (!detail?.appId || !detail.rowId) return
      setActiveFeedbackRef({ appId: detail.appId, rowId: detail.rowId, mode: 'reply' })
      load(true)
    }
    window.addEventListener(HIDDEN_SHEETS_EVENT, onSynced)
    window.addEventListener('dh:open-feedback-item', onOpenFeedback)
    return () => {
      window.removeEventListener(HIDDEN_SHEETS_EVENT, onSynced)
      window.removeEventListener('dh:open-feedback-item', onOpenFeedback)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useGlobalRefresh(() => load(true))

  const allApps = useMemo(() => data?.allApps ?? [], [data])
  const configuredIdSet = useMemo(() => new Set(allApps.map((a) => a.sheetId)), [allApps])
  const activeHiddenCount = useMemo(
    () => hiddenSheetIds.filter((id) => configuredIdSet.has(id)).length,
    [hiddenSheetIds, configuredIdSet],
  )
  const visibleSheetCount = Math.max(0, allApps.length - activeHiddenCount)

  const openSheetMenu = (open: boolean) => {
    if (open) setDraftHidden(hiddenSheetIds)
    setSheetMenuOpen(open)
  }

  const toggleDraftSheet = (sheetId: string) => {
    setDraftHidden((prev) => (prev.includes(sheetId) ? prev.filter((id) => id !== sheetId) : [...prev, sheetId]))
  }

  const applySheetSelection = () => {
    const cleaned = draftHidden.filter((id) => configuredIdSet.has(id))
    setHiddenSheetIds(cleaned)
    writeHiddenSheetIds(cleaned)
    syncPrefsPatch({ hiddenSheets: cleaned })
    setSheetMenuOpen(false)
    if (appId !== 'all') {
      const selected = allApps.find((a) => a.id === appId)
      if (selected && cleaned.includes(selected.sheetId)) setAppId('all')
    }
    setPage(0)
    load(false, cleaned)
  }

  const items = useMemo(() => data?.items ?? [], [data])
  const jiraStatuses = useMemo(() => data?.jiraStatuses ?? {}, [data])
  const appUrl = useMemo(() => new Map((data?.apps ?? []).map((a) => [a.id, a.url])), [data])
  const byApp = useMemo(() => items.filter((i) => appId === 'all' || i.appId === appId), [items, appId])

  const getJira = useCallback((i: Item) => (i.jiraKey ? jiraStatuses[i.jiraKey.trim().toUpperCase()] : undefined), [jiraStatuses])
  const getDriftTarget = useCallback((i: Item): FeedbackStatus | null => {
    const j = getJira(i)
    const suggested = suggestedFeedbackStage(j)
    if (!suggested || suggested === i.stage) return null
    // Prioritize flagging when Jira moved ahead (e.g., Jira Done while Smartsheet Open/In Dev, or Jira In Dev while Smartsheet Open)
    if (suggested === 'done' && i.stage !== 'done') return 'done'
    if (suggested === 'in_dev' && i.stage === 'open') return 'in_dev'
    return null
  }, [getJira])

  const counts = useMemo(() => {
    const c: Record<FeedbackStatus, number> = { open: 0, in_dev: 0, done: 0 }
    byApp.forEach((i) => { c[i.stage] += 1 })
    return c
  }, [byApp])

  const driftItems = useMemo(() => byApp.filter((i) => getDriftTarget(i) !== null), [byApp, getDriftTarget])
  const driftCount = driftItems.length
  const missingJiraCount = useMemo(() => byApp.filter((i) => !i.jiraKey && i.stage !== 'done').length, [byApp])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return byApp.filter((i) => {
      if (stage && i.stage !== stage) return false
      if (jiraFilter === 'drift' && getDriftTarget(i) === null) return false
      if (jiraFilter === 'missing' && (!!i.jiraKey || i.stage === 'done')) return false
      if (from && (!i.date || i.date < from)) return false
      if (to && (!i.date || i.date > to)) return false
      if (!needle) return true
      return [i.id, i.title, i.notes, i.submittedBy, i.jiraKey ?? '', i.country].some((s) => s.toLowerCase().includes(needle))
    })
  }, [byApp, stage, jiraFilter, q, from, to, getDriftTarget])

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

  const syncAllDrifted = async () => {
    if (syncProgress || driftItems.length === 0) return
    const targets = driftItems
      .map((item) => ({ item, next: getDriftTarget(item) }))
      .filter((x): x is { item: Item; next: FeedbackStatus } => x.next !== null)
    if (targets.length === 0) return
    setSyncProgress({ done: 0, total: targets.length })
    let ok = 0
    let failed = 0
    const updatedMap = new Map<string, { stage: FeedbackStatus; status: string }>()
    let idx = 0
    const workers = Array.from({ length: Math.min(4, targets.length) }, async () => {
      while (idx < targets.length) {
        const { item, next } = targets[idx++]
        try {
          const res = await fetchJson<{ value: string }>('/api/feedback/status', {
            method: 'POST',
            body: JSON.stringify({ appId: item.appId, rowId: item.rowId, status: next }),
          })
          updatedMap.set(`${item.appId}-${item.rowId}`, { stage: next, status: res.value })
          ok += 1
        } catch {
          failed += 1
        } finally {
          setSyncProgress((p) => (p ? { ...p, done: p.done + 1 } : p))
        }
      }
    })
    await Promise.all(workers)
    setSyncProgress(null)
    if (updatedMap.size > 0) {
      setData((d) =>
        d
          ? {
              ...d,
              items: d.items.map((x) => {
                const u = updatedMap.get(`${x.appId}-${x.rowId}`)
                return u ? { ...x, stage: u.stage, status: u.status } : x
              }),
            }
          : d,
      )
    }
    if (failed === 0) {
      toast.success(vi ? `Đã đồng bộ thành công ${ok} phản hồi lên Smartsheet.` : `Synced ${ok} feedback item(s) to Smartsheet.`)
    } else {
      toast.warning(
        vi
          ? `Đã đồng bộ ${ok}/${targets.length} phản hồi (${failed} lỗi).`
          : `Synced ${ok}/${targets.length} feedback items (${failed} failed).`,
      )
    }
  }

  const handleJiraLinked = useCallback((target: Pick<Item, 'appId' | 'rowId'>, result: LinkedJiraResult) => {
    setData((d) =>
      d
        ? {
            ...d,
            items: d.items.map((x) =>
              x.appId === target.appId && x.rowId === target.rowId ? { ...x, jiraKey: result.key } : x,
            ),
            jiraStatuses: {
              ...(d.jiraStatuses ?? {}),
              [result.key.toUpperCase()]: result.jiraStatus,
            },
          }
        : d,
    )
  }, [])

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE))
  const cur = Math.min(page, pages - 1)
  const rows = filtered.slice(cur * PAGE, (cur + 1) * PAGE)
  const activeFeedback = useMemo(
    () => (activeFeedbackRef ? (data?.items ?? []).find((x) => x.appId === activeFeedbackRef.appId && x.rowId === activeFeedbackRef.rowId) ?? null : null),
    [data?.items, activeFeedbackRef],
  )
  const reset = () => { setStage(undefined); setJiraFilter('all'); setQ(''); setFrom(''); setTo(''); setPage(0) }
  const dirty = !!(stage || jiraFilter !== 'all' || q || from || to)

  const buildDescription = (i: Item) => {
    const parts = [
      i.title,
      i.notes ? `\nNotes: ${i.notes}` : '',
      `\n---\nSmartsheet Feedback ID: ${i.id}`,
      `Application: ${i.app}${i.version ? ` (v${i.version})` : ''}`,
      i.submittedBy ? `Submitted by: ${i.submittedBy}` : '',
      i.country ? `Country: ${i.country}` : '',
      i.date ? `Date: ${i.date}` : '',
      i.link ? `Smartsheet Link: ${i.link}` : '',
    ]
    return parts.filter(Boolean).join('\n')
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          className="pb-0"
          title={vi ? 'Phản hồi khách hàng' : 'Customer Feedback'}
          description={vi ? 'Theo dõi feedback từ Smartsheet, tạo JIRA 1-click và đồng bộ trạng thái JIRA ↔ Smartsheet.' : 'Track Smartsheet feedback, create JIRA tickets in 1 click, and sync JIRA ↔ Smartsheet status.'}
        />
        <div className="flex items-center gap-2">
          {data?.fetchedAt && (
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {vi ? 'Lúc' : 'At'} {new Date(data.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          {allApps.length > 0 && (
            <Popover open={sheetMenuOpen} onOpenChange={openSheetMenu}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn(
                    'gap-1.5',
                    activeHiddenCount > 0 && 'border-primary/60 bg-primary/5 text-primary',
                  )}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>{vi ? 'Chọn sheet' : 'Sheets'}</span>
                  <span className="rounded-full bg-muted px-1.5 font-mono text-[11px] text-foreground">
                    {visibleSheetCount}/{allApps.length}
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 p-3">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">
                      {vi ? 'Smartsheet hiển thị' : 'Visible Smartsheets'}
                    </span>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setDraftHidden([])}
                        className="text-primary hover:underline"
                      >
                        {vi ? 'Chọn tất cả' : 'Select all'}
                      </button>
                      <span className="text-muted-foreground">·</span>
                      <button
                        type="button"
                        onClick={() => setDraftHidden(allApps.map((a) => a.sheetId))}
                        className="text-muted-foreground hover:text-foreground hover:underline"
                      >
                        {vi ? 'Bỏ chọn' : 'Clear'}
                      </button>
                    </div>
                  </div>
                  <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                    {allApps.map((s) => {
                      const checked = !draftHidden.includes(s.sheetId)
                      return (
                        <label
                          key={s.sheetId}
                          className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-xs hover:bg-muted/60"
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleDraftSheet(s.sheetId)}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-foreground">{s.name}</div>
                            <div className="font-mono text-[10px] text-muted-foreground">{s.sheetId}</div>
                          </div>
                        </label>
                      )
                    })}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {vi
                      ? 'Chỉ các sheet được chọn mới được tải từ Smartsheet API. Lựa chọn được lưu trên trình duyệt này.'
                      : 'Only selected sheets are fetched from Smartsheet API. Saved in this browser.'}
                  </p>
                  <div className="flex justify-end gap-2 border-t pt-2">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setSheetMenuOpen(false)}>
                      {vi ? 'Hủy' : 'Cancel'}
                    </Button>
                    <Button type="button" size="sm" onClick={applySheetSelection}>
                      {vi ? 'Áp dụng' : 'Apply'}
                    </Button>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>
      </div>

      {loading && !data ? (
        <LoadingState label={vi ? 'Đang tải feedback từ Smartsheet…' : 'Loading feedback from Smartsheet…'} />
      ) : error ? (
        <StatusMessage error={error} settingsHash="smartsheet" onRetry={() => load(false)} />
      ) : data?.error ? (
        <StatusMessage error={new ApiError(data.error, data.code ?? 'SMARTSHEET', 500)} settingsHash="smartsheet" onRetry={() => load(true)} />
      ) : (
        <>
          <div className="print-card space-y-4 rounded-lg bg-card p-5 shadow-sm">
            {allApps.length > 0 && visibleSheetCount === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
                <span>
                  {vi
                    ? 'Tất cả Smartsheet đang bị ẩn. Hãy chọn ít nhất 1 sheet để hiển thị phản hồi.'
                    : 'All Smartsheets are currently hidden. Enable at least one sheet to view feedback.'}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setHiddenSheetIds([])
                    setDraftHidden([])
                    writeHiddenSheetIds([])
                    syncPrefsPatch({ hiddenSheets: [] })
                    load(false, [])
                  }}
                >
                  {vi ? 'Hiện tất cả' : 'Show all'}
                </Button>
              </div>
            )}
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
                      <span className={cn('font-mono text-xl font-semibold', st.text)}>{counts[st.id].toLocaleString(vi ? 'vi-VN' : 'en-US')}</span>
                      <span className="font-mono text-xs text-muted-foreground">{total ? Math.round((counts[st.id] / total) * 1000) / 10 : 0}%</span>
                    </div>
                  </button>
                )
              })}
            </div>
            {(driftCount > 0 || missingJiraCount > 0) && (
              <div className="no-print flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
                {driftCount > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => { setJiraFilter((f) => (f === 'drift' ? 'all' : 'drift')); setPage(0) }}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium transition-colors',
                        jiraFilter === 'drift'
                          ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'border-amber-500/40 bg-amber-500/5 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300',
                      )}
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {vi ? `Lệch trạng thái JIRA ↔ Smartsheet (${driftCount})` : `JIRA ↔ Smartsheet drift (${driftCount})`}
                    </button>
                    <button
                      type="button"
                      disabled={!!syncProgress}
                      onClick={syncAllDrifted}
                      className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-2.5 py-1 font-medium text-white transition-colors hover:bg-amber-700 disabled:opacity-60"
                    >
                      {syncProgress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowRightLeft className="h-3.5 w-3.5" />}
                      {syncProgress
                        ? `${syncProgress.done}/${syncProgress.total}`
                        : (vi ? `Đồng bộ tất cả (${driftCount})` : `Sync All (${driftCount})`)}
                    </button>
                  </>
                )}
                {missingJiraCount > 0 && (
                  <button
                    type="button"
                    onClick={() => { setJiraFilter((f) => (f === 'missing' ? 'all' : 'missing')); setPage(0) }}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium transition-colors',
                      jiraFilter === 'missing'
                        ? 'border-primary bg-primary/15 text-primary'
                        : 'bg-background text-muted-foreground hover:border-primary hover:text-foreground',
                    )}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {vi ? `Chưa có JIRA (${missingJiraCount})` : `No JIRA ticket (${missingJiraCount})`}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="print-card space-y-3 rounded-lg bg-card p-3.5 shadow-sm sm:p-5">
            <div className="no-print flex flex-col gap-2 text-xs sm:flex-row sm:flex-wrap sm:items-end">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} aria-label={vi ? 'Tìm kiếm phản hồi' : 'Search feedback'} placeholder={vi ? 'Tìm ID, nội dung, người gửi, JIRA key…' : 'Search ID, text, submitter, JIRA key…'} className="h-9 w-full pl-8" />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-end">
                <label className="flex flex-col gap-1">
                  <span className="text-muted-foreground">{vi ? 'Từ ngày' : 'From'}</span>
                  <Input type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(0) }} className="h-9 w-full sm:w-40" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-muted-foreground">{vi ? 'Đến ngày' : 'To'}</span>
                  <Input type="date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(0) }} className="h-9 w-full sm:w-40" />
                </label>
              </div>
              <div className="flex items-center justify-between gap-2 sm:ml-auto">
                {dirty && (
                  <Button variant="ghost" size="sm" className="h-9" onClick={reset}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />{vi ? 'Xóa lọc' : 'Clear'}</Button>
                )}
                <button
                  type="button"
                  onClick={toggleCompact}
                  aria-pressed={compact}
                  title={compact ? (vi ? 'Chuyển sang mật độ thoáng' : 'Switch to comfortable density') : (vi ? 'Chuyển sang mật độ gọn' : 'Switch to compact density')}
                  className={cn(
                    'hidden h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors md:inline-flex',
                    compact ? 'border-primary/40 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <AlignJustify className="h-3.5 w-3.5" />
                  <span>{compact ? (vi ? 'Gọn' : 'Compact') : (vi ? 'Thoáng' : 'Comfort')}</span>
                </button>
                <span className="text-muted-foreground sm:pb-2">{filtered.length.toLocaleString(vi ? 'vi-VN' : 'en-US')} / {byApp.length.toLocaleString(vi ? 'vi-VN' : 'en-US')} {vi ? 'phản hồi' : 'feedback'}</span>
              </div>
            </div>

            {rows.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{vi ? 'Không có feedback phù hợp.' : 'No matching feedback.'}</p>
            ) : (
              <>
              {/* Mobile card list (< md) */}
              <div className="space-y-2.5 md:hidden">
                {rows.map((i) => {
                  const jira = getJira(i)
                  const driftTarget = getDriftTarget(i)
                  const rowSaving = saving === `${i.appId}-${i.rowId}`
                  return (
                    <article
                      key={`${i.appId}-${i.rowId}`}
                      className={cn(
                        'rounded-lg border border-border/70 bg-muted/15 p-3 text-xs shadow-sm',
                        driftTarget && 'border-amber-500/50 bg-amber-500/5',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="shrink-0 font-mono font-semibold text-muted-foreground">{i.id}</span>
                          <span className="truncate rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                            {i.app}
                          </span>
                          {i.version && <span className="shrink-0 font-mono text-[10px] text-muted-foreground">v{i.version}</span>}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <select
                            value={i.stage}
                            disabled={rowSaving || !!syncProgress}
                            onChange={(e) => changeStatus(i, e.target.value as FeedbackStatus)}
                            aria-label={vi ? 'Đổi trạng thái' : 'Change status'}
                            className={cn('h-7 cursor-pointer rounded px-2 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60', FEEDBACK_STATUSES.find((x) => x.id === i.stage)?.soft)}
                          >
                            {FEEDBACK_STATUSES.map((st) => <option key={st.id} value={st.id} className="bg-card text-foreground">{st.label[lang]}</option>)}
                          </select>
                          {rowSaving && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setActiveFeedbackRef({ appId: i.appId, rowId: i.rowId })}
                        className="mt-2 block w-full text-left focus:outline-none"
                      >
                        <div className="line-clamp-2 text-[13px] font-semibold leading-snug text-foreground">
                          {i.title || '—'}
                        </div>
                        {i.notes && (
                          <div className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {i.notes}
                          </div>
                        )}
                      </button>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-2">
                        {i.jiraKey ? (
                          <button
                            type="button"
                            onClick={() => setDetailKey(i.jiraKey)}
                            className="inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5 font-mono text-[11px] font-semibold text-primary hover:border-primary"
                          >
                            {i.jiraKey}
                            <PanelRightOpen className="h-3 w-3" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setCreateTarget(i)}
                            className="inline-flex items-center gap-1 rounded border border-dashed border-primary/50 bg-primary/5 px-2 py-0.5 text-[11px] font-medium text-primary"
                          >
                            <Plus className="h-3 w-3" />
                            {vi ? 'Tạo JIRA' : 'Create JIRA'}
                          </button>
                        )}
                        {jira && (
                          <span className={cn('inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium', statusColor(jira.status, jira.statusCategory))}>
                            {jira.status}
                          </span>
                        )}
                        {driftTarget && (
                          <button
                            type="button"
                            disabled={rowSaving}
                            onClick={() => changeStatus(i, driftTarget)}
                            className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                          >
                            <ArrowRightLeft className="h-2.5 w-2.5" />
                            {vi ? 'Đồng bộ' : 'Sync'}
                          </button>
                        )}
                        {i.attachments.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            <Paperclip className="h-2.5 w-2.5" />
                            {i.attachments.length}
                          </span>
                        )}
                        <span className="ml-auto truncate text-[11px] text-muted-foreground">
                          {i.submittedBy ? `${i.submittedBy.split('@')[0]} · ` : ''}{i.date ? fmtVN(i.date) : ''}
                        </span>
                      </div>
                    </article>
                  )
                })}
              </div>

              <div className="hidden max-h-[72vh] overflow-auto rounded-md border border-border/60 md:block">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-card/95 text-xs text-muted-foreground shadow-[inset_0_-1px_0_0_hsl(var(--border))] backdrop-blur-sm">
                    <tr>
                      <th className="w-28 py-2 pl-2.5 pr-3 font-medium">ID</th>
                      <th className="py-2 pr-3 font-medium">{vi ? 'Nội dung & Ứng dụng' : 'Feedback & App'}</th>
                      <th className="w-36 py-2 pr-3 font-medium">{vi ? 'Trạng thái' : 'Status'}</th>
                      <th className="w-48 py-2 pr-3 font-medium">{vi ? 'Người gửi & Ngày' : 'Submitter & Date'}</th>
                      <th className="w-44 py-2 pr-3 font-medium">{vi ? 'JIRA & Đồng bộ' : 'JIRA & Sync'}</th>
                      <th className="w-40 py-2 pr-2.5 font-medium">{vi ? 'Đính kèm' : 'Attachments'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((i) => {
                      const jira = getJira(i)
                      const driftTarget = getDriftTarget(i)
                      const rowSaving = saving === `${i.appId}-${i.rowId}`
                      const safeItemLink = safeHttpUrl(i.link)
                      const safeAppLink = safeHttpUrl(appUrl.get(i.appId))
                      const isRowActive =
                        (activeFeedbackRef?.appId === i.appId && activeFeedbackRef?.rowId === i.rowId) ||
                        (!!detailKey && !!i.jiraKey && detailKey === i.jiraKey)
                      const cellPy = compact ? 'py-1.5' : 'py-2.5'
                      return (
                        <tr
                          key={`${i.appId}-${i.rowId}`}
                          className={cn(
                            'group border-b border-border/50 align-top transition-colors last:border-0 hover:bg-muted/40',
                            driftTarget && 'bg-amber-500/5',
                            isRowActive && 'bg-primary/10 ring-1 ring-inset ring-primary/35',
                          )}
                        >
                          <td className={cn('whitespace-nowrap pl-2.5 pr-3 font-mono text-xs text-muted-foreground', cellPy)}>
                            {safeItemLink ? (
                              <a href={safeItemLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-primary hover:underline" title={vi ? 'Mở trong Smartsheet' : 'Open in Smartsheet'}>
                                {i.id}<ExternalLink className="h-3 w-3" />
                              </a>
                            ) : i.id}
                          </td>
                          <td className={cn('max-w-lg pr-3', cellPy)}>
                            <button
                              type="button"
                              onClick={() => setActiveFeedbackRef({ appId: i.appId, rowId: i.rowId })}
                              className="group/fb block w-full rounded -mx-1 px-1 py-0.5 text-left transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              title={vi ? 'Nhấn để xem toàn bộ feedback' : 'Click to view full feedback'}
                            >
                              <div className={cn('font-medium leading-snug group-hover/fb:text-primary', compact ? 'line-clamp-1' : 'line-clamp-2')}>{i.title || '—'}</div>
                              {i.notes && <div className={cn('mt-0.5 text-xs text-muted-foreground', compact ? 'line-clamp-1' : 'line-clamp-2')}>{i.notes}</div>}
                            </button>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                              {safeAppLink ? (
                                <a href={safeAppLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 rounded bg-primary/10 px-1.5 py-0.5 font-medium text-primary hover:underline" title={safeAppLink}>
                                  {i.app}<ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              ) : (
                                <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground/80">{i.app}</span>
                              )}
                              {i.type && <span>· {i.type}</span>}
                              {i.version && <span className="font-mono">· v{i.version}</span>}
                              <div className="no-print ml-auto inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setActiveFeedbackRef({ appId: i.appId, rowId: i.rowId, mode: 'assign' })}
                                  title={vi ? 'Assign email nhờ thành viên hỗ trợ trả lời' : 'Assign feedback via email'}
                                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                                >
                                  <UserPlus className="h-3 w-3" />
                                  Assign
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setActiveFeedbackRef({ appId: i.appId, rowId: i.rowId, mode: 'reply' })}
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary transition-opacity hover:bg-primary/10',
                                    i.title.length > 110 || i.notes.length > 110 ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
                                  )}
                                >
                                  <PanelRightOpen className="h-3 w-3" />
                                  {vi ? 'Xem đầy đủ' : 'View full'}
                                </button>
                              </div>
                            </div>
                          </td>
                          <td className={cn('whitespace-nowrap pr-3', cellPy)}>
                            <span className="inline-flex items-center gap-1.5">
                              <select
                                value={i.stage}
                                disabled={rowSaving || !!syncProgress}
                                onChange={(e) => changeStatus(i, e.target.value as FeedbackStatus)}
                                title={i.status ? `Smartsheet: ${i.status}` : undefined}
                                aria-label={vi ? 'Đổi trạng thái' : 'Change status'}
                                className={cn('cursor-pointer rounded px-1.5 py-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60', FEEDBACK_STATUSES.find((x) => x.id === i.stage)?.soft)}
                              >
                                {FEEDBACK_STATUSES.map((st) => <option key={st.id} value={st.id} className="bg-card text-foreground">{st.label[lang]}</option>)}
                              </select>
                              {rowSaving && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                            </span>
                          </td>
                          <td className={cn('pr-3 text-xs', cellPy)}>
                            <div className="break-words font-medium text-foreground/90">{i.submittedBy || '—'}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                              {i.date && <span>{fmtVN(i.date)}</span>}
                              {i.country && i.country !== '---' && (
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">{i.country}</span>
                              )}
                            </div>
                          </td>
                          <td className={cn('whitespace-nowrap pr-3', cellPy)}>
                            {i.jiraKey ? (
                              <div className="flex flex-col items-start gap-1">
                                <div className="flex items-center gap-1">
                                  {data?.baseUrl ? <IssueKeyLink baseUrl={data.baseUrl} issueKey={i.jiraKey} /> : <span className="font-mono text-xs">{i.jiraKey}</span>}
                                  <button
                                    type="button"
                                    onClick={() => setDetailKey(i.jiraKey)}
                                    title={vi ? 'Xem chi tiết & comment' : 'View details & comments'}
                                    aria-label={vi ? `Xem chi tiết ${i.jiraKey}` : `View details ${i.jiraKey}`}
                                    className="no-print rounded p-0.5 text-muted-foreground opacity-70 transition-opacity hover:bg-muted hover:text-primary group-hover:opacity-100"
                                  >
                                    <PanelRightOpen className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                {jira && (
                                  <span className={cn('inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium', statusColor(jira.status, jira.statusCategory))}>
                                    {jira.status}
                                  </span>
                                )}
                                {driftTarget && (
                                  <button
                                    type="button"
                                    disabled={rowSaving}
                                    onClick={() => changeStatus(i, driftTarget)}
                                    title={vi ? 'Đồng bộ trạng thái Smartsheet theo JIRA' : 'Sync Smartsheet status to match JIRA'}
                                    className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
                                  >
                                    <ArrowRightLeft className="h-2.5 w-2.5" />
                                    {vi ? `Đồng bộ → ${FEEDBACK_STATUSES.find((s) => s.id === driftTarget)?.label.vi}` : `Sync → ${FEEDBACK_STATUSES.find((s) => s.id === driftTarget)?.label.en}`}
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="flex flex-col items-start gap-1">
                                <button
                                  type="button"
                                  onClick={() => setCreateTarget(i)}
                                  className="inline-flex items-center gap-1 rounded-md border border-dashed border-primary/50 bg-primary/5 px-2 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/15"
                                >
                                  <Plus className="h-3 w-3" />
                                  {vi ? 'Tạo JIRA' : 'Create JIRA'}
                                </button>
                                <Popover
                                  open={linkingRowKey === `${i.appId}-${i.rowId}`}
                                  onOpenChange={(open) => setLinkingRowKey(open ? `${i.appId}-${i.rowId}` : null)}
                                >
                                  <PopoverTrigger asChild>
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                                    >
                                      <Link2 className="h-3 w-3" />
                                      {vi ? 'Gắn key' : 'Link key'}
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent align="start" className="w-72 space-y-2 p-3">
                                    <div className="text-xs font-medium text-foreground">
                                      {vi ? `Gắn JIRA có sẵn cho ${i.id}` : `Link existing JIRA to ${i.id}`}
                                    </div>
                                    <LinkJiraForm
                                      appId={i.appId}
                                      rowId={i.rowId}
                                      vi={vi}
                                      onLinked={(res) => {
                                        handleJiraLinked(i, res)
                                        setLinkingRowKey(null)
                                      }}
                                      onCancel={() => setLinkingRowKey(null)}
                                    />
                                  </PopoverContent>
                                </Popover>
                              </div>
                            )}
                          </td>
                          <td className={cn('pr-2.5 text-xs', cellPy)}>
                            {i.attachments.length === 0 ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <ul className="space-y-0.5">
                                {i.attachments.map((a) => (
                                  <li key={a.id}>
                                    <a href={`/api/feedback/attachment?app=${encodeURIComponent(i.appId)}&id=${a.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-[200px] items-center gap-1 text-primary hover:underline" title={a.name}>
                                      <Paperclip className="h-3 w-3 shrink-0" />
                                      <span className="truncate">{a.name}</span>
                                    </a>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}

            {pages > 1 && (
              <div className="no-print flex items-center justify-between border-t pt-3 text-xs text-muted-foreground">
                <span>{vi ? `Trang ${cur + 1} / ${pages}` : `Page ${cur + 1} of ${pages}`}</span>
                <div className="flex gap-1.5">
                  <Button variant="outline" size="sm" disabled={cur === 0} onClick={() => setPage(cur - 1)}>{vi ? 'Trước' : 'Prev'}</Button>
                  <Button variant="outline" size="sm" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>{vi ? 'Sau' : 'Next'}</Button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      <CreateJiraModal
        open={!!createTarget}
        onClose={() => setCreateTarget(null)}
        lang={lang}
        defaultSummary={createTarget ? `[${createTarget.app}] ${createTarget.title}`.slice(0, 200) : ''}
        defaultDescription={createTarget ? buildDescription(createTarget) : ''}
        defaultIssueType={createTarget?.type && /bug|defect|error/i.test(createTarget.type) ? 'Bug' : 'Task'}
        endpoint="/api/feedback/create-jira"
        extraBody={createTarget ? { appId: createTarget.appId, rowId: createTarget.rowId } : undefined}
        title={createTarget ? (vi ? `Tạo JIRA từ Feedback ${createTarget.id}` : `Create JIRA from Feedback ${createTarget.id}`) : undefined}
        onCreated={({ key, smartsheetUpdated }) => {
          if (!createTarget || smartsheetUpdated === false) return
          setData((d) =>
            d
              ? {
                  ...d,
                  items: d.items.map((x) => (x.appId === createTarget.appId && x.rowId === createTarget.rowId ? { ...x, jiraKey: key } : x)),
                  jiraStatuses: {
                    ...(d.jiraStatuses ?? {}),
                    [key.toUpperCase()]: { status: 'Open', statusCategory: 'new', stage: 'open', summary: createTarget.title },
                  },
                }
              : d,
          )
        }}
      />
      <FeedbackDetailDrawer
        item={activeFeedback}
        items={filtered}
        baseUrl={data?.baseUrl ?? ''}
        replyCc={data?.replyCc}
        teamEmails={data?.teamEmails}
        initialEmailMode={activeFeedbackRef?.mode ?? 'reply'}
        jiraInfo={activeFeedback ? getJira(activeFeedback) : undefined}
        driftTarget={activeFeedback ? getDriftTarget(activeFeedback) : null}
        saving={!!activeFeedback && saving === `${activeFeedback.appId}-${activeFeedback.rowId}`}
        syncBusy={!!syncProgress}
        lang={lang}
        onClose={() => setActiveFeedbackRef(null)}
        onSelectItem={(next) => setActiveFeedbackRef((prev) => ({ appId: next.appId, rowId: next.rowId, mode: prev?.mode ?? 'reply' }))}
        onChangeStatus={(target, next) => changeStatus(target, next)}
        onCreateJira={(target) => setCreateTarget(target)}
        onJiraLinked={handleJiraLinked}
        onOpenJiraDrawer={(key) => setDetailKey(key)}
      />
      <IssueDetailDrawer issueKey={detailKey} onClose={() => setDetailKey(null)} lang={lang} />
    </div>
  )
}
