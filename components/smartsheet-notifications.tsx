'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, ExternalLink, FileSpreadsheet, Loader2, Mail, MailOpen, X } from 'lucide-react'
import { toast } from 'sonner'
import { DesktopNotificationToggle } from '@/components/desktop-notification-toggle'
import { useLanguage } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { setNotificationBadgeCount } from '@/lib/app-badge'
import { processDesktopAlerts } from '@/lib/desktop-notifications'
import { type FeedbackStatus } from '@/lib/feedback-apps'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { SMARTSHEET_SEEN_EVENT, syncPrefsPatch } from '@/lib/prefs-sync'
import { safeHttpUrl } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { daysBetween, todayVN } from '@/lib/week'

type SmartsheetNotification = {
  id: string
  appId: string
  app: string
  appCode: string
  country: string
  rowId: number
  title: string
  notes: string
  status: string
  stage: FeedbackStatus
  submittedBy: string
  date: string | null
  link: string
}

function relativeDate(ymd: string | null, vi: boolean): string | null {
  if (!ymd) return null
  const days = Math.max(0, daysBetween(ymd, todayVN()))
  if (days === 0) return vi ? 'Hôm nay' : 'Today'
  return vi ? `${days} ngày trước` : `${days} ${days === 1 ? 'day' : 'days'} ago`
}

const SEEN_KEY = 'smartsheet-feedback-seen'

const seenId = (item: Pick<SmartsheetNotification, 'appId' | 'rowId'>) => `${item.appId}:${item.rowId}`

function readSeen(): Set<string> {
  const raw = window.localStorage.getItem(SEEN_KEY)
  if (!raw) return new Set()
  const value: unknown = JSON.parse(raw)
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error('Invalid notification read state')
  }
  return new Set(value)
}

