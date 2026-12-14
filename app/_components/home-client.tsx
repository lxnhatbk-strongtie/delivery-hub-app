'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { Bell, CalendarClock, ChevronRight, FolderKanban, Search, Star, Tag, User } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layouts/page-header'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { useLanguage, Lang } from '@/components/language-provider'
import { StageBar } from '@/components/stage-pipeline'
import { fetchJson, savePinned, Project, Settings } from '@/lib/api-client'
import { pctOf, StageCounts } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN, todayVN } from '@/lib/week'

type Scope = 'pinned' | 'mine' | 'all'
type VersionStat = {
  name: string
  released: boolean
  releaseDate: string | null
  total: number
  stages: StageCounts
  overdue: number
  doneWeek: number
  activeDevQa: number
}
type Stats = {
  total: number
  stages: StageCounts
  overdue: number
  doneWeek: number
  defaultVersion?: string
  versions?: VersionStat[]
}

const SCOPES: { id: Scope; label: Record<Lang, string>; icon: typeof Star }[] = [
  { id: 'pinned', label: { vi: 'Đã ghim', en: 'Pinned' }, icon: Star },
  { id: 'mine', label: { vi: 'Của tôi', en: 'My Projects' }, icon: User },
  { id: 'all', label: { vi: 'Tất cả', en: 'All' }, icon: FolderKanban },
]
const PAGE = 6

type UpcomingRelease = { project: string; projectName: string; version: string; releaseDate: string; description: string; lead: string; done: number; total: number }

