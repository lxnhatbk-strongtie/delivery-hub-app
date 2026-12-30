'use client'

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import {
  AtSign,
  Bookmark,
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
import { IssueDetailDrawer } from '@/components/issue-detail-drawer'
import { CreateJiraModal } from '@/components/create-jira-modal'
import { fetchJson, type Project } from '@/lib/api-client'
import { ISSUE_KEY_RE } from '@/lib/validation'
import { cn } from '@/lib/utils'

const PRESETS_KEY = 'delivery-hub-report-presets'

type SavedPreset = {
  id: string
  name: string
  mode: 'week' | 'month' | 'release'
  projects: string[]
  pairs: { project: string; version: string }[]
}

type PaletteItem = {
  id: string
  group: string
  label: string
  sub?: string
  keywords?: string
  icon: ReactNode
  badge?: string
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

  const [drawerKey, setDrawerKey] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)

  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const openPalette = useCallback(() => {
    setQuery('')
    setActiveIdx(0)
    setPresets(readPresets())
    setOpen(true)
  }, [])

  const closePalette = useCallback(() => {
    setOpen(false)
  }, [])

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((cur) => {
          if (!cur) {
            setQuery('')
            setActiveIdx(0)
            setPresets(readPresets())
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

    // 1. Direct JIRA issue key lookup
    if (ISSUE_KEY_RE.test(trimmed)) {
      const upperKey = trimmed.toUpperCase()
      out.push({
        id: `issue:${upperKey}`,
        group: vi ? 'Mở nhanh Issue' : 'Open Issue',
        label: vi ? `Mở chi tiết ${upperKey}` : `Open details for ${upperKey}`,
        sub: vi ? 'Xem mô tả, subtasks, bình luận & @mention ngay tại đây' : 'View description, subtasks, comments & @mentions in drawer',
        icon: <PanelRightOpen className="h-4 w-4 text-primary" />,
        badge: 'Drawer',
        action: () => {
          closePalette()
          setDrawerKey(upperKey)
        },
      })
    }

    // 2. Navigation pages
    const navItems: PaletteItem[] = [
      { id: 'nav:/', group: vi ? 'Điều hướng' : 'Navigation', label: vi ? 'Tổng quan dự án' : 'Dashboard', sub: '/', keywords: 'home dashboard tong quan', icon: <LayoutDashboard className="h-4 w-4" />, action: () => go('/') },
      { id: 'nav:/my-work', group: vi ? 'Điều hướng' : 'Navigation', label: vi ? 'Hộp thư @Mentions' : '@Mentions Inbox', sub: '/my-work', keywords: 'my work viec cua toi mentions hop thu inbox reply', icon: <AtSign className="h-4 w-4" />, action: () => go('/my-work') },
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

    // 3. Saved Report Presets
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

    // 4. JIRA Projects (filtered, max 10)
    const matchedProjects = projects
      .filter((p) => !needle || p.key.toLowerCase().includes(needle) || p.name.toLowerCase().includes(needle) || p.lead.toLowerCase().includes(needle))
      .slice(0, needle ? 12 : 6)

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
          label: vi ? 'Dashboard' : 'Dashboard',
          action: () => go(`/project/${k}`),
        },
      })
    }

    // 5. Quick Actions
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
  }, [query, vi, presets, projects, resolvedTheme, closePalette, go, setTheme, toggleLang])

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

  return (
    <>
      <button
        type="button"
        onClick={openPalette}
        title={vi ? 'Tìm nhanh & mở ticket (Ctrl+K)' : 'Quick jump & open issue (Ctrl+K)'}
        aria-label={vi ? 'Mở tìm kiếm nhanh (Ctrl+K)' : 'Open command palette (Ctrl+K)'}
        className="inline-flex h-8 items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/50 px-2.5 text-xs text-muted-foreground transition-colors hover:border-border hover:bg-muted/90 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-56"
      >
        <span className="inline-flex items-center gap-2 truncate">
          <Search className="h-3.5 w-3.5 shrink-0 opacity-75" />
          <span className="hidden truncate sm:inline">{vi ? 'Tìm kiếm…' : 'Search…'}</span>
        </span>
        <kbd className="hidden rounded border border-border/70 bg-card/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground md:inline">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-sm"
          onClick={closePalette}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={vi ? 'Tìm kiếm nhanh' : 'Command palette'}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[72vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border bg-card shadow-2xl"
          >
            <div className="flex items-center gap-2.5 border-b px-4 py-3">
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
                    ? 'Nhập mã ticket (vd ET-123), tên dự án, bộ lọc hoặc trang...'
                    : 'Type an issue key (e.g. ET-123), project, preset, or page...'
                }
                aria-label={vi ? 'Tìm nhanh' : 'Quick search'}
                className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              {loadingProjects && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
              <button
                type="button"
                onClick={closePalette}
                aria-label={vi ? 'Đóng' : 'Close'}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div ref={listRef} className="flex-1 overflow-y-auto p-2">
              {grouped.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {vi ? 'Không tìm thấy kết quả phù hợp.' : 'No matching results.'}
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
                                <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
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

            <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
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
              <span>{vi ? 'Mẹo: gõ mã ticket như ET-123' : 'Tip: type a key like ET-123'}</span>
            </div>
          </div>
        </div>
      )}

      <IssueDetailDrawer issueKey={drawerKey} onClose={() => setDrawerKey(null)} lang={lang} />
      <CreateJiraModal open={createOpen} onClose={() => setCreateOpen(false)} lang={lang} />
    </>
  )
}
