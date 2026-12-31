'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Calendar, Check, ChevronLeft, ChevronRight, Copy, ExternalLink, Loader2, RefreshCw, Tag, User, X } from 'lucide-react'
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

  const { meta: editMeta, loading: metaLoading } = useIssueEditMeta(activeKey)

  const handleFieldUpdated = useCallback(() => {
    if (activeKey) load(activeKey)
    triggerGlobalRefresh()
  }, [activeKey, load])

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

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px] dark:bg-black/60" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-2xl flex-col border-l bg-card shadow-2xl dark:bg-popover"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={activeKey}
      >
        <div className="flex items-center justify-between gap-2 border-b px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            {navStack.length > 0 && (
              <button
                type="button"
                onClick={() => setNavStack((prev) => prev.slice(0, -1))}
                className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={vi ? 'Quay lại issue trước' : 'Back to previous issue'}
              >
                <ArrowLeft className="h-3 w-3" />
                {navStack.length === 1 ? issueKey : navStack[navStack.length - 2]}
              </button>
            )}
            <span className="font-mono text-sm font-bold text-primary">{activeKey}</span>
            <button
              type="button"
              onClick={copyKey}
              title={vi ? 'Sao chép mã issue' : 'Copy issue key'}
              aria-label={vi ? 'Sao chép mã issue' : 'Copy issue key'}
              className="inline-flex h-6 w-6 items-center justify-center rounded border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            </button>
            {data?.baseUrl && (
              <a
                href={issueUrl(data.baseUrl, activeKey)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-primary"
              >
                JIRA <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {siblingIndex >= 0 && onSelectIssue && (
              <div className="mr-1 inline-flex items-center gap-0.5 rounded-md border bg-muted/40 p-0.5 text-[11px]">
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
              onClick={() => load(activeKey)}
              disabled={loading}
              title={vi ? 'Làm mới' : 'Refresh'}
              aria-label={vi ? 'Làm mới' : 'Refresh'}
              className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={vi ? 'Đóng' : 'Close'}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm">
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
                <h2 className="font-display text-lg font-semibold leading-snug">{data.summary}</h2>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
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
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 rounded-md border bg-muted/30 p-3 text-xs">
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
                <div className="flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-muted-foreground">{vi ? 'Người tạo:' : 'Reporter:'}</span>
                  <span className="truncate font-medium">{data.reporter || '—'}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-muted-foreground">{vi ? 'Hạn:' : 'Due:'}</span>
                  <span className="font-medium">{data.dueDate ? fmtVN(data.dueDate) : '—'}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-muted-foreground">{vi ? 'Cập nhật:' : 'Updated:'}</span>
                  <span className="font-medium">{data.updated ? fmtVN(data.updated.slice(0, 10)) : '—'}</span>
                </div>
              </div>

              {data.parent && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-semibold text-muted-foreground">{vi ? 'Mục cha: ' : 'Parent: '}</span>
                  <button type="button" onClick={() => drillInto(data.parent!.key)} className="truncate text-left text-primary hover:underline">
                    [{data.parent.key}] {data.parent.summary}
                  </button>
                </div>
              )}

              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {vi ? 'Mô tả' : 'Description'}
                </h3>
                <div className="max-h-[42vh] overflow-y-auto rounded-md border bg-muted/20 p-3.5">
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
                      <li key={st.key} className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs">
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
}
