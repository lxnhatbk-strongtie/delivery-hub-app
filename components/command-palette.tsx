'use client'

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import {
  AtSign,
  Bookmark,
  Clock,
  CornerDownLeft,
  FileText,
  FolderKanban,
  Globe,
  LayoutDashboard,
  Loader2,
  MessageSquareText,
  Moon,
  PanelRightOpen,
  Plus,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react'
import { useLanguage } from '@/components/language-provider'
import { TypeIcon } from '@/components/issue-badges'
import { IssueDetailDrawer } from '@/components/issue-detail-drawer'
import { CreateJiraModal } from '@/components/create-jira-modal'
import type { SearchIssueItem } from '@/app/api/jira/search/route'
import { fetchJson, type Project } from '@/lib/api-client'
import { statusColor } from '@/lib/stages'
import { ISSUE_KEY_RE } from '@/lib/validation'
import { cn } from '@/lib/utils'

const PRESETS_KEY = 'delivery-hub-report-presets'
const RECENT_ISSUES_KEY = 'dh:command-palette:recent-issues'
const MAX_RECENT_ISSUES = 6

type SavedPreset = {
  id: string
  name: string
  mode: 'week' | 'month' | 'release'
  projects: string[]
  pairs: { project: string; version: string }[]
}

type RecentIssue = {
  key: string
  summary?: string
  status?: string
  statusCategory?: string
  issueType?: string
}

type PaletteItem = {
  id: string
  group: string
  label: string
  sub?: string
  keywords?: string
  icon: ReactNode
  badge?: string
  badgeClassName?: string
  action: () => void
  secondaryAction?: { label: string; action: () => void }
}

let cachedProjects: Project[] | null = null
let projectsPromise: Promise<Project[]> | null = null

function loadProjectsOnce(): Promise<Project[]> {
  if (cachedProjects) return Promise.resolve(cachedProjects)
  if (!projectsPromise) {
    projectsPromise = fetchJson<{ projects: Project[] }>('/api/jira/projects?scope=all')
      .then((res) => {
        cachedProjects = res?.projects ?? []
        return cachedProjects
      })
      .catch(() => {
        projectsPromise = null
        return []
      })
  }
  return projectsPromise
}

function readPresets(): SavedPreset[] {
  try {
    const raw = window.localStorage.getItem(PRESETS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (p): p is SavedPreset =>
        !!p &&
        typeof p === 'object' &&
        typeof (p as SavedPreset).id === 'string' &&
        typeof (p as SavedPreset).name === 'string',
    )
  } catch {
    return []
  }
}

function readRecentIssues(): RecentIssue[] {
  try {
    const raw = window.localStorage.getItem(RECENT_ISSUES_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((x): x is RecentIssue => !!x && typeof x === 'object' && typeof (x as RecentIssue).key === 'string' && ISSUE_KEY_RE.test((x as RecentIssue).key))
      .slice(0, MAX_RECENT_ISSUES)
  } catch {
    return []
  }
}

function pushRecentIssue(entry: RecentIssue): RecentIssue[] {
  const key = entry.key.trim().toUpperCase()
  const existing = readRecentIssues().filter((x) => x.key.toUpperCase() !== key)
  const next = [{ ...entry, key }, ...existing].slice(0, MAX_RECENT_ISSUES)
  try {
    window.localStorage.setItem(RECENT_ISSUES_KEY, JSON.stringify(next))
  } catch {
    // ignore storage errors
  }
  return next
}

function extractDirectKey(raw: string): string | null {
  const trimmed = raw.trim()
  if (ISSUE_KEY_RE.test(trimmed)) return trimmed.toUpperCase()
  const browse = /\/browse\/([A-Z][A-Z0-9_]{0,30}-\d+)/i.exec(trimmed)
  if (browse?.[1]) return browse[1].toUpperCase()
  const selected = /[?&]selectedIssue=([A-Z][A-Z0-9_]{0,30}-\d+)/i.exec(trimmed)
  if (selected?.[1]) return selected[1].toUpperCase()
  return null
}

function presetHref(p: SavedPreset): string {
  const qs = new URLSearchParams({ mode: p.mode })
  if (p.mode === 'release') {
    for (const pair of p.pairs ?? []) {
      if (pair.project && pair.version) qs.append('rel', `${pair.project}::${pair.version}`)
    }
  } else if (p.projects?.length) {
    qs.set('projects', p.projects.join(','))
  }
  return `/report?${qs.toString()}`
}

export function CommandPalette() {
  const router = useRouter()
  const { lang, toggleLang } = useLanguage()
  const { resolvedTheme, setTheme } = useTheme()
  const vi = lang === 'vi'

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const [projects, setProjects] = useState<Project[]>(() => cachedProjects ?? [])
  const [loadingProjects, setLoadingProjects] = useState(false)
  const [presets, setPresets] = useState<SavedPreset[]>([])
  const [recentIssues, setRecentIssues] = useState<RecentIssue[]>([])
  const [liveIssues, setLiveIssues] = useState<SearchIssueItem[]>([])
  const [searchingIssues, setSearchingIssues] = useState(false)

  const [drawerKey, setDrawerKey] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)

  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const openPalette = useCallback(() => {
    setQuery('')
    setActiveIdx(0)
    setLiveIssues([])
    setPresets(readPresets())
    setRecentIssues(readRecentIssues())
    setOpen(true)
  }, [])

  const closePalette = useCallback(() => {
    setOpen(false)
  }, [])

  const openIssue = useCallback(
    (entry: RecentIssue) => {
      setRecentIssues(pushRecentIssue(entry))
      closePalette()
      setDrawerKey(entry.key.toUpperCase())
    },
    [closePalette],
  )

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((cur) => {
          if (!cur) {
            setQuery('')
            setActiveIdx(0)
            setLiveIssues([])
            setPresets(readPresets())
            setRecentIssues(readRecentIssues())
          }
          return !cur
        })
      } else if (e.key === 'Escape' && open) {
        e.preventDefault()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  // Lazy-load projects on first open
  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    if (cachedProjects) return
    let alive = true
    queueMicrotask(() => { if (alive) setLoadingProjects(true) })
    loadProjectsOnce()
      .then((list) => { if (alive) setProjects(list) })
      .finally(() => { if (alive) setLoadingProjects(false) })
    return () => { alive = false }
  }, [open])

  // Debounced live JIRA search when query >= 2 chars (or direct key/URL)
  useEffect(() => {
    if (!open) return
    const trimmed = query.trim()
    const directKey = extractDirectKey(trimmed)
    if (!directKey && trimmed.length < 2) {
      setLiveIssues([])
      setSearchingIssues(false)
      return
    }
    let alive = true
    const controller = new AbortController()
    setSearchingIssues(true)
    const timer = window.setTimeout(() => {
      fetchJson<{ issues: SearchIssueItem[] }>(
        `/api/jira/search?q=${encodeURIComponent(trimmed)}&limit=8`,
        { signal: controller.signal },
      )
        .then((res) => {
          if (alive) setLiveIssues(res?.issues ?? [])
        })
        .catch(() => {
          if (alive) setLiveIssues([])
        })
        .finally(() => {
          if (alive) setSearchingIssues(false)
        })
    }, directKey ? 120 : 280)

    return () => {
      alive = false
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, query])

  const go = useCallback(
    (href: string) => {
      closePalette()
      router.push(href)
    },
    [closePalette, router],
  )

  const items = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim()
    const needle = trimmed.toLowerCase()
    const out: PaletteItem[] = []

    // 1. Live JIRA ticket search results (or instant direct key / URL shortcut while loading)
    const directKey = extractDirectKey(trimmed)
    const hasDirectInLive = !!directKey && liveIssues.some((i) => i.key.toUpperCase() === directKey)

    if (directKey && !hasDirectInLive) {
      out.push({
        id: `issue-direct:${directKey}`,
        group: vi ? 'Ticket JIRA' : 'JIRA Tickets',
        label: vi ? `Mở chi tiết ${directKey}` : `Open details for ${directKey}`,
        sub: vi ? 'Xem mô tả, subtasks, bình luận & @mention ngay tại đây' : 'View description, subtasks, comments & @mentions in drawer',
        icon: <PanelRightOpen className="h-4 w-4 text-primary" />,
        badge: 'Drawer',
        action: () => openIssue({ key: directKey }),
      })
    }

    for (const issue of liveIssues) {
      out.push({
        id: `live:${issue.key}`,
        group: vi ? 'Ticket JIRA' : 'JIRA Tickets',
        label: `${issue.key} · ${issue.summary}`,
        sub: [issue.project, issue.assignee || (vi ? 'Chưa giao' : 'Unassigned')].filter(Boolean).join(' · '),
        icon: <TypeIcon type={issue.issueType} />,
        badge: issue.status || undefined,
        badgeClassName: issue.status ? cn('border', statusColor(issue.status, issue.statusCategory)) : undefined,
        action: () =>
          openIssue({
            key: issue.key,
            summary: issue.summary,
            status: issue.status,
            statusCategory: issue.statusCategory,
            issueType: issue.issueType,
          }),
      })
    }

    // 2. Recently opened tickets when search box is empty
    if (!needle && recentIssues.length > 0) {
      for (const recent of recentIssues) {
        out.push({
          id: `recent:${recent.key}`,
          group: vi ? 'Ticket vừa mở' : 'Recently Opened',
          label: recent.summary ? `${recent.key} · ${recent.summary}` : recent.key,
          icon: recent.issueType ? <TypeIcon type={recent.issueType} /> : <Clock className="h-4 w-4 text-primary/80" />,
          badge: recent.status || undefined,
          badgeClassName: recent.status ? cn('border', statusColor(recent.status, recent.statusCategory ?? '')) : undefined,
          action: () => openIssue(recent),
        })
      }
    }

    // 3. Navigation pages
    const navItems: PaletteItem[] = [
      { id: 'nav:/', group: vi ? 'Điều hướng' : 'Navigation', label: vi ? 'Tổng quan dự án' : 'Dashboard', sub: '/', keywords: 'home dashboard tong quan', icon: <LayoutDashboard className="h-4 w-4" />, action: () => go('/') },
      { id: 'nav:/my-work', group: vi ? 'Điều hướng' : 'Navigation', label: vi ? 'Hộp thư @Mentions & Recent Tickets' : '@Mentions & Recent Tickets', sub: '/my-work', keywords: 'my work viec cua toi mentions recent tickets hop thu inbox reply', icon: <AtSign className="h-4 w-4" />, action: () => go('/my-work') },
      { id: 'nav:/report', group: vi ? 'Điều hướng' : 'Navigation', label: vi ? 'Báo cáo release' : 'Release Report', sub: '/report', keywords: 'report bao cao release weekly monthly', icon: <FileText className="h-4 w-4" />, action: () => go('/report') },
      { id: 'nav:/feedback', group: vi ? 'Điều hướng' : 'Navigation', label: vi ? 'Phản hồi khách hàng' : 'Customer Feedback', sub: '/feedback', keywords: 'feedback phan hoi smartsheet', icon: <MessageSquareText className="h-4 w-4" />, action: () => go('/feedback') },
      { id: 'nav:/team', group: vi ? 'Điều hướng' : 'Navigation', label: vi ? 'Đội ngũ ET' : 'ET Team', sub: '/team', keywords: 'team doi ngu workload member', icon: <Users className="h-4 w-4" />, action: () => go('/team') },
      { id: 'nav:/settings', group: vi ? 'Điều hướng' : 'Navigation', label: vi ? 'Cài đặt' : 'Settings', sub: '/settings', keywords: 'settings cai dat token jira smartsheet', icon: <Settings className="h-4 w-4" />, action: () => go('/settings') },
    ]
    for (const item of navItems) {
      if (!needle || item.label.toLowerCase().includes(needle) || (item.keywords?.includes(needle) ?? false)) {
        out.push(item)
      }
    }

    // 4. Saved Report Presets
    for (const p of presets) {
      const sub = p.mode === 'release'
        ? p.pairs.map((x) => `${x.project}:${x.version}`).join(', ')
        : `${p.mode === 'month' ? (vi ? 'Tháng' : 'Monthly') : (vi ? 'Tuần' : 'Weekly')} · ${p.projects.join(', ')}`
      if (!needle || p.name.toLowerCase().includes(needle) || sub.toLowerCase().includes(needle)) {
        out.push({
          id: `preset:${p.id}`,
          group: vi ? 'Bộ lọc báo cáo đã lưu' : 'Saved Report Presets',
          label: p.name,
          sub,
          icon: <Bookmark className="h-4 w-4 text-amber-500" />,
          action: () => go(presetHref(p)),
        })
      }
    }

    // 5. JIRA Projects (filtered, max 10)
    const matchedProjects = projects
      .filter((p) => !needle || p.key.toLowerCase().includes(needle) || p.name.toLowerCase().includes(needle) || p.lead.toLowerCase().includes(needle))
      .slice(0, needle ? 8 : 6)

    for (const p of matchedProjects) {
      const k = encodeURIComponent(p.key)
      out.push({
        id: `proj:${p.key}`,
        group: vi ? 'Dự án JIRA' : 'JIRA Projects',
        label: `${p.key} — ${p.name}`,
        sub: p.lead ? `Lead: ${p.lead}` : undefined,
        icon: <FolderKanban className="h-4 w-4 text-primary/80" />,
        action: () => go(`/report?mode=release&projects=${k}`),
        secondaryAction: {
          label: 'Dashboard',
          action: () => go(`/project/${k}`),
        },
      })
    }

    // 6. Quick Actions
    const actions: PaletteItem[] = [
      {
        id: 'act:create-jira',
        group: vi ? 'Hành động nhanh' : 'Quick Actions',
        label: vi ? 'Tạo JIRA Issue mới' : 'Create new JIRA Issue',
        keywords: 'create new issue ticket tao jira',
        icon: <Plus className="h-4 w-4 text-primary" />,
        action: () => {
          closePalette()
          setCreateOpen(true)
        },
      },
      {
        id: 'act:theme',
        group: vi ? 'Hành động nhanh' : 'Quick Actions',
        label: resolvedTheme === 'dark'
          ? (vi ? 'Chuyển sang giao diện Sáng' : 'Switch to Light theme')
          : (vi ? 'Chuyển sang giao diện Tối' : 'Switch to Dark theme'),
        keywords: 'theme dark light sang toi',
        icon: resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />,
        action: () => {
          setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
          closePalette()
        },
      },
      {
        id: 'act:lang',
        group: vi ? 'Hành động nhanh' : 'Quick Actions',
        label: vi ? 'Chuyển ngôn ngữ sang English (EN)' : 'Switch language to Tiếng Việt (VI)',
        keywords: 'language ngon ngu tieng viet english vi en',
        icon: <Globe className="h-4 w-4" />,
        action: () => {
          toggleLang()
          closePalette()
        },
      },
    ]
    for (const item of actions) {
      if (!needle || item.label.toLowerCase().includes(needle) || (item.keywords?.includes(needle) ?? false)) {
        out.push(item)
      }
    }

    return out
  }, [query, vi, liveIssues, recentIssues, presets, projects, resolvedTheme, closePalette, go, openIssue, setTheme, toggleLang])

  const safeIdx = Math.min(activeIdx, Math.max(0, items.length - 1))

  useEffect(() => {
    if (!open) return
    const activeEl = listRef.current?.querySelector(`[data-palette-idx="${safeIdx}"]`) as HTMLElement | null
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [safeIdx, open])

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((i) => (items.length ? (i + 1) % items.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0))
    } else if (e.key === 'Enter' && items[safeIdx]) {
      e.preventDefault()
      items[safeIdx].action()
    }
  }

  // Group items preserving order
  const grouped = useMemo(() => {
    const groups: { name: string; entries: { item: PaletteItem; index: number }[] }[] = []
    items.forEach((item, index) => {
      const existing = groups.find((g) => g.name === item.group)
      if (existing) existing.entries.push({ item, index })
      else groups.push({ name: item.group, entries: [{ item, index }] })
    })
    return groups
  }, [items])

  const liveSearchKeys = useMemo(() => liveIssues.map((i) => i.key), [liveIssues])

  return (
    <>
      <button
        type="button"
        onClick={openPalette}
        title={vi ? 'Tìm ticket, dự án hoặc lệnh (Ctrl+K)' : 'Search tickets, projects or commands (Ctrl+K)'}
        aria-label={vi ? 'Mở tìm kiếm nhanh (Ctrl+K)' : 'Open command palette (Ctrl+K)'}
        className="inline-flex h-9 w-9 items-center justify-center gap-2 rounded-lg border border-border/80 bg-muted/50 px-0 text-xs text-muted-foreground transition-colors hover:border-border hover:bg-muted/90 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 sm:w-56 sm:justify-between sm:px-2.5"
      >
        <span className="inline-flex items-center gap-2 truncate">
          <Search className="h-3.5 w-3.5 shrink-0 opacity-75" />
          <span className="hidden truncate sm:inline">{vi ? 'Tìm ticket…' : 'Search tickets…'}</span>
        </span>
        <kbd className="hidden rounded border border-border/70 bg-card/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground md:inline">
          Ctrl K
        </kbd>
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-3 pt-[max(env(safe-area-inset-top),0.75rem)] backdrop-blur-sm sm:px-4 sm:pt-[12vh]"
          onClick={closePalette}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={vi ? 'Tìm kiếm nhanh' : 'Command palette'}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82dvh] w-full max-w-xl flex-col overflow-hidden rounded-xl border bg-card shadow-2xl sm:max-h-[72vh]"
          >
            <div className="flex items-center gap-2.5 border-b px-3.5 py-2.5 sm:px-4 sm:py-3">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setActiveIdx(0)
                }}
                onKeyDown={onInputKeyDown}
                placeholder={
                  vi
                    ? 'Tìm ticket (từ khóa, mã FDA-123, số hoặc link JIRA)...'
                    : 'Search tickets (keyword, FDA-123, number or JIRA URL)...'
                }
                aria-label={vi ? 'Tìm nhanh' : 'Quick search'}
                className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none sm:text-sm"
              />
              {(loadingProjects || searchingIssues) && (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
              )}
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    setActiveIdx(0)
                    inputRef.current?.focus()
                  }}
                  aria-label={vi ? 'Xóa từ khóa' : 'Clear search'}
                  className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={closePalette}
                aria-label={vi ? 'Đóng' : 'Close'}
                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div ref={listRef} className="flex-1 overflow-y-auto overscroll-contain p-2">
              {grouped.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {searchingIssues
                    ? (vi ? 'Đang tìm ticket trên JIRA...' : 'Searching JIRA tickets...')
                    : (vi ? 'Không tìm thấy kết quả phù hợp.' : 'No matching results.')}
                </p>
              ) : (
                grouped.map((g) => (
                  <div key={g.name} className="mb-2 last:mb-0">
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {g.name}
                    </div>
                    <div className="space-y-0.5">
                      {g.entries.map(({ item, index }) => {
                        const active = index === safeIdx
                        return (
                          <div
                            key={item.id}
                            data-palette-idx={index}
                            onMouseEnter={() => setActiveIdx(index)}
                            className={cn(
                              'flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors',
                              active ? 'bg-primary/10 text-foreground' : 'text-foreground/90 hover:bg-accent',
                            )}
                          >
                            <button
                              type="button"
                              onClick={item.action}
                              className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus:outline-none"
                            >
                              <span className="shrink-0 text-muted-foreground">{item.icon}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium">{item.label}</span>
                                {item.sub && (
                                  <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>
                                )}
                              </span>
                              {item.badge && (
                                <span
                                  className={cn(
                                    'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold',
                                    item.badgeClassName ?? 'bg-primary/15 text-primary',
                                  )}
                                >
                                  {item.badge}
                                </span>
                              )}
                            </button>
                            {item.secondaryAction && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  item.secondaryAction!.action()
                                }}
                                className="shrink-0 rounded border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary hover:text-primary"
                              >
                                {item.secondaryAction.label}
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="hidden flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground sm:flex">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded border bg-background px-1 font-mono text-[10px]">↑↓</kbd>
                  {vi ? 'Di chuyển' : 'Navigate'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <CornerDownLeft className="h-3 w-3" />
                  {vi ? 'Mở' : 'Select'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded border bg-background px-1 font-mono text-[10px]">Esc</kbd>
                  {vi ? 'Đóng' : 'Close'}
                </span>
              </div>
              <span>{vi ? 'Mẹo: gõ từ khóa, số ticket hoặc dán link JIRA' : 'Tip: type keyword, ticket #, or paste JIRA URL'}</span>
            </div>
          </div>
        </div>,
        document.body,
      )}

      <IssueDetailDrawer
        issueKey={drawerKey}
        siblingKeys={liveSearchKeys.length > 1 && drawerKey && liveSearchKeys.includes(drawerKey) ? liveSearchKeys : undefined}
        onSelectIssue={(k) => setDrawerKey(k)}
        onClose={() => setDrawerKey(null)}
        lang={lang}
      />
      <CreateJiraModal open={createOpen} onClose={() => setCreateOpen(false)} lang={lang} />
    </>
  )
}
