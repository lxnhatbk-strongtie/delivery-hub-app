'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AtSign,
  Calendar,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Mail,
  MailOpen,
  MessageSquare,
  PanelRightOpen,
  Reply,
  Search,
  Send,
  SmilePlus,
  Tag,
  User,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layouts/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RefreshButton } from '@/components/refresh-button'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { StageBadge, TypeIcon } from '@/components/issue-badges'
import { AdfContent, type AdfNode } from '@/components/adf-content'
import { MentionCommentInput } from '@/components/mention-comment-input'
import { IssueDetailDrawer } from '@/components/issue-detail-drawer'
import { useLanguage, type Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import {
  countUnreadMentionGroups,
  groupMentionsByIssue,
  isMentionGroupUnread,
  mentionSeenId,
  type Mention,
  type MentionGroup,
} from '@/lib/mention-notifications'
import { classifyStage, issueUrl, statusColor } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

const SEEN_KEY = 'jira-mention-seen'
const SEEN_EVENT = 'jira-mention-seen-updated'
const REACTION_EMOJIS = ['👍', '❤️', '🎉', '👀', '✅', '🔥'] as const

type InboxFilter = 'all' | 'unread' | 'open'
type ReactionUser = { id: string; name: string }
type ReactionMap = Record<string, ReactionUser[]>
type ReplyTarget = { id: string; author: string; authorAccountId?: string | null; excerpt: string }

type IssueDetail = {
  key: string
  summary: string
  description: string
  descriptionAdf?: AdfNode | null
  status: string
  statusCategory: string
  priority: string
  assignee: string
  reporter: string
  issueType: string
  dueDate: string | null
  updated: string | null
  fixVersions: string[]
  parent: { key: string; summary: string } | null
  comments: {
    id: string
    author: string
    authorAccountId?: string | null
    avatar: string | null
    created: string
    body: string
    bodyAdf?: AdfNode | null
    reactions?: ReactionMap
  }[]
  currentUserAccountId?: string | null
  baseUrl: string
}

function readSeen(): Set<string> {
  try {
    const raw = window.localStorage.getItem(SEEN_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.every((x) => typeof x === 'string')) return new Set(parsed)
  } catch {
    // ignore storage errors
  }
  return new Set()
}

function writeSeen(next: Set<string>) {
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(Array.from(next)))
    window.dispatchEvent(new CustomEvent(SEEN_EVENT))
  } catch {
    // ignore storage errors
  }
}

function fmtRelative(iso: string | null, now: number, vi: boolean): string {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const mins = Math.max(0, Math.floor((now - ts) / 60_000))
  const hours = Math.floor(mins / 60)
  const days = Math.floor(hours / 24)
  if (days >= 1) return vi ? `${days} ngày trước` : `${days}d ago`
  if (hours >= 1) return vi ? `${hours} giờ trước` : `${hours}h ago`
  if (mins >= 1) return vi ? `${mins} phút trước` : `${mins}m ago`
  return vi ? 'vừa xong' : 'just now'
}

function fmtDateTime(iso: string, lang: Lang): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return fmtVN(iso.slice(0, 10))
  const time = d.toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
  return `${fmtVN(iso.slice(0, 10))} · ${time}`
}

function authorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?'
}

