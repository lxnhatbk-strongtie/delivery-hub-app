'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { PanelLeft, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/components/language-provider'

export function AppShell({
  sidebar,
  header,
  children,
  collapsed = false,
  className,
}: {
  sidebar: React.ReactNode
  header?: React.ReactNode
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
      {/* Full-width top header: logo + collapse toggle stay stationary */}
      <header className="sticky top-0 z-40 flex h-14 items-center gap-2.5 border-b border-border/80 bg-[hsl(var(--surface-chrome)/0.92)] px-3 backdrop-blur-md sm:px-4 print:hidden">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0 lg:hidden"
          onClick={() => setSidebarOpen(true)}
          aria-label={lang === 'vi' ? 'Mở menu' : 'Open menu'}
          aria-expanded={sidebarOpen}
        >
          <PanelLeft className="h-4 w-4" />
        </Button>
        {header}
      </header>

      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Navigation sidebar: sits below the top header on desktop; collapses cleanly without moving the logo */}
      <aside
        role={sidebarOpen ? 'dialog' : undefined}
        aria-modal={sidebarOpen ? 'true' : undefined}
        aria-label={lang === 'vi' ? 'Menu điều hướng' : 'Navigation menu'}
        aria-hidden={collapsed ? undefined : undefined}
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-60 border-r border-border/80 bg-[hsl(var(--surface-chrome)/0.96)] backdrop-blur-sm transition-[transform,opacity] duration-normal ease-out lg:top-14 lg:z-30 print:hidden',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
          collapsed ? 'lg:-translate-x-full lg:opacity-0 lg:pointer-events-none' : 'lg:translate-x-0 lg:opacity-100',
        )}
      >
        <div className="relative flex h-full flex-col overflow-y-auto px-3 py-3.5">
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-2 top-2.5 h-8 w-8 lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label={lang === 'vi' ? 'Đóng menu' : 'Close menu'}
          >
            <X className="h-4 w-4" />
          </Button>
          {sidebar}
        </div>
      </aside>

      {/* Main content area */}
      <div className={cn('transition-[padding] duration-normal ease-out print:pl-0', collapsed ? 'lg:pl-0' : 'lg:pl-60')}>
        <main className={cn('p-3 sm:p-4 lg:p-6 print:p-0', className)}>
          {children}
        </main>
      </div>
    </div>
  )
}
