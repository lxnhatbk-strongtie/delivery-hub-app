'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, AtSign, CheckCheck, Crosshair, Loader2, Mail, MailOpen } from 'lucide-react'
import type { Lang } from '@/components/language-provider'
import { TypeIcon } from '@/components/issue-badges'
import { MentionText } from '@/components/mention-text'
import { useMentionSeen } from '@/components/use-mention-seen'
import { fetchJson } from '@/lib/api-client'
import {
  groupMentionsByIssue,
  isMentionGroupUnread,
  type Mention,
  type MentionGroup,
} from '@/lib/mention-notifications'
import { statusColor } from '@/lib/stages'
import { formatFocusAction } from '@/lib/focus-action'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { cn } from '@/lib/utils'
import type { FocusIssue } from '@/app/api/jira/in-focus/route'

export type OpenIssueOptions = {
  highlightIds?: string[]
  siblingKeys?: string[]
}

type StripTab = 'mentions' | 'focus'

function formatRelative(iso: string | null, lang: Lang): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60_000))
  const vi = lang === 'vi'
  if (diffMin < 1) return vi ? 'Vừa xong' : 'Just now'
  if (diffMin < 60) return vi ? `${diffMin}p` : `${diffMin}m`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return vi ? `${diffHr}g` : `${diffHr}h`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 30) return vi ? `${diffDay}ng` : `${diffDay}d`
  return iso.slice(0, 10)
}

