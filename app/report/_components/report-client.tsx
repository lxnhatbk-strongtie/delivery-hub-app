'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bookmark, ChevronLeft, ChevronRight, ChevronsUpDown, Clock, Search, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layouts/page-header'
import { Button } from '@/components/ui/button'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { useLanguage } from '@/components/language-provider'
import { fetchJson, Project, Settings } from '@/lib/api-client'
import { formatTimeShort, formatTimestamp } from '@/lib/format'
import { cn } from '@/lib/utils'
import { addDays, fmtVN, isoWeek, parseYmd, todayVN, toYmd, weekStart } from '@/lib/week'
import { ReportView, Report } from './report-view'
import type { IssueRowData } from '@/components/issue-table'
import { updateReportIssue } from './report-status-update'
import { ReleasePair, ReleasePicker, loadProjectVersions, pickDefault } from './release-picker'

export type Mode = 'week' | 'month' | 'release'
type ReportPreset = {
  id: string
  name: string
  mode: Mode
  projects: string[]
  pairs: ReleasePair[]
}
const RELEASE_SELECTION_KEY = 'jira-release-report-selection'
const PRESETS_KEY = 'delivery-hub-report-presets'

function monthStart(ymd: string): string {
  const d = parseYmd(ymd) ?? new Date()
  return toYmd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)))
}
function shiftMonth(ymd: string, n: number): string {
  const d = parseYmd(ymd) ?? new Date()
  return toYmd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)))
}

