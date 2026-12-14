'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { PanelLeft } from 'lucide-react'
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
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <div className="min-h-screen bg-background">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 border-r border-border/80 bg-card/95 backdrop-blur-sm transition-[width,transform] duration-normal ease-out lg:translate-x-0 print:hidden',
          collapsed ? 'w-[68px]' : 'w-60',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className={cn('flex h-full flex-col overflow-y-auto', collapsed ? 'px-2 py-3.5' : 'p-3.5')}>
          {sidebar}
        </div>
      </aside>

      {/* Main area */}
      <div className={cn('transition-[padding] duration-normal ease-out print:pl-0', collapsed ? 'lg:pl-[68px]' : 'lg:pl-60')}>
        {/* Header */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border/80 bg-card/85 px-4 backdrop-blur-md sm:px-6 print:hidden">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setSidebarOpen(true)}
            aria-label={lang === 'vi' ? 'Mở menu' : 'Toggle menu'}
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
