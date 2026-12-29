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
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar: always full width on mobile drawer; collapsible on lg+ */}
      <aside
        role={sidebarOpen ? 'dialog' : undefined}
        aria-modal={sidebarOpen ? 'true' : undefined}
        aria-label={lang === 'vi' ? 'Menu điều hướng' : 'Navigation menu'}
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-60 border-r border-border/80 bg-[hsl(var(--surface-chrome)/0.96)] backdrop-blur-sm transition-[width,transform] duration-normal ease-out lg:translate-x-0 print:hidden',
          collapsed && 'lg:w-[68px]',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className={cn('relative flex h-full flex-col overflow-y-auto p-3.5', collapsed && 'lg:px-2 lg:py-3.5')}>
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

      {/* Main area */}
      <div className={cn('transition-[padding] duration-normal ease-out print:pl-0', collapsed ? 'lg:pl-[68px]' : 'lg:pl-60')}>
        {/* Header */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border/80 bg-[hsl(var(--surface-chrome)/0.88)] px-4 backdrop-blur-md sm:px-6 print:hidden">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 lg:hidden"
            onClick={() => setSidebarOpen(true)}
            aria-label={lang === 'vi' ? 'Mở menu' : 'Open menu'}
            aria-expanded={sidebarOpen}
          >
            <PanelLeft className="h-5 w-5" />
          </Button>
          {header}
        </header>

        {/* Content */}
        <main className={cn('p-3 sm:p-4 lg:p-6 print:p-0', className)}>
          {children}
        </main>
      </div>
    </div>
  )
}
