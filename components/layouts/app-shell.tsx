'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { PanelLeft, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PullToRefresh } from '@/components/pull-to-refresh'
import { useLanguage } from '@/components/language-provider'

export function AppShell({
  sidebar,
  header,
  bottomNav,
  children,
  collapsed = false,
  className,
}: {
  sidebar: React.ReactNode
  header?: React.ReactNode
  bottomNav?: React.ReactNode
  children: React.ReactNode
  collapsed?: boolean
  className?: string
}) {
  const { lang } = useLanguage()
  const pathname = usePathname()
  const [sidebarOpen, setSidebarOpen] = useState(false)

  // Close mobile sidebar whenever route changes
  useEffect(() => {
    queueMicrotask(() => setSidebarOpen(false))
  }, [pathname])

  // Close mobile sidebar on Escape
  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sidebarOpen])

  return (
    <div className="min-h-screen bg-background">
      {/* Full-width top header: logo + collapse toggle stay stationary; respects iOS safe-area-inset-top */}
      <header className="sticky top-0 z-40 border-b border-border/80 bg-[hsl(var(--surface-chrome)/0.92)] pt-[env(safe-area-inset-top)] backdrop-blur-md print:hidden">
        <div className="flex h-14 items-center gap-2.5 px-3 sm:px-4">
          {!bottomNav && (
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0 lg:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label={lang === 'vi' ? 'Mở menu' : 'Open menu'}
              aria-expanded={sidebarOpen}
            >
              <PanelLeft className="h-4 w-4" />
            </Button>
          )}
          {header}
        </div>
      </header>

      <PullToRefresh />

      {/* Mobile overlay */}
      {!bottomNav && sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Navigation sidebar: sits below the top header on desktop; collapses cleanly into a 64px icon rail */}
      <aside
        role={sidebarOpen ? 'dialog' : undefined}
        aria-modal={sidebarOpen ? 'true' : undefined}
        aria-label={lang === 'vi' ? 'Menu điều hướng' : 'Navigation menu'}
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-60 border-r border-border/80 bg-[hsl(var(--surface-chrome)/0.96)] pt-[env(safe-area-inset-top)] backdrop-blur-sm transition-[width,transform] duration-normal ease-out lg:top-14 lg:z-30 lg:pt-0 print:hidden',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
          collapsed ? 'lg:w-16 lg:translate-x-0' : 'lg:w-60 lg:translate-x-0',
        )}
      >
        <div
          className={cn(
            'relative flex h-full flex-col overflow-y-auto px-3 py-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))]',
            collapsed && 'lg:px-2',
          )}
        >
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-2 top-2.5 h-9 w-9 lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label={lang === 'vi' ? 'Đóng menu' : 'Close menu'}
          >
            <X className="h-4 w-4" />
          </Button>
          {sidebar}
        </div>
      </aside>

      {/* Main content area */}
      <div className={cn('transition-[padding] duration-normal ease-out print:pl-0', collapsed ? 'lg:pl-16' : 'lg:pl-60')}>
        <main
          className={cn(
            'p-3 sm:p-4 lg:p-6 print:p-0',
            bottomNav && 'pb-[calc(4.25rem+env(safe-area-inset-bottom))] lg:pb-6',
            className,
          )}
        >
          {children}
        </main>
      </div>

      {/* Compact mobile bottom navigation bar (hidden on desktop and print) */}
      {bottomNav && (
        <nav
          aria-label={lang === 'vi' ? 'Điều hướng nhanh' : 'Quick navigation'}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-[hsl(var(--surface-chrome)/0.95)] pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden print:hidden"
        >
          {bottomNav}
        </nav>
      )}
    </div>
  )
}
