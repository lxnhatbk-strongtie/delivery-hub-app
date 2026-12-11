'use client'

import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function RefreshButton({ onRefresh, loading, disabled = false, label, iconOnly = false }: {
  onRefresh: () => void
  loading: boolean
  disabled?: boolean
  label: string
  iconOnly?: boolean
}) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [floating, setFloating] = useState(false)

  useEffect(() => {
    const element = anchor.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => {
      setFloating(!entry.isIntersecting && entry.boundingClientRect.bottom <= 56)
    }, { rootMargin: '-56px 0px 0px 0px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const icon = <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
  return (
    <>
      <span ref={anchor} className="inline-flex">
        <Button type="button" variant={iconOnly ? 'ghost' : 'outline'} size={iconOnly ? 'icon-sm' : 'sm'}
          onClick={onRefresh} disabled={disabled || loading} aria-label={label} title={label}>
          {icon}{!iconOnly && label}
        </Button>
      </span>
      {floating && (
        <Button type="button" size="sm" onClick={onRefresh} disabled={disabled || loading}
          aria-label={label} title={label}
          className="fixed bottom-4 right-4 z-20 shadow-lg print:hidden">
          {icon}{label}
        </Button>
      )}
    </>
  )
}
