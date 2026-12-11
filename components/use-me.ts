'use client'

import { useEffect, useState } from 'react'
import { fetchJson } from '@/lib/api-client'

let cached: Promise<string> | null = null

/** JIRA display name of the signed-in user ('' while loading or on failure). */
export function useMe(): string {
  const [name, setName] = useState('')
  useEffect(() => {
    let alive = true
    cached ??= fetchJson<{ displayName: string }>('/api/jira/me').then((r) => r?.displayName ?? '').catch(() => { cached = null; return '' })
    cached.then((n) => alive && setName(n))
    return () => { alive = false }
  }, [])
  return name
}
