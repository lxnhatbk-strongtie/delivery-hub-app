'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDownUp, CornerDownRight, Loader2, MessageSquare, Reply, Send, SmilePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { AdfContent, type AdfNode } from '@/components/adf-content'
import { MentionCommentInput } from '@/components/mention-comment-input'
import type { Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { buildCommentThreads } from '@/lib/comment-threads'
import { formatDateTime, initialsOf } from '@/lib/format'
import { cn } from '@/lib/utils'

const REACTION_EMOJIS = ['👍', '❤️', '🎉', '👀', '✅', '🔥'] as const

export type ReactionUser = { id: string; name: string }
export type ReactionMap = Record<string, ReactionUser[]>
export type ReplyTarget = { id: string; author: string; authorAccountId?: string | null; excerpt: string }

export type IssueCommentItem = {
  id: string
  parentId?: string | null
  author: string
  authorAccountId?: string | null
  avatar: string | null
  created: string
  body: string
  bodyAdf?: AdfNode | null
  reactions?: ReactionMap
}

export function useIssueComments({
  issueKey,
  vi,
  successMessage,
  onCommentPosted,
  onReactionsUpdated,
}: {
  issueKey: string | null
  vi: boolean
  successMessage?: (key: string) => string
  onCommentPosted: (key: string) => void | Promise<void>
  onReactionsUpdated: (commentId: string, reactions: ReactionMap) => void
}) {
  const [comment, setComment] = useState('')
  const [mentions, setMentions] = useState<{ accountId: string; name: string }[]>([])
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null)
  const [focusTick, setFocusTick] = useState(0)
  const [sending, setSending] = useState(false)
  const [reactingKey, setReactingKey] = useState<string | null>(null)
  const [pickerCommentId, setPickerCommentId] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (!alive) return
      setReplyTo(null)
      setComment('')
      setMentions([])
      setPickerCommentId(null)
    })
    return () => { alive = false }
  }, [issueKey])

  const addMention = useCallback((user: { accountId: string; name: string }) => {
    setMentions((prev) => (prev.some((x) => x.accountId === user.accountId) ? prev : [...prev, user]))
  }, [])

  const startReply = useCallback((c: IssueCommentItem) => {
    const excerpt = c.body.replace(/\s+/g, ' ').trim().slice(0, 140)
    setReplyTo({ id: c.id, author: c.author, authorAccountId: c.authorAccountId, excerpt })
    const mentionToken = `@${c.author} `
    if (c.authorAccountId) {
      setMentions((prev) =>
        prev.some((x) => x.accountId === c.authorAccountId)
          ? prev
          : [...prev, { accountId: c.authorAccountId!, name: c.author }],
      )
    }
    setComment((prev) => (prev.trim().startsWith(`@${c.author}`) ? prev : `${mentionToken}${prev}`))
    setFocusTick((t) => t + 1)
  }, [])

  const toggleReaction = useCallback(
    async (commentId: string, emoji: string) => {
      if (!issueKey) return
      const key = `${commentId}:${emoji}`
      if (reactingKey?.startsWith(`${commentId}:`)) return
      setPickerCommentId(null)
      setReactingKey(key)
      try {
        const res = await fetchJson<{ reactions: ReactionMap }>(
          `/api/jira/issue/${encodeURIComponent(issueKey)}/comment/${encodeURIComponent(commentId)}/reaction`,
          { method: 'POST', body: JSON.stringify({ emoji }) },
        )
        onReactionsUpdated(commentId, res.reactions ?? {})
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err))
      } finally {
        setReactingKey(null)
      }
    },
    [issueKey, reactingKey, onReactionsUpdated],
  )

  const sendComment = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      const body = comment.trim()
      if (!issueKey || !body) return
      setSending(true)
      try {
        await fetchJson(`/api/jira/issue/${encodeURIComponent(issueKey)}/comment`, {
          method: 'POST',
          body: JSON.stringify({
            body,
            mentions,
            replyTo: replyTo ? { id: replyTo.id, author: replyTo.author, excerpt: replyTo.excerpt } : null,
          }),
        })
        setComment('')
        setMentions([])
        setReplyTo(null)
        toast.success(
          successMessage
            ? successMessage(issueKey)
            : vi
              ? `Đã gửi comment vào ${issueKey}`
              : `Comment added to ${issueKey}`,
        )
        await onCommentPosted(issueKey)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err))
      } finally {
        setSending(false)
      }
    },
    [issueKey, comment, mentions, replyTo, vi, successMessage, onCommentPosted],
  )

  return {
    comment,
    setComment,
    addMention,
    replyTo,
    setReplyTo,
    focusTick,
    sending,
    reactingKey,
    pickerCommentId,
    setPickerCommentId,
    startReply,
    toggleReaction,
    sendComment,
  }
}