export function ReportClient({ initialProjects, initialStart, initialMode, initialReleases }: { initialProjects: string[]; initialStart: string | null; initialMode: Mode; initialReleases: ReleasePair[] }) {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [projects, setProjects] = useState<Project[]>([])
  const [selected, setSelected] = useState<string[]>(initialProjects)
  const [mode, setMode] = useState<Mode>(initialMode)
  const [start, setStart] = useState<string | null>(null)
  const [pairs, setPairs] = useState<ReleasePair[]>(initialReleases)
  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [setupError, setSetupError] = useState<unknown>(null)
  const [pickerQuery, setPickerQuery] = useState('')
  const [selectionReady, setSelectionReady] = useState(false)
  const [presets, setPresets] = useState<ReportPreset[]>([])
  const [presetsOpen, setPresetsOpen] = useState<'mobile' | 'desktop' | null>(null)
  const [presetName, setPresetName] = useState('')
  const [autoRefreshMin, setAutoRefreshMin] = useState<number>(0)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const selectionEdited = useRef(false)
  const storageAvailable = useRef(true)
  const statusTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  useEffect(() => {
    const timers = statusTimers.current
    return () => { timers.forEach(clearTimeout); timers.clear() }
  }, [])

  useEffect(() => {
    if (!mobileFiltersOpen) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileFiltersOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [mobileFiltersOpen])

  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (!alive) return
      let restored = false
      try {
        const saved = sessionStorage.getItem(RELEASE_SELECTION_KEY)
        if (saved !== null && initialProjects.length === 0 && initialReleases.length === 0) {
          const parsed: unknown = JSON.parse(saved)
          if (!Array.isArray(parsed) || !parsed.every((item) => item && typeof item.project === 'string' && typeof item.version === 'string')) {
            throw new Error('Invalid release report selection')
          }
          setPairs(parsed)
          restored = true
        }
      } catch (e) {
        storageAvailable.current = false
        console.error('Unable to restore release report selection', e)
        toast.error(vi ? 'Không thể khôi phục lựa chọn báo cáo release.' : 'Unable to restore the release report selection.')
      }
      setSelectionReady(true)
      setStart(initialStart && /^\d{4}-\d{2}-\d{2}$/.test(initialStart) ? initialStart : todayVN())
      Promise.all([
        fetchJson<Settings>('/api/settings').catch(() => null),
        fetchJson<{ projects: Project[] }>('/api/jira/projects?scope=all'),
      ])
        .then(([s, p]) => {
          if (!alive) return
          setProjects(p?.projects ?? [])
          const pinned = s?.pinnedProjects ?? []
          if (initialProjects.length === 0 && pinned.length > 0) setSelected(pinned)
          if (initialReleases.length === 0 && !restored && !selectionEdited.current) {
            const keys = initialProjects.length > 0 ? initialProjects : pinned
            if (keys.length > 0) {
              setPairs((cur) => selectionEdited.current ? cur : keys.map((k) => ({ project: k, version: '' })))
              Promise.all(keys.map((k) => loadProjectVersions(k).then((pv) => ({ project: k, version: pickDefault(pv) })).catch(() => ({ project: k, version: '' }))))
                .then((res) => { if (alive) setPairs((cur) => cur.map((c) => (c.version ? c : res.find((r) => r.project === c.project) ?? c))) })
            }
          }
        })
        .catch((e) => { if (alive) setSetupError(e) })
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialProjects.length, initialStart])

  useEffect(() => {
    if (!selectionReady || !storageAvailable.current) return
    try {
      sessionStorage.setItem(RELEASE_SELECTION_KEY, JSON.stringify(pairs))
    } catch (e) {
      storageAvailable.current = false
      console.error('Unable to save release report selection', e)
      toast.error(vi ? 'Không thể lưu lựa chọn báo cáo release.' : 'Unable to save the release report selection.')
    }
  }, [pairs, selectionReady, vi])

  const periodStart = start ? (mode === 'month' ? monthStart(start) : weekStart(start)) : null

  const validPairs = useMemo(() => pairs.filter((p) => p.project && p.version), [pairs])
  const pairsKey = validPairs.map((p) => `${p.project}::${p.version}`).join('|')

  const generate = useCallback(async (refresh = false) => {
    if (mode === 'release' ? !selectionReady || pairsKey === '' : (selected.length === 0 || !periodStart)) return
    setLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams({ mode })
      if (refresh) qs.set('refresh', '1')
      if (mode === 'release') pairsKey.split('|').forEach((r) => qs.append('rel', r))
      else {
        qs.set('projects', selected.join(','))
        if (periodStart) qs.set('start', periodStart)
      }
      setReport(await fetchJson<Report>(`/api/jira/report?${qs.toString()}`))
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [selected, mode, pairsKey, periodStart, selectionReady])

  useEffect(() => {
    let alive = true
    queueMicrotask(() => { if (alive) void generate() })
    return () => { alive = false }
  }, [generate])

  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (!alive) return
      try {
        const raw = localStorage.getItem(PRESETS_KEY)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) setPresets(parsed)
        }
      } catch {
        // ignore storage errors
      }
    })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!autoRefreshMin) return
    const id = setInterval(() => { generate(true) }, autoRefreshMin * 60_000)
    return () => clearInterval(id)
  }, [autoRefreshMin, generate])

  const persistPresets = (next: ReportPreset[]) => {
    setPresets(next)
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(next)) } catch {}
  }

  const savePreset = () => {
    const name = presetName.trim()
    if (!name) return
    const next: ReportPreset = {
      id: `${Date.now()}`,
      name,
      mode,
      projects: selected,
      pairs: validPairs,
    }
    persistPresets([next, ...presets].slice(0, 20))
    setPresetName('')
    toast.success(vi ? `Đã lưu bộ lọc "${name}".` : `Saved preset "${name}".`)
  }

  const applyPreset = (p: ReportPreset) => {
    selectionEdited.current = true
    setMode(p.mode)
    if (p.mode === 'release') setPairs(p.pairs)
    else setSelected(p.projects)
    setPresetsOpen(null)
    setMobileFiltersOpen(false)
    toast.success(vi ? `Đã mở "${p.name}".` : `Loaded "${p.name}".`)
  }

  const deletePreset = (id: string) => {
    persistPresets(presets.filter((p) => p.id !== id))
  }

  const names = useMemo(() => new Map(projects.map((p) => [p.key, p.name])), [projects])
  const filteredProjects = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase()
    const list = q ? projects.filter((p) => p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)) : projects
    return [...list].sort((a, b) => Number(selected.includes(b.key)) - Number(selected.includes(a.key))).slice(0, 200)
  }, [projects, pickerQuery, selected])

  const toggle = (key: string) => setSelected((s) => (s.includes(key) ? s.filter((k) => k !== key) : [...s, key]))

  const onIssueSaved = (reportId: string, key: string, patch: Partial<IssueRowData>) => {
    const { status, stage, ...other } = patch
    if (Object.keys(other).length) {
      const now = new Date().toISOString()
      setReport((current) => current?.generatedAt === reportId ? updateReportIssue(current, key, other, now) : current)
    }
    if (status === undefined || stage === undefined) return
    const previous = statusTimers.current.get(key)
    if (previous) clearTimeout(previous)
    const timer = setTimeout(() => {
      statusTimers.current.delete(key)
      const now = new Date().toISOString()
      setReport((current) => current?.generatedAt === reportId ? updateReportIssue(current, key, { status, stage }, now) : current)
    }, 3_000)
    statusTimers.current.set(key, timer)
  }

  const label = selected.length === 0
    ? (vi ? 'Chọn dự án...' : 'Select projects...')
    : selected.length <= 3 ? selected.join(', ') : `${selected.slice(0, 3).join(', ')} +${selected.length - 3}`

  const modes: { id: Mode; label: string }[] = [
    { id: 'release', label: vi ? 'Theo release' : 'By release' },
    { id: 'week', label: vi ? 'Theo tuần' : 'Weekly' },
    { id: 'month', label: vi ? 'Theo tháng' : 'Monthly' },
  ]

  const activeFilterCount = mode === 'release' ? validPairs.length : selected.length
  const periodLabelShort = periodStart
    ? mode === 'month'
      ? (vi ? `Tháng ${Number(periodStart.slice(5, 7))}/${periodStart.slice(0, 4)}` : `${periodStart.slice(5, 7)}/${periodStart.slice(0, 4)}`)
      : (vi ? `Tuần ${isoWeek(periodStart)}` : `W${isoWeek(periodStart)}`)
    : '—'
  const mobileSummary = mode === 'release'
    ? validPairs.length === 0
      ? (vi ? 'Chưa chọn release' : 'No release selected')
      : validPairs.length === 1
        ? `${validPairs[0].project}: ${validPairs[0].version}`
        : `${validPairs[0].project}: ${validPairs[0].version} +${validPairs.length - 1}`
    : `${periodLabelShort} · ${selected.length > 0 ? label : (vi ? 'Chưa chọn dự án' : 'No projects')}`

  useGlobalRefresh(() => {
    const canRun = mode === 'release' ? validPairs.length > 0 : selected.length > 0
    if (canRun) void generate(true)
  })

  const renderPresetsPopover = (scope: 'mobile' | 'desktop', align: 'start' | 'end' = 'end') => (
    <Popover open={presetsOpen === scope} onOpenChange={(next) => setPresetsOpen(next ? scope : null)}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs sm:h-8">
          <Bookmark className="h-3.5 w-3.5" />
          {vi ? 'Bộ lọc đã lưu' : 'Presets'}
          {presets.length > 0 && <span className="rounded-full bg-muted px-1.5 font-mono text-[10px]">{presets.length}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-3" align={align}>
        <div className="space-y-2.5 text-xs">
          <div className="font-semibold">{vi ? 'Lưu cấu hình báo cáo hiện tại' : 'Save current report view'}</div>
          <div className="flex gap-1.5">
            <Input
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') savePreset() }}
              aria-label={vi ? 'Tên bộ lọc báo cáo' : 'Report preset name'}
              placeholder={vi ? 'VD: Release tháng này...' : 'e.g. Monthly release...'}
              className="h-8 text-xs"
            />
            <Button type="button" size="sm" className="h-8 shrink-0" onClick={savePreset} disabled={!presetName.trim() || (mode === 'release' ? validPairs.length === 0 : selected.length === 0)}>
              {vi ? 'Lưu' : 'Save'}
            </Button>
          </div>
          <div className="border-t pt-2">
            {presets.length === 0 ? (
              <p className="py-2 text-center text-muted-foreground">{vi ? 'Chưa có bộ lọc nào được lưu.' : 'No saved presets yet.'}</p>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-y-auto">
                {presets.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-1 rounded px-2 py-1.5 hover:bg-accent">
                    <button type="button" onClick={() => applyPreset(p)} className="min-w-0 flex-1 text-left">
                      <div className="truncate font-medium">{p.name}</div>
                      <div className="truncate text-[10px] text-muted-foreground">
                        {p.mode === 'release'
                          ? p.pairs.map((x) => `${x.project}:${x.version}`).join(', ')
                          : `${p.mode === 'month' ? (vi ? 'Tháng' : 'Monthly') : (vi ? 'Tuần' : 'Weekly')} · ${p.projects.join(', ')}`}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePreset(p.id)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                      title={vi ? 'Xóa' : 'Delete'}
                      aria-label={vi ? `Xóa bộ lọc ${p.name}` : `Delete preset ${p.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )

  const renderProjectPicker = () => (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-10 w-full justify-between md:h-9 md:w-72" aria-label={vi ? 'Chọn dự án' : 'Select projects'}>
          <span className="truncate">{label}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <div className="relative border-b p-2">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={pickerQuery} onChange={(e) => setPickerQuery(e.target.value)} placeholder={vi ? 'Tìm dự án...' : 'Search projects...'} className="pl-8" />
        </div>
        <div className="max-h-72 overflow-y-auto p-1">
          {setupError ? (
            <p className="p-3 text-xs text-muted-foreground">{vi ? 'Không tải được danh sách dự án.' : 'Failed to load projects.'}</p>
          ) : filteredProjects.length === 0 ? (
            <p className="p-3 text-xs text-muted-foreground">{vi ? 'Không có dự án phù hợp.' : 'No matching projects.'}</p>
          ) : filteredProjects.map((p) => (
            <label key={p.key} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
              <Checkbox checked={selected.includes(p.key)} onCheckedChange={() => toggle(p.key)} />
              <span className="font-mono text-xs text-muted-foreground">{p.key}</span>
              <span className="truncate">{p.name}</span>
            </label>
          ))}
        </div>
        {selected.length > 0 && (
          <div className="border-t p-2">
            <Button variant="ghost" size="sm" className="w-full" onClick={() => setSelected([])}>{vi ? 'Bỏ chọn tất cả' : 'Clear selection'}</Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )

  return (
    <div className="mx-auto w-full max-w-[1920px] space-y-5">
      <div className="no-print">
        <PageHeader
          className="pb-3"
          title={vi ? 'Báo cáo' : 'Report'}
          description={vi
            ? 'Tổng hợp tiến độ theo tuần, tháng hoặc theo release: Analysis & Estimation → Ready to Dev → In Development → Ready to QA → In QA → Ready to UAT → In UAT → Done.'
            : 'Progress by week, month, or release: Analysis & Estimation → Ready to Dev → In Development → Ready to QA → In QA → Ready to UAT → In UAT → Done.'}
        />
      </div>

      {/* Mobile compact filter bar (< md) */}
      <div className="no-print flex items-center gap-2 rounded-lg bg-card p-2.5 shadow-sm md:hidden">
        <button
          type="button"
          onClick={() => setMobileFiltersOpen(true)}
          className="min-w-0 flex-1 text-left focus:outline-none"
          aria-label={vi ? 'Mở bộ lọc báo cáo' : 'Open report filters'}
        >
          <div className="flex items-center gap-1.5">
            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
              {modes.find((m) => m.id === mode)?.label}
            </span>
            {report?.generatedAt && (
              <span className="text-[10px] text-muted-foreground">
                {formatTimeShort(report.generatedAt, lang)}
              </span>
            )}
          </div>
          <div className="mt-0.5 truncate text-xs font-medium text-foreground">
            {mobileSummary}
          </div>
        </button>
        {mode !== 'release' && (
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              aria-label={vi ? 'Kỳ trước' : 'Previous period'}
              onClick={() => periodStart && setStart(mode === 'month' ? shiftMonth(periodStart, -1) : addDays(periodStart, -7))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              aria-label={vi ? 'Kỳ sau' : 'Next period'}
              onClick={() => periodStart && setStart(mode === 'month' ? shiftMonth(periodStart, 1) : addDays(periodStart, 7))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setMobileFiltersOpen(true)}
          className="h-9 shrink-0 gap-1.5 px-2.5 text-xs"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>{vi ? 'Bộ lọc' : 'Filters'}</span>
          {activeFilterCount > 0 && (
            <span className="rounded-full bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-primary">
              {activeFilterCount}
            </span>
          )}
        </Button>
      </div>

      {/* Mobile Filter Bottom Sheet (< md) */}
      {mobileFiltersOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-[1px] md:hidden"
          onClick={() => setMobileFiltersOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={vi ? 'Bộ lọc báo cáo' : 'Report filters'}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-card shadow-2xl"
          >
            <div className="flex shrink-0 flex-col border-b px-4 pb-3 pt-2.5">
              <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-muted-foreground/30" />
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{vi ? 'Bộ lọc báo cáo' : 'Report filters'}</h2>
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen(false)}
                  aria-label={vi ? 'Đóng' : 'Close'}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {vi ? 'Chế độ xem' : 'Report mode'}
                </div>
                <div className="grid grid-cols-3 rounded-lg bg-muted/70 p-1" role="tablist">
                  {modes.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={mode === m.id}
                      onClick={() => setMode(m.id)}
                      className={cn(
                        'rounded-md px-2 py-2 text-xs font-medium transition-colors',
                        mode === m.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {mode === 'release' ? (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {vi ? 'Dự án & Fix Version' : 'Projects & Fix Versions'}
                  </div>
                  {selectionReady && (
                    <ReleasePicker
                      pairs={pairs}
                      projects={projects}
                      lang={lang}
                      onChange={(value) => { selectionEdited.current = true; setPairs(value) }}
                    />
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {vi ? 'Dự án' : 'Projects'}
                    </div>
                    {renderProjectPicker()}
                  </div>
                  <div>
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {mode === 'month' ? (vi ? 'Tháng' : 'Month') : (vi ? 'Tuần' : 'Week')}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-9 w-9 shrink-0"
                        aria-label={vi ? 'Kỳ trước' : 'Previous period'}
                        onClick={() => periodStart && setStart(mode === 'month' ? shiftMonth(periodStart, -1) : addDays(periodStart, -7))}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <div className="min-w-0 flex-1 text-center text-xs">
                        {periodStart ? (
                          mode === 'month' ? (
                            <span className="font-semibold">{vi ? `Tháng ${Number(periodStart.slice(5, 7))}/${periodStart.slice(0, 4)}` : `${periodStart.slice(5, 7)}/${periodStart.slice(0, 4)}`}</span>
                          ) : (
                            <>
                              <span className="font-semibold">{vi ? `Tuần ${isoWeek(periodStart)}` : `Week ${isoWeek(periodStart)}`}</span>
                              <span className="block text-[11px] text-muted-foreground">{fmtVN(periodStart)} – {fmtVN(addDays(periodStart, 6))}</span>
                            </>
                          )
                        ) : '—'}
                      </div>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-9 w-9 shrink-0"
                        aria-label={vi ? 'Kỳ sau' : 'Next period'}
                        onClick={() => periodStart && setStart(mode === 'month' ? shiftMonth(periodStart, 1) : addDays(periodStart, 7))}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      {mode === 'month' ? (
                        <Input
                          type="month"
                          value={periodStart ? periodStart.slice(0, 7) : ''}
                          onChange={(e) => e.target.value && setStart(`${e.target.value}-01`)}
                          className="h-10 flex-1"
                          aria-label={vi ? 'Chọn tháng' : 'Pick a month'}
                        />
                      ) : (
                        <Input
                          type="date"
                          value={periodStart ?? ''}
                          onChange={(e) => e.target.value && setStart(e.target.value)}
                          className="h-10 flex-1"
                          aria-label={vi ? 'Chọn ngày trong tuần' : 'Pick a date in the week'}
                        />
                      )}
                      <Button variant="outline" size="sm" className="h-10 shrink-0" onClick={() => setStart(todayVN())}>
                        {mode === 'month' ? (vi ? 'Tháng này' : 'This month') : (vi ? 'Tuần này' : 'This week')}
                      </Button>
                    </div>
                  </div>
                </>
              )}

              <div className="border-t pt-3">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {vi ? 'Tùy chọn' : 'Options'}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {renderPresetsPopover('mobile', 'start')}
                  <label className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs text-muted-foreground" title={vi ? 'Tự động làm mới báo cáo' : 'Auto-refresh report'}>
                    <Clock className="h-3.5 w-3.5" />
                    <select
                      value={autoRefreshMin}
                      onChange={(e) => setAutoRefreshMin(Number(e.target.value))}
                      className="bg-transparent text-xs font-medium text-foreground focus:outline-none"
                      aria-label={vi ? 'Tự động làm mới' : 'Auto-refresh'}
                    >
                      <option value={0} className="bg-card text-foreground">{vi ? 'Tự làm mới: Tắt' : 'Auto: Off'}</option>
                      <option value={5} className="bg-card text-foreground">{vi ? '5 phút' : '5m'}</option>
                      <option value={15} className="bg-card text-foreground">{vi ? '15 phút' : '15m'}</option>
                    </select>
                  </label>
                </div>
              </div>
            </div>

            <div className="shrink-0 border-t bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <Button type="button" className="h-10 w-full" onClick={() => setMobileFiltersOpen(false)}>
                {vi ? 'Xong' : 'Done'}
              </Button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Desktop inline filter bar (md+) */}
      <div className="no-print hidden flex-col gap-3 rounded-lg bg-card p-4 shadow-sm md:flex">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg bg-muted/70 p-1" role="tablist">
            {modes.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={mode === m.id}
                onClick={() => setMode(m.id)}
                className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', mode === m.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {renderPresetsPopover('desktop', 'end')}

            <label className="inline-flex h-8 items-center gap-1 rounded-md border bg-background px-2 text-xs text-muted-foreground" title={vi ? 'Tự động làm mới báo cáo' : 'Auto-refresh report'}>
              <Clock className="h-3.5 w-3.5" />
              <select
                value={autoRefreshMin}
                onChange={(e) => setAutoRefreshMin(Number(e.target.value))}
                className="bg-transparent text-xs font-medium text-foreground focus:outline-none"
                aria-label={vi ? 'Tự động làm mới' : 'Auto-refresh'}
              >
                <option value={0} className="bg-card text-foreground">{vi ? 'Tự làm mới: Tắt' : 'Auto: Off'}</option>
                <option value={5} className="bg-card text-foreground">{vi ? '5 phút' : '5m'}</option>
                <option value={15} className="bg-card text-foreground">{vi ? '15 phút' : '15m'}</option>
              </select>
            </label>

            {report?.generatedAt && (
              <span className="hidden text-xs text-muted-foreground sm:inline" title={formatTimestamp(report.generatedAt, lang)}>
                {vi ? 'Lúc' : 'At'} {formatTimeShort(report.generatedAt, lang)}
              </span>
            )}
          </div>
        </div>

        <div className={cn('flex flex-wrap gap-2 border-t pt-3', mode === 'release' ? 'items-start' : 'items-center')}>
          {mode !== 'release' && renderProjectPicker()}
          {mode === 'release' ? (
            <div className="w-full">
              {selectionReady && <ReleasePicker pairs={pairs} projects={projects} lang={lang} onChange={(value) => { selectionEdited.current = true; setPairs(value) }} />}
            </div>
          ) : (
            <>
              <Button
                variant="outline" size="icon-sm"
                aria-label={vi ? 'Kỳ trước' : 'Previous period'}
                onClick={() => periodStart && setStart(mode === 'month' ? shiftMonth(periodStart, -1) : addDays(periodStart, -7))}
              ><ChevronLeft className="h-4 w-4" /></Button>
              <div className="min-w-[210px] text-center text-sm">
                {periodStart ? (
                  mode === 'month' ? (
                    <span className="font-semibold">{vi ? `Tháng ${Number(periodStart.slice(5, 7))}/${periodStart.slice(0, 4)}` : `${periodStart.slice(5, 7)}/${periodStart.slice(0, 4)}`}</span>
                  ) : (
                    <>
                      <span className="font-semibold">{vi ? `Tuần ${isoWeek(periodStart)}` : `Week ${isoWeek(periodStart)}`}</span>
                      <span className="text-muted-foreground"> · {fmtVN(periodStart)} – {fmtVN(addDays(periodStart, 6))}</span>
                    </>
                  )
                ) : '—'}
              </div>
              <Button
                variant="outline" size="icon-sm"
                aria-label={vi ? 'Kỳ sau' : 'Next period'}
                onClick={() => periodStart && setStart(mode === 'month' ? shiftMonth(periodStart, 1) : addDays(periodStart, 7))}
              ><ChevronRight className="h-4 w-4" /></Button>
              {mode === 'month' ? (
                <Input
                  type="month"
                  value={periodStart ? periodStart.slice(0, 7) : ''}
                  onChange={(e) => e.target.value && setStart(`${e.target.value}-01`)}
                  className="w-40"
                  aria-label={vi ? 'Chọn tháng' : 'Pick a month'}
                />
              ) : (
                <Input
                  type="date"
                  value={periodStart ?? ''}
                  onChange={(e) => e.target.value && setStart(e.target.value)}
                  className="w-40"
                  aria-label={vi ? 'Chọn ngày trong tuần' : 'Pick a date in the week'}
                />
              )}
              <Button variant="ghost" size="sm" onClick={() => setStart(todayVN())}>
                {mode === 'month' ? (vi ? 'Tháng này' : 'This month') : (vi ? 'Tuần này' : 'This week')}
              </Button>
            </>
          )}
        </div>
      </div>

      {setupError && !report ? (
        <StatusMessage error={setupError} />
      ) : mode !== 'release' && selected.length === 0 ? (
        <div className="rounded-lg bg-card p-10 text-center text-sm text-muted-foreground shadow-sm">
          {vi
            ? 'Hãy chọn một hoặc nhiều dự án để tạo báo cáo. Mẹo: ghim dự án ở trang Tổng quan để chúng được chọn sẵn.'
            : 'Select one or more projects to generate the report. Tip: pin projects on the Overview page to preselect them.'}
        </div>
      ) : mode === 'release' && validPairs.length === 0 ? (
        <div className="rounded-lg bg-card p-10 text-center text-sm text-muted-foreground shadow-sm">
          {vi ? 'Chọn dự án và Fix Version để tạo báo cáo theo release. Bấm "+ Thêm dự án" để gộp nhiều dự án.' : 'Pick a project and Fix Version to build the release report. Click "+ Add project" to combine projects.'}
        </div>
      ) : loading && !report ? (
        <LoadingState label={vi ? 'Đang tạo báo cáo...' : 'Generating report...'} />
      ) : error && !report ? (
        <StatusMessage error={error} onRetry={() => generate(true)} />
      ) : report ? (
        <div className={cn('transition-opacity', loading && 'opacity-70')}>
          {error ? (
            <div role="alert" className="no-print mb-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error instanceof Error ? error.message : (vi ? 'Không thể làm mới báo cáo.' : 'Failed to refresh report.')}
            </div>
          ) : null}
          <ReportView
            report={report}
            names={names}
            onIssueSaved={(key, patch) => onIssueSaved(report.generatedAt, key, patch)}
          />
        </div>
      ) : null}
    </div>
  )
}
