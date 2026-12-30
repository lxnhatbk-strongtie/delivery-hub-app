'use client'

import { useEffect, useRef } from 'react'

const GLOBAL_REFRESH_EVENT = 'dh:global-refresh'

export function triggerGlobalRefresh(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(GLOBAL_REFRESH_EVENT))
}

export function useGlobalRefresh(handler: () => void): void {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  }, [handler])

  useEffect(() => {
    const listener = () => ref.current()
    window.addEventListener(GLOBAL_REFRESH_EVENT, listener)
    return () => window.removeEventListener(GLOBAL_REFRESH_EVENT, listener)
  }, [])
}