export function SmartsheetNotifications() {
  const router = useRouter()
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [open, setOpen] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [configured, setConfigured] = useState(true)
  const [items, setItems] = useState<SmartsheetNotification[]>([])
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const [seenReady, setSeenReady] = useState(false)
  const [storageError, setStorageError] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const mobileSheetRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    const syncSeen = () => {
      try {
        const saved = readSeen()
        if (alive) { setSeen(saved); setStorageError(false); setSeenReady(true) }
      } catch {
        if (alive) { setStorageError(true); setSeenReady(false) }
      }
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === SEEN_KEY || event.key === null) syncSeen()
    }
    queueMicrotask(syncSeen)
    window.addEventListener('storage', onStorage)
    window.addEventListener(SMARTSHEET_SEEN_EVENT, syncSeen)
    return () => {
      alive = false
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(SMARTSHEET_SEEN_EVENT, syncSeen)
    }
  }, [])

  const load = useCallback(async () => {
    try {
      const data = await fetchJson<{ configured: boolean; notifications: SmartsheetNotification[] }>('/api/feedback/notifications')
      setConfigured(data.configured !== false)
      setItems(data.notifications ?? [])
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Smartsheet error')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = window.setInterval(load, 60_000)
    return () => { window.clearInterval(timer) }
  }, [load])

  useGlobalRefresh(() => {
    void load()
  })

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      const target = event.target as Node
      if (rootRef.current?.contains(target) || mobileSheetRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const visibleItems = useMemo(
    () => (unreadOnly ? items.filter((item) => seenReady && !seen.has(seenId(item))) : items),
    [items, seen, seenReady, unreadOnly],
  )

  const markRead = (targets: SmartsheetNotification[]) => {
    if (!seenReady) return
    try {
      const nextSeen = readSeen()
      targets.forEach((item) => nextSeen.add(seenId(item)))
      const list = Array.from(nextSeen)
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(list))
      setSeen(nextSeen)
      syncPrefsPatch({ seenSmartsheet: list })
    } catch {
      setStorageError(true)
      setSeenReady(false)
      toast.error(vi ? 'Không thể lưu trạng thái đã đọc trong trình duyệt.' : 'Unable to save read state in the browser.')
    }
  }

  const toggleRead = (item: SmartsheetNotification) => {
    if (!seenReady) return
    try {
      const nextSeen = readSeen()
      const id = seenId(item)
      if (nextSeen.has(id)) nextSeen.delete(id)
      else nextSeen.add(id)
      const list = Array.from(nextSeen)
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(list))
      setSeen(nextSeen)
      syncPrefsPatch({ seenSmartsheet: list })
    } catch {
      setStorageError(true)
      setSeenReady(false)
      toast.error(vi ? 'Không thể lưu trạng thái đã đọc trong trình duyệt.' : 'Unable to save read state in the browser.')
    }
  }

  const unread = seenReady ? items.filter((item) => !seen.has(seenId(item))).length : 0
  const label = vi ? 'Thông báo Smartsheet' : 'Smartsheet notifications'

  useEffect(() => {
    setNotificationBadgeCount('smartsheet', unread)
  }, [unread])

  useEffect(() => {
    if (loading || !seenReady || !configured || error) return
    const allIds = items.map(seenId)
    const unreadAlerts = items
      .filter((item) => !seen.has(seenId(item)))
      .map((item) => {
        const key = seenId(item)
        const sender = item.submittedBy ? `${item.submittedBy}: ` : ''
        const snippet = (item.title || item.notes || item.id).trim()
        const body = `${sender}${snippet}`
        return {
          id: key,
          title: vi ? `Feedback mới · ${item.app}` : `New Feedback · ${item.app}`,
          body: body.length > 150 ? `${body.slice(0, 147)}...` : body,
          onClick: () => {
            router.push(`/feedback?open=${encodeURIComponent(key)}`)
            window.dispatchEvent(new CustomEvent('dh:open-feedback-item', { detail: { appId: item.appId, rowId: item.rowId } }))
          },
        }
      })
    processDesktopAlerts('smartsheet', allIds, unreadAlerts, (fresh) => ({
      title: vi ? `${fresh.length} feedback mới trên Smartsheet` : `${fresh.length} new Smartsheet feedback items`,
      body: fresh
        .slice(0, 3)
        .map((x) => x.body)
        .join(' · '),
      onClick: () => {
        router.push('/feedback')
      },
    }))
  }, [loading, seenReady, configured, error, items, seen, router, vi])

  useEffect(() => {
    return () => {
      setNotificationBadgeCount('smartsheet', 0)
    }
  }, [])

  const openFeedbackInApp = (item: SmartsheetNotification) => {
    markRead([item])
    setOpen(false)
    const key = seenId(item)
    router.push(`/feedback?open=${encodeURIComponent(key)}`)
    window.dispatchEvent(new CustomEvent('dh:open-feedback-item', { detail: { appId: item.appId, rowId: item.rowId } }))
  }

  const renderPanelContent = (isMobile: boolean) => (
    <>
      <div className="shrink-0 border-b px-3.5 py-2.5 sm:px-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold">{vi ? 'Thông báo Smartsheet' : 'Smartsheet notifications'}</div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => markRead(items)}
              disabled={!seenReady || unread === 0}
              className="text-xs font-medium text-primary hover:underline disabled:opacity-50 disabled:no-underline"
            >
              {vi ? 'Đọc tất cả' : 'Mark all read'}
            </button>
            {isMobile && (
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={vi ? 'Đóng' : 'Close'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {vi ? 'Feedback mới trong 30 ngày qua' : 'New feedback in the last 30 days'}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            aria-pressed={unreadOnly}
            onClick={() => setUnreadOnly((current) => !current)}
            disabled={!seenReady}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 sm:py-0.5 ${
              unreadOnly
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${unreadOnly ? 'bg-primary' : 'bg-muted-foreground/50'}`} />
            {vi ? 'Chỉ chưa đọc' : 'Unread only'}
          </button>
          <span className="text-[11px] text-muted-foreground">
            {vi ? `${visibleItems.length} thông báo` : `${visibleItems.length} ${visibleItems.length === 1 ? 'notification' : 'notifications'}`}
          </span>
        </div>
      </div>
      <DesktopNotificationToggle vi={vi} />
      {error && <div role="alert" className="shrink-0 border-b px-3.5 py-2 text-xs text-destructive">{error}</div>}
      {storageError && <div role="alert" className="shrink-0 border-b px-3.5 py-2 text-xs text-destructive">{vi ? 'Không thể đọc hoặc lưu trạng thái đã đọc trong trình duyệt.' : 'Unable to read or save read state in the browser.'}</div>}
      <div className={isMobile ? 'flex-1 overflow-y-auto overscroll-contain' : 'max-h-[420px] overflow-y-auto'}>
        {loading ? (
          <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {vi ? 'Đang tải...' : 'Loading...'}
          </div>
        ) : !configured ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            <p>{vi ? 'Chưa cấu hình Smartsheet token.' : 'Smartsheet token is not configured.'}</p>
            <Link href="/settings#smartsheet" onClick={() => setOpen(false)} className="mt-2 inline-block text-xs font-medium text-primary hover:underline">
              {vi ? 'Mở trang Cài đặt' : 'Open Settings'}
            </Link>
          </div>
        ) : visibleItems.length === 0 && !error ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            {unreadOnly && items.length > 0
              ? (vi ? 'Không có thông báo chưa đọc.' : 'No unread notifications.')
              : (vi ? 'Chưa có feedback mới trong 30 ngày qua.' : 'No new feedback in the last 30 days.')}
          </div>
        ) : visibleItems.map((item) => {
          const isUnread = seenReady && !seen.has(seenId(item))
          const safeExternal = safeHttpUrl(item.link)
          const country = item.country && item.country !== '---' ? item.country : ''
          const appCode = item.appCode || item.app
          const detail = item.notes.trim()
          const elapsed = relativeDate(item.date, vi)
          return (
            <div
              key={seenId(item)}
              className={cn(
                'group flex items-start gap-2.5 border-b px-3.5 py-3 text-sm last:border-b-0 transition-colors hover:bg-accent sm:gap-2 sm:px-3',
                isUnread && 'bg-emerald-500/[0.04]',
              )}
            >
              <div className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${isUnread ? 'bg-emerald-500' : 'bg-transparent'}`} />
              <button
                type="button"
                onClick={() => openFeedbackInApp(item)}
                className="min-w-0 flex-1 text-left focus:outline-none"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                    {appCode}
                  </span>
                  {country && (
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {country}
                    </span>
                  )}
                  {elapsed && <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{elapsed}</span>}
                </div>
                <div className={`mt-1 text-[13px] font-medium leading-snug text-foreground sm:text-xs ${isMobile ? 'line-clamp-3' : 'line-clamp-2'}`}>
                  {item.title || item.id}
                </div>
                {detail && (
                  <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    {detail}
                  </div>
                )}
                {item.submittedBy && (
                  <div className="mt-1.5 truncate text-[11px] text-muted-foreground" title={item.submittedBy}>
                    {item.submittedBy}
                  </div>
                )}
              </button>
              <div className="flex shrink-0 flex-col items-center gap-1">
                <button
                  type="button"
                  disabled={!seenReady}
                  onClick={() => toggleRead(item)}
                  title={isUnread ? (vi ? 'Đánh dấu đã đọc' : 'Mark as read') : (vi ? 'Đánh dấu chưa đọc' : 'Mark as unread')}
                  aria-label={isUnread ? (vi ? 'Đánh dấu đã đọc' : 'Mark as read') : (vi ? 'Đánh dấu chưa đọc' : 'Mark as unread')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground opacity-80 transition-colors hover:bg-muted hover:text-foreground group-hover:opacity-100 disabled:opacity-40 sm:h-6 sm:w-6"
                >
                  {isUnread ? <MailOpen className="h-4 w-4 sm:h-3.5 sm:w-3.5" /> : <Mail className="h-4 w-4 sm:h-3.5 sm:w-3.5" />}
                </button>
                {safeExternal && (
                  <a
                    href={safeExternal}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => { markRead([item]); setOpen(false) }}
                    title={vi ? 'Mở trên Smartsheet' : 'Open in Smartsheet'}
                    aria-label={vi ? 'Mở trên Smartsheet' : 'Open in Smartsheet'}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground opacity-75 transition-colors hover:bg-muted hover:text-primary group-hover:opacity-100 sm:h-6 sm:w-6"
                  >
                    <ExternalLink className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                  </a>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <div className="shrink-0 border-t bg-muted/20 px-3 py-2.5 text-center sm:py-2">
        <Link
          href="/feedback"
          onClick={() => setOpen(false)}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          {vi ? 'Mở trang Phản hồi đầy đủ' : 'Open full Feedback page'}
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </>
  )

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        title={label}
        aria-label={unread ? `${label}: ${unread} ${vi ? 'chưa đọc' : 'unread'}` : label}
        aria-expanded={open}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:h-8 sm:w-8"
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <FileSpreadsheet className={cn('h-4 w-4', unread > 0 && 'text-emerald-600 dark:text-emerald-400')} />
        )}
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground">
            {unread}
          </span>
        )}
      </button>

      {/* Desktop popover */}
      {open && (
        <div
          role="dialog"
          aria-label={label}
          className="hidden sm:absolute sm:right-0 sm:top-10 sm:z-50 sm:flex sm:w-[380px] sm:flex-col sm:overflow-hidden sm:rounded-lg sm:border sm:bg-card sm:shadow-lg dark:sm:bg-popover"
        >
          {renderPanelContent(false)}
        </div>
      )}

      {/* Mobile full-screen notification sheet (portaled to body to avoid header backdrop-filter fixed trap) */}
      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={mobileSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className="fixed inset-0 z-50 flex h-dvh flex-col bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] dark:bg-popover sm:hidden"
        >
          {renderPanelContent(true)}
        </div>,
        document.body,
      )}
    </div>
  )
}
