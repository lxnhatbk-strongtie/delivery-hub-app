'use client'

import { useCallback, useEffect, useState } from 'react'

export type DesktopNotifySource = 'jira' | 'smartsheet'
export type DesktopNotifyStatus = 'unsupported' | 'denied' | 'off' | 'on'

export type DesktopAlertItem = {
  id: string
  title: string
  body: string
  onClick?: () => void
}

const ENABLED_KEY = 'dh:desktopNotifications:enabled'
const CHANGE_EVENT = 'dh:desktop-notifications-change'
const NOTIFIED_KEY_PREFIX = 'dh:desktopNotified:'
const MAX_STORED_IDS = 250
const ICON_URL = '/icon-192.png'

const seededInSession = new Set<DesktopNotifySource>()

export function isDesktopNotificationSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.Notification !== 'undefined'
}

export function readDesktopNotificationEnabled(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(ENABLED_KEY) === '1'
  } catch {
    return false
  }
}

function writeDesktopNotificationEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ENABLED_KEY, enabled ? '1' : '0')
    window.dispatchEvent(new Event(CHANGE_EVENT))
  } catch {
    // ignore storage errors
  }
}

export function getDesktopNotificationStatus(): DesktopNotifyStatus {
  if (!isDesktopNotificationSupported()) return 'unsupported'
  const perm = window.Notification.permission
  if (perm === 'denied') return 'denied'
  if (perm === 'granted' && readDesktopNotificationEnabled()) return 'on'
  return 'off'
}

function readNotifiedIds(source: DesktopNotifySource): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(`${NOTIFIED_KEY_PREFIX}${source}`)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function writeNotifiedIds(source: DesktopNotifySource, ids: string[]): void {
  if (typeof window === 'undefined') return
  try {
    const trimmed = ids.length > MAX_STORED_IDS ? ids.slice(ids.length - MAX_STORED_IDS) : ids
    window.localStorage.setItem(`${NOTIFIED_KEY_PREFIX}${source}`, JSON.stringify(trimmed))
  } catch {
    // ignore storage errors
  }
}

function fireNotification(title: string, body: string, tag: string, onClick?: () => void): void {
  if (!isDesktopNotificationSupported() || window.Notification.permission !== 'granted') return
  try {
    const n = new window.Notification(title, {
      body,
      icon: ICON_URL,
      badge: ICON_URL,
      tag,
    })
    n.onclick = () => {
      try {
        window.focus()
      } catch {
        // ignore focus errors
      }
      onClick?.()
      n.close()
    }
  } catch {
    // Some mobile browsers expose Notification constructor but disallow direct construction
  }
}

/**
 * Seeds baseline IDs on first poll per page session to avoid reload spam,
 * then fires OS desktop notifications only for newly arrived unread items.
 */
export function processDesktopAlerts(
  source: DesktopNotifySource,
  allCurrentIds: string[],
  unreadItems: DesktopAlertItem[],
  summaryBuilder: (items: DesktopAlertItem[]) => { title: string; body: string; onClick?: () => void },
): void {
  if (typeof window === 'undefined') return
  const stored = readNotifiedIds(source)
  const known = new Set(stored)

  // First successful fetch in this browser session: record all current IDs without firing popups.
  if (!seededInSession.has(source)) {
    seededInSession.add(source)
    let changed = false
    for (const id of allCurrentIds) {
      if (!known.has(id)) {
        known.add(id)
        changed = true
      }
    }
    if (changed) writeNotifiedIds(source, Array.from(known))
    return
  }

  const fresh = unreadItems.filter((item) => !known.has(item.id))

  // Always record all current IDs so turning notifications on later won't replay old items.
  let changed = false
  for (const id of allCurrentIds) {
    if (!known.has(id)) {
      known.add(id)
      changed = true
    }
  }
  if (changed) writeNotifiedIds(source, Array.from(known))

  if (fresh.length === 0) return
  if (getDesktopNotificationStatus() !== 'on') return

  if (fresh.length <= 2) {
    for (const item of fresh) {
      fireNotification(item.title, item.body, `dh-${source}:${item.id}`, item.onClick)
    }
  } else {
    const summary = summaryBuilder(fresh)
    fireNotification(summary.title, summary.body, `dh-${source}:batch`, summary.onClick)
  }
}

export function useDesktopNotifications(vi: boolean) {
  const [status, setStatus] = useState<DesktopNotifyStatus>('off')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const sync = () => {
      setStatus(getDesktopNotificationStatus())
      setReady(true)
    }
    queueMicrotask(sync)
    const onStorage = (e: StorageEvent) => {
      if (e.key === ENABLED_KEY || e.key === null) sync()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(CHANGE_EVENT, sync)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(CHANGE_EVENT, sync)
    }
  }, [])

  const toggle = useCallback(async (): Promise<'enabled' | 'disabled' | 'denied' | 'unsupported'> => {
    if (!isDesktopNotificationSupported()) {
      setStatus('unsupported')
      return 'unsupported'
    }
    if (status === 'on') {
      writeDesktopNotificationEnabled(false)
      setStatus('off')
      return 'disabled'
    }
    let perm = window.Notification.permission
    if (perm === 'default') {
      try {
        perm = await window.Notification.requestPermission()
      } catch {
        perm = 'denied'
      }
    }
    if (perm !== 'granted') {
      writeDesktopNotificationEnabled(false)
      setStatus(perm === 'denied' ? 'denied' : 'off')
      return 'denied'
    }
    writeDesktopNotificationEnabled(true)
    setStatus('on')
    fireNotification(
      'Delivery Hub',
      vi
        ? 'Đã bật thông báo trên máy cho JIRA @mentions và Smartsheet Feedback.'
        : 'Desktop alerts enabled for JIRA @mentions and Smartsheet Feedback.',
      'dh-test',
    )
    return 'enabled'
  }, [status, vi])

  const sendTest = useCallback(() => {
    if (getDesktopNotificationStatus() !== 'on') return false
    fireNotification(
      'Delivery Hub',
      vi
        ? 'Thông báo trên máy đang hoạt động! Bạn sẽ nhận cảnh báo khi có @mention hoặc Feedback mới.'
        : 'Desktop notifications are working! You will be alerted on new @mentions and Feedback.',
      `dh-test-${Date.now()}`,
    )
    return true
  }, [vi])

  return { status, ready, toggle, sendTest }
}
