'use client'

import { useEffect, useRef } from 'react'

export function CountFlash({ value, className, children }: { value: number; className?: string; children: React.ReactNode }) {
  const element = useRef<HTMLSpanElement>(null)
  const previous = useRef(value)

  useEffect(() => {
    if (previous.current === value) return
    previous.current = value
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    element.current?.animate(
      [
        { boxShadow: '0 0 0 0 rgba(249, 115, 22, 0)', filter: 'brightness(1)' },
        { boxShadow: '0 0 14px 5px rgba(249, 115, 22, 0.55)', filter: 'brightness(1.25)', offset: 0.35 },
        { boxShadow: '0 0 0 0 rgba(249, 115, 22, 0)', filter: 'brightness(1)' },
      ],
      { duration: 1200, easing: 'ease-out' },
    )
  }, [value])

  return <span ref={element} className={className}>{children}</span>
}
