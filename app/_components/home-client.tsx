'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { FolderKanban, Search, Star, User } from 'lucide-react'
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
import { getActiveStats, ProjectCard, type ProjectStats } from './project-card'
import { UnreadMentionsStrip, type OpenIssueOptions } from './unread-mentions-strip'
import { UpcomingReleases } from './upcoming-releases'
import { WeeklyFocusCard } from './weekly-focus-card'

type Scope = 'pinned' | 'mine' | 'all'

const SCOPES: { id: Scope; label: Record<Lang, string>; icon: typeof Star }[] = [
  { id: 'pinned', label: { vi: 'Đã ghim', en: 'Pinned' }, icon: Star },
  { id: 'mine', label: { vi: 'Của tôi', en: 'My Projects' }, icon: User },
  { id: 'all', label: { vi: 'Tất cả', en: 'All' }, icon: FolderKanban },
]
const PAGE = 6

export function HomeClient() {
  const { lang } = useLanguage()
  const [scope, setScope] = useState<Scope | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [pinned, setPinned] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [projectStats, setProjectStats] = useState<Record<string, ProjectStats | null>>({})
  const [selectedVersions, setSelectedVersions] = useState<Record<string, string>>({})
  const [drawerKey, setDrawerKey] = useState<string | null>(null)
  const [drawerHighlightIds, setDrawerHighlightIds] = useState<ReadonlySet<string> | undefined>(undefined)
  const [drawerSiblingKeys, setDrawerSiblingKeys] = useState<string[]>([])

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
    fetchJson<Settings>('/api/settings')
      .then((s) => {
        setPinned(s?.pinnedProjects ?? [])
        setScope((s?.pinnedProjects?.length ?? 0) > 0 ? 'pinned' : 'mine')
      })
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

  useEffect(() => {
    if (!scope) return
    let alive = true
    queueMicrotask(() => { if (alive) void load(scope) })
    return () => { alive = false }
  }, [scope, load])

  useGlobalRefresh(() => {
    if (scope) void load(scope)
  })

  useEffect(() => {
    let alive = true
    let next = 0
    const fetchStats = async () => {
      while (alive && next < projects.length) {
        const project = projects[next++]
        try {
          const stats = await fetchJson<ProjectStats>(`/api/jira/projects/${encodeURIComponent(project.key)}/stats`)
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
          ? lang === 'vi' ? `Đã ghim ${key}` : `Pinned ${key}`
          : lang === 'vi' ? `Đã bỏ ghim ${key}` : `Unpinned ${key}`,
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
    <div className="mx-auto w-full max-w-[1920px] space-y-5">
      <PageHeader
        className="pb-0"
        title={lang === 'vi' ? 'Tổng quan' : 'Dashboard'}
        description={
          lang === 'vi'
            ? 'Theo dõi @mentions, công việc đang tập trung, lịch release và tiến độ dự án.'
            : 'Track @mentions, active focus tickets, upcoming releases, and project delivery progress.'
        }
      />

      <UnreadMentionsStrip lang={lang} onOpenIssue={openFromStrip} />

      <WeeklyFocusCard lang={lang} />

      <UpcomingReleases lang={lang} onOpenIssue={openFromStrip} />

      <section className="space-y-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-foreground">
              <FolderKanban className="h-4 w-4 text-primary" />
              <span>{lang === 'vi' ? 'Dự án' : 'Projects'}</span>
              {!loading && !error && (
                <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                  {filtered.length}
                </span>
              )}
            </h2>
            <div className="inline-flex rounded-lg border bg-card p-1 shadow-sm" role="tablist">
              {SCOPES.map((s) => {
                const Icon = s.icon
                return (
                  <button
                    key={s.id}
                    role="tab"
                    aria-selected={scope === s.id}
                    onClick={() => setScope(s.id)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                      scope === s.id ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />{s.label[lang]}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={lang === 'vi' ? 'Tìm theo tên, key, lead...' : 'Search by name, key, lead...'}
              className="h-9 pl-8 text-xs"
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
          <div className="flex flex-col items-center gap-3 rounded-lg border bg-card p-10 text-center shadow-sm">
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
            {projects.some((p) => !(p.key in projectStats)) && (
              <p className="text-xs text-muted-foreground">
                {lang === 'vi' ? 'Đang tải tiến độ để sắp xếp dự án...' : 'Loading progress to sort projects...'}
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.slice(0, limit).map((p, i) => (
                <ProjectCard
                  key={p.key}
                  project={p}
                  index={i}
                  pinned={pinned.includes(p.key)}
                  onTogglePin={togglePin}
                  lang={lang}
                  stats={projectStats[p.key] ?? null}
                  failed={p.key in projectStats && projectStats[p.key] === null}
                  selectedVersion={selectedVersions[p.key] ?? projectStats[p.key]?.defaultVersion ?? 'all'}
                  onSelectVersion={(key, version) => setSelectedVersions((current) => ({ ...current, [key]: version }))}
                />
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
