'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, CheckSquare, FileText, FolderKanban, LayoutDashboard, MessageSquareText, PanelRightOpen, Search, Settings, Users } from 'lucide-react'
import { useLanguage } from '@/components/language-provider'
import { IssueDetailDrawer } from '@/components/issue-detail-drawer'
import { fetchJson, Project } from '@/lib/api-client'
import { cn } from '@/lib/utils'

type UpcomingRelease = { project: string; projectName: string; version: string; releaseDate: string }
type CmdItem = {
  id: string
  group: string
  title: string
  subtitle?: string
  icon: typeof Search
  action: () => void
}

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i

export function CommandPalette() {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const [projects, setProjects] = useState<Project[]>([])
  const [releases, setReleases] = useState<UpcomingRelease[]>([])
  const [loaded, setLoaded] = useState(false)
  const [drawerKey, setDrawerKey] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
      } else if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!open) return
    queueMicrotask(() => {
      setQ('')
      setIdx(0)
    })
    setTimeout(() => inputRef.current?.focus(), 10)
    if (loaded) return
    queueMicrotask(() => setLoaded(true))
    Promise.all([
      fetchJson<{ projects: Project[] }>('/api/jira/projects?scope=all').catch(() => ({ projects: [] })),
      fetchJson<{ releases: UpcomingRelease[] }>('/api/jira/releases/upcoming').catch(() => ({ releases: [] })),
    ]).then(([p, r]) => {
      setProjects(p?.projects ?? [])
      setReleases(r?.releases ?? [])
    })
  }, [open, loaded])

  const go = (href: string) => {
    setOpen(false)
    router.push(href)
  }

  const items = useMemo<CmdItem[]>(() => {
    const needle = q.trim().toLowerCase()
    const out: CmdItem[] = []

    if (KEY_RE.test(q.trim())) {
      const key = q.trim().toUpperCase()
      out.push({
        id: `issue-${key}`,
        group: vi ? 'Mở nhanh Issue' : 'Quick Open Issue',
        title: vi ? `Xem chi tiết ${key}` : `Open details for ${key}`,
        subtitle: vi ? 'Mở ngăn kéo xem mô tả & comment' : 'Open slide-over drawer',
        icon: PanelRightOpen,
        action: () => { setOpen(false); setDrawerKey(key) },
      })
    }

    const navs: { href: string; label: string; icon: typeof LayoutDashboard }[] = [
      { href: '/', label: vi ? 'Tổng quan (Dashboard)' : 'Dashboard', icon: LayoutDashboard },
      { href: '/my-work', label: vi ? 'Việc của tôi (My Work)' : 'My Work', icon: CheckSquare },
      { href: '/report', label: vi ? 'Báo cáo release' : 'Release Report', icon: FileText },
      { href: '/feedback', label: vi ? 'Phản hồi khách hàng' : 'Customer Feedback', icon: MessageSquareText },
      { href: '/team', label: vi ? 'Đội ngũ & Workload' : 'Team & Workload', icon: Users },
      { href: '/settings', label: vi ? 'Cài đặt' : 'Settings', icon: Settings },
    ]
    for (const n of navs) {
      if (!needle || n.label.toLowerCase().includes(needle) || n.href.includes(needle)) {
        out.push({ id: `nav-${n.href}`, group: vi ? 'Trang' : 'Pages', title: n.label, icon: n.icon, action: () => go(n.href) })
      }
    }

    for (const r of releases) {
      const label = `${r.project} - ${r.version}`
      if (!needle || label.toLowerCase().includes(needle) || r.projectName.toLowerCase().includes(needle)) {
        out.push({
          id: `rel-${r.project}-${r.version}`,
          group: vi ? 'Release sắp tới' : 'Upcoming Releases',
          title: label,
          subtitle: `${r.projectName} · ${r.releaseDate}`,
          icon: CalendarClock,
          action: () => go(`/report?mode=release&rel=${encodeURIComponent(`${r.project}::${r.version}`)}`),
        })
      }
    }

    for (const p of projects) {
      if (!needle || p.key.toLowerCase().includes(needle) || p.name.toLowerCase().includes(needle)) {
        out.push({
          id: `proj-${p.key}`,
          group: vi ? 'Dự án' : 'Projects',
          title: `${p.key} — ${p.name}`,
          subtitle: p.lead ? `Lead: ${p.lead}` : undefined,
          icon: FolderKanban,
          action: () => go(`/project/${encodeURIComponent(p.key)}`),
        })
      }
    }

    return out.slice(0, 20)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, projects, releases, vi])

  const safeIdx = Math.min(idx, Math.max(0, items.length - 1))

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => (items.length ? (i + 1) % items.length : 0)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0)) }
    else if (e.key === 'Enter' && items[safeIdx]) { e.preventDefault(); items[safeIdx].action() }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-8 items-center gap-2 rounded-md border bg-muted/40 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        title={vi ? 'Tìm kiếm nhanh (Ctrl+K)' : 'Quick Search (Ctrl+K)'}
      >
        <Search className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{vi ? 'Tìm nhanh...' : 'Quick search...'}</span>
        <kbd className="hidden rounded border bg-background px-1 font-mono text-[10px] sm:inline">Ctrl+K</kbd>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[12vh] backdrop-blur-xs" onClick={() => setOpen(false)}>
          <div className="w-full max-w-xl overflow-hidden rounded-xl border bg-card shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="flex items-center gap-2 border-b px-3.5 py-2.5">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => { setQ(e.target.value); setIdx(0) }}
                onKeyDown={onKeyDown}
                placeholder={vi ? 'Gõ tên dự án, release, trang, hoặc JIRA key (VD: PROJ-123)...' : 'Search projects, releases, pages, or JIRA key (e.g. PROJ-123)...'}
                className="flex-1 bg-transparent text-sm focus:outline-none"
              />
              <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">ESC</kbd>
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-1.5">
              {items.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">{vi ? 'Không tìm thấy kết quả.' : 'No results found.'}</p>
              ) : (
                items.map((item, i) => {
                  const Icon = item.icon
                  const showGroup = i === 0 || items[i - 1].group !== item.group
                  return (
                    <div key={item.id}>
                      {showGroup && (
                        <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          {item.group}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={item.action}
                        onMouseEnter={() => setIdx(i)}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors',
                          i === safeIdx ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-muted',
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0 opacity-75" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{item.title}</div>
                          {item.subtitle && <div className="truncate text-xs text-muted-foreground">{item.subtitle}</div>}
                        </div>
                      </button>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}

      <IssueDetailDrawer issueKey={drawerKey} onClose={() => setDrawerKey(null)} lang={lang} />
    </>
  )
}
