'use client'

import { useCallback, useEffect, useState } from 'react'

const STORAGE_KEY = 'delivery-hub-drawer-width'
const DEFAULT_WIDTH = 672
const WIDE_WIDTH = 960
const MIN_WIDTH = 500
const MAX_WIDTH = 1160

function clampWidth(w: number): number {
  const viewportMax = typeof window !== 'undefined' ? Math.max(MIN_WIDTH, window.innerWidth - 64) : MAX_WIDTH
  return Math.round(Math.min(Math.max(w, MIN_WIDTH), Math.min(MAX_WIDTH, viewportMax)))
}

export function useResizableDrawer() {
  const [width, setWidth] = useState<number>(DEFAULT_WIDTH)
  const [isResizing, setIsResizing] = useState(false)

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return
        const parsed = Number(raw)
        if (Number.isFinite(parsed) && parsed >= MIN_WIDTH) {
          setWidth(clampWidth(parsed))
        }
      } catch {
        // ignore storage errors
      }
    })
  }, [])

  const persist = useCallback((w: number) => {
    try {
      localStorage.setItem(STORAGE_KEY, String(w))
    } catch {
      // ignore storage errors
    }
  }, [])

  const isWide = width >= 840

  const toggleWide = useCallback(() => {
    setWidth((cur) => {
      const next = clampWidth(cur >= 840 ? DEFAULT_WIDTH : WIDE_WIDTH)
      persist(next)
      return next
    })
  }, [persist])

  const resetWidth = useCallback(() => {
    const next = clampWidth(DEFAULT_WIDTH)
    setWidth(next)
    persist(next)
  }, [persist])

  const onResizePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || window.innerWidth < 1024) return
      e.preventDefault()
      e.stopPropagation()
      setIsResizing(true)
      const prevCursor = document.body.style.cursor
      const prevSelect = document.body.style.userSelect
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'

      let latest = width
      const onMove = (ev: PointerEvent) => {
        latest = clampWidth(window.innerWidth - ev.clientX)
        setWidth(latest)
      }
      const onUp = () => {
        setIsResizing(false)
        document.body.style.cursor = prevCursor
        document.body.style.userSelect = prevSelect
        persist(latest)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [persist, width],
  )

  return {
    width,
    isWide,
    isResizing,
    toggleWide,
    resetWidth,
    onResizePointerDown,
  }
}
