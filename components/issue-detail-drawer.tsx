'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Calendar, Check, ChevronLeft, ChevronRight, Copy, ExternalLink, Loader2, Maximize2, MessageSquare, Minimize2, RefreshCw, User, X } from 'lucide-react'
import { AdfContent, type AdfNode } from '@/components/adf-content'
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
import type { Lang } from '@/components/language-provider'
import { useResizableDrawer } from '@/components/use-resizable-drawer'
import { useSwipeToClose } from '@/components/use-swipe-to-close'
import { fetchJson } from '@/lib/api-client'
import { triggerGlobalRefresh } from '@/lib/global-refresh'
import { issueUrl, statusColor } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

type Detail = {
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
  created: string | null
  updated: string | null
  statusChanged: string | null
  fixVersions: string[]
  labels: string[]
  parent: { key: string; summary: string } | null
  subtasks: { key: string; summary: string; status: string; statusCategory: string }[]
  comments: IssueCommentItem[]
  currentUserAccountId?: string | null
  baseUrl: string
}

export function IssueDetailDrawer({
  issueKey,
  onClose,
  lang,
  highlightIds,
  siblingKeys,
  onSelectIssue,
}: {
  issueKey: string | null
  onClose: () => void
  lang: Lang
  highlightIds?: ReadonlySet<string>
  siblingKeys?: string[]
  onSelectIssue?: (key: string) => void
}) {
  const vi = lang === 'vi'
  const [navStack, setNavStack] = useState<string[]>([])
  const activeKey = navStack.length > 0 ? navStack[navStack.length - 1] : issueKey
  const [data, setData] = useState<Detail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const commentsSectionRef = useRef<HTMLDivElement>(null)

  const load = useCallback((key: string) => {
    setLoading(true)
    setError(null)
    fetchJson<Detail>(`/api/jira/issue/${encodeURIComponent(key)}/detail`)
      .then((d) => setData(d))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false))
  }, [])

  const updateReactions = useCallback((commentId: string, reactions: ReactionMap) => {
    setData((cur) =>
      cur
        ? {
            ...cur,
            comments: cur.comments.map((c) => (c.id === commentId ? { ...c, reactions } : c)),
          }
        : cur,
    )
  }, [])

  const { meta: editMeta, loading: metaLoading, reload: reloadMeta } = useIssueEditMeta(activeKey)

  const handleFieldUpdated = useCallback(() => {
    if (activeKey) {
      load(activeKey)
      reloadMeta()
    }
    triggerGlobalRefresh()
  }, [activeKey, load, reloadMeta])

  const commentsState = useIssueComments({
    issueKey: activeKey,
    vi,
    onCommentPosted: load,
    onReactionsUpdated: updateReactions,
  })

  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (alive) setNavStack([])
    })
    return () => { alive = false }
  }, [issueKey])

  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (!alive) return
      if (!activeKey) {
        setData(null)
        setError(null)
        return
      }
      load(activeKey)
    })
    return () => { alive = false }
  }, [activeKey, load])

  useEffect(() => {
    if (!activeKey) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (commentsState.pickerCommentId) {
        commentsState.setPickerCommentId(null)
        return
      }
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeKey, commentsState, onClose])

  const { swipeHandlers, swipeStyle } = useSwipeToClose(onClose, !!activeKey)
  const { width: drawerWidth, isWide, isResizing, toggleWide, resetWidth, onResizePointerDown } = useResizableDrawer()

  if (!activeKey) return null

  const drillInto = (targetKey: string) => {
    if (targetKey === activeKey) return
    setNavStack((prev) => [...prev, targetKey])
  }

  const siblingIndex =
    navStack.length === 0 && siblingKeys && siblingKeys.length > 1 && onSelectIssue
      ? siblingKeys.indexOf(activeKey)
      : -1
  const prevKey = siblingIndex > 0 ? siblingKeys![siblingIndex - 1] : null
  const nextKey = siblingIndex >= 0 && siblingIndex < siblingKeys!.length - 1 ? siblingKeys![siblingIndex + 1] : null

  const copyKey = () => {
    try {
      void navigator.clipboard.writeText(activeKey)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // ignore clipboard errors
    }
  }

  const drawer = (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px] dark:bg-black/60" onClick={onClose}>
      <aside
        {...swipeHandlers}
        style={{ ...swipeStyle, ['--drawer-width' as string]: `${drawerWidth}px` }}
        className={cn(
          'relative flex h-dvh w-full max-w-2xl flex-col border-l bg-card shadow-2xl dark:bg-popover lg:w-[var(--drawer-width)] lg:max-w-[calc(100vw-4rem)]',
          !isResizing && 'lg:transition-[width] lg:duration-150',
        )}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={activeKey}
      >
        <div
          onPointerDown={onResizePointerDown}
          onDoubleClick={resetWidth}
          title={vi ? 'Kéo để đổi chiều rộng (nhấp đúp để đặt lại)' : 'Drag to resize (double-click to reset)'}
          className="group absolute inset-y-0 -left-1.5 z-20 hidden w-3 cursor-col-resize items-center justify-center lg:flex"
          aria-hidden="true"
        >
          <span className="h-12 w-1 rounded-full bg-border/0 transition-colors group-hover:bg-primary/60 group-active:bg-primary" />
        </div>
        <div className="shrink-0 border-b bg-card/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm dark:bg-popover/95">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 sm:px-5 sm:py-3.5">
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              {navStack.length > 0 && (
                <button
                  type="button"
                  onClick={() => setNavStack((prev) => prev.slice(0, -1))}
                  className="inline-flex h-7 items-center gap-1 rounded border px-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={vi ? 'Quay lại issue trước' : 'Back to previous issue'}
                >
                  <ArrowLeft className="h-3 w-3" />
                  <span className="max-w-[76px] truncate sm:max-w-none">
                    {navStack.length === 1 ? issueKey : navStack[navStack.length - 2]}
                  </span>
                </button>
              )}
              <span className="truncate font-mono text-sm font-bold text-primary">{activeKey}</span>
              <button
                type="button"
                onClick={copyKey}
                title={vi ? 'Sao chép mã issue' : 'Copy issue key'}
                aria-label={vi ? 'Sao chép mã issue' : 'Copy issue key'}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:h-6 sm:w-6"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500 sm:h-3 sm:w-3" /> : <Copy className="h-3.5 w-3.5 sm:h-3 sm:w-3" />}
              </button>
              {data?.baseUrl && (
                <a
                  href={issueUrl(data.baseUrl, activeKey)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded border px-2 text-xs text-muted-foreground hover:border-primary hover:text-primary sm:h-6"
                >
                  JIRA <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              {siblingIndex >= 0 && onSelectIssue && (
                <div className="mr-0.5 inline-flex items-center gap-0.5 rounded-md border bg-muted/40 p-0.5 text-[11px] sm:mr-1">
                  <button
                    type="button"
                    disabled={!prevKey}
                    onClick={() => prevKey && onSelectIssue(prevKey)}
                    title={vi ? 'Ticket trước' : 'Previous ticket'}
                    aria-label={vi ? 'Ticket trước' : 'Previous ticket'}
                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-1 font-mono text-[10px] text-muted-foreground">
                    {siblingIndex + 1}/{siblingKeys!.length}
                  </span>
                  <button
                    type="button"
                    disabled={!nextKey}
                    onClick={() => nextKey && onSelectIssue(nextKey)}
                    title={vi ? 'Ticket tiếp theo' : 'Next ticket'}
                    aria-label={vi ? 'Ticket tiếp theo' : 'Next ticket'}
                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-35"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={toggleWide}
                title={isWide ? (vi ? 'Thu hẹp khung xem' : 'Normal width') : (vi ? 'Mở rộng khung xem' : 'Wide view')}
                aria-label={isWide ? (vi ? 'Thu hẹp khung xem' : 'Normal width') : (vi ? 'Mở rộng khung xem' : 'Wide view')}
                className="hidden h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:inline-flex"
              >
                {isWide ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  load(activeKey)
                  reloadMeta()
                }}
                disabled={loading}
                title={vi ? 'Làm mới' : 'Refresh'}
                aria-label={vi ? 'Làm mới' : 'Refresh'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50 sm:h-7 sm:w-7"
              >
                <RefreshCw className={cn('h-4 w-4 sm:h-3.5 sm:w-3.5', loading && 'animate-spin')} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground sm:h-7 sm:w-7"
                aria-label={vi ? 'Đóng' : 'Close'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 py-3.5 text-sm sm:space-y-5 sm:px-5 sm:py-4">
          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {vi ? 'Đang tải chi tiết issue...' : 'Loading issue details...'}
            </div>
          ) : error ? (
            <p className="rounded-md bg-destructive/10 p-3 text-xs text-destructive">{error}</p>
          ) : data ? (
            <>
              <div>
                <h2 className="font-display text-base font-semibold leading-snug sm:text-lg">{data.summary}</h2>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs sm:gap-2">
                  <StatusQuickSelect
                    issueKey={data.key}
                    status={data.status}
                    statusCategory={data.statusCategory}
                    transitions={editMeta?.transitions ?? []}
                    metaLoading={metaLoading}
                    lang={lang}
                    onUpdated={handleFieldUpdated}
                  />
                  {data.issueType && <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground">{data.issueType}</span>}
                  {data.priority && <span className="rounded bg-muted px-2 py-0.5 font-medium">{data.priority}</span>}
                  <FixVersionQuickSelect
                    issueKey={data.key}
                    fixVersions={data.fixVersions}
                    versions={editMeta?.versions ?? []}
                    metaLoading={metaLoading}
                    lang={lang}
                    onUpdated={handleFieldUpdated}
                  />
                  {data.comments.length > 0 && (
                    <button
                      type="button"
                      onClick={() => commentsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                      className="inline-flex items-center gap-1 rounded border border-border/80 bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                    >
                      <MessageSquare className="h-3 w-3" />
                      {data.comments.length}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 rounded-md border bg-muted/30 p-3 text-xs sm:grid-cols-2 sm:gap-2.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="shrink-0 text-muted-foreground">{vi ? 'Người làm:' : 'Assignee:'}</span>
                  <AssigneeQuickSelect
                    issueKey={data.key}
                    assignee={data.assignee}
                    assigneeAccountId={data.assigneeAccountId}
                    currentUserAccountId={data.currentUserAccountId}
                    users={editMeta?.users ?? []}
                    metaLoading={metaLoading}
                    lang={lang}
                    onUpdated={handleFieldUpdated}
                  />
                </div>
                <div className="flex min-w-0 items-center gap-1.5">
                  <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="shrink-0 text-muted-foreground">{vi ? 'Người tạo:' : 'Reporter:'}</span>
                  <span className="truncate font-medium">{data.reporter || '—'}</span>
                </div>
                <div className="flex min-w-0 items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="shrink-0 text-muted-foreground">{vi ? 'Hạn:' : 'Due:'}</span>
                  <span className="font-medium">{data.dueDate ? fmtVN(data.dueDate) : '—'}</span>
                </div>
                <div className="flex min-w-0 items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="shrink-0 text-muted-foreground">{vi ? 'Cập nhật:' : 'Updated:'}</span>
                  <span className="font-medium">{data.updated ? fmtVN(data.updated.slice(0, 10)) : '—'}</span>
                </div>
              </div>

              {data.parent && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="shrink-0 font-semibold text-muted-foreground">{vi ? 'Mục cha: ' : 'Parent: '}</span>
                  <button type="button" onClick={() => drillInto(data.parent!.key)} className="truncate text-left text-primary hover:underline">
                    [{data.parent.key}] {data.parent.summary}
                  </button>
                </div>
              )}

              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {vi ? 'Mô tả' : 'Description'}
                </h3>
                <div className="rounded-md border bg-muted/20 p-3 sm:max-h-[42vh] sm:overflow-y-auto sm:p-3.5">
                  <AdfContent
                    content={data.descriptionAdf}
                    fallbackText={data.description}
                    lang={lang}
                    emptyLabel={vi ? 'Không có mô tả.' : 'No description.'}
                    currentUserAccountId={data.currentUserAccountId}
                  />
                </div>
              </div>

              {data.subtasks.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {vi ? `Công việc con (${data.subtasks.length})` : `Subtasks (${data.subtasks.length})`}
                  </h3>
                  <ul className="space-y-1.5">
                    {data.subtasks.map((st) => (
                      <li key={st.key} className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-2 text-xs sm:py-1.5">
                        <button type="button" onClick={() => drillInto(st.key)} className="min-w-0 flex-1 truncate text-left hover:text-primary hover:underline">
                          <span className="mr-1.5 font-mono font-semibold text-primary">{st.key}</span>
                          {st.summary}
                        </button>
                        <span className={cn('shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium', statusColor(st.status, st.statusCategory))}>
                          {st.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div ref={commentsSectionRef}>
                <IssueCommentsList
                  comments={data.comments}
                  currentUserAccountId={data.currentUserAccountId}
                  lang={lang}
                  highlightIds={activeKey === issueKey ? highlightIds : undefined}
                  replyToId={commentsState.replyTo?.id}
                  reactingKey={commentsState.reactingKey}
                  pickerCommentId={commentsState.pickerCommentId}
                  onPickerChange={commentsState.setPickerCommentId}
                  onReply={commentsState.startReply}
                  onToggleReaction={commentsState.toggleReaction}
                />
              </div>
            </>
          ) : null}
        </div>

        <IssueCommentForm
          issueKey={activeKey}
          lang={lang}
          comment={commentsState.comment}
          onCommentChange={commentsState.setComment}
          onMentionAdded={commentsState.addMention}
          replyTo={commentsState.replyTo}
          onCancelReply={() => commentsState.setReplyTo(null)}
          focusTick={commentsState.focusTick}
          sending={commentsState.sending}
          onSubmit={commentsState.sendComment}
        />
      </aside>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(drawer, document.body) : null
}