function UpcomingReleases({ lang }: { lang: Lang }) {
  const vi = lang === 'vi'
  const [items, setItems] = useState<UpcomingRelease[] | null>(null)

  useEffect(() => {
    let alive = true
    fetchJson<{ releases: UpcomingRelease[] }>('/api/jira/releases/upcoming')
      .then((r) => alive && setItems(r?.releases ?? []))
      .catch(() => alive && setItems([]))
    return () => { alive = false }
  }, [])

  const [expanded, setExpanded] = useState(false)
  const [hidden, setHidden] = useState(0)
  const rowRef = useRef<HTMLDivElement>(null)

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
  const days = (d: string) => Math.round((new Date(`${d}T00:00:00Z`).getTime() - new Date(`${todayVN()}T00:00:00Z`).getTime()) / 86400000)

  return (
    <section className="rounded-lg bg-card p-4 shadow-sm">
      <h2 className="mb-3 flex items-center gap-2 font-display text-base font-semibold">
        <CalendarClock className="h-4 w-4 text-primary" />
        {vi ? 'Release sắp tới · Engineering Technology' : 'Upcoming releases · Engineering Technology'}
      </h2>
      {!items ? (
        <div className="flex gap-2"><Skeleton className="h-9 w-56" /><Skeleton className="h-9 w-56" /><Skeleton className="h-9 w-56" /></div>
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
                className={cn('flex h-[116px] w-[200px] shrink-0 flex-col justify-between rounded-lg border bg-muted/40 px-3 py-2 text-xs transition-colors hover:bg-accent', risk === 'warn' && 'border-orange-400 bg-orange-500/5', risk === 'high' && 'border-red-500 bg-red-500/5')}
              >
                <div className="truncate text-sm font-bold text-primary">{r.project} - {r.version}</div>
                <div className="truncate font-medium">{r.projectName}</div>
                <div className="truncate text-muted-foreground">{r.lead || '—'}</div>
                <div className="flex items-center gap-1.5">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className={cn('h-full rounded-full', risk === 'high' ? 'bg-red-500' : risk === 'warn' ? 'bg-orange-500' : 'bg-green-600')} style={{ width: `${pct ?? 0}%` }} />
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground">{pct === null ? '—' : `${r.done}/${r.total}`}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span className="truncate">{fmtVN(r.releaseDate)}</span>
                  {n <= 0 ? (
                    <span className="flex shrink-0 items-center gap-1 font-bold text-destructive">
                      <motion.span className="inline-flex origin-top" animate={{ rotate: [0, 22, -22, 18, -18, 10, -10, 0] }} transition={{ duration: 1.1, repeat: Infinity, repeatDelay: 1.2 }}>
                        <Bell className="h-3.5 w-3.5 fill-current" />
                      </motion.span>
                      {vi ? 'Hôm nay' : 'Today'}
                    </span>
                  ) : (
                    <span className={cn('shrink-0 font-mono font-semibold', n <= 7 && 'text-destructive')}>{vi ? `còn ${n} ngày` : `${n}d left`}</span>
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

function getActiveStats(stats: Stats, selectedVersion: string): Stats | VersionStat {
  return selectedVersion === 'all' ? stats : stats.versions?.find((v) => v.name === selectedVersion) ?? stats
}

function CompactStageSummary({ counts, total, lang }: { counts: StageCounts; total: number; lang: Lang }) {
  const vi = lang === 'vi'
  const locale = vi ? 'vi-VN' : 'en-US'
  const buckets = [
    {
      id: 'backlog',
      label: vi ? 'Chờ làm' : 'Backlog',
      count: (counts.open ?? 0) + (counts.analysis ?? 0),
      dot: 'bg-slate-400',
      text: 'text-slate-600 dark:text-slate-300',
      hint: `Analysis & Estimation: ${counts.open ?? 0} · Ready to Dev: ${counts.analysis ?? 0}`,
    },
    {
      id: 'dev',
      label: vi ? 'Đang Dev' : 'In Dev',
      count: counts.in_dev ?? 0,
      dot: 'bg-blue-600',
      text: 'text-blue-600 dark:text-blue-400',
      hint: `In Development: ${counts.in_dev ?? 0}`,
    },
    {
      id: 'qa_uat',
      label: 'QA / UAT',
      count: (counts.ready_qa ?? 0) + (counts.in_qa ?? 0) + (counts.ready_uat ?? 0) + (counts.in_uat ?? 0),
      dot: 'bg-teal-600',
      text: 'text-teal-600 dark:text-teal-400',
      hint: `Ready to QA: ${counts.ready_qa ?? 0} · In QA: ${counts.in_qa ?? 0} · Ready to UAT: ${counts.ready_uat ?? 0} · In UAT: ${counts.in_uat ?? 0}`,
    },
    {
      id: 'done',
      label: vi ? 'Xong' : 'Done',
      count: counts.done ?? 0,
      dot: 'bg-green-700',
      text: 'text-green-700 dark:text-green-400',
      hint: `Done & Ready to Launch: ${counts.done ?? 0}`,
    },
  ]

  return (
    <div className="space-y-2.5">
      <StageBar counts={counts} className="h-2" />
      <div className="grid grid-cols-4 gap-1.5">
        {buckets.map((b) => (
          <div key={b.id} title={b.hint} className="rounded-md bg-muted/60 px-2 py-1.5">
            <div className="flex items-center gap-1">
              <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', b.dot)} />
              <span className="truncate text-[10px] text-muted-foreground">{b.label}</span>
            </div>
            <div className="mt-0.5 flex items-baseline gap-1">
              <span className={cn('font-mono text-lg font-bold leading-none', b.count === 0 ? 'text-muted-foreground/50' : b.text)}>
                {b.count.toLocaleString(locale)}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">{pctOf(b.count, total)}%</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ProjectCard({ project, pinned, onTogglePin, index, lang, stats, failed, selectedVersion, onSelectVersion }: { project: Project; pinned: boolean; onTogglePin: (key: string) => void; index: number; lang: Lang; stats: Stats | null; failed: boolean; selectedVersion: string; onSelectVersion: (key: string, version: string) => void }) {
  const activeStats = stats ? getActiveStats(stats, selectedVersion) : null

  const total = activeStats?.total ?? 0
  const pct = pctOf(activeStats?.stages.done ?? 0, total)
  const k = encodeURIComponent(project.key)
  const detailHref = selectedVersion === 'all'
    ? `/report?mode=release&projects=${k}`
    : selectedVersion
      ? `/report?mode=release&rel=${encodeURIComponent(`${project.key}::${selectedVersion}`)}`
      : `/report?mode=release&projects=${k}`

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index, 12) * 0.03 }}
      className="group relative rounded-lg bg-card p-5 shadow-sm transition-all duration-normal hover:-translate-y-0.5 hover:shadow-md"
    >
      <button
        type="button"
        onClick={() => onTogglePin(project.key)}
        aria-label={pinned ? (lang === 'vi' ? 'Bỏ ghim dự án' : 'Unpin project') : (lang === 'vi' ? 'Ghim dự án' : 'Pin project')}
        className="absolute right-3 top-3 z-10 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <Star className={cn('h-4 w-4', pinned && 'fill-amber-400 text-amber-400')} />
      </button>
      <Link href={detailHref} className="block focus:outline-none">
        <div className="flex items-start gap-3 pr-8">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 font-mono text-xs font-bold text-primary">
            {project.key.slice(0, 4)}
          </span>
          <div className="min-w-0">
            <h3 className="truncate font-display font-semibold" title={project.name}>{project.name}</h3>
            <p className="truncate text-xs text-muted-foreground">
              <span className="font-mono">{project.key}</span>{project.lead ? ` · Lead: ${project.lead}` : ''}
            </p>
          </div>
        </div>

        {stats?.versions && stats.versions.length > 0 && (
          <div
            className="mt-3 flex items-center gap-2"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
          >
            <Tag className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <select
              value={selectedVersion}
              onChange={(e) => onSelectVersion(project.key, e.target.value)}
              aria-label={lang === 'vi' ? 'Chọn Fix Version' : 'Select Fix Version'}
              className="h-7 w-full truncate rounded-md border bg-background px-2 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="all">{lang === 'vi' ? 'Tất cả Fix Version' : 'All Fix Versions'}</option>
              {stats.versions.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name}{v.releaseDate ? ` · ${fmtVN(v.releaseDate)}` : ''} ({v.activeDevQa} {lang === 'vi' ? 'đang làm' : 'active'} · {v.stages.done}/{v.total} {lang === 'vi' ? 'xong' : 'done'})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="mt-4">
          {activeStats ? (
            <>
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className="text-xs text-muted-foreground">{lang === 'vi' ? 'Hoàn thành (Done)' : 'Completed (Done)'}</span>
                <span className="font-mono text-sm font-semibold">{pct}%</span>
              </div>
              <CompactStageSummary counts={activeStats.stages} total={total} lang={lang} />
            </>
          ) : failed ? (
            <p className="text-xs text-muted-foreground">
              {lang === 'vi' ? 'Không tải được số liệu cho dự án này.' : 'Failed to load metrics for this project.'}
            </p>
          ) : (
            <div className="space-y-2.5">
              <Skeleton className="h-2 w-full" />
              <div className="grid grid-cols-4 gap-1.5">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
            </div>
          )}
        </div>
        <div className="mt-4 flex items-center justify-end text-xs font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">
          {lang === 'vi' ? 'Xem báo cáo' : 'View Report'} <ChevronRight className="h-3.5 w-3.5" />
        </div>
      </Link>
    </motion.div>
  )
}

export function HomeClient() {
  const { lang } = useLanguage()
  const [scope, setScope] = useState<Scope | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [pinned, setPinned] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [projectStats, setProjectStats] = useState<Record<string, Stats | null>>({})
  const [selectedVersions, setSelectedVersions] = useState<Record<string, string>>({})

  // pick the initial scope from settings: pinned when any, otherwise "mine"
  useEffect(() => {
    fetchJson<Settings>('/api/settings')
      .then((s) => { setPinned(s?.pinnedProjects ?? []); setScope((s?.pinnedProjects?.length ?? 0) > 0 ? 'pinned' : 'mine') })
      .catch(() => setScope('mine'))
  }, [])

  const load = useCallback(async (sc: Scope) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchJson<{ projects: Project[]; pinned: string[] }>(`/api/jira/projects?scope=${sc}`)
      setProjectStats({})
      setSelectedVersions({})
      setProjects(res?.projects ?? [])
      setPinned(res?.pinned ?? [])
      setLimit(PAGE)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { if (scope) load(scope) }, [scope, load])

  useEffect(() => {
    let alive = true
    let next = 0
    const fetchStats = async () => {
      while (alive && next < projects.length) {
        const project = projects[next++]
        try {
          const stats = await fetchJson<Stats>(`/api/jira/projects/${encodeURIComponent(project.key)}/stats`)
          if (alive) setProjectStats((current) => ({ ...current, [project.key]: stats }))
        } catch {
          if (alive) setProjectStats((current) => ({ ...current, [project.key]: null }))
        }
      }
    }
    for (let i = 0; i < Math.min(4, projects.length); i++) void fetchStats()
    return () => { alive = false }
  }, [projects])

  const togglePin = async (key: string) => {
    const next = pinned.includes(key) ? pinned.filter((k) => k !== key) : [...pinned, key]
    setPinned(next)
    if (scope === 'pinned') setProjects((p) => p.filter((x) => next.includes(x.key)))
    try {
      await savePinned(next)
      toast.success(
        next.includes(key)
          ? (lang === 'vi' ? `Đã ghim ${key}` : `Pinned ${key}`)
          : (lang === 'vi' ? `Đã bỏ ghim ${key}` : `Unpinned ${key}`)
      )
    } catch {
      toast.error(lang === 'vi' ? 'Không lưu được danh sách ghim' : 'Failed to save pinned projects')
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return projects
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.key.toLowerCase().includes(q) || p.lead.toLowerCase().includes(q))
      .sort((a, b) => {
        const aStats = projectStats[a.key]
        const bStats = projectStats[b.key]
        if (!aStats || !bStats) return Number(!!bStats) - Number(!!aStats)
        const aActive = getActiveStats(aStats, selectedVersions[a.key] ?? aStats.defaultVersion ?? 'all')
        const bActive = getActiveStats(bStats, selectedVersions[b.key] ?? bStats.defaultVersion ?? 'all')
        return pctOf(bActive.stages.done, bActive.total) - pctOf(aActive.stages.done, aActive.total)
      })
  }, [projects, projectStats, query, selectedVersions])

  return (
    <div className="mx-auto w-full max-w-[1920px] space-y-6">
      <PageHeader
        title={lang === 'vi' ? 'Tổng quan dự án' : 'Project Overview'}
        description={
          lang === 'vi'
            ? 'Trạng thái và tiến độ các dự án JIRA bạn đang theo dõi — bấm vào một dự án để xem pipeline trạng thái, release và issue quá hạn.'
            : 'Status and progress of your tracked JIRA projects — click a project to view status pipeline, releases, and overdue issues.'
        }
      />

      <UpcomingReleases lang={lang} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg bg-card p-1 shadow-sm" role="tablist">
          {SCOPES.map((s) => {
            const Icon = s.icon
            return (
              <button
                key={s.id}
                role="tab"
                aria-selected={scope === s.id}
                onClick={() => setScope(s.id)}
                className={cn(
                  'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  scope === s.id ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="h-3.5 w-3.5" />{s.label[lang]}
              </button>
            )
          })}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={lang === 'vi' ? 'Tìm theo tên, key, lead...' : 'Search by name, key, lead...'}
            className="pl-9"
            aria-label={lang === 'vi' ? 'Tìm dự án' : 'Search projects'}
          />
        </div>
      </div>

      {scope === 'mine' && !loading && !error && (
        <p className="text-xs text-muted-foreground">
          {lang === 'vi'
            ? '"Của tôi" = dự án có issue bạn được giao, đã tạo hoặc đang theo dõi, cập nhật trong 120 ngày qua.'
            : '"My Projects" = projects with issues assigned to, reported by, or watched by you, updated in the last 120 days.'}
        </p>
      )}

      {loading || !scope ? (
        <LoadingState label={lang === 'vi' ? 'Đang tải danh sách dự án...' : 'Loading projects...'} />
      ) : error ? (
        <StatusMessage error={error} onRetry={() => scope && load(scope)} />
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg bg-card p-10 text-center shadow-sm">
          <FolderKanban className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {scope === 'pinned'
              ? lang === 'vi'
                ? 'Bạn chưa ghim dự án nào. Chuyển sang "Tất cả" và bấm biểu tượng ngôi sao để ghim.'
                : 'You have no pinned projects yet. Switch to "All" and click the star icon to pin.'
              : lang === 'vi'
                ? 'Không tìm thấy dự án phù hợp.'
                : 'No matching projects found.'}
          </p>
          {scope === 'pinned' && (
            <Button variant="outline" onClick={() => setScope('all')}>
              {lang === 'vi' ? 'Xem tất cả dự án' : 'View all projects'}
            </Button>
          )}
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">{filtered.length}</span>{' '}
            {lang === 'vi' ? 'dự án' : filtered.length === 1 ? 'project' : 'projects'}
          </p>
          {projects.some((p) => !(p.key in projectStats)) && (
            <p className="text-xs text-muted-foreground">{lang === 'vi' ? 'Đang tải tiến độ để sắp xếp dự án...' : 'Loading progress to sort projects...'}</p>
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.slice(0, limit).map((p, i) => (
              <ProjectCard key={p.key} project={p} index={i} pinned={pinned.includes(p.key)} onTogglePin={togglePin} lang={lang}
                stats={projectStats[p.key] ?? null} failed={p.key in projectStats && projectStats[p.key] === null}
                selectedVersion={selectedVersions[p.key] ?? projectStats[p.key]?.defaultVersion ?? 'all'}
                onSelectVersion={(key, version) => setSelectedVersions((current) => ({ ...current, [key]: version }))} />
            ))}
          </div>
          {filtered.length > limit && (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => setLimit((l) => l + PAGE)}>
                {lang === 'vi' ? `Xem thêm (${filtered.length - limit})` : `Show more (${filtered.length - limit})`}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
