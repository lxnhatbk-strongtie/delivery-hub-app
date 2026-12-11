'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { MessageSquareText, BarChart3, CalendarRange, FileText, LayoutDashboard, Settings, Users } from 'lucide-react'
import { AppShell } from '@/components/layouts/app-shell'
import { ThemeToggle } from '@/components/theme-toggle'
import { UserBadge } from '@/components/user-badge'
import { MentionNotifications } from '@/components/mention-notifications'
import { SmartsheetNotifications } from '@/components/smartsheet-notifications'
import { LanguageToggle } from '@/components/language-toggle'
import { useLanguage } from '@/components/language-provider'
import { cn } from '@/lib/utils'

const NAV = [
  { href: '/', label: { vi: 'Tổng quan', en: 'Dashboard' }, icon: LayoutDashboard },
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
  const current = NAV.find((n) => isActive(pathname, n.href))

  const sidebar = (
    <div className="flex h-full flex-col">
      <Link href="/" className="mb-8 flex items-center gap-2.5 px-2 pt-1">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
          <BarChart3 className="h-5 w-5" />
        </span>
        <span className="leading-tight">
          <span className="block font-display text-base font-bold tracking-tight">Delivery Hub</span>
          <span className="block text-xs text-muted-foreground">JIRA · Smartsheet</span>
        </span>
      </Link>
      <nav className="flex flex-col gap-1" aria-label={lang === 'vi' ? 'Điều hướng chính' : 'Main navigation'}>
        {NAV.map((item) => {
          const Icon = item.icon
          const active = isActive(pathname, item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors duration-fast',
                active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label[lang]}
            </Link>
          )
        })}
      </nav>
    </div>
  )

  const header = (
    <div className="flex flex-1 items-center justify-between gap-3">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <CalendarRange className="h-4 w-4" />
        <span className="font-medium text-foreground">{current?.label[lang] ?? 'Delivery Hub'}</span>
      </div>
      <div className="flex items-center gap-2">
        <MentionNotifications />
        <SmartsheetNotifications />
        <UserBadge />
        <LanguageToggle />
        <ThemeToggle />
      </div>
    </div>
  )

  return (
    <AppShell sidebar={sidebar} header={header}>
      {children}
    </AppShell>
  )
}
