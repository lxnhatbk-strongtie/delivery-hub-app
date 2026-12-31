'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Bell, BellRing, ExternalLink, Loader2, Mail, MailOpen } from 'lucide-react'
import { toast } from 'sonner'
import { DesktopNotificationToggle } from '@/components/desktop-notification-toggle'
import { StageBadge, TypeIcon } from '@/components/issue-badges'
import { useLanguage } from '@/components/language-provider'
import { MentionText } from '@/components/mention-text'
import { useMentionSeen } from '@/components/use-mention-seen'
import { fetchJson } from '@/lib/api-client'
import { setNotificationBadgeCount } from '@/lib/app-badge'
import { processDesktopAlerts } from '@/lib/desktop-notifications'
import { formatRelativeTime } from '@/lib/format'
import { useGlobalRefresh } from '@/lib/global-refresh'
import {
  countUnreadMentionGroups,
  groupMentionsByIssue,
  isMentionGroupUnread,
  type Mention,
} from '@/lib/mention-notifications'
import { classifyStage, issueUrl } from '@/lib/stages'

export function MentionNotifications() {
  const router = useRouter()
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [open, setOpen] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [baseUrl, setBaseUrl] = useState('')
  const [mentions, setMentions] = useState<Mention[]>([])
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)

  const handleStorageError = useCallback(() => {
    toast.error(vi ? 'Không thể lưu trạng thái đã đọc trong trình duyệt.' : 'Unable to save read state in the browser.')
  }, [vi])

  const { seen, ready: seenReady, storageError, markRead, toggleGroupRead } = useMentionSeen({
    strict: true,
    onError: handleStorageError,
  })

  const load = useCallback(async () => {
    try {
      const data = await fetchJson<{ baseUrl: string; mentions: Mention[] }>('/api/jira/mentions')
      setBaseUrl(data.baseUrl)
      setMentions(data.mentions)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'JIRA error')
    } finally {
      setLoading(false)
      setNow(Date.now())
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = window.setInterval(load, 60_000)
    return () => {
      window.clearInterval(timer)
    }
  }, [load])

  useGlobalRefresh(() => {
    void load()
  })

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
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

  const groups = useMemo(() => groupMentionsByIssue(mentions), [mentions])
  const visibleGroups = useMemo(
    () => (unreadOnly ? groups.filter((group) => seenReady && isMentionGroupUnread(group, seen)) : groups),
    [groups, seen, seenReady, unreadOnly],
  )

  const unread = seenReady ? countUnreadMentionGroups(groups, seen) : 0
  const label = vi ? 'Thông báo được mention trong Jira' : 'Jira mention notifications'

  useEffect(() => {
    setNotificationBadgeCount('jira', unread)
  }, [unread])

  useEffect(() => {
    if (loading || !seenReady || error) return
    const allIds = mentions.map((m) => m.id)
    const unreadAlerts = mentions
      .filter((m) => !seen.has(m.id))
      .map((m) => {
        const snippet = (m.text || m.summary || '').trim()
        return {
          id: m.id,
          title: `@Mention · ${m.key}`,
          body: `${m.author}: ${snippet.length > 140 ? `${snippet.slice(0, 137)}...` : snippet}`,
          onClick: () => {
            router.push(`/my-work?issue=${encodeURIComponent(m.key)}`)
            window.dispatchEvent(new CustomEvent('dh:open-mention-issue', { detail: { key: m.key } }))
          },
        }
      })
    processDesktopAlerts('jira', allIds, unreadAlerts, (fresh) => ({
      title: vi ? `${fresh.length} @mention mới trên JIRA` : `${fresh.length} new JIRA @mentions`,
      body: fresh
        .slice(0, 3)
        .map((x) => x.title.replace(/^@Mention · /, ''))
        .join(', '),
      onClick: () => {
        router.push('/my-work')
      },
    }))
  }, [loading, seenReady, error, mentions, seen, router, vi])

  useEffect(() => {
    return () => {
      setNotificationBadgeCount('jira', 0)
    }
  }, [])

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        title={label}
        aria-label={unread ? `${label}: ${unread} ${vi ? 'chưa đọc' : 'unread'}` : label}
        aria-expanded={open}
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : unread ? <BellRing className="h-4 w-4 text-primary" /> : <Bell className="h-4 w-4" />}
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground">
            {unread}
          </span>
        )}
      </button>

      {open && (
        <div role="dialog" aria-label={label} className="absolute right-0 top-10 z-50 w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-lg border bg-card shadow-lg dark:bg-popover">
          <div className="border-b px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold">{vi ? 'Thông báo mention' : 'Mention notifications'}</div>
              <button
                type="button"
                onClick={() => markRead(mentions)}
                disabled={!seenReady || unread === 0}
                className="text-xs font-medium text-primary hover:underline disabled:opacity-50 disabled:no-underline"
              >
                {vi ? 'Đánh dấu tất cả đã đọc' : 'Mark all as read'}
              </button>
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {vi ? 'Tìm trong tối đa 50 issue cập nhật 30 ngày qua' : 'Searches up to 50 issues updated in the last 30 days'}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                aria-pressed={unreadOnly}
                onClick={() => setUnreadOnly((current) => !current)}
                disabled={!seenReady}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                  unreadOnly
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${unreadOnly ? 'bg-primary' : 'bg-muted-foreground/50'}`} />
                {vi ? 'Chỉ chưa đọc' : 'Unread only'}
              </button>
              <span className="text-[11px] text-muted-foreground">
                {vi ? `${visibleGroups.length} thông báo` : `${visibleGroups.length} ${visibleGroups.length === 1 ? 'notification' : 'notifications'}`}
              </span>
            </div>
          </div>
          <DesktopNotificationToggle vi={vi} />
          {error && <div role="alert" className="border-b px-3 py-2 text-xs text-destructive">{error}</div>}
          {storageError && (
            <div role="alert" className="border-b px-3 py-2 text-xs text-destructive">
              {vi ? 'Không thể đọc hoặc lưu trạng thái đã đọc trong trình duyệt.' : 'Unable to read or save read state in the browser.'}
            </div>
          )}
          <div className="max-h-[420px] overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {vi ? 'Đang tải...' : 'Loading...'}
              </div>
            ) : visibleGroups.length === 0 && !error ? (
              <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                {unreadOnly && groups.length > 0
                  ? vi ? 'Không có thông báo chưa đọc.' : 'No unread notifications.'
                  : vi ? 'Chưa có mention mới.' : 'No mentions yet.'}
              </div>
            ) : visibleGroups.map((group) => {
              const mention = group.latest
              const isUnread = seenReady && isMentionGroupUnread(group, seen)
              const elapsed = formatRelativeTime(mention.created, now, vi)
              return (
                <div
                  key={group.key}
                  className="group flex items-start gap-2 border-b px-3 py-3 text-sm last:border-b-0 hover:bg-accent"
                >
                  <div className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${isUnread ? 'bg-primary' : 'bg-transparent'}`} />
                  <a
                    href={issueUrl(baseUrl, mention.key)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      markRead(group.mentions)
                      setOpen(false)
                    }}
                    className="min-w-0 flex-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 font-medium">
                        <span className="shrink-0"><TypeIcon type={mention.issueType} /></span>
                        <span className="truncate">{mention.key} · {mention.summary}</span>
                      </div>
                    </div>
                    <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{mention.author}</span> {vi ? 'đã mention bạn' : 'mentioned you'}:{' '}
                      <MentionText text={mention.text} mentionedNames={mention.mentionedNames} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      {mention.status && <StageBadge stage={classifyStage(mention.status, mention.statusCategory)} status={mention.status} lang={lang} />}
                      {group.count > 1 && (
                        <span className="inline-flex items-center rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {vi ? `${group.count} lượt mention` : `${group.count} mentions`}
                        </span>
                      )}
                      {(mention.replyCount ?? 0) > 0 && (
                        <span className="inline-flex items-center rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {vi ? `${mention.replyCount} phản hồi` : `${mention.replyCount} ${mention.replyCount === 1 ? 'reply' : 'replies'}`}
                        </span>
                      )}
                      {elapsed && <span className="text-[11px] text-muted-foreground">{elapsed}</span>}
                    </div>
                  </a>
                  <div className="flex shrink-0 flex-col items-center gap-1">
                    <button
                      type="button"
                      disabled={!seenReady}
                      onClick={() => toggleGroupRead(group)}
                      title={isUnread ? (vi ? 'Đánh dấu đã đọc' : 'Mark as read') : (vi ? 'Đánh dấu chưa đọc' : 'Mark as unread')}
                      aria-label={isUnread ? (vi ? 'Đánh dấu đã đọc' : 'Mark as read') : (vi ? 'Đánh dấu chưa đọc' : 'Mark as unread')}
                      className="rounded p-1 text-muted-foreground opacity-75 transition-colors hover:bg-muted hover:text-foreground group-hover:opacity-100 disabled:opacity-40"
                    >
                      {isUnread ? <MailOpen className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                    </button>
                    <a
                      href={issueUrl(baseUrl, mention.key)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        markRead(group.mentions)
                        setOpen(false)
                      }}
                      title={vi ? 'Mở trên JIRA' : 'Open in JIRA'}
                      aria-label={vi ? `Mở ${mention.key} trên JIRA` : `Open ${mention.key} in JIRA`}
                      className="rounded p-1 text-muted-foreground opacity-75 transition-colors hover:bg-muted hover:text-primary group-hover:opacity-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="border-t bg-muted/20 px-3 py-2 text-center">
            <Link
              href="/my-work"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              {vi ? 'Mở hộp thư @Mentions đầy đủ' : 'Open full @Mentions Inbox'}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
