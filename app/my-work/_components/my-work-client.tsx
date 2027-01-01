'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AtSign,
  Calendar,
  CheckCheck,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Loader2,
  Mail,
  MailOpen,
  PanelRightOpen,
  Search,
  Tag,
  User,
} from 'lucide-react'
import type { FocusIssue } from '@/app/api/jira/in-focus/route'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layouts/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useGlobalRefresh } from '@/lib/global-refresh'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { StageBadge, TypeIcon } from '@/components/issue-badges'
import { AdfContent, type AdfNode } from '@/components/adf-content'
import { MentionText } from '@/components/mention-text'
import {
  IssueCommentForm,
  IssueCommentsList,
  useIssueComments,
  type IssueCommentItem,
  type ReactionMap,
} from '@/components/issue-comments-thread'
import {
  AssigneeQuickSelect,
  FixVersionQuickSelect,
  StatusQuickSelect,
  useIssueEditMeta,
} from '@/components/issue-quick-actions'
import { IssueDetailDrawer } from '@/components/issue-detail-drawer'
import { useLanguage } from '@/components/language-provider'
import { useMentionSeen } from '@/components/use-mention-seen'
import { fetchJson } from '@/lib/api-client'
import { formatRelativeTime, formatTimeShort } from '@/lib/format'
import {
  countUnreadMentionGroups,
  groupMentionsByIssue,
  isMentionGroupUnread,
  type Mention,
  type MentionGroup,
} from '@/lib/mention-notifications'
import { classifyStage, issueUrl, statusColor } from '@/lib/stages'
import { formatFocusAction } from '@/lib/focus-action'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

type WorkView = 'mentions' | 'focus'
type InboxFilter = 'all' | 'unread' | 'open'
type FocusFilter = 'all' | 'active' | 'done'

type IssueDetail = {
  key: string
  summary: string
  description: string
  descriptionAdf?: AdfNode | null
  status: string
  statusCategory: string
  priority: string
  assignee: string
  assigneeAccountId?: string | null
  reporter: string
  issueType: string
  dueDate: string | null
  updated: string | null
  fixVersions: string[]
  parent: { key: string; summary: string } | null
  comments: IssueCommentItem[]
  currentUserAccountId?: string | null
  baseUrl: string
}

