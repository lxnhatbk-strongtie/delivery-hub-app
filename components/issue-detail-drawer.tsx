'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Calendar, ExternalLink, Loader2, MessageSquare, Reply, Send, SmilePlus, Tag, User, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { AdfContent, type AdfNode } from '@/components/adf-content'
import { MentionCommentInput } from '@/components/mention-comment-input'
import { Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { issueUrl, statusColor } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

const REACTION_EMOJIS = ['👍', '❤️', '🎉', '👀', '✅', '🔥'] as const

type ReactionUser = { id: string; name: string }
type ReactionMap = Record<string, ReactionUser[]>

type Detail = {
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
  created: string | null
  updated: string | null
  statusChanged: string | null
  fixVersions: string[]
  labels: string[]
  parent: { key: string; summary: string } | null
  subtasks: { key: string; summary: string; status: string; statusCategory: string }[]
  comments: { id: string; author: string; authorAccountId?: string | null; avatar: string | null; created: string; body: string; bodyAdf?: AdfNode | null; reactions?: ReactionMap }[]
  currentUserAccountId?: string | null
  baseUrl: string
}

type ReplyTarget = { id: string; author: string; authorAccountId?: string | null; excerpt: string }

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

export function IssueDetailDrawer({
  issueKey,
  onClose,
  lang,
}: {
  issueKey: string | null
  onClose: () => void
  lang: Lang
}) {
  const vi = lang === 'vi'
  const [navStack, setNavStack] = useState<string[]>([])
  const activeKey = navStack.length > 0 ? navStack[navStack.length - 1] : issueKey
  const [data, setData] = useState<Detail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [mentions, setMentions] = useState<{ accountId: string; name: string }[]>([])
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null)
  const [focusTick, setFocusTick] = useState(0)
  const [sending, setSending] = useState(false)
  const [reactingKey, setReactingKey] = useState<string | null>(null)
  const [pickerCommentId, setPickerCommentId] = useState<string | null>(null)

  const load = useCallback((key: string) => {
    setLoading(true)
    setError(null)
    fetchJson<Detail>(`/api/jira/issue/${encodeURIComponent(key)}/detail`)
      .then((d) => setData(d))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (!alive) return
      setNavStack([])
    })
    return () => { alive = false }
  }, [issueKey])

  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (!alive) return
      setReplyTo(null)
      setComment('')
      setMentions([])
      setPickerCommentId(null)
      if (!activeKey) { setData(null); setError(null); return }
      load(activeKey)
    })
    return () => { alive = false }
  }, [activeKey, load])

  useEffect(() => {
    if (!activeKey) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (pickerCommentId) {
        setPickerCommentId(null)
        return
      }
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeKey, pickerCommentId, onClose])

  if (!activeKey) return null

  const startReply = (c: Detail['comments'][number]) => {
    const excerpt = c.body.replace(/\s+/g, ' ').trim().slice(0, 140)
    setReplyTo({ id: c.id, author: c.author, authorAccountId: c.authorAccountId, excerpt })
    const mentionToken = `@${c.author} `
    if (c.authorAccountId) {
      setMentions((prev) => (prev.some((x) => x.accountId === c.authorAccountId) ? prev : [...prev, { accountId: c.authorAccountId!, name: c.author }]))
    }
    setComment((prev) => (prev.trim().startsWith(`@${c.author}`) ? prev : `${mentionToken}${prev}`))
    setFocusTick((t) => t + 1)
  }

  const toggleReaction = async (commentId: string, emoji: string) => {
    if (!activeKey) return
    const key = `${commentId}:${emoji}`
    if (reactingKey === key) return
    setPickerCommentId(null)
    setReactingKey(key)
    try {
      const res = await fetchJson<{ reactions: ReactionMap }>(
        `/api/jira/issue/${encodeURIComponent(activeKey)}/comment/${encodeURIComponent(commentId)}/reaction`,
        { method: 'POST', body: JSON.stringify({ emoji }) },
      )
      setData((cur) => (cur ? {
        ...cur,
        comments: cur.comments.map((c) => (c.id === commentId ? { ...c, reactions: res.reactions ?? {} } : c)),
      } : cur))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setReactingKey(null)
    }
  }

  const sendComment = async (e: React.FormEvent) => {
    e.preventDefault()
    const body = comment.trim()
    if (!body) return
    setSending(true)
    try {
      await fetchJson(`/api/jira/issue/${encodeURIComponent(activeKey)}/comment`, {
        method: 'POST',
        body: JSON.stringify({
          body,
          mentions,
          replyTo: replyTo ? { author: replyTo.author, excerpt: replyTo.excerpt } : null,
        }),
      })
      setComment('')
      setMentions([])
      setReplyTo(null)
      toast.success(vi ? `Đã gửi comment vào ${activeKey}` : `Comment added to ${activeKey}`)
      load(activeKey)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  const drillInto = (targetKey: string) => {
    if (targetKey === activeKey) return
    setNavStack((prev) => [...prev, targetKey])
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-2xl flex-col border-l bg-card shadow-2xl"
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
          <button type="button" onClick={onClose} className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={vi ? 'Đóng' : 'Close'}>
            <X className="h-4 w-4" />
          </button>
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
                  <span className={cn('rounded border px-2 py-0.5 font-medium', statusColor(data.status, data.statusCategory))}>
                    {data.status}
                  </span>
                  {data.issueType && <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground">{data.issueType}</span>}
                  {data.priority && <span className="rounded bg-muted px-2 py-0.5 font-medium">{data.priority}</span>}
                  {data.fixVersions.map((v) => (
                    <span key={v} className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 font-medium text-primary">
                      <Tag className="h-3 w-3" />{v}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 rounded-md border bg-muted/30 p-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-muted-foreground">{vi ? 'Người làm:' : 'Assignee:'}</span>
                  <span className="truncate font-medium">
                    {!data.assignee || data.assignee === 'Chưa giao' || data.assignee === 'Unassigned'
                      ? (vi ? 'Chưa giao' : 'Unassigned')
                      : data.assignee}
                  </span>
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

              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <MessageSquare className="h-3.5 w-3.5" />
                  {vi ? `Bình luận (${data.comments.length})` : `Comments (${data.comments.length})`}
                </h3>
                {data.comments.length === 0 ? (
                  <p className="text-xs italic text-muted-foreground">{vi ? 'Chưa có bình luận nào.' : 'No comments yet.'}</p>
                ) : (
                  <ul className="space-y-2.5">
                    {data.comments.map((c) => (
                      <li key={c.id} className={cn('rounded-md border bg-muted/20 p-3 text-xs transition-colors', replyTo?.id === c.id && 'border-primary/60 bg-primary/5')}>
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
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="text-[11px] text-muted-foreground">{c.created ? fmtDateTime(c.created, lang) : ''}</span>
                            <button
                              type="button"
                              onClick={() => startReply(c)}
                              title={vi ? `Trả lời ${c.author}` : `Reply to ${c.author}`}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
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
                              const reacted = !!data.currentUserAccountId && users.some((u) => u.id === data.currentUserAccountId)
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
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-background hover:text-foreground"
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
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : null}
        </div>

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
              onMentionAdded={(u) => setMentions((prev) => (prev.some((x) => x.accountId === u.accountId) ? prev : [...prev, u]))}
              disabled={sending}
              project={activeKey.split('-')[0]}
              vi={vi}
              focusTrigger={focusTick}
              placeholder={
                replyTo
                  ? (vi ? `Trả lời ${replyTo.author} (gõ @ để nhắc thêm)...` : `Reply to ${replyTo.author} (type @ to mention)...`)
                  : (vi ? 'Viết comment vào JIRA (gõ @ để nhắc tên)...' : 'Write a comment to JIRA (type @ to mention)...')
              }
              className="h-9 flex-1 rounded-md border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Button type="submit" size="sm" disabled={sending || !comment.trim()} title={vi ? 'Gửi bình luận' : 'Send comment'} aria-label={vi ? 'Gửi bình luận' : 'Send comment'}>
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </form>
      </aside>
    </div>
  )
}
