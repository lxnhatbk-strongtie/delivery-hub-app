'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import {
  AtSign,
  CalendarRange,
  ChevronRight,
  FileText,
  Globe,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  RefreshCw,
  Settings,
  Sun,
  UserRound,
  Users,
} from 'lucide-react'
import { AppShell } from '@/components/layouts/app-shell'
import { CommandPalette } from '@/components/command-palette'
import { MentionNotifications } from '@/components/mention-notifications'
import { SmartsheetNotifications } from '@/components/smartsheet-notifications'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useLanguage } from '@/components/language-provider'
import { useMe } from '@/components/use-me'
import { fetchJson, type Settings as AppSettings } from '@/lib/api-client'
import { subscribeNotificationBadges, type BadgeSource } from '@/lib/app-badge'
import { initialsOf } from '@/lib/format'
import { triggerGlobalRefresh, useGlobalRefresh } from '@/lib/global-refresh'
import { pullSyncedPreferences } from '@/lib/prefs-sync'
import { cn } from '@/lib/utils'

const SIDEBAR_KEY = 'delivery-hub-sidebar-collapsed'

type NavItem = {
  href: string
  label: { vi: string; en: string }
  icon: typeof LayoutDashboard
  badgeSource?: BadgeSource
}

const NAV: NavItem[] = [
  { href: '/', label: { vi: 'Tổng quan', en: 'Dashboard' }, icon: LayoutDashboard },
  { href: '/my-work', label: { vi: 'Hộp thư @Mentions', en: '@Mentions Inbox' }, icon: AtSign, badgeSource: 'jira' },
  { href: '/report', label: { vi: 'Báo cáo release', en: 'Release Report' }, icon: FileText },
  { href: '/feedback', label: { vi: 'Phản hồi', en: 'Feedback' }, icon: MessageSquareText, badgeSource: 'smartsheet' },
  { href: '/team', label: { vi: 'Đội ngũ', en: 'Team' }, icon: Users },
  { href: '/settings', label: { vi: 'Cài đặt', en: 'Settings' }, icon: Settings },
]

const MOBILE_NAV: NavItem[] = [
  { href: '/', label: { vi: 'Tổng quan', en: 'Home' }, icon: LayoutDashboard },
  { href: '/my-work', label: { vi: 'Hộp thư', en: 'Inbox' }, icon: AtSign, badgeSource: 'jira' },
  { href: '/feedback', label: { vi: 'Phản hồi', en: 'Feedback' }, icon: MessageSquareText, badgeSource: 'smartsheet' },
  { href: '/report', label: { vi: 'Báo cáo', en: 'Report' }, icon: FileText },
  { href: '/team', label: { vi: 'Đội ngũ', en: 'Team' }, icon: Users },
]

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/' || pathname.startsWith('/project')
  return pathname.startsWith(href)
}

function isMobileTabActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/' || pathname.startsWith('/project')
  return pathname.startsWith(href)
}