export function UnreadMentionsStrip({
  lang,
  onOpenIssue,
}: {
  lang: Lang
  onOpenIssue: (key: string, opts?: OpenIssueOptions) => void
}) {
  const vi = lang === 'vi'
  const [tab, setTab] = useState<StripTab>('mentions')
  const [mentions, setMentions] = useState<Mention[]>([])
  const [mentionsLoading, setMentionsLoading] = useState(true)
  const [focusIssues, setFocusIssues] = useState<FocusIssue[]>([])
  const [focusLoading, setFocusLoading] = useState(true)
  const { seen, ready, markRead, toggleGroupRead } = useMentionSeen()

  const reload = () => {
    setMentionsLoading(true)
    setFocusLoading(true)
    fetchJson<{ mentions: Mention[] }>('/api/jira/mentions')
      .then((res) => setMentions(res?.mentions ?? []))
      .catch(() => {})
      .finally(() => setMentionsLoading(false))
    fetchJson<{ issues: FocusIssue[] }>('/api/jira/in-focus')
      .then((res) => setFocusIssues(res?.issues ?? []))
      .catch(() => {})
      .finally(() => setFocusLoading(false))
  }

  useEffect(() => {
    let alive = true
    fetchJson<{ mentions: Mention[] }>('/api/jira/mentions')
      .then((res) => { if (alive) setMentions(res?.mentions ?? []) })
      .catch(() => {})
      .finally(() => { if (alive) setMentionsLoading(false) })
    fetchJson<{ issues: FocusIssue[] }>('/api/jira/in-focus')
      .then((res) => { if (alive) setFocusIssues(res?.issues ?? []) })
      .catch(() => {})
      .finally(() => { if (alive) setFocusLoading(false) })
    return () => { alive = false }
  }, [])

  useGlobalRefresh(reload)

  const allGroups = useMemo(() => groupMentionsByIssue(mentions), [mentions])
  const unreadCount = useMemo(() => {
    if (!ready) return 0
    return allGroups.filter((g) => isMentionGroupUnread(g, seen)).length
  }, [allGroups, seen, ready])

  const topMentions = useMemo(() => allGroups.slice(0, 5), [allGroups])
  const topFocus = useMemo(() => focusIssues.slice(0, 5), [focusIssues])
  const activeFocusCount = useMemo(
    () => focusIssues.filter((i) => i.statusCategory !== 'done').length,
    [focusIssues],
  )

  const topMentionKeys = useMemo(() => topMentions.map((g) => g.key), [topMentions])
  const topFocusKeys = useMemo(() => topFocus.map((i) => i.key), [topFocus])

  return (
    <section
      className={cn(
        'rounded-lg border bg-card p-4 shadow-sm transition-colors',
        unreadCount > 0 && tab === 'mentions' ? 'border-primary/30' : 'border-border',
      )}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 rounded-lg bg-muted/70 p-1 text-xs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'mentions'}
            onClick={() => setTab('mentions')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors',
              tab === 'mentions'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <AtSign className={cn('h-3.5 w-3.5', tab === 'mentions' ? 'text-primary' : 'opacity-75')} />
            <span>@Mentions</span>
            {unreadCount > 0 && (
              <span className="rounded-full bg-primary px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-primary-foreground">
                {unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'focus'}
            onClick={() => setTab('focus')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors',
              tab === 'focus'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Crosshair className={cn('h-3.5 w-3.5', tab === 'focus' ? 'text-primary' : 'opacity-75')} />
            <span>Recent Tickets</span>
            {activeFocusCount > 0 && (
              <span className="rounded-full bg-muted-foreground/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-foreground">
                {activeFocusCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs">
          {tab === 'mentions' && unreadCount > 0 && (
            <button
              type="button"
              onClick={() => markRead(mentions)}
              className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              {vi ? 'Đánh dấu đã đọc' : 'Mark all read'}
            </button>
          )}
          <Link
            href={tab === 'mentions' ? '/my-work?tab=mentions' : '/my-work?tab=focus'}
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            {tab === 'mentions'
              ? (vi ? 'Mở hộp thư' : 'Open Inbox')
              : (vi ? 'Mở Recent Tickets' : 'Open Recent Tickets')}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {tab === 'mentions' ? (
        mentionsLoading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {vi ? 'Đang tải @mentions gần nhất...' : 'Loading recent @mentions...'}
          </div>
        ) : topMentions.length === 0 ? (
          <p className="py-3 text-xs text-muted-foreground">
            {vi
              ? 'Chưa có @mention nào trong 30 ngày qua.'
              : 'No @mentions in the last 30 days.'}
          </p>
        ) : (
          <ul className="divide-y">
            {topMentions.map((group: MentionGroup) => {
              const m = group.latest
              const unread = ready && isMentionGroupUnread(group, seen)
              return (
                <li key={group.key} className="group flex items-start gap-1 rounded-md transition-colors hover:bg-accent sm:items-center">
                  <button
                    type="button"
                    onClick={() => {
                      markRead(group.mentions)
                      onOpenIssue(m.key, {
                        highlightIds: group.mentions.map((x) => x.id),
                        siblingKeys: topMentionKeys,
                      })
                    }}
                    className="flex min-w-0 flex-1 flex-col gap-1 px-2 py-2.5 text-left text-xs focus:outline-none sm:flex-row sm:items-center sm:gap-2.5 sm:py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2 sm:contents">
                      <span
                        className={cn(
                          'h-2 w-2 shrink-0 rounded-full',
                          unread ? 'bg-primary' : 'bg-muted-foreground/25',
                        )}
                        aria-label={unread ? (vi ? 'Chưa đọc' : 'Unread') : (vi ? 'Đã đọc' : 'Read')}
                      />
                      <span className="shrink-0"><TypeIcon type={m.issueType} /></span>
                      <span className={cn('shrink-0 font-mono font-semibold', unread ? 'text-primary' : 'text-foreground/80')}>
                        {m.key}
                      </span>
                      {group.count > 1 && (
                        <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground sm:hidden">
                          ×{group.count}
                        </span>
                      )}
                      {m.status && (
                        <span
                          className={cn(
                            'truncate rounded border px-1.5 py-0.5 text-[10px] font-medium sm:hidden',
                            statusColor(m.status, m.statusCategory),
                          )}
                        >
                          {m.status}
                        </span>
                      )}
                      {m.created && (
                        <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground sm:hidden">
                          {formatRelative(m.created, lang)}
                        </span>
                      )}
                    </div>
                    <span className={cn('line-clamp-2 min-w-0 flex-1 leading-relaxed sm:line-clamp-1 sm:truncate', unread ? 'text-foreground' : 'text-muted-foreground')}>
                      <span className={cn(unread ? 'font-semibold text-foreground' : 'font-medium text-foreground/80')}>
                        {m.author}:
                      </span>{' '}
                      <MentionText text={m.text || m.summary} mentionedNames={m.mentionedNames} />
                    </span>
                    {group.count > 1 && (
                      <span className="hidden shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground sm:inline">
                        ×{group.count}
                      </span>
                    )}
                    {m.status && (
                      <span
                        className={cn(
                          'hidden shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium sm:inline',
                          statusColor(m.status, m.statusCategory),
                        )}
                      >
                        {m.status}
                      </span>
                    )}
                    {m.created && (
                      <span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground sm:inline">
                        {formatRelative(m.created, lang)}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!ready}
                    onClick={() => toggleGroupRead(group)}
                    title={unread ? (vi ? 'Đánh dấu đã đọc' : 'Mark as read') : (vi ? 'Đánh dấu chưa đọc' : 'Mark as unread')}
                    aria-label={unread ? (vi ? 'Đánh dấu đã đọc' : 'Mark as read') : (vi ? 'Đánh dấu chưa đọc' : 'Mark as unread')}
                    className="mr-1 mt-2 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-75 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 disabled:opacity-30 sm:mt-0 sm:h-6 sm:w-6 sm:opacity-60"
                  >
                    {unread ? <MailOpen className="h-4 w-4 sm:h-3.5 sm:w-3.5" /> : <Mail className="h-4 w-4 sm:h-3.5 sm:w-3.5" />}
                  </button>
                </li>
              )
            })}
          </ul>
        )
      ) : focusLoading ? (
        <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {vi ? 'Đang tải các ticket gần đây...' : 'Loading Recent Tickets...'}
        </div>
      ) : topFocus.length === 0 ? (
        <p className="py-3 text-xs text-muted-foreground">
          {vi
            ? 'Không có ticket nào bạn vừa làm việc trong 30 ngày qua.'
            : 'No recently worked-on tickets in the last 30 days.'}
        </p>
      ) : (
        <ul className="divide-y">
          {topFocus.map((issue) => {
            const actionText = formatFocusAction(issue.lastAction, lang)
            const timeRef = issue.lastAction?.at ?? issue.updated
            return (
              <li key={issue.key}>
                <button
                  type="button"
                  onClick={() => onOpenIssue(issue.key, { siblingKeys: topFocusKeys })}
                  title={actionText ? `${issue.summary} — ${actionText}` : issue.summary}
                  className="flex w-full flex-col gap-1 rounded-md px-2 py-2.5 text-left text-xs transition-colors hover:bg-accent sm:flex-row sm:items-center sm:gap-2.5 sm:py-2"
                >
                  <div className="flex min-w-0 items-center gap-2 sm:contents">
                    <span className="shrink-0"><TypeIcon type={issue.issueType} /></span>
                    <span className="shrink-0 font-mono font-semibold text-primary">{issue.key}</span>
                    {issue.status && (
                      <span
                        className={cn(
                          'truncate rounded border px-1.5 py-0.5 text-[10px] font-medium sm:hidden',
                          statusColor(issue.status, issue.statusCategory),
                        )}
                      >
                        {issue.status}
                      </span>
                    )}
                    {timeRef && (
                      <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground sm:hidden">
                        {formatRelative(timeRef, lang)}
                      </span>
                    )}
                  </div>
                  <span className="line-clamp-2 min-w-0 flex-1 leading-relaxed text-muted-foreground sm:line-clamp-1 sm:truncate">
                    <span className="font-medium text-foreground">{issue.summary}</span>
                    {actionText && (
                      <span>
                        {' · '}
                        <MentionText text={actionText} mentionedNames={issue.lastAction?.mentionedNames} />
                      </span>
                    )}
                  </span>
                  {issue.status && (
                    <span
                      className={cn(
                        'hidden shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium sm:inline',
                        statusColor(issue.status, issue.statusCategory),
                      )}
                    >
                      {issue.status}
                    </span>
                  )}
                  {timeRef && (
                    <span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground sm:inline">
                      {formatRelative(timeRef, lang)}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
