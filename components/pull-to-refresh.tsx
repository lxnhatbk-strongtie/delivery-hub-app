'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowDown, RefreshCw } from 'lucide-react'
import { useLanguage } from '@/components/language-provider'
import { triggerGlobalRefresh } from '@/lib/global-refresh'
import { cn } from '@/lib/utils'

const THRESHOLD = 68
const MAX_PULL = 104

export function PullToRefresh() {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [pullY, setPullY] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const stateRef = useRef<{ startY: number; startX: number; active: boolean } | null>(null)
  const pullYRef = useRef(0)
  const refreshingRef = useRef(false)

  useEffect(() => {
    const onTouchStart = (e: TouchEvent) => {
      if (refreshingRef.current || e.touches.length !== 1) return
      if (window.innerWidth >= 1024) return
      if (window.scrollY > 2) return
      // Never trigger while a drawer/modal locks body scrolling
      if (document.body.style.overflow === 'hidden') return
      const target = e.target instanceof HTMLElement ? e.target : null
      if (target?.closest('[role="dialog"], input, textarea, select')) return
      const t = e.touches[0]
      stateRef.current = { startY: t.clientY, startX: t.clientX, active: false }
    }

    const onTouchMove = (e: TouchEvent) => {
      const s = stateRef.current
      if (!s || e.touches.length !== 1) return
      if (window.scrollY > 2) {
        stateRef.current = null
        pullYRef.current = 0
        setPullY(0)
        return
      }
      const t = e.touches[0]
      const dy = t.clientY - s.startY
      const dx = t.clientX - s.startX
      if (!s.active) {
        if (dy < 12) return
        if (Math.abs(dx) > dy * 0.8) {
          stateRef.current = null
          return
        }
        s.active = true
      }
      const damped = Math.min(MAX_PULL, Math.max(0, (dy - 10) * 0.55))
      pullYRef.current = damped
      setPullY(damped)
    }

    const onTouchEnd = () => {
      const s = stateRef.current
      stateRef.current = null
      const dist = pullYRef.current
      pullYRef.current = 0
      if (!s?.active || dist < THRESHOLD) {
        setPullY(0)
        return
      }
      refreshingRef.current = true
      setRefreshing(true)
      setPullY(52)
      triggerGlobalRefresh()
      window.setTimeout(() => {
        refreshingRef.current = false
        setRefreshing(false)
        setPullY(0)
      }, 850)
    }

    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    return () => {
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [])

  if (pullY <= 4 && !refreshing) return null
  const ready = pullY >= THRESHOLD

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-30 flex justify-center lg:hidden print:hidden"
      style={{
        transform: `translate3d(0, ${Math.min(pullY, 64) - 44}px, 0)`,
        opacity: Math.min(1, pullY / 38),
      }}
    >
      <div className="inline-flex items-center gap-1.5 rounded-full border bg-card/95 px-3 py-1.5 text-xs font-medium text-foreground shadow-md backdrop-blur-md">
        {refreshing ? (
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-primary" />
        ) : (
          <ArrowDown
            className={cn(
              'h-3.5 w-3.5 text-primary transition-transform duration-150',
              ready && 'rotate-180',
            )}
          />
        )}
        <span>
          {refreshing
            ? (vi ? 'Đang làm mới...' : 'Refreshing...')
            : ready
              ? (vi ? 'Thả để làm mới' : 'Release to refresh')
              : (vi ? 'Kéo để làm mới' : 'Pull to refresh')}
        </span>
      </div>
    </div>
  )
}
