'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  BarChart3,
  CalendarRange,
  CheckSquare,
  ChevronRight,
  FileText,
  LayoutDashboard,
  MessageSquareText,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Users,
} from 'lucide-react'
import { AppShell } from '@/components/layouts/app-shell'
import { ThemeToggle } from '@/components/theme-toggle'
import { UserBadge } from '@/components/user-badge'
import { MentionNotifications } from '@/components/mention-notifications'
import { SmartsheetNotifications } from '@/components/smartsheet-notifications'
import { CommandPalette } from '@/components/command-palette'
import { LanguageToggle } from '@/components/language-toggle'
import { useLanguage } from '@/components/language-provider'
import { cn } from '@/lib/utils'

const SIDEBAR_KEY = 'delivery-hub-sidebar-collapsed'

const NAV = [
  { href: '/', label: { vi: 'Tổng quan', en: 'Dashboard' }, icon: LayoutDashboard },
  { href: '/my-work', label: { vi: 'Việc của tôi', en: 'My Work' }, icon: CheckSquare },
  { href: '/report', label: { vi: 'Báo cáo release', en: 'Release Report' }, icon: FileText },
  { href: '/feedback', label: { vi: 'Phản hồi', en: 'Feedback' }, icon: MessageSquareText },
  { href: '/team', label: { vi: 'Đội ngũ', en: 'Team' }, icon: Users },
  { href: '/settings', label: { vi: 'Cài đặt', en: 'Settings' }, icon: Settings },
]

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/' || pathname.startsWith('/project')
  return pathname.startsWith(href)
}

export function AppFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/'
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const current = NAV.find((n) => isActive(pathname, n.href))
  const [collapsed, setCollapsed] = useState(false)

  useEffect(() => {
    queueMicrotask(() => {
      try {
        if (localStorage.getItem(SIDEBAR_KEY) === '1') setCollapsed(true)
      } catch {
        // ignore storage errors
      }
    })
  }, [])

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev
      try { localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0') } catch {}
      return next
    })
  }

  const projectMatch = /^\/project\/([^/]+)/.exec(pathname)
  const projectKey = projectMatch ? decodeURIComponent(projectMatch[1]) : null

  const sidebar = (
    <div className="flex h-full flex-col">
      <Link
        href="/"
        title="Delivery Hub"
        className={cn(
          'mb-6 flex items-center rounded-lg pt-1 transition-all',
          collapsed ? 'justify-center px-0' : 'gap-2.5 px-2',
        )}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-orange-600 text-primary-foreground shadow-sm">
          <BarChart3 className="h-5 w-5" />
        </span>
        {!collapsed && (
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-display text-base font-bold tracking-tight">Delivery Hub</span>
            <span className="block truncate text-[11px] text-muted-foreground">JIRA · Smartsheet</span>
          </span>
        )}
      </Link>

      <nav className="flex flex-1 flex-col gap-1" aria-label={vi ? 'Điều hướng chính' : 'Main navigation'}>
        {NAV.map((item) => {
          const Icon = item.icon
          const active = isActive(pathname, item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              title={collapsed ? item.label[lang] : undefined}
              className={cn(
                'relative flex items-center rounded-md text-sm font-medium transition-colors duration-fast',
                collapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2',
                active
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-primary" />}
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label[lang]}</span>}
            </Link>
          )
        })}
      </nav>

      <div className="mt-4 hidden border-t pt-3 lg:block">
        <button
          type="button"
          onClick={toggleCollapsed}
          title={collapsed ? (vi ? 'Mở rộng menu' : 'Expand sidebar') : (vi ? 'Thu gọn menu' : 'Collapse sidebar')}
          className={cn(
            'flex w-full items-center rounded-md py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
            collapsed ? 'justify-center px-0' : 'gap-2.5 px-3',
          )}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          {!collapsed && <span>{vi ? 'Thu gọn menu' : 'Collapse'}</span>}
        </button>
      </div>
    </div>
  )

  const header = (
    <div className="flex flex-1 items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
        <CalendarRange className="h-4 w-4 shrink-0 text-primary/80" />
        <span className={cn('truncate', !projectKey && 'font-semibold text-foreground')}>
          {current?.label[lang] ?? 'Delivery Hub'}
        </span>
        {projectKey && (
          <>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
            <span className="truncate font-mono text-xs font-semibold text-foreground">{projectKey}</span>
          </>
        )}
      </div>
      <div className="flex items-center gap-1.5 sm:gap-2">
        <CommandPalette />
        <MentionNotifications />
        <SmartsheetNotifications />
        <UserBadge />
        <LanguageToggle />
        <ThemeToggle />
      </div>
    </div>
  )

  return (
    <AppShell sidebar={sidebar} header={header} collapsed={collapsed}>
      {children}
    </AppShell>
  )
}