function CommentCard({
  comment: c,
  currentUserAccountId,
  lang,
  highlighted,
  isReply,
  replyCount = 0,
  replyToId,
  reactingKey,
  pickerCommentId,
  onPickerChange,
  onReply,
  onToggleReaction,
}: {
  comment: IssueCommentItem
  currentUserAccountId?: string | null
  lang: Lang
  highlighted: boolean
  isReply?: boolean
  replyCount?: number
  replyToId?: string | null
  reactingKey: string | null
  pickerCommentId: string | null
  onPickerChange: (commentId: string | null) => void
  onReply: (c: IssueCommentItem) => void
  onToggleReaction: (commentId: string, emoji: string) => void
}) {
  const vi = lang === 'vi'
  return (
    <div
      data-comment-id={c.id}
      className={cn(
        'rounded-md border p-3 text-xs transition-colors',
        isReply && 'p-2.5',
        replyToId === c.id
          ? 'border-primary/60 bg-primary/10'
          : highlighted
            ? 'border-primary/45 bg-primary/[0.06]'
            : isReply
              ? 'bg-background/60 dark:bg-card/60'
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
              {initialsOf(c.author)}
            </span>
          )}
          <span className="truncate font-semibold">{c.author}</span>
          {highlighted && (
            <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
              @you
            </span>
          )}
          {!isReply && replyCount > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              <CornerDownRight className="h-2.5 w-2.5" />
              {vi ? `${replyCount} phản hồi` : `${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[11px] text-muted-foreground">
            {c.created ? formatDateTime(c.created, lang) : ''}
          </span>
          <button
            type="button"
            onClick={() => onReply(c)}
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
        currentUserAccountId={currentUserAccountId}
      />
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {Object.entries(c.reactions ?? {})
          .filter(([, users]) => Array.isArray(users) && users.length > 0)
          .map(([emoji, users]) => {
            const reacted = !!currentUserAccountId && users.some((u) => u.id === currentUserAccountId)
            const busy = reactingKey === `${c.id}:${emoji}`
            return (
              <button
                key={emoji}
                type="button"
                disabled={busy}
                onClick={() => onToggleReaction(c.id, emoji)}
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
        <Popover open={pickerCommentId === c.id} onOpenChange={(o) => onPickerChange(o ? c.id : null)}>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={!!reactingKey?.startsWith(`${c.id}:`)}
              title={vi ? 'Thêm cảm xúc' : 'Add reaction'}
              aria-label={vi ? 'Thêm cảm xúc' : 'Add reaction'}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-background hover:text-foreground disabled:opacity-60"
            >
              {reactingKey?.startsWith(`${c.id}:`) ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              ) : (
                <SmilePlus className="h-3.5 w-3.5" />
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent
            className="w-auto p-1"
            align="start"
            side="top"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-0.5">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onToggleReaction(c.id, emoji)}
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
    </div>
  )
}

export function IssueCommentsList({
  comments,
  currentUserAccountId,
  lang,
  highlightIds,
  replyToId,
  reactingKey,
  pickerCommentId,
  onPickerChange,
  onReply,
  onToggleReaction,
}: {
  comments: IssueCommentItem[]
  currentUserAccountId?: string | null
  lang: Lang
  highlightIds?: ReadonlySet<string>
  replyToId?: string | null
  reactingKey: string | null
  pickerCommentId: string | null
  onPickerChange: (commentId: string | null) => void
  onReply: (c: IssueCommentItem) => void
  onToggleReaction: (commentId: string, emoji: string) => void
}) {
  const vi = lang === 'vi'
  const [newestFirst, setNewestFirst] = useState(true)
  const threads = useMemo(() => buildCommentThreads(comments), [comments])
  const orderedThreads = useMemo(() => {
    if (!newestFirst) return threads
    const latestTs = (t: (typeof threads)[number]) => {
      const last = t.replies.length > 0 ? t.replies[t.replies.length - 1] : t.root
      const ms = last.created ? Date.parse(last.created) : NaN
      return Number.isFinite(ms) ? ms : 0
    }
    return [...threads].sort((a, b) => latestTs(b) - latestTs(a))
  }, [threads, newestFirst])
  const totalReplies = useMemo(
    () => threads.reduce((sum, thread) => sum + thread.replies.length, 0),
    [threads],
  )

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <MessageSquare className="h-3.5 w-3.5" />
          {vi ? `Bình luận (${comments.length})` : `Comments (${comments.length})`}
          {totalReplies > 0 && (
            <span className="font-normal normal-case tracking-normal text-muted-foreground/80">
              · {vi ? `${totalReplies} phản hồi` : `${totalReplies} ${totalReplies === 1 ? 'reply' : 'replies'}`}
            </span>
          )}
        </h3>
        {threads.length > 1 && (
          <button
            type="button"
            onClick={() => setNewestFirst((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title={vi ? 'Đổi thứ tự bình luận' : 'Toggle comment order'}
          >
            <ArrowDownUp className="h-3 w-3" />
            {newestFirst
              ? (vi ? 'Mới nhất trước' : 'Newest first')
              : (vi ? 'Cũ nhất trước' : 'Oldest first')}
          </button>
        )}
      </div>
      {orderedThreads.length === 0 ? (
        <p className="text-xs italic text-muted-foreground">
          {vi ? 'Chưa có bình luận nào.' : 'No comments yet.'}
        </p>
      ) : (
        <ul className="space-y-3">
          {orderedThreads.map(({ root, replies }) => {
            const rootHighlighted = !!highlightIds?.has(root.id)
            const replyHighlighted = replies.some((r) => !!highlightIds?.has(r.id))
            const threadHasMention = rootHighlighted || replyHighlighted
            return (
              <li key={root.id}>
                <CommentCard
                  comment={root}
                  currentUserAccountId={currentUserAccountId}
                  lang={lang}
                  highlighted={rootHighlighted}
                  replyCount={replies.length}
                  replyToId={replyToId}
                  reactingKey={reactingKey}
                  pickerCommentId={pickerCommentId}
                  onPickerChange={onPickerChange}
                  onReply={onReply}
                  onToggleReaction={onToggleReaction}
                />
                {replies.length > 0 && (
                  <ul
                    className={cn(
                      'ml-4 mt-2 space-y-2 border-l-2 pl-3',
                      threadHasMention ? 'border-primary/45' : 'border-border',
                    )}
                    aria-label={vi ? `Các phản hồi cho bình luận của ${root.author}` : `Replies to ${root.author}'s comment`}
                  >
                    {replies.map((reply) => (
                      <li key={reply.id}>
                        <CommentCard
                          comment={reply}
                          currentUserAccountId={currentUserAccountId}
                          lang={lang}
                          highlighted={!!highlightIds?.has(reply.id)}
                          isReply
                          replyToId={replyToId}
                          reactingKey={reactingKey}
                          pickerCommentId={pickerCommentId}
                          onPickerChange={onPickerChange}
                          onReply={onReply}
                          onToggleReaction={onToggleReaction}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

const QUICK_REPLIES: { label: { vi: string; en: string }; text: string }[] = [
  { label: { vi: 'Launch', en: 'Launch' }, text: 'Thank you for the implementation and testing. Ready for launch.' },
  { label: { vi: 'Closing', en: 'Closing' }, text: 'Looks good to me. Closing this ticket.' },
  { label: { vi: 'Question', en: 'Question' }, text: "Thank you for your review and question. I'll look into this and get back to you shortly." },
]

export function IssueCommentForm({
  issueKey,
  lang,
  comment,
  onCommentChange,
  onMentionAdded,
  replyTo,
  onCancelReply,
  focusTick,
  sending,
  onSubmit,
  placeholder,
  submitLabel,
}: {
  issueKey: string
  lang: Lang
  comment: string
  onCommentChange: (value: string) => void
  onMentionAdded: (user: { accountId: string; name: string }) => void
  replyTo: ReplyTarget | null
  onCancelReply: () => void
  focusTick: number
  sending: boolean
  onSubmit: (e: React.FormEvent) => void
  placeholder?: string
  submitLabel?: string
}) {
  const vi = lang === 'vi'
  const label = submitLabel ?? (vi ? 'Gửi bình luận' : 'Send comment')
  const applyTemplate = (text: string) => {
    const trimmed = comment.trim()
    if (!trimmed) {
      onCommentChange(text)
    } else if (/^@[^\n]+$/.test(trimmed) && replyTo && trimmed.startsWith(`@${replyTo.author}`)) {
      onCommentChange(`${trimmed} ${text}`)
    } else {
      onCommentChange(`${comment.trimEnd()} ${text}`)
    }
  }
  return (
    <form onSubmit={onSubmit} className="shrink-0 border-t bg-muted/20 px-3.5 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 sm:py-3">
      {replyTo && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-md border-l-2 border-primary bg-primary/5 px-2.5 py-1.5 text-[11px]">
          <div className="min-w-0 flex-1 truncate text-muted-foreground">
            <span className="font-semibold text-primary">
              {vi ? 'Trả lời' : 'Replying to'} {replyTo.author}:
            </span>{' '}
            <span>{replyTo.excerpt || '…'}</span>
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label={vi ? 'Hủy trả lời' : 'Cancel reply'}
            className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <div className="mb-2 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0">
        {QUICK_REPLIES.map((tpl) => (
          <button
            key={tpl.label.en}
            type="button"
            disabled={sending}
            onClick={() => applyTemplate(tpl.text)}
            title={tpl.text}
            className="shrink-0 rounded-full border border-border/80 bg-background/80 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-foreground disabled:opacity-50"
          >
            {tpl.label[lang]}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <MentionCommentInput
          value={comment}
          onChange={onCommentChange}
          onMentionAdded={onMentionAdded}
          disabled={sending}
          project={issueKey.split('-')[0]}
          vi={vi}
          focusTrigger={focusTick}
          placeholder={
            replyTo
              ? vi
                ? `Trả lời ${replyTo.author} (gõ @ để nhắc thêm)...`
                : `Reply to ${replyTo.author} (type @ to mention)...`
              : placeholder ??
                (vi
                  ? 'Viết comment vào JIRA (gõ @ để nhắc tên)...'
                  : 'Write a comment to JIRA (type @ to mention)...')
          }
          className="h-10 flex-1 rounded-md border bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring sm:h-9 sm:text-xs"
        />
        <Button type="submit" size="sm" disabled={sending || !comment.trim()} title={label} aria-label={label} className="h-10 w-10 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3">
          {sending ? <Loader2 className="h-4 w-4 animate-spin sm:h-3.5 sm:w-3.5" /> : <Send className="h-4 w-4 sm:h-3.5 sm:w-3.5" />}
        </Button>
      </div>
    </form>
  )
}