export function MyWorkClient() {
  const { lang } = useLanguage()
  const vi = lang === 'vi'

  const [view, setView] = useState<WorkView>('mentions')
  const [baseUrl, setBaseUrl] = useState('')
  const [mentions, setMentions] = useState<Mention[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [focusIssues, setFocusIssues] = useState<FocusIssue[]>([])
  const [focusLoading, setFocusLoading] = useState(true)
  const [focusError, setFocusError] = useState<unknown>(null)
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null)
  const [now, setNow] = useState(0)

  const { seen, markRead, toggleGroupRead } = useMentionSeen()
  const [filter, setFilter] = useState<InboxFilter>('all')
  const [focusFilter, setFocusFilter] = useState<FocusFilter>('all')
  const [projectFilter, setProjectFilter] = useState('')
  const [q, setQ] = useState('')

  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [mobileDrawerKey, setMobileDrawerKey] = useState<string | null>(null)

  const [detail, setDetail] = useState<IssueDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [splitPct, setSplitPct] = useState<number>(42)
  const splitContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const raw = localStorage.getItem('delivery-hub-mywork-split')
        const parsed = raw ? Number(raw) : NaN
        if (Number.isFinite(parsed) && parsed >= 28 && parsed <= 58) setSplitPct(parsed)
      } catch {
        // ignore storage errors
      }
    })
  }, [])

  const onSplitPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || window.innerWidth < 1024) return
    const container = splitContainerRef.current
    if (!container) return
    e.preventDefault()
    const rect = container.getBoundingClientRect()
    if (rect.width <= 0) return
    const prevCursor = document.body.style.cursor
    const prevSelect = document.body.style.userSelect
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    let latest = splitPct
    const onMove = (ev: PointerEvent) => {
      const pct = ((ev.clientX - rect.left) / rect.width) * 100
      latest = Math.round(Math.min(58, Math.max(28, pct)) * 10) / 10
      setSplitPct(latest)
    }
    const onUp = () => {
      document.body.style.cursor = prevCursor
      document.body.style.userSelect = prevSelect
      try { localStorage.setItem('delivery-hub-mywork-split', String(latest)) } catch {}
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }, [splitPct])

  const resetSplit = useCallback(() => {
    setSplitPct(42)
    try { localStorage.setItem('delivery-hub-mywork-split', '42') } catch {}
  }, [])

  const loadMentions = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchJson<{ baseUrl: string; mentions: Mention[] }>('/api/jira/mentions')
      if (res.baseUrl) setBaseUrl(res.baseUrl)
      setMentions(res.mentions ?? [])
      setFetchedAt(new Date())
      setNow(Date.now())
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadFocus = useCallback(async () => {
    setFocusLoading(true)
    setFocusError(null)
    try {
      const res = await fetchJson<{ baseUrl: string; issues: FocusIssue[] }>('/api/jira/in-focus')
      if (res.baseUrl) setBaseUrl(res.baseUrl)
      setFocusIssues(res.issues ?? [])
      setFetchedAt(new Date())
      setNow(Date.now())
    } catch (e) {
      setFocusError(e)
    } finally {
      setFocusLoading(false)
    }
  }, [])

  const loadAll = useCallback(async () => {
    await Promise.all([loadMentions(), loadFocus()])
  }, [loadMentions, loadFocus])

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
    queueMicrotask(() => {
      if (!alive) return
      const params = new URLSearchParams(window.location.search)
      const tabParam = params.get('tab')
      const issueParam = params.get('issue')?.trim().toUpperCase()
      if (tabParam === 'focus') setView('focus')
      if (issueParam) setSelectedKey(issueParam)
      setNow(Date.now())
      void loadAll()
    })
    const onOpenMention = (e: Event) => {
      const key = (e as CustomEvent<{ key?: string }>).detail?.key?.trim().toUpperCase()
      if (!key) return
      setView('mentions')
      setSelectedKey(key)
      void loadMentions()
    }
    const tick = window.setInterval(() => setNow(Date.now()), 60_000)
    window.addEventListener('dh:open-mention-issue', onOpenMention)
    return () => {
      alive = false
      window.clearInterval(tick)
      window.removeEventListener('dh:open-mention-issue', onOpenMention)
    }
  }, [loadAll, loadMentions])

  const switchView = (next: WorkView) => {
    setView(next)
    setProjectFilter('')
    setQ('')
    setSelectedKey(null)
    try {
      const url = new URL(window.location.href)
      url.searchParams.set('tab', next)
      window.history.replaceState({}, '', url.toString())
    } catch {
      // ignore history errors
    }
  }

  const groups = useMemo(() => groupMentionsByIssue(mentions), [mentions])
  const unreadCount = useMemo(() => countUnreadMentionGroups(groups, seen), [groups, seen])
  const openCount = useMemo(
    () => groups.filter((g) => classifyStage(g.latest.status, g.latest.statusCategory) !== 'done').length,
    [groups],
  )
  const focusActiveCount = useMemo(
    () => focusIssues.filter((i) => i.statusCategory !== 'done').length,
    [focusIssues],
  )
  const focusDoneCount = focusIssues.length - focusActiveCount

  const projects = useMemo(() => {
    const keys = view === 'mentions'
      ? groups.map((g) => g.latest.project)
      : focusIssues.map((i) => i.project)
    return Array.from(new Set(keys.filter(Boolean))).sort()
  }, [view, groups, focusIssues])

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

  const filteredFocus = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return focusIssues.filter((i) => {
      if (focusFilter === 'active' && i.statusCategory === 'done') return false
      if (focusFilter === 'done' && i.statusCategory !== 'done') return false
      if (projectFilter && i.project !== projectFilter) return false
      if (!needle) return true
      return (
        i.key.toLowerCase().includes(needle) ||
        i.summary.toLowerCase().includes(needle) ||
        i.status.toLowerCase().includes(needle) ||
        i.assignee.toLowerCase().includes(needle)
      )
    })
  }, [focusIssues, focusFilter, projectFilter, q])

  const activeKey = useMemo(() => {
    if (view === 'mentions') {
      if (selectedKey && filteredGroups.some((g) => g.key === selectedKey)) return selectedKey
      return filteredGroups[0]?.key ?? null
    }
    if (selectedKey && filteredFocus.some((i) => i.key === selectedKey)) return selectedKey
    return filteredFocus[0]?.key ?? null
  }, [view, selectedKey, filteredGroups, filteredFocus])

  const activeGroup = useMemo(
    () => (view === 'mentions' ? filteredGroups.find((g) => g.key === activeKey) ?? null : null),
    [view, filteredGroups, activeKey],
  )

  const activeMentionIds = useMemo(
    () => new Set((activeGroup?.mentions ?? []).map((m) => m.id)),
    [activeGroup],
  )

  const drawerMentionIds = useMemo(() => {
    if (!mobileDrawerKey || view !== 'mentions') return undefined
    const group = groups.find((g) => g.key === mobileDrawerKey)
    return group ? new Set(group.mentions.map((m) => m.id)) : undefined
  }, [groups, mobileDrawerKey, view])

  const updateReactions = useCallback((commentId: string, reactions: ReactionMap) => {
    setDetail((cur) =>
      cur
        ? {
            ...cur,
            comments: cur.comments.map((c) => (c.id === commentId ? { ...c, reactions } : c)),
          }
        : cur,
    )
  }, [])

  const replySuccessMsg = useCallback(
    (key: string) => (vi ? `Đã gửi phản hồi vào ${key}` : `Reply posted to ${key}`),
    [vi],
  )

  const commentsState = useIssueComments({
    issueKey: activeKey,
    vi,
    successMessage: replySuccessMsg,
    onCommentPosted: loadDetail,
    onReactionsUpdated: updateReactions,
  })

  useEffect(() => {
    if (!activeKey) {
      queueMicrotask(() => {
        setDetail(null)
        setDetailError(null)
      })
      return
    }
    let alive = true
    queueMicrotask(() => {
      if (alive) void loadDetail(activeKey)
    })
    return () => { alive = false }
  }, [activeKey, loadDetail])

  const markAllRead = () => {
    markRead(mentions)
    toast.success(vi ? 'Đã đánh dấu tất cả @mentions là đã đọc.' : 'Marked all @mentions as read.')
  }

  const selectGroup = (group: MentionGroup) => {
    setSelectedKey(group.key)
    markRead(group.mentions)
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileDrawerKey(group.key)
    }
  }

  const selectFocusIssue = (issue: FocusIssue) => {
    setSelectedKey(issue.key)
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileDrawerKey(issue.key)
    }
  }

  const isCurrentLoading = view === 'mentions' ? loading : focusLoading
  const currentError = view === 'mentions' ? error : focusError
  const currentRawCount = view === 'mentions' ? mentions.length : focusIssues.length
  const currentFilteredCount = view === 'mentions' ? filteredGroups.length : filteredFocus.length

  const { meta: editMeta, loading: metaLoading, reload: reloadMeta } = useIssueEditMeta(activeKey)

  const handleIssueUpdated = useCallback(() => {
    if (activeKey) {
      void loadDetail(activeKey)
      reloadMeta()
    }
    void loadAll()
  }, [activeKey, loadDetail, loadAll, reloadMeta])

  useGlobalRefresh(() => {
    void loadAll()
    if (activeKey) {
      void loadDetail(activeKey)
      reloadMeta()
    }
  })

  return (
    <div className="mx-auto flex w-full max-w-[1920px] flex-col gap-4">
      <PageHeader
        className="pb-1"
        title={view === 'mentions' ? (vi ? 'Hộp thư @Mentions' : '@Mentions Inbox') : 'Recent Tickets'}
        description={
          view === 'mentions'
            ? (vi
              ? 'Tất cả bình luận nhắc đến bạn trên JIRA trong 30 ngày qua — đọc ngữ cảnh, thả cảm xúc và trả lời trực tiếp.'
              : 'All JIRA comments mentioning you in the last 30 days — read full context, react, and reply directly.')
            : (vi
              ? 'Các ticket bạn vừa làm việc trong 30 ngày qua (ưu tiên ticket đang xử lý trước) — xem chi tiết và trao đổi ngay tại chỗ.'
              : 'Tickets you recently worked on in the last 30 days (active issues first) — inspect details and comment inline.')
        }
        actions={
          <>
            {view === 'mentions' && unreadCount > 0 && (
              <Button type="button" variant="outline" size="sm" onClick={markAllRead}>
                <CheckCheck className="mr-1.5 h-4 w-4" />
                {vi ? `Đánh dấu tất cả đã đọc (${unreadCount})` : `Mark all read (${unreadCount})`}
              </Button>
            )}
            {fetchedAt && (
              <span className="hidden text-xs text-muted-foreground sm:inline">
                {vi ? 'Lúc' : 'At'} {formatTimeShort(fetchedAt, lang)}
              </span>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-card p-1 text-xs shadow-sm" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'mentions'}
            onClick={() => switchView('mentions')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors',
              view === 'mentions'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <AtSign className="h-3.5 w-3.5" />
            <span>@Mentions</span>
            {unreadCount > 0 && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none',
                  view === 'mentions' ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-primary/15 text-primary',
                )}
              >
                {unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'focus'}
            onClick={() => switchView('focus')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors',
              view === 'focus'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span>Recent Tickets</span>
            {focusActiveCount > 0 && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none',
                  view === 'focus' ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-foreground',
                )}
              >
                {focusActiveCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {isCurrentLoading && currentRawCount === 0 ? (
        <LoadingState
          label={
            view === 'mentions'
              ? (vi ? 'Đang tải @mentions từ JIRA...' : 'Loading @mentions from JIRA...')
              : (vi ? 'Đang tải danh sách Recent Tickets từ JIRA...' : 'Loading Recent Tickets from JIRA...')
          }
        />
      ) : currentError && currentRawCount === 0 ? (
        <StatusMessage error={currentError} onRetry={view === 'mentions' ? loadMentions : loadFocus} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card p-3 shadow-sm">
            <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted/70 p-1 text-xs" role="tablist">
              {view === 'mentions' ? (
                (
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
                ))
              ) : (
                (
                  [
                    { id: 'all', label: vi ? `Tất cả (${focusIssues.length})` : `All (${focusIssues.length})` },
                    { id: 'active', label: vi ? `Đang mở (${focusActiveCount})` : `Active (${focusActiveCount})` },
                    { id: 'done', label: vi ? `Hoàn thành (${focusDoneCount})` : `Done (${focusDoneCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={focusFilter === tab.id}
                    onClick={() => setFocusFilter(tab.id)}
                    className={cn(
                      'rounded-md px-3 py-1.5 font-medium transition-colors',
                      focusFilter === tab.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {tab.label}
                  </button>
                ))
              )}
            </div>

            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              {projects.length > 1 && (
                <select
                  value={projectFilter}
                  onChange={(e) => setProjectFilter(e.target.value)}
                  aria-label={vi ? 'Lọc theo dự án' : 'Filter by project'}
                  className="h-10 w-full rounded-md border bg-background px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:h-9 sm:w-auto"
                >
                  <option value="" className="bg-card text-foreground">{vi ? 'Mọi dự án' : 'All projects'}</option>
                  {projects.map((p) => (
                    <option key={p} value={p} className="bg-card text-foreground">{p}</option>
                  ))}
                </select>
              )}
              <div className="relative w-full sm:w-auto">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  aria-label={view === 'mentions' ? (vi ? 'Tìm kiếm mention' : 'Search mentions') : (vi ? 'Tìm kiếm ticket' : 'Search tickets')}
                  placeholder={
                    view === 'mentions'
                      ? (vi ? 'Tìm mã issue, tiêu đề, người nhắc...' : 'Search key, summary, author...')
                      : (vi ? 'Tìm mã issue, tiêu đề, trạng thái...' : 'Search key, summary, status...')
                  }
                  className="h-10 w-full pl-8 text-base sm:h-9 sm:w-72 sm:text-xs"
                />
              </div>
            </div>
          </div>

          {currentFilteredCount === 0 ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-lg bg-card p-10 text-center shadow-sm">
              {view === 'mentions' && filter === 'unread' && groups.length > 0 ? (
                <>
                  <CheckCircle2 className="h-8 w-8 text-emerald-500" />
                  <p className="text-sm font-medium">{vi ? 'Bạn đã đọc hết tất cả @mentions!' : 'All caught up on @mentions!'}</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => setFilter('all')}>
                    {vi ? 'Xem tất cả @mentions' : 'View all @mentions'}
                  </Button>
                </>
              ) : view === 'mentions' ? (
                <>
                  <AtSign className="h-8 w-8 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">
                    {vi ? 'Không tìm thấy @mention nào phù hợp.' : 'No matching @mentions found.'}
                  </p>
                </>
              ) : (
                <>
                  <Crosshair className="h-8 w-8 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">
                    {vi ? 'Không tìm thấy ticket nào phù hợp.' : 'No matching Recent Tickets found.'}
                  </p>
                </>
              )}
            </div>
          ) : (
            <div
              ref={splitContainerRef}
              style={{ ['--split-left' as string]: `${splitPct}%` }}
              className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:gap-0"
            >
              <div className="flex flex-col rounded-lg border bg-card shadow-sm lg:max-h-[calc(100vh-270px)] lg:w-[var(--split-left)] lg:shrink-0 lg:overflow-y-auto">
                <ul className="divide-y">
                  {view === 'mentions' ? (
                    filteredGroups.map((group) => {
                      const m = group.latest
                      const isUnread = isMentionGroupUnread(group, seen)
                      const isSelected = group.key === activeKey
                      const elapsed = formatRelativeTime(m.created, now, vi)
                      return (
                        <li
                          key={group.key}
                          className={cn(
                            'group relative transition-colors',
                            isSelected ? 'lg:bg-primary/10' : '',
                            isUnread ? 'bg-primary/[0.03] hover:bg-accent/60' : 'hover:bg-accent/60',
                          )}
                        >
                          {isSelected && <span className="hidden lg:block lg:absolute lg:inset-y-0 lg:left-0 lg:w-[3px] lg:bg-primary" />}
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
                                <span className="shrink-0 font-mono font-semibold text-primary">{m.key}</span>
                                <span className={cn('truncate', isUnread ? 'font-semibold text-foreground' : 'font-medium text-foreground/90')}>
                                  {m.summary}
                                </span>
                              </div>
                              <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted-foreground sm:line-clamp-2">
                                <span className="font-semibold text-foreground">{m.author}:</span>{' '}
                                <MentionText text={m.text} mentionedNames={m.mentionedNames} />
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
                                {(m.replyCount ?? 0) > 0 && (
                                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                    {vi ? `${m.replyCount} phản hồi` : `${m.replyCount} ${m.replyCount === 1 ? 'reply' : 'replies'}`}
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
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground opacity-80 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 sm:h-6 sm:w-6"
                              >
                                {isUnread ? <MailOpen className="h-4 w-4 sm:h-3.5 sm:w-3.5" /> : <Mail className="h-4 w-4 sm:h-3.5 sm:w-3.5" />}
                              </button>
                              {baseUrl && (
                                <a
                                  href={issueUrl(baseUrl, m.key)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={vi ? 'Mở trên JIRA' : 'Open in JIRA'}
                                  aria-label={vi ? `Mở ${m.key} trên JIRA` : `Open ${m.key} in JIRA`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground opacity-75 transition-opacity hover:bg-muted hover:text-primary group-hover:opacity-100 sm:h-6 sm:w-6"
                                >
                                  <ExternalLink className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        </li>
                      )
                    })
                  ) : (
                    filteredFocus.map((issue) => {
                      const isSelected = issue.key === activeKey
                      const actionText = formatFocusAction(issue.lastAction, lang)
                      const elapsed = formatRelativeTime(issue.lastAction?.at ?? issue.updated, now, vi)
                      return (
                        <li
                          key={issue.key}
                          className={cn(
                            'group relative transition-colors',
                            isSelected ? 'bg-primary/10' : 'hover:bg-accent/60',
                          )}
                        >
                          {isSelected && <span className="absolute inset-y-0 left-0 w-[3px] bg-primary" />}
                          <div className="flex items-start gap-2.5 p-3.5">
                            <button
                              type="button"
                              onClick={() => selectFocusIssue(issue)}
                              className="min-w-0 flex-1 text-left focus:outline-none"
                            >
                              <div className="flex items-center gap-1.5 text-xs">
                                <TypeIcon type={issue.issueType} />
                                <span className="font-mono font-semibold text-primary">{issue.key}</span>
                                <span className="truncate font-medium text-foreground">{issue.summary}</span>
                              </div>
                              {actionText && (
                                <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                                  <MentionText text={actionText} mentionedNames={issue.lastAction?.mentionedNames} />
                                </p>
                              )}
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                {issue.status && (
                                  <StageBadge stage={classifyStage(issue.status, issue.statusCategory)} status={issue.status} lang={lang} />
                                )}
                                {issue.priority && (
                                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                    {issue.priority}
                                  </span>
                                )}
                                {issue.assignee && (
                                  <span className="truncate text-[11px] text-muted-foreground">
                                    · {issue.assignee}
                                  </span>
                                )}
                                {elapsed && <span className="text-[11px] text-muted-foreground">· {elapsed}</span>}
                              </div>
                            </button>

                            {baseUrl && (
                              <a
                                href={issueUrl(baseUrl, issue.key)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={vi ? 'Mở trên JIRA' : 'Open in JIRA'}
                                aria-label={vi ? `Mở ${issue.key} trên JIRA` : `Open ${issue.key} in JIRA`}
                                className="rounded p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-muted hover:text-primary group-hover:opacity-100"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </li>
                      )
                    })
                  )}
                </ul>
              </div>

              <div
                onPointerDown={onSplitPointerDown}
                onDoubleClick={resetSplit}
                title={vi ? 'Kéo để chia lại khung (nhấp đúp để đặt lại)' : 'Drag to resize split pane (double-click to reset)'}
                className="group hidden w-4 shrink-0 cursor-col-resize items-center justify-center lg:flex"
                aria-hidden="true"
              >
                <span className="h-12 w-1 rounded-full bg-border transition-colors group-hover:bg-primary/70 group-active:bg-primary" />
              </div>

              <div className="hidden max-h-[calc(100vh-270px)] flex-col overflow-hidden rounded-lg border bg-card shadow-sm lg:flex lg:min-w-0 lg:flex-1">
                {!activeKey ? (
                  <div className="flex flex-1 items-center justify-center p-10 text-sm text-muted-foreground">
                    {view === 'mentions'
                      ? (vi ? 'Chọn một @mention bên trái để xem chi tiết và trả lời.' : 'Select an @mention on the left to view context and reply.')
                      : (vi ? 'Chọn một ticket bên trái để xem chi tiết và trao đổi.' : 'Select a ticket on the left to inspect and comment.')}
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
                    <div className="flex items-start justify-between gap-3 border-b px-5 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-primary">{detail.key}</span>
                          <StatusQuickSelect
                            issueKey={detail.key}
                            status={detail.status}
                            statusCategory={detail.statusCategory}
                            transitions={editMeta?.transitions ?? []}
                            metaLoading={metaLoading}
                            lang={lang}
                            onUpdated={handleIssueUpdated}
                          />
                          {detail.priority && (
                            <span className="rounded bg-muted px-2 py-0.5 text-[11px] font-medium">{detail.priority}</span>
                          )}
                          <FixVersionQuickSelect
                            issueKey={detail.key}
                            fixVersions={detail.fixVersions}
                            versions={editMeta?.versions ?? []}
                            metaLoading={metaLoading}
                            lang={lang}
                            onUpdated={handleIssueUpdated}
                          />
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

                    <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-md border bg-muted/30 px-3 py-2 text-xs">
                        <span className="inline-flex items-center gap-1.5">
                          <User className="h-3.5 w-3.5 text-muted-foreground" />
                          <span className="text-muted-foreground">{vi ? 'Người làm:' : 'Assignee:'}</span>
                          <AssigneeQuickSelect
                            issueKey={detail.key}
                            assignee={detail.assignee}
                            assigneeAccountId={detail.assigneeAccountId}
                            currentUserAccountId={detail.currentUserAccountId}
                            users={editMeta?.users ?? []}
                            metaLoading={metaLoading}
                            lang={lang}
                            onUpdated={handleIssueUpdated}
                          />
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
                              currentUserAccountId={detail.currentUserAccountId}
                            />
                          </div>
                        </details>
                      )}

                      <IssueCommentsList
                        comments={detail.comments}
                        currentUserAccountId={detail.currentUserAccountId}
                        lang={lang}
                        highlightIds={activeMentionIds}
                        replyToId={commentsState.replyTo?.id}
                        reactingKey={commentsState.reactingKey}
                        pickerCommentId={commentsState.pickerCommentId}
                        onPickerChange={commentsState.setPickerCommentId}
                        onReply={commentsState.startReply}
                        onToggleReaction={commentsState.toggleReaction}
                      />
                    </div>

                    <IssueCommentForm
                      issueKey={detail.key}
                      lang={lang}
                      comment={commentsState.comment}
                      onCommentChange={commentsState.setComment}
                      onMentionAdded={commentsState.addMention}
                      replyTo={commentsState.replyTo}
                      onCancelReply={() => commentsState.setReplyTo(null)}
                      focusTick={commentsState.focusTick}
                      sending={commentsState.sending}
                      onSubmit={commentsState.sendComment}
                      placeholder={
                        vi
                          ? `Phản hồi nhanh vào ${detail.key} (gõ @ để nhắc tên)...`
                          : `Quick reply to ${detail.key} (type @ to mention)...`
                      }
                      submitLabel={vi ? 'Gửi phản hồi' : 'Send reply'}
                    />
                  </>
                ) : null}
              </div>
            </div>
          )}
        </>
      )}

      <IssueDetailDrawer
        issueKey={mobileDrawerKey}
        onClose={() => setMobileDrawerKey(null)}
        lang={lang}
        highlightIds={drawerMentionIds}
      />
    </div>
  )
}
