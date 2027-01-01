'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpDown,
  FolderKanban,
  LayoutGrid,
  List,
  Loader2,
  Search,
  Star,
  TrendingUp,
  User,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layouts/page-header'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { useLanguage, type Lang } from '@/components/language-provider'
import { IssueDetailDrawer } from '@/components/issue-detail-drawer'
import { fetchJson, savePinned, type Project, type Settings } from '@/lib/api-client'
import { pctOf } from '@/lib/stages'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { cn } from '@/lib/utils'
import { todayVN } from '@/lib/week'
import {
  getActiveStats,
  getSelectedVersionStat,
  ProjectCard,
  ProjectListRow,
  type ProjectStats,
} from './project-card'
import { UnreadMentionsStrip, type OpenIssueOptions } from './unread-mentions-strip'
import { UpcomingReleases } from './upcoming-releases'
import { WeeklyFocusCard } from './weekly-focus-card'

type Scope = 'pinned' | 'mine' | 'all'
type ProjectSort = 'attention' | 'progress' | 'velocity' | 'name'
type ProjectView = 'cards' | 'list'

const PROJECTS_VIEW_KEY = 'delivery-hub-projects-view'

const SCOPES: { id: Scope; label: Record<Lang, string>; icon: typeof Star }[] = [
  { id: 'pinned', label: { vi: 'Đã ghim', en: 'Pinned' }, icon: Star },
  { id: 'mine', label: { vi: 'Của tôi', en: 'My Projects' }, icon: User },
  { id: 'all', label: { vi: 'Tất cả', en: 'All' }, icon: FolderKanban },
]

const SORTS: { id: ProjectSort; label: Record<Lang, string> }[] = [
  { id: 'attention', label: { vi: 'Cần chú ý', en: 'Needs attention' } },
  { id: 'progress', label: { vi: 'Tiến độ (%)', en: 'Done %' } },
  { id: 'velocity', label: { vi: 'Hoạt động 7d', en: '7d velocity' } },
  { id: 'name', label: { vi: 'Tên A → Z', en: 'Name A → Z' } },
]

const PAGE = 6
const LIST_PAGE = 15
const AUTO_FETCH_ALL_CAP = 18

