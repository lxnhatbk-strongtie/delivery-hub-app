'use client'

import { useCallback, useEffect, useState } from 'react'

const DENSITY_KEY = 'delivery-hub-table-density'
const DENSITY_EVENT = 'dh:table-density-changed'

export function useTableDensity() {
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const sync = () => {
      try {
        setCompact(localStorage.getItem(DENSITY_KEY) === 'compact')
      } catch {
        // ignore storage errors
      }
    }
    queueMicrotask(sync)
    window.addEventListener(DENSITY_EVENT, sync)
    return () => window.removeEventListener(DENSITY_EVENT, sync)
  }, [])

  const toggleCompact = useCallback(() => {
    setCompact((prev) => {
      const next = !prev
      try {
        localStorage.setItem(DENSITY_KEY, next ? 'compact' : 'comfortable')
      } catch {
        // ignore storage errors
      }
      window.dispatchEvent(new Event(DENSITY_EVENT))
      return next
    })
  }, [])

  return { compact, toggleCompact }
}
