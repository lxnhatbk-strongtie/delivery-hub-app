'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  MENTION_SEEN_EVENT,
  MENTION_SEEN_KEY,
  isMentionGroupUnread,
  mentionSeenId,
  readMentionSeen,
  writeMentionSeen,
  type Mention,
  type MentionGroup,
} from '@/lib/mention-notifications'
import { syncPrefsPatch } from '@/lib/prefs-sync'

export function useMentionSeen(options?: { strict?: boolean; onError?: () => void }) {
  const strict = options?.strict ?? false
  const onError = options?.onError
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const [ready, setReady] = useState(false)
  const [storageError, setStorageError] = useState(false)

  useEffect(() => {
    let alive = true
    const syncSeen = () => {
      try {
        const saved = readMentionSeen(strict)
        if (alive) {
          setSeen(saved)
          setStorageError(false)
          setReady(true)
        }
      } catch {
        if (alive) {
          setStorageError(true)
          setReady(false)
        }
      }
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === MENTION_SEEN_KEY || event.key === null) syncSeen()
    }
    queueMicrotask(syncSeen)
    window.addEventListener('storage', onStorage)
    window.addEventListener(MENTION_SEEN_EVENT, syncSeen)
    return () => {
      alive = false
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(MENTION_SEEN_EVENT, syncSeen)
    }
  }, [strict])

  const markRead = useCallback(
    (items: readonly Mention[]) => {
      if (strict && !ready) return
      try {
        const next = readMentionSeen(strict)
        items.forEach((m) => next.add(mentionSeenId(m)))
        writeMentionSeen(next, strict)
        setSeen(next)
        syncPrefsPatch({ seenMentions: Array.from(next) })
      } catch {
        setStorageError(true)
        setReady(false)
        onError?.()
      }
    },
    [strict, ready, onError],
  )

  const toggleGroupRead = useCallback(
    (group: MentionGroup) => {
      try {
        const next = readMentionSeen(strict)
        if (isMentionGroupUnread(group, next)) {
          group.mentions.forEach((m) => next.add(mentionSeenId(m)))
        } else {
          group.mentions.forEach((m) => next.delete(mentionSeenId(m)))
        }
        writeMentionSeen(next, strict)
        setSeen(next)
        syncPrefsPatch({ seenMentions: Array.from(next) })
      } catch {
        setStorageError(true)
        setReady(false)
        onError?.()
      }
    },
    [strict, onError],
  )

  return { seen, ready, storageError, markRead, toggleGroupRead }
}