export function HomeClient() {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const locale = vi ? 'vi-VN' : 'en-US'

  const [scope, setScope] = useState<Scope | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [pinned, setPinned] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState<ProjectSort>('attention')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [viewMode, setViewMode] = useState<ProjectView>('cards')
  const [limit, setLimit] = useState(PAGE)
  const [today, setToday] = useState('')

  const [projectStats, setProjectStats] = useState<Record<string, ProjectStats | null>>({})
  const [retryingKeys, setRetryingKeys] = useState<Record<string, boolean>>({})
  const [selectedVersions, setSelectedVersions] = useState<Record<string, string>>({})

  const [drawerKey, setDrawerKey] = useState<string | null>(null)
  const [drawerHighlightIds, setDrawerHighlightIds] = useState<ReadonlySet<string> | undefined>(undefined)
  const [drawerSiblingKeys, setDrawerSiblingKeys] = useState<string[]>([])

  const statsInFlightRef = useRef<Set<string>>(new Set())
  const loadGenRef = useRef(0)
  const viewModeRef = useRef<ProjectView>('cards')

  const openFromStrip = useCallback((key: string, opts?: OpenIssueOptions) => {
    setDrawerKey(key)
    setDrawerHighlightIds(opts?.highlightIds?.length ? new Set(opts.highlightIds) : undefined)
    setDrawerSiblingKeys(opts?.siblingKeys ?? [])
  }, [])

  const closeDrawer = useCallback(() => {
    setDrawerKey(null)
    setDrawerHighlightIds(undefined)
    setDrawerSiblingKeys([])
  }, [])

  useEffect(() => {
    queueMicrotask(() => {
      setToday(todayVN())
      try {
        const saved = localStorage.getItem(PROJECTS_VIEW_KEY)
        if (saved === 'cards' || saved === 'list') {
          viewModeRef.current = saved
          setViewMode(saved)
          if (saved === 'list') setLimit((cur) => Math.max(cur, LIST_PAGE))
        }
      } catch {
        // ignore storage errors
      }
    })
  }, [])

  useEffect(() => {
    fetchJson<Settings>('/api/settings')
      .then((s) => {
        setPinned(s?.pinnedProjects ?? [])
        setScope((s?.pinnedProjects?.length ?? 0) > 0 ? 'pinned' : 'mine')
      })
      .catch(() => setScope('mine'))
  }, [])

  const changeViewMode = (next: ProjectView) => {
    viewModeRef.current = next
    setViewMode(next)
    setLimit((cur) => (next === 'list' ? Math.max(cur, LIST_PAGE) : Math.max(PAGE, Math.min(cur, LIST_PAGE))))
    try {
      localStorage.setItem(PROJECTS_VIEW_KEY, next)
    } catch {
      // ignore storage errors
    }
  }

  const load = useCallback(async (sc: Scope) => {
    const gen = ++loadGenRef.current
    statsInFlightRef.current.clear()
    setLoading(true)
    setError(null)
    try {
      const res = await fetchJson<{ projects: Project[]; pinned: string[] }>(`/api/jira/projects?scope=${sc}`)
      if (loadGenRef.current !== gen) return
      setProjectStats({})
      setRetryingKeys({})
      setSelectedVersions({})
      setProjects(res?.projects ?? [])
      setPinned(res?.pinned ?? [])
      setOverdueOnly(false)
      setLimit(viewModeRef.current === 'list' ? LIST_PAGE : PAGE)
    } catch (e) {
      if (loadGenRef.current === gen) setError(e)
    } finally {
      if (loadGenRef.current === gen) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!scope) return
    let alive = true
    queueMicrotask(() => {
      if (alive) void load(scope)
    })
    return () => {
      alive = false
    }
  }, [scope, load])

  useGlobalRefresh(() => {
    if (scope) void load(scope)
  })

  const searchMatched = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return projects
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.key.toLowerCase().includes(q) ||
        p.lead.toLowerCase().includes(q),
    )
  }, [projects, query])

  // Target projects whose stats should be fetched: visible slice first, plus all projects for compact scopes (<= 18).
  const targetKeysToFetch = useMemo(() => {
    if (searchMatched.length === 0) return [] as string[]
    const targetCount = searchMatched.length <= AUTO_FETCH_ALL_CAP ? searchMatched.length : Math.min(searchMatched.length, limit)
    return searchMatched.slice(0, targetCount).map((p) => p.key)
  }, [searchMatched, limit])

  // Prioritized stats fetcher: fetches only missing keys in targetKeysToFetch (4 concurrent workers).
  useEffect(() => {
    const missing = targetKeysToFetch.filter(
      (k) => !(k in projectStats) && !statsInFlightRef.current.has(k),
    )
    if (missing.length === 0) return

    const gen = loadGenRef.current
    let next = 0
    for (const k of missing) statsInFlightRef.current.add(k)

    const worker = async () => {
      while (next < missing.length && loadGenRef.current === gen) {
        const key = missing[next++]
        try {
          const stats = await fetchJson<ProjectStats>(`/api/jira/projects/${encodeURIComponent(key)}/stats`)
          if (loadGenRef.current === gen) {
            setProjectStats((current) => ({ ...current, [key]: stats }))
          }
        } catch {
          if (loadGenRef.current === gen) {
            setProjectStats((current) => ({ ...current, [key]: null }))
          }
        } finally {
          statsInFlightRef.current.delete(key)
        }
      }
    }

    for (let i = 0; i < Math.min(4, missing.length); i++) void worker()
  }, [targetKeysToFetch, projectStats])

  const retryProjectStats = useCallback(async (key: string) => {
    const gen = loadGenRef.current
    setRetryingKeys((cur) => ({ ...cur, [key]: true }))
    try {
      const stats = await fetchJson<ProjectStats>(`/api/jira/projects/${encodeURIComponent(key)}/stats`)
      if (loadGenRef.current === gen) {
        setProjectStats((current) => ({ ...current, [key]: stats }))
      }
    } catch {
      if (loadGenRef.current === gen) {
        setProjectStats((current) => ({ ...current, [key]: null }))
        toast.error(vi ? `Không tải được số liệu cho ${key}` : `Failed to reload metrics for ${key}`)
      }
    } finally {
      if (loadGenRef.current === gen) {
        setRetryingKeys((cur) => {
          const next = { ...cur }
          delete next[key]
          return next
        })
      }
    }
  }, [vi])

  const togglePin = async (key: string) => {
    const next = pinned.includes(key) ? pinned.filter((k) => k !== key) : [...pinned, key]
    setPinned(next)
    if (scope === 'pinned') setProjects((p) => p.filter((x) => next.includes(x.key)))
    try {
      await savePinned(next)
      window.dispatchEvent(new CustomEvent('dh:pinned-projects-changed', { detail: { pinned: next } }))
      toast.success(
        next.includes(key)
          ? vi ? `Đã ghim ${key}` : `Pinned ${key}`
          : vi ? `Đã bỏ ghim ${key}` : `Unpinned ${key}`,
      )
    } catch {
      toast.error(vi ? 'Không lưu được danh sách ghim' : 'Failed to save pinned projects')
    }
  }

  // Count how many target projects have completed loading to avoid mid-stream layout jumps.
  const loadedTargetCount = useMemo(
    () => targetKeysToFetch.filter((k) => k in projectStats).length,
    [targetKeysToFetch, projectStats],
  )
  const targetStatsSettled = targetKeysToFetch.length === 0 || loadedTargetCount >= targetKeysToFetch.length

  const portfolioSummary = useMemo(() => {
    let loaded = 0
    let openTotal = 0
    let activeDevQa = 0
    let overdueTotal = 0
    let overdueProjects = 0
    let doneWeekTotal = 0

    for (const p of searchMatched) {
      const s = projectStats[p.key]
      if (!s) continue
      loaded++
      const ver = selectedVersions[p.key] ?? s.defaultVersion ?? 'all'
      const active = getActiveStats(s, ver)
      const done = active.stages.done ?? 0
      openTotal += Math.max(0, active.total - done)
      activeDevQa +=
        (active.stages.in_dev ?? 0) +
        (active.stages.ready_qa ?? 0) +
        (active.stages.in_qa ?? 0) +
        (active.stages.ready_uat ?? 0) +
        (active.stages.in_uat ?? 0)
      overdueTotal += active.overdue
      if (active.overdue > 0) overdueProjects++
      doneWeekTotal += active.doneWeek
    }

    return { loaded, openTotal, activeDevQa, overdueTotal, overdueProjects, doneWeekTotal }
  }, [searchMatched, projectStats, selectedVersions])

  const filtered = useMemo(() => {
    let list = searchMatched
    if (overdueOnly) {
      list = list.filter((p) => {
        const s = projectStats[p.key]
        if (!s) return false
        const active = getActiveStats(s, selectedVersions[p.key] ?? s.defaultVersion ?? 'all')
        return active.overdue > 0
      })
    }

    // Always sort immediately for alphabetical sort; wait until visible batch settles before stats-based reordering to prevent card jumps.
    if (sortBy === 'name') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key))
    }
    if (!targetStatsSettled) return list

    return [...list].sort((a, b) => {
      const aStats = projectStats[a.key]
      const bStats = projectStats[b.key]
      if (!aStats || !bStats) return Number(!!bStats) - Number(!!aStats)
      const aVer = selectedVersions[a.key] ?? aStats.defaultVersion ?? 'all'
      const bVer = selectedVersions[b.key] ?? bStats.defaultVersion ?? 'all'
      const aActive = getActiveStats(aStats, aVer)
      const bActive = getActiveStats(bStats, bVer)

      if (sortBy === 'progress') {
        return (
          pctOf(bActive.stages.done, bActive.total) - pctOf(aActive.stages.done, aActive.total) ||
          bActive.total - aActive.total
        )
      }
      if (sortBy === 'velocity') {
        return bActive.doneWeek - aActive.doneWeek || bActive.total - aActive.total
      }
      // 'attention': most overdue -> nearest unreleased version -> most active work -> name
      if (bActive.overdue !== aActive.overdue) return bActive.overdue - aActive.overdue
      const aRel = getSelectedVersionStat(aStats, aVer)
      const bRel = getSelectedVersionStat(bStats, bVer)
      const aDate = aRel && !aRel.released && aRel.releaseDate ? aRel.releaseDate : '9999-12-31'
      const bDate = bRel && !bRel.released && bRel.releaseDate ? bRel.releaseDate : '9999-12-31'
      if (aDate !== bDate) return aDate.localeCompare(bDate)
      const aInFlight = (aActive.stages.in_dev ?? 0) + (aActive.stages.ready_qa ?? 0) + (aActive.stages.in_qa ?? 0)
      const bInFlight = (bActive.stages.in_dev ?? 0) + (bActive.stages.ready_qa ?? 0) + (bActive.stages.in_qa ?? 0)
      if (bInFlight !== aInFlight) return bInFlight - aInFlight
      return a.name.localeCompare(b.name)
    })
  }, [searchMatched, overdueOnly, sortBy, targetStatsSettled, projectStats, selectedVersions])

  const effectiveToday = today || todayVN()
  const pageStep = viewMode === 'list' ? LIST_PAGE : PAGE

  return (
    <div className="mx-auto w-full max-w-[1920px] space-y-4 lg:space-y-5">
      <PageHeader
        className="pb-0"
        title={vi ? 'Tổng quan' : 'Dashboard'}
        description={
          vi
            ? 'Theo dõi @mentions, công việc đang tập trung, lịch release và tiến độ dự án.'
            : 'Track @mentions, active focus tickets, upcoming releases, and project delivery progress.'
        }
      />

      <div className="grid items-start gap-4 xl:grid-cols-5 xl:gap-5">
        <div className="min-w-0 xl:col-span-3">
          <UnreadMentionsStrip lang={lang} onOpenIssue={openFromStrip} />
        </div>
        <div className="min-w-0 xl:col-span-2">
          <WeeklyFocusCard lang={lang} />
        </div>
      </div>

      <UpcomingReleases lang={lang} onOpenIssue={openFromStrip} />

      <section className="space-y-3">
        {/* Toolbar row */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-foreground">
              <FolderKanban className="h-4 w-4 text-primary" />
              <span>{vi ? 'Dự án' : 'Projects'}</span>
              {!loading && !error && (
                <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                  {filtered.length}
                </span>
              )}
            </h2>

            <div className="inline-flex rounded-lg border bg-card p-0.5 shadow-sm" role="tablist">
              {SCOPES.map((s) => {
                const Icon = s.icon
                const active = scope === s.id
                const tabCount = s.id === 'pinned' ? pinned.length : active && !loading ? projects.length : null
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setScope(s.id)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                      active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{s.label[lang]}</span>
                    {tabCount !== null && tabCount > 0 && (
                      <span
                        className={cn(
                          'rounded-full px-1.5 font-mono text-[11px]',
                          active ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-muted-foreground',
                        )}
                      >
                        {tabCount}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            {!loading && !error && portfolioSummary.overdueProjects > 0 && (
              <button
                type="button"
                aria-pressed={overdueOnly}
                onClick={() => setOverdueOnly((cur) => !cur)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                  overdueOnly
                    ? 'border-rose-500/60 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <AlertTriangle className="h-3 w-3 text-rose-500" />
                <span>{vi ? 'Có quá hạn' : 'Has overdue'}</span>
                <span className="rounded-full bg-rose-500/15 px-1.5 font-mono text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                  {portfolioSummary.overdueProjects}
                </span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Sort selector */}
            <div className="relative inline-flex items-center">
              <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ProjectSort)}
                aria-label={vi ? 'Sắp xếp dự án' : 'Sort projects'}
                className="h-9 rounded-md border bg-card pl-8 pr-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {SORTS.map((s) => (
                  <option key={s.id} value={s.id} className="bg-card text-foreground">
                    {s.label[lang]}
                  </option>
                ))}
              </select>
            </div>

            {/* Cards / List view toggle */}
            <div className="inline-flex h-9 items-center rounded-md border bg-card p-0.5" role="group" aria-label={vi ? 'Kiểu hiển thị dự án' : 'Projects view mode'}>
              <button
                type="button"
                onClick={() => changeViewMode('cards')}
                aria-pressed={viewMode === 'cards'}
                title={vi ? 'Dạng thẻ' : 'Card view'}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition-colors',
                  viewMode === 'cards' ? 'bg-muted text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{vi ? 'Thẻ' : 'Cards'}</span>
              </button>
              <button
                type="button"
                onClick={() => changeViewMode('list')}
                aria-pressed={viewMode === 'list'}
                title={vi ? 'Dạng bảng gọn' : 'Compact list view'}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition-colors',
                  viewMode === 'list' ? 'bg-muted text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <List className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{vi ? 'Danh sách' : 'List'}</span>
              </button>
            </div>

            {/* Search input with clear button */}
            <div className="relative flex-1 sm:w-60 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={vi ? 'Tìm tên, key, lead...' : 'Search name, key, lead...'}
                className="h-9 pl-8 pr-7 text-xs"
                aria-label={vi ? 'Tìm dự án' : 'Search projects'}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={vi ? 'Xóa từ khóa tìm kiếm' : 'Clear search'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Portfolio KPI bar */}
        {!loading && !error && portfolioSummary.loaded > 0 && (
          <div className="scrollbar-none flex snap-x snap-mandatory gap-2 overflow-x-auto rounded-lg border bg-card/80 p-2 text-xs sm:grid sm:grid-cols-4 sm:overflow-visible sm:p-2.5">
            <div className="flex min-w-[138px] shrink-0 snap-start items-center justify-between gap-2 rounded-md bg-muted/30 px-3 py-1.5 sm:min-w-0">
              <span className="text-muted-foreground">{vi ? 'Đang mở' : 'Open'}</span>
              <span className="font-mono text-sm font-bold text-foreground">
                {portfolioSummary.openTotal.toLocaleString(locale)}
              </span>
            </div>
            <div className="flex min-w-[148px] shrink-0 snap-start items-center justify-between gap-2 rounded-md bg-muted/30 px-3 py-1.5 sm:min-w-0">
              <span className="text-muted-foreground">{vi ? 'Dev / QA' : 'Dev / QA'}</span>
              <span className="font-mono text-sm font-bold text-blue-600 dark:text-blue-400">
                {portfolioSummary.activeDevQa.toLocaleString(locale)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => portfolioSummary.overdueProjects > 0 && setOverdueOnly((cur) => !cur)}
              disabled={portfolioSummary.overdueProjects === 0}
              className={cn(
                'flex min-w-[140px] shrink-0 snap-start items-center justify-between gap-2 rounded-md px-3 py-1.5 text-left transition-colors disabled:cursor-default sm:min-w-0',
                overdueOnly
                  ? 'bg-rose-500/15 ring-1 ring-inset ring-rose-500/40'
                  : 'bg-muted/30 hover:bg-accent/60 disabled:hover:bg-muted/30',
              )}
            >
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <AlertTriangle className={cn('h-3.5 w-3.5', portfolioSummary.overdueTotal > 0 ? 'text-rose-500' : 'text-muted-foreground/50')} />
                {vi ? 'Quá hạn' : 'Overdue'}
              </span>
              <span
                className={cn(
                  'font-mono text-sm font-bold',
                  portfolioSummary.overdueTotal > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground/60',
                )}
              >
                {portfolioSummary.overdueTotal.toLocaleString(locale)}
              </span>
            </button>
            <div className="flex min-w-[142px] shrink-0 snap-start items-center justify-between gap-2 rounded-md bg-muted/30 px-3 py-1.5 sm:min-w-0">
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
                {vi ? 'Xong 7d' : 'Done 7d'}
              </span>
              <span className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                +{portfolioSummary.doneWeekTotal.toLocaleString(locale)}
              </span>
            </div>
          </div>
        )}

        {scope === 'mine' && !loading && !error && (
          <p className="text-xs text-muted-foreground">
            {vi
              ? '"Của tôi" = dự án có issue bạn được giao, đã tạo hoặc đang theo dõi, cập nhật trong 120 ngày qua.'
              : '"My Projects" = projects with issues assigned to, reported by, or watched by you, updated in the last 120 days.'}
          </p>
        )}

        {loading || !scope ? (
          <LoadingState label={vi ? 'Đang tải danh sách dự án...' : 'Loading projects...'} />
        ) : error ? (
          <StatusMessage error={error} onRetry={() => scope && load(scope)} />
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border bg-card p-10 text-center shadow-sm">
            <FolderKanban className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {overdueOnly
                ? vi
                  ? 'Không có dự án nào có issue quá hạn 🎉'
                  : 'No projects with overdue issues 🎉'
                : scope === 'pinned'
                  ? vi
                    ? 'Bạn chưa ghim dự án nào. Chuyển sang "Tất cả" và bấm biểu tượng ngôi sao để ghim.'
                    : 'You have no pinned projects yet. Switch to "All" and click the star icon to pin.'
                  : vi
                    ? 'Không tìm thấy dự án phù hợp.'
                    : 'No matching projects found.'}
            </p>
            {overdueOnly ? (
              <Button variant="outline" size="sm" onClick={() => setOverdueOnly(false)}>
                {vi ? 'Hiển thị tất cả dự án' : 'Show all projects'}
              </Button>
            ) : scope === 'pinned' ? (
              <Button variant="outline" onClick={() => setScope('all')}>
                {vi ? 'Xem tất cả dự án' : 'View all projects'}
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            {!targetStatsSettled && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                <span>
                  {vi
                    ? `Đang tải số liệu dự án (${loadedTargetCount}/${targetKeysToFetch.length})...`
                    : `Loading project metrics (${loadedTargetCount}/${targetKeysToFetch.length})...`}
                </span>
              </div>
            )}

            {viewMode === 'cards' ? (
              <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                {filtered.slice(0, limit).map((p, i) => (
                  <ProjectCard
                    key={p.key}
                    project={p}
                    index={i}
                    pinned={pinned.includes(p.key)}
                    onTogglePin={togglePin}
                    lang={lang}
                    today={effectiveToday}
                    stats={projectStats[p.key] ?? null}
                    failed={p.key in projectStats && projectStats[p.key] === null}
                    retrying={!!retryingKeys[p.key]}
                    onRetry={retryProjectStats}
                    selectedVersion={selectedVersions[p.key] ?? projectStats[p.key]?.defaultVersion ?? 'all'}
                    onSelectVersion={(key, version) =>
                      setSelectedVersions((current) => ({ ...current, [key]: version }))
                    }
                  />
                ))}
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
                <div className="hidden items-center gap-3 border-b bg-muted/30 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground lg:flex">
                  <div className="w-[270px] shrink-0 pl-7">{vi ? 'Dự án' : 'Project'}</div>
                  <div className="w-[240px] shrink-0">Fix Version</div>
                  <div className="flex-1">{vi ? 'Tiến độ · Quá hạn · 7d' : 'Progress · Late · 7d'}</div>
                  <div className="w-[110px] shrink-0 text-right">{vi ? 'Báo cáo' : 'Report'}</div>
                </div>
                <div className="divide-y">
                  {filtered.slice(0, limit).map((p) => (
                    <ProjectListRow
                      key={p.key}
                      project={p}
                      pinned={pinned.includes(p.key)}
                      onTogglePin={togglePin}
                      lang={lang}
                      today={effectiveToday}
                      stats={projectStats[p.key] ?? null}
                      failed={p.key in projectStats && projectStats[p.key] === null}
                      retrying={!!retryingKeys[p.key]}
                      onRetry={retryProjectStats}
                      selectedVersion={selectedVersions[p.key] ?? projectStats[p.key]?.defaultVersion ?? 'all'}
                      onSelectVersion={(key, version) =>
                        setSelectedVersions((current) => ({ ...current, [key]: version }))
                      }
                    />
                  ))}
                </div>
              </div>
            )}

            {filtered.length > limit && (
              <div className="flex justify-center">
                <Button variant="outline" onClick={() => setLimit((l) => l + pageStep)}>
                  {vi ? `Xem thêm (${filtered.length - limit})` : `Show more (${filtered.length - limit})`}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
      <IssueDetailDrawer
        issueKey={drawerKey}
        onClose={closeDrawer}
        lang={lang}
        highlightIds={drawerHighlightIds}
        siblingKeys={drawerSiblingKeys}
        onSelectIssue={(nextKey) => {
          setDrawerKey(nextKey)
          setDrawerHighlightIds(undefined)
        }}
      />
    </div>
  )
}
