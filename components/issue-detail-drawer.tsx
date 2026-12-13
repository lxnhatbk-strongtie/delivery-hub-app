'use client'

import { useCallback, useEffect, useState } from 'react'
import { Calendar, ExternalLink, Loader2, MessageSquare, Send, Tag, User, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { issueUrl, statusColor } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

type Detail = {
  key: string
  summary: string
  description: string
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
  comments: { id: string; author: string; avatar: string | null; created: string; body: string }[]
  baseUrl: string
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
  const [data, setData] = useState<Detail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [sending, setSending] = useState(false)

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
      if (!issueKey) { setData(null); setError(null); return }
      load(issueKey)
    })
    return () => { alive = false }
  }, [issueKey, load])

  useEffect(() => {
    if (!issueKey) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [issueKey, onClose])

  if (!issueKey) return null

  const sendComment = async (e: React.FormEvent) => {
    e.preventDefault()
    const body = comment.trim()
    if (!body) return
    setSending(true)
    try {
      await fetchJson(`/api/jira/issue/${encodeURIComponent(issueKey)}/comment`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      })
      setComment('')
      toast.success(vi ? `Đã gửi comment vào ${issueKey}` : `Comment added to ${issueKey}`)
      load(issueKey)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-xl flex-col border-l bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={issueKey}
      >
        <div className="flex items-center justify-between gap-2 border-b px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-mono text-sm font-bold text-primary">{issueKey}</span>
            {data?.baseUrl && (
              <a
                href={issueUrl(data.baseUrl, issueKey)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-primary"
              >
                JIRA <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          <button type="button" onClick={onClose} className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close">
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
                  <span className="truncate font-medium">{data.assignee || (vi ? 'Chưa giao' : 'Unassigned')}</span>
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
                <div className="text-xs">
                  <span className="font-semibold text-muted-foreground">Parent: </span>
                  <a href={issueUrl(data.baseUrl, data.parent.key)} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    [{data.parent.key}] {data.parent.summary}
                  </a>
                </div>
              )}

              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {vi ? 'Mô tả' : 'Description'}
                </h3>
                <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-md border bg-muted/20 p-3 text-xs leading-relaxed text-foreground/90">
                  {data.description || <span className="italic text-muted-foreground">{vi ? 'Không có mô tả.' : 'No description.'}</span>}
                </div>
              </div>

              {data.subtasks.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Subtasks ({data.subtasks.length})
                  </h3>
                  <ul className="space-y-1.5">
                    {data.subtasks.map((st) => (
                      <li key={st.key} className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs">
                        <a href={issueUrl(data.baseUrl, st.key)} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate hover:text-primary hover:underline">
                          <span className="mr-1.5 font-mono font-semibold text-primary">{st.key}</span>
                          {st.summary}
                        </a>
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
                      <li key={c.id} className="rounded-md border bg-muted/20 p-3 text-xs">
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="font-semibold">{c.author}</span>
                          <span className="text-[11px] text-muted-foreground">{c.created ? fmtVN(c.created.slice(0, 10)) : ''}</span>
                        </div>
                        <div className="whitespace-pre-wrap leading-relaxed text-foreground/90">{c.body}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : null}
        </div>

        <form onSubmit={sendComment} className="flex items-center gap-2 border-t bg-muted/20 px-4 py-3">
          <input
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            disabled={sending}
            placeholder={vi ? 'Viết comment vào JIRA...' : 'Write a comment to JIRA...'}
            className="h-9 flex-1 rounded-md border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <Button type="submit" size="sm" disabled={sending || !comment.trim()}>
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          </Button>
        </form>
      </aside>
    </div>
  )
}
