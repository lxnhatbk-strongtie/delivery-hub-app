'use client'

import { MENTION_SEEN_EVENT, MENTION_SEEN_KEY } from '@/lib/mention-notifications'
import type { SyncedPreferences } from '@/lib/firestore-prefs'

export const SMARTSHEET_SEEN_KEY = 'smartsheet-feedback-seen'
export const SMARTSHEET_SEEN_EVENT = 'dh:smartsheet-seen:change'
export const HIDDEN_SHEETS_KEY = 'dh:feedback:hiddenSheets'
export const HIDDEN_SHEETS_EVENT = 'dh:hidden-sheets:change'

let lastPullAt = 0
let pullInFlight: Promise<boolean> | null = null
const pendingPatch: SyncedPreferences = {}
let flushTimer: number | null = null

function writeListIfChanged(key: string, next: string[], eventName: string): void {
  try {
    const serialized = JSON.stringify(next)
    const current = window.localStorage.getItem(key)
    if (current === serialized) return
    if (next.length === 0 && key === HIDDEN_SHEETS_KEY) {
      if (current === null) return
      window.localStorage.removeItem(key)
    } else {
      window.localStorage.setItem(key, serialized)
    }
    window.dispatchEvent(new Event(eventName))
  } catch {
    // ignore storage errors
  }
}

/**
 * Pulls synced UI preferences from /api/preferences (Firestore in Cloud Run)
 * and hydrates localStorage + dispatches in-tab update events.
 * Safe no-op in local mode or when Firestore is unavailable.
 */
export async function pullSyncedPreferences(force = false): Promise<boolean> {
  if (typeof window === 'undefined') return false
  const now = Date.now()
  if (!force && now - lastPullAt < 30_000) return false
  if (pullInFlight) return pullInFlight

  lastPullAt = now
  pullInFlight = (async () => {
    try {
      const res = await fetch('/api/preferences', { cache: 'no-store' })
      if (!res.ok) return false
      const body = (await res.json().catch(() => null)) as { synced?: boolean; prefs?: SyncedPreferences | null } | null
      if (!body?.synced || !body.prefs) return false

      const { seenMentions, seenSmartsheet, hiddenSheets } = body.prefs
      if (Array.isArray(seenMentions)) {
        writeListIfChanged(MENTION_SEEN_KEY, seenMentions, MENTION_SEEN_EVENT)
      }
      if (Array.isArray(seenSmartsheet)) {
        writeListIfChanged(SMARTSHEET_SEEN_KEY, seenSmartsheet, SMARTSHEET_SEEN_EVENT)
      }
      if (Array.isArray(hiddenSheets)) {
        writeListIfChanged(HIDDEN_SHEETS_KEY, hiddenSheets, HIDDEN_SHEETS_EVENT)
      }
      return true
    } catch {
      return false
    } finally {
      pullInFlight = null
    }
  })()

  return pullInFlight
}

/**
 * Debounced background PATCH to /api/preferences for explicit user actions only.
 * Never throws or blocks local UI updates.
 */
export function syncPrefsPatch(patch: SyncedPreferences): void {
  if (typeof window === 'undefined') return
  Object.assign(pendingPatch, patch)
  if (flushTimer !== null) window.clearTimeout(flushTimer)
  flushTimer = window.setTimeout(() => {
    flushTimer = null
    const payload: SyncedPreferences = { ...pendingPatch }
    for (const k of Object.keys(pendingPatch) as (keyof SyncedPreferences)[]) {
      delete pendingPatch[k]
    }
    if (Object.keys(payload).length === 0) return
    void fetch('/api/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    }).catch(() => {})
  }, 400)
}
