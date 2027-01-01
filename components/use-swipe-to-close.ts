'use client'

import { useCallback, useRef, useState } from 'react'

function hasHorizontalScrollableAncestor(target: EventTarget | null, boundary: HTMLElement | null): boolean {
  let el = target instanceof HTMLElement ? target : null
  while (el && el !== boundary) {
    const style = window.getComputedStyle(el)
    const overflowX = style.overflowX
    if ((overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 2) {
      return true
    }
    el = el.parentElement
  }
  return false
}

/**
 * Lightweight right-swipe gesture hook for right-anchored mobile drawers.
 * Returns touch handlers and live inline transform styles while dragging.
 */
export function useSwipeToClose(onClose: () => void, enabled = true) {
  const [offsetX, setOffsetX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const startRef = useRef<{ x: number; y: number; time: number; locked: 'none' | 'horizontal' | 'vertical' } | null>(null)

  const onTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (!enabled || e.touches.length !== 1) return
      // Only activate swipe-to-close on touch viewports (< 1024px)
      if (typeof window !== 'undefined' && window.innerWidth >= 1024) return
      if (hasHorizontalScrollableAncestor(e.target, e.currentTarget)) return
      const touch = e.touches[0]
      startRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now(), locked: 'none' }
    },
    [enabled],
  )

  const onTouchMove = useCallback((e: React.TouchEvent<HTMLElement>) => {
    const start = startRef.current
    if (!start || e.touches.length !== 1) return
    const touch = e.touches[0]
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y

    if (start.locked === 'none') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
      if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        start.locked = 'horizontal'
        setDragging(true)
      } else {
        start.locked = 'vertical'
        return
      }
    }

    if (start.locked === 'horizontal') {
      setOffsetX(Math.max(0, dx))
    }
  }, [])

  const finish = useCallback(() => {
    const start = startRef.current
    startRef.current = null
    if (!start || start.locked !== 'horizontal') {
      setDragging(false)
      setOffsetX(0)
      return
    }
    const elapsed = Math.max(1, Date.now() - start.time)
    const velocity = offsetX / elapsed // px per ms
    const shouldClose = offsetX >= 96 || (offsetX >= 48 && velocity >= 0.45)
    setDragging(false)
    setOffsetX(0)
    if (shouldClose) onClose()
  }, [offsetX, onClose])

  const swipeStyle: React.CSSProperties | undefined =
    offsetX > 0 || dragging
      ? {
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: dragging ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        }
      : undefined

  return {
    swipeHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd: finish,
      onTouchCancel: finish,
    },
    swipeStyle,
    isSwiping: dragging,
  }
}