function AccountPreferencesMenu() {
  const router = useRouter()
  const me = useMe()
  const { lang, setLang } = useLanguage()
  const { resolvedTheme, setTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const [isCloudMode, setIsCloudMode] = useState(false)
  const vi = lang === 'vi'
  const isDark = resolvedTheme === 'dark'
  const abbr = me ? initialsOf(me, '') : ''

  useEffect(() => {
    let alive = true
    fetch('/api/health', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { mode?: string } | null) => {
        if (alive && d?.mode === 'cloud') setIsCloudMode(true)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={me ? (vi ? `Tài khoản & Tuỳ chọn (${me})` : `Account & Preferences (${me})`) : (vi ? 'Tuỳ chọn giao diện & ngôn ngữ' : 'Theme & language preferences')}
          aria-label={vi ? 'Mở menu tài khoản và tuỳ chọn' : 'Open account and preferences menu'}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border bg-card px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8"
        >
          {abbr ? (
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/15 text-[10px] font-bold text-primary">
              {abbr}
            </span>
          ) : (
            <UserRound className="h-4 w-4 text-muted-foreground" />
          )}
          {me && <span className="hidden max-w-[140px] truncate md:inline">{me}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2 text-xs">
        {me && (
          <div className="mb-2 border-b px-2 pb-2">
            <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {vi ? 'Tài khoản JIRA' : 'JIRA Account'}
            </div>
            <div className="mt-0.5 truncate text-sm font-semibold text-foreground">{me}</div>
          </div>
        )}

        <div className="space-y-2 px-1">
          <div className="flex items-center justify-between gap-2 px-1 py-1">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              {isDark ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              {vi ? 'Giao diện' : 'Theme'}
            </span>
            <div className="inline-flex rounded-md border bg-muted/50 p-0.5">
              <button
                type="button"
                onClick={() => setTheme('light')}
                aria-pressed={!isDark}
                className={cn(
                  'rounded px-2 py-0.5 font-medium transition-colors',
                  !isDark ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {vi ? 'Sáng' : 'Light'}
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                aria-pressed={isDark}
                className={cn(
                  'rounded px-2 py-0.5 font-medium transition-colors',
                  isDark ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {vi ? 'Tối' : 'Dark'}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 px-1 py-1">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <Globe className="h-3.5 w-3.5" />
              {vi ? 'Ngôn ngữ' : 'Language'}
            </span>
            <div className="inline-flex rounded-md border bg-muted/50 p-0.5">
              <button
                type="button"
                onClick={() => setLang('vi')}
                aria-pressed={lang === 'vi'}
                className={cn(
                  'rounded px-2 py-0.5 font-medium transition-colors',
                  lang === 'vi' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                VI
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                aria-pressed={lang === 'en'}
                className={cn(
                  'rounded px-2 py-0.5 font-medium transition-colors',
                  lang === 'en' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                EN
              </button>
            </div>
          </div>
        </div>

        <div className="mt-2 space-y-0.5 border-t pt-2">
          <Link
            href="/my-work"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-foreground transition-colors hover:bg-accent"
          >
            <AtSign className="h-3.5 w-3.5 text-primary" />
            {vi ? 'Hộp thư @Mentions' : '@Mentions Inbox'}
          </Link>
          <Link
            href="/settings"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-foreground transition-colors hover:bg-accent"
          >
            <Settings className="h-3.5 w-3.5 text-muted-foreground" />
            {vi ? 'Cài đặt kết nối' : 'Connection Settings'}
          </Link>
          {isCloudMode && (
            <button
              type="button"
              onClick={async () => {
                setOpen(false)
                try {
                  await fetch('/api/auth/logout', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: '{}',
                  })
                } finally {
                  router.replace('/login')
                  router.refresh()
                }
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-destructive transition-colors hover:bg-destructive/10"
            >
              <LogOut className="h-3.5 w-3.5" />
              {vi ? 'Đăng xuất' : 'Sign out'}
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function AppFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/'
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const current = NAV.find((n) => isActive(pathname, n.href))
  const [collapsed, setCollapsed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [badges, setBadges] = useState<Record<BadgeSource, number>>({ jira: 0, smartsheet: 0 })
  const [pinnedProjects, setPinnedProjects] = useState<string[]>([])

  useEffect(() => {
    return subscribeNotificationBadges((next) => setBadges({ jira: next.jira, smartsheet: next.smartsheet }))
  }, [])

  useEffect(() => {
    queueMicrotask(() => {
      try {
        if (localStorage.getItem(SIDEBAR_KEY) === '1') setCollapsed(true)
      } catch {
        // ignore storage errors
      }
    })
  }, [])

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev
      try { localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0') } catch {}
      return next
    })
  }, [])

  // Desktop keyboard shortcut '[' to toggle sidebar icon-rail
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '[' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      if (window.innerWidth < 1024) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return
      }
      e.preventDefault()
      toggleCollapsed()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [toggleCollapsed])

  const loadPinnedProjects = useCallback(() => {
    if (pathname === '/login') return
    fetchJson<AppSettings>('/api/settings')
      .then((s) => setPinnedProjects(s?.pinnedProjects ?? []))
      .catch(() => {})
  }, [pathname])

  useEffect(() => {
    loadPinnedProjects()
    const onPinnedChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ pinned?: string[] }>).detail
      if (Array.isArray(detail?.pinned)) setPinnedProjects(detail.pinned)
      else loadPinnedProjects()
    }
    window.addEventListener('dh:pinned-projects-changed', onPinnedChanged)
    return () => window.removeEventListener('dh:pinned-projects-changed', onPinnedChanged)
  }, [loadPinnedProjects])

  const handleGlobalRefresh = () => {
    setRefreshing(true)
    triggerGlobalRefresh()
    window.setTimeout(() => setRefreshing(false), 700)
  }

  useEffect(() => {
    if (pathname === '/login') return
    void pullSyncedPreferences(true)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void pullSyncedPreferences(false)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [pathname])

  useGlobalRefresh(() => {
    void pullSyncedPreferences(true)
    loadPinnedProjects()
  })

  const projectMatch = /^\/project\/([^/]+)/.exec(pathname)
  const projectKey = projectMatch ? decodeURIComponent(projectMatch[1]) : null
  const isMentionsInbox = pathname.startsWith('/my-work')

  if (pathname === '/login') {
    return <>{children}</>
  }

  const mobilePageTitle = projectKey
    ? projectKey
    : isMentionsInbox
      ? (vi ? 'Hộp thư' : 'Inbox')
      : (current?.label[lang] ?? 'Delivery Hub')

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center gap-2 px-1 pt-0.5 lg:hidden">
        <img src="/favicon.svg" alt="" width={28} height={28} className="h-7 w-7 shrink-0 rounded-[7px] shadow-sm" />
        <span className="font-display text-sm font-semibold tracking-tight text-foreground">Delivery Hub</span>
      </div>

      <nav className="flex flex-col gap-1" aria-label={vi ? 'Điều hướng chính' : 'Main navigation'}>
        {NAV.map((item) => {
          const Icon = item.icon
          const active = isActive(pathname, item.href)
          const count = item.badgeSource ? badges[item.badgeSource] : 0
          const tooltip = count > 0 ? `${item.label[lang]} (${count})` : item.label[lang]
          return (
            <Link
              key={item.href}
              href={item.href}
              title={collapsed ? tooltip : undefined}
              aria-label={collapsed ? tooltip : undefined}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                collapsed && 'lg:justify-center lg:px-0 lg:py-2.5',
                active
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-primary" />}
              <span className="relative inline-flex shrink-0">
                <Icon className="h-4 w-4 shrink-0" />
                {count > 0 && collapsed && (
                  <span className="hidden lg:flex absolute -right-2 -top-1.5 min-h-[15px] min-w-[15px] items-center justify-center rounded-full bg-destructive px-1 font-mono text-[9px] font-bold leading-none text-destructive-foreground shadow-sm">
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </span>
              <span className={cn('min-w-0 flex-1 truncate', collapsed && 'lg:hidden')}>{item.label[lang]}</span>
              {count > 0 && (
                <span
                  className={cn(
                    'ml-auto inline-flex min-h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-semibold leading-none',
                    active ? 'bg-primary text-primary-foreground' : 'bg-destructive/15 text-destructive',
                    collapsed && 'lg:hidden',
                  )}
                >
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </Link>
          )
        })}
      </nav>

      {pinnedProjects.length > 0 && (
        <div className="mt-4 flex min-h-0 flex-1 flex-col border-t border-border/70 pt-3">
          <div
            className={cn(
              'mb-1.5 flex items-center gap-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground',
              collapsed && 'lg:justify-center lg:px-0',
            )}
            title={collapsed ? (vi ? 'Dự án đã ghim' : 'Pinned projects') : undefined}
          >
            <Pin className="h-3 w-3 shrink-0 opacity-75" />
            <span className={cn('truncate', collapsed && 'lg:hidden')}>
              {vi ? 'Dự án đã ghim' : 'Pinned projects'}
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
            {pinnedProjects.map((key) => {
              const href = `/project/${encodeURIComponent(key)}`
              const active = projectKey?.toUpperCase() === key.toUpperCase()
              return (
                <Link
                  key={key}
                  href={href}
                  title={key}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    collapsed && 'lg:justify-center lg:px-1',
                    active
                      ? 'bg-primary/10 text-primary'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-primary" />}
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center justify-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none',
                      active
                        ? 'border-primary/40 bg-primary/15 text-primary'
                        : 'border-border/70 bg-muted/60 text-foreground/80',
                      collapsed ? 'lg:w-10 lg:truncate' : '',
                    )}
                  >
                    {key}
                  </span>
                  <span className={cn('truncate text-[11px] opacity-75', collapsed && 'lg:hidden')}>
                    {vi ? 'Mở dự án' : 'Open project'}
                  </span>
                </Link>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )

  const header = (
    <div className="flex flex-1 items-center justify-between gap-2 sm:gap-3">
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={collapsed ? (vi ? 'Mở rộng menu ([)' : 'Expand sidebar ([)') : (vi ? 'Thu gọn menu ([)' : 'Collapse sidebar ([)')}
          title={collapsed ? (vi ? 'Mở rộng menu ([)' : 'Expand sidebar ([)') : (vi ? 'Thu gọn menu ([)' : 'Collapse sidebar ([)')}
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:inline-flex"
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>

        <Link href="/" title="Delivery Hub" className="flex min-w-0 shrink items-center gap-2 rounded-lg py-0.5 pr-1">
          <img src="/favicon.svg" alt="" width={28} height={28} className="h-7 w-7 shrink-0 rounded-[7px] shadow-sm" />
          <span className="hidden font-display text-[15px] font-semibold tracking-tight text-foreground sm:inline">Delivery Hub</span>
          <span className="truncate font-display text-sm font-semibold tracking-tight text-foreground sm:hidden">
            {mobilePageTitle}
          </span>
        </Link>

        <span className="hidden h-4 w-px bg-border sm:inline-block" aria-hidden="true" />

        <div className="hidden min-w-0 items-center gap-1.5 text-xs text-muted-foreground sm:flex">
          <CalendarRange className="h-3.5 w-3.5 shrink-0 text-primary/80" />
          {projectKey ? (
            <>
              <Link href="/" className="truncate transition-colors hover:text-foreground">
                {current?.label[lang] ?? 'Delivery Hub'}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
              <span className="truncate font-mono text-xs font-semibold text-foreground">{projectKey}</span>
            </>
          ) : isMentionsInbox ? (
            <>
              <Link href="/" className="truncate transition-colors hover:text-foreground">
                {vi ? 'Tổng quan' : 'Dashboard'}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
              <span className="truncate font-medium text-foreground">@Mentions &amp; Recent Tickets</span>
            </>
          ) : (
            <span className="truncate font-medium text-foreground">
              {current?.label[lang] ?? 'Delivery Hub'}
            </span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <CommandPalette />
        <button
          type="button"
          onClick={handleGlobalRefresh}
          title={vi ? 'Làm mới dữ liệu' : 'Refresh'}
          aria-label={vi ? 'Làm mới dữ liệu' : 'Refresh'}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-muted/50 text-muted-foreground transition-colors hover:border-border hover:bg-muted/90 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 sm:w-8"
        >
          <RefreshCw className={cn('h-4 w-4 sm:h-3.5 sm:w-3.5', refreshing && 'animate-spin')} />
        </button>
        <MentionNotifications />
        <SmartsheetNotifications />
        <AccountPreferencesMenu />
      </div>
    </div>
  )

  const bottomNav = (
    <div className="mx-auto grid h-14 max-w-lg grid-cols-5">
      {MOBILE_NAV.map((item) => {
        const Icon = item.icon
        const active = isMobileTabActive(pathname, item.href)
        const count = item.badgeSource ? badges[item.badgeSource] : 0
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            onClick={(e) => {
              if (active && pathname === item.href) {
                e.preventDefault()
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }
            }}
            className={cn(
              'relative flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors active:scale-95',
              active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {active && <span className="absolute top-0 h-[2px] w-7 rounded-b-full bg-primary" />}
            <span className="relative inline-flex">
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {count > 0 && (
                <span className="absolute -right-2 -top-1.5 flex min-h-[15px] min-w-[15px] items-center justify-center rounded-full bg-destructive px-1 font-mono text-[9px] font-bold leading-none text-destructive-foreground shadow-sm">
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </span>
            <span className="max-w-full truncate px-1 leading-none">{item.label[lang]}</span>
          </Link>
        )
      })}
    </div>
  )

  return (
    <AppShell sidebar={sidebar} header={header} bottomNav={bottomNav} collapsed={collapsed}>
      {children}
    </AppShell>
  )
}