export function MyWorkClient() {
  const { lang } = useLanguage()
  const vi = lang === 'vi'

  const [baseUrl, setBaseUrl] = useState('')
  const [mentions, setMentions] = useState<Mention[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const [seen, setSeen] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState<InboxFilter>('all')
  const [projectFilter, setProjectFilter] = useState('')
  const [q, setQ] = useState('')

  // Selected thread for right-hand detail panel (desktop) and drawer (mobile)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [mobileDrawerKey, setMobileDrawerKey] = useState<string | null>(null)

  const [detail, setDetail] = useState<IssueDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [commentMentions, setCommentMentions] = useState<{ accountId: string; name: string }[]>([])
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null)
  const [focusTick, setFocusTick] = useState(0)
  const [sending, setSending] = useState(false)
  const [reactingKey, setReactingKey] = useState<string | null>(null)
  const [pickerCommentId, setPickerCommentId] = useState<string | null>(null)

  const loadMentions = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchJson<{ baseUrl: string; mentions: Mention[] }>('/api/jira/mentions')
      setBaseUrl(res.baseUrl ?? '')
      setMentions(res.mentions ?? [])
      setFetchedAt(new Date())
      setNow(Date.now())
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadDetail = useCallback(async (key: string) => {
    setDetailLoading(true)
    setDetailError(null)
    try {
      const d = await fetchJson<IssueDetail>(`/api/jira/issue/${encodeURIComponent(key)}/detail`)
      setDetail(d)
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : String(e))
    } finally {
      setDetailLoading(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    const syncSeen = () => { if (alive) setSeen(readSeen()) }
    queueMicrotask(() => {
      if (!alive) return
      syncSeen()
      void loadMentions()
    })
    const onStorage = (e: StorageEvent) => {
      if (e.key === SEEN_KEY || e.key === null) syncSeen()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(SEEN_EVENT, syncSeen)
    const tick = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => {
      alive = false
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(SEEN_EVENT, syncSeen)
      window.clearInterval(tick)
    }
  }, [loadMentions])

  const groups = useMemo(() => groupMentionsByIssue(mentions), [mentions])
  const unreadCount = useMemo(() => countUnreadMentionGroups(groups, seen), [groups, seen])
  const openCount = useMemo(
    () => groups.filter((g) => classifyStage(g.latest.status, g.latest.statusCategory) !== 'done').length,
    [groups],
  )
  const projects = useMemo(
    () => Array.from(new Set(groups.map((g) => g.latest.project).filter(Boolean))).sort(),
    [groups],
  )

  const filteredGroups = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return groups.filter((g) => {
      if (filter === 'unread' && !isMentionGroupUnread(g, seen)) return false
      if (filter === 'open' && classifyStage(g.latest.status, g.latest.statusCategory) === 'done') return false
      if (projectFilter && g.latest.project !== projectFilter) return false
      if (!needle) return true
      return (
        g.key.toLowerCase().includes(needle) ||
        g.latest.summary.toLowerCase().includes(needle) ||
        g.mentions.some(
          (m) => m.author.toLowerCase().includes(needle) || m.text.toLowerCase().includes(needle),
        )
      )
    })
  }, [groups, filter, projectFilter, q, seen])

  const activeKey = useMemo(() => {
    if (selectedKey && filteredGroups.some((g) => g.key === selectedKey)) return selectedKey
    return filteredGroups[0]?.key ?? null
  }, [selectedKey, filteredGroups])

  const activeGroup = useMemo(
    () => filteredGroups.find((g) => g.key === activeKey) ?? null,
    [filteredGroups, activeKey],
  )

  const activeMentionIds = useMemo(
    () => new Set((activeGroup?.mentions ?? []).map((m) => m.id)),
    [activeGroup],
  )

  useEffect(() => {
    if (!activeKey) {
      queueMicrotask(() => { setDetail(null); setDetailError(null) })
      return
    }
    let alive = true
    queueMicrotask(() => {
      if (!alive) return
      setReplyTo(null)
      setComment('')
      setCommentMentions([])
      setPickerCommentId(null)
      void loadDetail(activeKey)
    })
    return () => { alive = false }
  }, [activeKey, loadDetail])

  const markGroupRead = (group: MentionGroup) => {
    const next = readSeen()
    group.mentions.forEach((m) => next.add(mentionSeenId(m)))
    writeSeen(next)
    setSeen(next)
  }

  const toggleGroupRead = (group: MentionGroup) => {
    const next = readSeen()
    const unread = isMentionGroupUnread(group, next)
    if (unread) {
      group.mentions.forEach((m) => next.add(mentionSeenId(m)))
    } else {
      group.mentions.forEach((m) => next.delete(mentionSeenId(m)))
    }
    writeSeen(next)
    setSeen(next)
  }

  const markAllRead = () => {
    const next = readSeen()
    mentions.forEach((m) => next.add(mentionSeenId(m)))
    writeSeen(next)
    setSeen(next)
    toast.success(vi ? 'Đã đánh dấu tất cả @mentions là đã đọc.' : 'Marked all @mentions as read.')
  }

  const selectGroup = (group: MentionGroup) => {
    setSelectedKey(group.key)
    markGroupRead(group)
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileDrawerKey(group.key)
    }
  }

  const startReply = (c: IssueDetail['comments'][number]) => {
    const excerpt = c.body.replace(/\s+/g, ' ').trim().slice(0, 140)
    setReplyTo({ id: c.id, author: c.author, authorAccountId: c.authorAccountId, excerpt })
    const mentionToken = `@${c.author} `
    if (c.authorAccountId) {
      setCommentMentions((prev) =>
        prev.some((x) => x.accountId === c.authorAccountId)
          ? prev
          : [...prev, { accountId: c.authorAccountId!, name: c.author }],
      )
    }
    setComment((prev) => (prev.trim().startsWith(`@${c.author}`) ? prev : `${mentionToken}${prev}`))
    setFocusTick((t) => t + 1)
  }

  const toggleReaction = async (commentId: string, emoji: string) => {
    if (!activeKey) return
    const k = `${commentId}:${emoji}`
    if (reactingKey === k) return
    setPickerCommentId(null)
    setReactingKey(k)
    try {
      const res = await fetchJson<{ reactions: ReactionMap }>(
        `/api/jira/issue/${encodeURIComponent(activeKey)}/comment/${encodeURIComponent(commentId)}/reaction`,
        { method: 'POST', body: JSON.stringify({ emoji }) },
      )
      setDetail((cur) =>
        cur
          ? {
              ...cur,
              comments: cur.comments.map((c) => (c.id === commentId ? { ...c, reactions: res.reactions ?? {} } : c)),
            }
          : cur,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setReactingKey(null)
    }
  }

  const sendComment = async (e: React.FormEvent) => {
    e.preventDefault()
    const body = comment.trim()
    if (!activeKey || !body) return
    setSending(true)
    try {
      await fetchJson(`/api/jira/issue/${encodeURIComponent(activeKey)}/comment`, {
        method: 'POST',
        body: JSON.stringify({
          body,
          mentions: commentMentions,
          replyTo: replyTo ? { author: replyTo.author, excerpt: replyTo.excerpt } : null,
        }),
      })
      setComment('')
      setCommentMentions([])
      setReplyTo(null)
      toast.success(vi ? `Đã gửi phản hồi vào ${activeKey}` : `Reply posted to ${activeKey}`)
      await loadDetail(activeKey)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1920px] flex-col gap-4">
      <PageHeader
        className="pb-1"
        title={vi ? 'Hộp thư @Mentions' : '@Mentions Inbox'}
        description={
          vi
            ? 'Tất cả bình luận nhắc đến bạn trên JIRA trong 30 ngày qua — đọc ngữ cảnh, thả cảm xúc và trả lời trực tiếp.'
            : 'All JIRA comments mentioning you in the last 30 days — read full context, react, and reply directly.'
        }
        actions={
          <>
            {unreadCount > 0 && (
              <Button type="button" variant="outline" size="sm" onClick={markAllRead}>
                <CheckCheck className="mr-1.5 h-4 w-4" />
                {vi ? `Đánh dấu tất cả đã đọc (${unreadCount})` : `Mark all read (${unreadCount})`}
              </Button>
            )}
            {fetchedAt && (
              <span className="hidden text-xs text-muted-foreground sm:inline">
                {vi ? 'Lúc' : 'At'} {fetchedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
            <RefreshButton onRefresh={loadMentions} loading={loading} label={vi ? 'Làm mới' : 'Refresh'} />
          </>
        }
      />

      {loading && mentions.length === 0 ? (
        <LoadingState label={vi ? 'Đang tải @mentions từ JIRA...' : 'Loading @mentions from JIRA...'} />
      ) : error && mentions.length === 0 ? (
        <StatusMessage error={error} onRetry={loadMentions} />
      ) : (
        <>
          {/* Filter & Search Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card p-3 shadow-sm">
            <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted/70 p-1 text-xs" role="tablist">
              {(
                [
                  { id: 'all', label: vi ? `Tất cả (${groups.length})` : `All (${groups.length})` },
                  { id: 'unread', label: vi ? `Chưa đọc (${unreadCount})` : `Unread (${unreadCount})` },
                  { id: 'open', label: vi ? `Issue đang mở (${openCount})` : `Open issues (${openCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.id}
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    'rounded-md px-3 py-1.5 font-medium transition-colors',
                    filter === tab.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {projects.length > 1 && (
                <select
                  value={projectFilter}
                  onChange={(e) => setProjectFilter(e.target.value)}
                  aria-label={vi ? 'Lọc theo dự án' : 'Filter by project'}
                  className="h-9 rounded-md border bg-background px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="" className="bg-card text-foreground">{vi ? 'Mọi dự án' : 'All projects'}</option>
                  {projects.map((p) => (
                    <option key={p} value={p} className="bg-card text-foreground">{p}</option>
                  ))}
                </select>
              )}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  aria-label={vi ? 'Tìm kiếm mention' : 'Search mentions'}
                  placeholder={vi ? 'Tìm mã issue, tiêu đề, người nhắc...' : 'Search key, summary, author...'}
                  className="h-9 w-64 pl-8 text-xs sm:w-72"
                />
              </div>
            </div>
          </div>

          {filteredGroups.length === 0 ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-lg bg-card p-10 text-center shadow-sm">
              {filter === 'unread' && groups.length > 0 ? (
                <>
                  <CheckCircle2 className="h-8 w-8 text-emerald-500" />
                  <p className="text-sm font-medium">{vi ? 'Bạn đã đọc hết tất cả @mentions!' : 'All caught up on @mentions!'}</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => setFilter('all')}>
                    {vi ? 'Xem tất cả @mentions' : 'View all @mentions'}
                  </Button>
                </>
              ) : (
                <>
                  <AtSign className="h-8 w-8 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">
                    {vi ? 'Không tìm thấy @mention nào phù hợp.' : 'No matching @mentions found.'}
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left pane: Mention threads list */}
              <div className="flex max-h-[calc(100vh-230px)] flex-col overflow-y-auto rounded-lg border bg-card shadow-sm lg:col-span-5">
                <ul className="divide-y">
                  {filteredGroups.map((group) => {
                    const m = group.latest
                    const isUnread = isMentionGroupUnread(group, seen)
                    const isSelected = group.key === activeKey
                    const elapsed = fmtRelative(m.created, now, vi)
                    return (
                      <li
                        key={group.key}
                        className={cn(
                          'group relative transition-colors',
                          isSelected ? 'bg-primary/10' : isUnread ? 'bg-primary/[0.03] hover:bg-accent/60' : 'hover:bg-accent/60',
                        )}
                      >
                        {isSelected && <span className="absolute inset-y-0 left-0 w-[3px] bg-primary" />}
                        <div className="flex items-start gap-2.5 p-3.5">
                          <span
                            className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', isUnread ? 'bg-primary' : 'bg-transparent')}
                            aria-hidden="true"
                          />
                          <button
                            type="button"
                            onClick={() => selectGroup(group)}
                            className="min-w-0 flex-1 text-left focus:outline-none"
                          >
                            <div className="flex items-center gap-1.5 text-xs">
                              <TypeIcon type={m.issueType} />
                              <span className="font-mono font-semibold text-primary">{m.key}</span>
                              <span className={cn('truncate', isUnread ? 'font-semibold text-foreground' : 'font-medium text-foreground/90')}>
                                {m.summary}
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                              <span className="font-medium text-foreground">{m.author}:</span> {m.text}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              {m.status && (
                                <StageBadge stage={classifyStage(m.status, m.statusCategory)} status={m.status} lang={lang} />
                              )}
                              {group.count > 1 && (
                                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  {vi ? `${group.count} lượt nhắc` : `${group.count} mentions`}
                                </span>
                              )}
                              {elapsed && <span className="text-[11px] text-muted-foreground">· {elapsed}</span>}
                            </div>
                          </button>

                          <div className="flex shrink-0 flex-col items-center gap-1">
                            <button
                              type="button"
                              onClick={() => toggleGroupRead(group)}
                              title={isUnread ? (vi ? 'Đánh dấu đã đọc' : 'Mark as read') : (vi ? 'Đánh dấu chưa đọc' : 'Mark as unread')}
                              aria-label={isUnread ? (vi ? 'Đánh dấu đã đọc' : 'Mark as read') : (vi ? 'Đánh dấu chưa đọc' : 'Mark as unread')}
                              className="rounded p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100"
                            >
                              {isUnread ? <MailOpen className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                            </button>
                            {baseUrl && (
                              <a
                                href={issueUrl(baseUrl, m.key)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={vi ? 'Mở trên JIRA' : 'Open in JIRA'}
                                aria-label={vi ? `Mở ${m.key} trên JIRA` : `Open ${m.key} in JIRA`}
                                className="rounded p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-muted hover:text-primary group-hover:opacity-100"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>

              {/* Right pane (desktop): Live issue thread + quick reply */}
              <div className="hidden max-h-[calc(100vh-230px)] flex-col overflow-hidden rounded-lg border bg-card shadow-sm lg:col-span-7 lg:flex">
                {!activeKey ? (
                  <div className="flex flex-1 items-center justify-center p-10 text-sm text-muted-foreground">
                    {vi ? 'Chọn một @mention bên trái để xem chi tiết và trả lời.' : 'Select an @mention on the left to view context and reply.'}
                  </div>
                ) : detailLoading && !detail ? (
                  <div className="flex flex-1 items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    {vi ? `Đang tải ${activeKey}...` : `Loading ${activeKey}...`}
                  </div>
                ) : detailError ? (
                  <div className="p-6 text-sm text-destructive">{detailError}</div>
                ) : detail ? (
                  <>
                    {/* Issue Header */}
                    <div className="flex items-start justify-between gap-3 border-b px-5 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-primary">{detail.key}</span>
                          <span className={cn('rounded border px-2 py-0.5 text-[11px] font-medium', statusColor(detail.status, detail.statusCategory))}>
                            {detail.status}
                          </span>
                          {detail.priority && (
                            <span className="rounded bg-muted px-2 py-0.5 text-[11px] font-medium">{detail.priority}</span>
                          )}
                          {detail.fixVersions.map((v) => (
                            <span key={v} className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                              <Tag className="h-3 w-3" />{v}
                            </span>
                          ))}
                        </div>
                        <h2 className="mt-1.5 font-display text-base font-semibold leading-snug">{detail.summary}</h2>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 gap-1 text-xs"
                          onClick={() => setMobileDrawerKey(detail.key)}
                          title={vi ? 'Mở khung chi tiết đầy đủ' : 'Open full detail drawer'}
                        >
                          <PanelRightOpen className="h-3.5 w-3.5" />
                          {vi ? 'Chi tiết' : 'Drawer'}
                        </Button>
                        <Button variant="outline" size="sm" className="h-8 gap-1 text-xs" asChild>
                          <a href={issueUrl(detail.baseUrl, detail.key)} target="_blank" rel="noopener noreferrer">
                            JIRA <ExternalLink className="h-3 w-3" />
                          </a>
                        </Button>
                      </div>
                    </div>

                    {/* Scrollable Body */}
                    <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-md border bg-muted/30 px-3 py-2 text-xs">
                        <span className="inline-flex items-center gap-1.5">
                          <User className="h-3.5 w-3.5 text-muted-foreground" />
                          <span className="text-muted-foreground">{vi ? 'Người làm:' : 'Assignee:'}</span>
                          <span className="font-medium">
                            {!detail.assignee || detail.assignee === 'Chưa giao' || detail.assignee === 'Unassigned'
                              ? (vi ? 'Chưa giao' : 'Unassigned')
                              : detail.assignee}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <User className="h-3.5 w-3.5 text-muted-foreground" />
                          <span className="text-muted-foreground">{vi ? 'Người tạo:' : 'Reporter:'}</span>
                          <span className="font-medium">{detail.reporter || '—'}</span>
                        </span>
                        {detail.dueDate && (
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                            <span className="text-muted-foreground">{vi ? 'Hạn:' : 'Due:'}</span>
                            <span className="font-medium">{fmtVN(detail.dueDate)}</span>
                          </span>
                        )}
                      </div>

                      {(detail.descriptionAdf || detail.description) && (
                        <details className="rounded-md border bg-muted/20 px-3.5 py-2.5 text-xs">
                          <summary className="cursor-pointer font-semibold uppercase tracking-wide text-muted-foreground">
                            {vi ? 'Mô tả issue' : 'Issue description'}
                          </summary>
                          <div className="mt-2.5">
                            <AdfContent
                              content={detail.descriptionAdf}
                              fallbackText={detail.description}
                              lang={lang}
                              emptyLabel={vi ? 'Không có mô tả.' : 'No description.'}
                            />
                          </div>
                        </details>
                      )}

                      <div>
                        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          <MessageSquare className="h-3.5 w-3.5" />
                          {vi ? `Bình luận (${detail.comments.length})` : `Comments (${detail.comments.length})`}
                        </h3>
                        {detail.comments.length === 0 ? (
                          <p className="text-xs italic text-muted-foreground">{vi ? 'Chưa có bình luận.' : 'No comments yet.'}</p>
                        ) : (
                          <ul className="space-y-2.5">
                            {detail.comments.map((c) => {
                              const isMentionComment = activeMentionIds.has(c.id)
                              return (
                                <li
                                  key={c.id}
                                  className={cn(
                                    'rounded-md border p-3 text-xs transition-colors',
                                    replyTo?.id === c.id
                                      ? 'border-primary bg-primary/10'
                                      : isMentionComment
                                        ? 'border-primary/40 bg-primary/[0.04]'
                                        : 'bg-muted/20',
                                  )}
                                >
                                  <div className="mb-2 flex items-center justify-between gap-2">
                                    <div className="flex min-w-0 items-center gap-2">
                                      {c.avatar ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={c.avatar} alt={c.author} className="h-5 w-5 shrink-0 rounded-full object-cover" />
                                      ) : (
                                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary">
                                          {authorInitials(c.author)}
                                        </span>
                                      )}
                                      <span className="truncate font-semibold">{c.author}</span>
                                      {isMentionComment && (
                                        <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                          @you
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-2">
                                      <span className="text-[11px] text-muted-foreground">{c.created ? fmtDateTime(c.created, lang) : ''}</span>
                                      <button
                                        type="button"
                                        onClick={() => startReply(c)}
                                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-primary"
                                      >
                                        <Reply className="h-3 w-3" />
                                        {vi ? 'Trả lời' : 'Reply'}
                                      </button>
                                    </div>
                                  </div>
                                  <AdfContent
                                    content={c.bodyAdf}
                                    fallbackText={c.body}
                                    lang={lang}
                                    emptyLabel={vi ? '(Trống)' : '(Empty)'}
                                  />
                                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                    {Object.entries(c.reactions ?? {})
                                      .filter(([, users]) => Array.isArray(users) && users.length > 0)
                                      .map(([emoji, users]) => {
                                        const reacted = !!detail.currentUserAccountId && users.some((u) => u.id === detail.currentUserAccountId)
                                        const busy = reactingKey === `${c.id}:${emoji}`
                                        return (
                                          <button
                                            key={emoji}
                                            type="button"
                                            disabled={busy}
                                            onClick={() => toggleReaction(c.id, emoji)}
                                            title={users.map((u) => u.name).join(', ')}
                                            className={cn(
                                              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-60',
                                              reacted
                                                ? 'border-primary/50 bg-primary/10 text-primary'
                                                : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
                                            )}
                                          >
                                            <span>{emoji}</span>
                                            <span className="font-mono text-[10px]">{users.length}</span>
                                          </button>
                                        )
                                      })}
                                    <Popover open={pickerCommentId === c.id} onOpenChange={(o) => setPickerCommentId(o ? c.id : null)}>
                                      <PopoverTrigger asChild>
                                        <button
                                          type="button"
                                          title={vi ? 'Thêm cảm xúc' : 'Add reaction'}
                                          aria-label={vi ? 'Thêm cảm xúc' : 'Add reaction'}
                                          className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-transparent text-muted-foreground hover:border-border hover:bg-background hover:text-foreground"
                                        >
                                          <SmilePlus className="h-3.5 w-3.5" />
                                        </button>
                                      </PopoverTrigger>
                                      <PopoverContent className="w-auto p-1" align="start" side="top">
                                        <div className="flex items-center gap-0.5">
                                          {REACTION_EMOJIS.map((emoji) => (
                                            <button
                                              key={emoji}
                                              type="button"
                                              onClick={() => toggleReaction(c.id, emoji)}
                                              className="flex h-7 w-7 items-center justify-center rounded-md text-base transition-transform hover:scale-110 hover:bg-accent"
                                              aria-label={emoji}
                                            >
                                              {emoji}
                                            </button>
                                          ))}
                                        </div>
                                      </PopoverContent>
                                    </Popover>
                                  </div>
                                </li>
                              )
                            })}
                          </ul>
                        )}
                      </div>
                    </div>

                    {/* Sticky Quick Reply Form */}
                    <form onSubmit={sendComment} className="border-t bg-muted/20 px-4 py-3">
                      {replyTo && (
                        <div className="mb-2 flex items-center justify-between gap-2 rounded-md border-l-2 border-primary bg-primary/5 px-2.5 py-1.5 text-[11px]">
                          <div className="min-w-0 flex-1 truncate text-muted-foreground">
                            <span className="font-semibold text-primary">{vi ? 'Trả lời' : 'Replying to'} {replyTo.author}:</span>{' '}
                            <span>{replyTo.excerpt || '…'}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setReplyTo(null)}
                            aria-label={vi ? 'Hủy trả lời' : 'Cancel reply'}
                            className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <MentionCommentInput
                          value={comment}
                          onChange={setComment}
                          onMentionAdded={(u) =>
                            setCommentMentions((prev) => (prev.some((x) => x.accountId === u.accountId) ? prev : [...prev, u]))
                          }
                          disabled={sending}
                          project={detail.key.split('-')[0]}
                          vi={vi}
                          focusTrigger={focusTick}
                          placeholder={
                            replyTo
                              ? (vi ? `Trả lời ${replyTo.author} (gõ @ để nhắc thêm)...` : `Reply to ${replyTo.author} (type @ to mention)...`)
                              : (vi ? `Phản hồi nhanh vào ${detail.key} (gõ @ để nhắc tên)...` : `Quick reply to ${detail.key} (type @ to mention)...`)
                          }
                          className="h-9 flex-1 rounded-md border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                        <Button
                          type="submit"
                          size="sm"
                          disabled={sending || !comment.trim()}
                          title={vi ? 'Gửi phản hồi' : 'Send reply'}
                          aria-label={vi ? 'Gửi phản hồi' : 'Send reply'}
                        >
                          {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                        </Button>
                      </div>
                    </form>
                  </>
                ) : null}
              </div>
            </div>
          )}
        </>
      )}

      <IssueDetailDrawer issueKey={mobileDrawerKey} onClose={() => setMobileDrawerKey(null)} lang={lang} />
    </div>
  )
}
