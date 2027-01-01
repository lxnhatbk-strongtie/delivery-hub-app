'use client'

import { useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, Loader2, PanelRightOpen, Send } from 'lucide-react'
import { toast } from 'sonner'
import { TypeIcon } from '@/components/issue-badges'
import { IssueKeyLink } from '@/components/issue-key-link'
import { MentionCommentInput } from '@/components/mention-comment-input'
import { Lang } from '@/components/language-provider'
import { classifyStage, issueUrl, statusColor } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'
import { AssigneeSelect } from './assignee-select'
import { ParentSelect } from './parent-select'
import { AgingBadge, assigneeLabel, callJira, ghostInputCls, priorityStyle, selectCls, type IssueRowData, type Options } from './shared'

export function EditableRow({
  r,
  baseUrl,
  vi,
  mine,
  showDue = false,
  isOverdue = false,
  showDaysLate,
  onSaved,
  selectable,
  selected,
  onSelect,
  onOpenDetail,
  compact = false,
  active = false,
}: {
  r: IssueRowData
  baseUrl: string
  vi: boolean
  mine: boolean
  showDue?: boolean
  isOverdue?: boolean
  showDaysLate: boolean
  onSaved: (key: string, patch: Partial<IssueRowData>) => void
  selectable: boolean
  selected: boolean
  onSelect: (key: string, on: boolean) => void
  onOpenDetail?: (key: string) => void
  compact?: boolean
  active?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [optsLoading, setOptsLoading] = useState(false)
  const [opts, setOpts] = useState<Options | null>(null)
  const [summary, setSummary] = useState(r.summary)
  const [comment, setComment] = useState('')
  const [mentions, setMentions] = useState<{ accountId: string; name: string }[]>([])
  const [copiedKey, setCopiedKey] = useState(false)
  const url = `/api/jira/issue/${encodeURIComponent(r.key)}`
  const lang: Lang = vi ? 'vi' : 'en'

  useEffect(() => {
    queueMicrotask(() => setSummary(r.summary))
  }, [r.summary])

  const loadOpts = async () => {
    if (opts || optsLoading) return
    setOptsLoading(true)
    try {
      const res = await fetch(url)
      const j = await res.json()
      if (!res.ok || j?.error) throw new Error(j?.error || `HTTP ${res.status}`)
      setOpts(j as Options)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error')
    } finally {
      setOptsLoading(false)
    }
  }

  const save = async (body: Record<string, unknown>, patch: Partial<IssueRowData>) => {
    setBusy(true)
    try {
      await callJira(url, 'PATCH', body)
      onSaved(r.key, patch)
      if (body.transitionId) setOpts(null)
      toast.success(vi ? `Đã cập nhật ${r.key} trên JIRA` : `${r.key} updated in JIRA`)
      return true
    } catch (e) {
      toast.error(`${r.key}: ${e instanceof Error ? e.message : 'Error'}`)
      return false
    } finally {
      setBusy(false)
    }
  }

  const sendComment = async () => {
    const text = comment.trim()
    if (!text) return
    setBusy(true)
    try {
      await callJira(`${url}/comment`, 'POST', { body: text, mentions })
      setComment('')
      setMentions([])
      toast.success(vi ? `Đã comment vào ${r.key}` : `Comment added to ${r.key}`)
    } catch (e) {
      toast.error(`${r.key}: ${e instanceof Error ? e.message : 'Error'}`)
    } finally {
      setBusy(false)
    }
  }

  const copyKey = () => {
    try {
      void navigator.clipboard.writeText(r.key)
      setCopiedKey(true)
      window.setTimeout(() => setCopiedKey(false), 1200)
    } catch {
      // ignore clipboard errors
    }
  }

  const pad = compact ? 'py-1' : 'py-2'

  return (
    <tr
      onMouseEnter={() => { if (!opts && !optsLoading) void loadOpts() }}
      className={cn(
        'group border-b border-border/60 transition-colors last:border-0 hover:bg-muted/40',
        mine && 'bg-primary/5',
        selected && 'bg-primary/10',
        active && 'bg-primary/10 ring-1 ring-inset ring-primary/35',
      )}
    >
      {selectable && (
        <td className={cn('px-2 align-top', pad)}>
          <input type="checkbox" className="mt-1.5 h-4 w-4 cursor-pointer accent-primary" checked={selected} onChange={(e) => onSelect(r.key, e.target.checked)} aria-label={r.key} />
        </td>
      )}
      <td className={cn('w-6 px-1.5 align-top', pad)}><TypeIcon type={r.type} /></td>
      <td className={cn('w-[120px] whitespace-nowrap px-2 align-top', pad)}>
        <div className="flex items-center gap-1">
          <IssueKeyLink baseUrl={baseUrl} issueKey={r.key} />
          {onOpenDetail && (
            <button
              type="button"
              onClick={() => onOpenDetail(r.key)}
              title={vi ? 'Xem chi tiết & comment' : 'View details & comments'}
              className="rounded p-0.5 text-muted-foreground opacity-60 transition-opacity hover:bg-muted hover:text-primary group-hover:opacity-100 focus-visible:opacity-100"
              aria-label={vi ? `Xem chi tiết ${r.key}` : `View details ${r.key}`}
            >
              <PanelRightOpen className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={copyKey}
            title={vi ? `Sao chép ${r.key}` : `Copy ${r.key}`}
            aria-label={vi ? `Sao chép ${r.key}` : `Copy ${r.key}`}
            className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
          >
            {copiedKey ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          </button>
        </div>
      </td>
      <td className={cn('w-[24%] min-w-[190px] max-w-[320px] px-2 align-top', pad)}>
        <input
          className={cn(ghostInputCls, 'text-xs font-normal text-foreground')}
          value={summary}
          title={summary}
          aria-label={vi ? `Tiêu đề ${r.key}` : `Summary for ${r.key}`}
          disabled={busy}
          onChange={(e) => setSummary(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setSummary(r.summary); (e.target as HTMLInputElement).blur() } }}
          onBlur={async () => {
            const v = summary.trim()
            if (!v) { setSummary(r.summary); return }
            if (v !== r.summary && !(await save({ summary: v }, { summary: v }))) setSummary(r.summary)
          }}
        />
      </td>
      <td className={cn('w-[196px] px-2 align-top', pad)}>
        <div className="flex w-[196px] items-center gap-1.5" title={r.status}>
          <select aria-label={vi ? `Trạng thái ${r.key}` : `Status for ${r.key}`} className={cn(selectCls, 'w-auto min-w-0 flex-1 truncate border px-1.5 text-[11px] font-semibold uppercase tracking-tight', statusColor(r.status))} disabled={busy} value="" onFocus={loadOpts} onMouseDown={loadOpts}
            onChange={(e) => {
              const t = opts?.transitions.find((x) => x.id === e.target.value)
              if (t) save({ transitionId: t.id }, { status: t.name, stage: classifyStage(t.name, t.statusCategory) })
            }}>
            <option value="" className="bg-background text-foreground">{r.status}{optsLoading ? ' …' : opts ? '' : ' ▾'}</option>
            {opts?.transitions.map((t) => <option key={t.id} value={t.id} className="bg-background normal-case text-foreground">{t.name}</option>)}
          </select>
          <AgingBadge stage={r.stage} statusChanged={r.statusChanged} updated={r.updated} lang={lang} />
        </div>
      </td>
      <td className={cn('w-[116px] px-2 align-top', pad)}>
        <div className="flex w-[116px]">
          <AssigneeSelect
            currentName={assigneeLabel(r.assignee, lang)}
            users={opts ? opts.users : null}
            loading={optsLoading}
            disabled={busy}
            vi={vi}
            onOpen={loadOpts}
            onSelect={(choice) => {
              if (choice.kind === 'unassigned') save({ assignee: null }, { assignee: 'Chưa giao' })
              else if (choice.kind === 'user') save({ assignee: choice.user.accountId }, { assignee: choice.user.name })
            }}
          />
        </div>
      </td>
      <td className={cn('w-[104px] px-2 align-top', pad)}>
        <div className="relative w-[104px]" title={r.priority}>
          <select aria-label={vi ? `Ưu tiên ${r.key}` : `Priority for ${r.key}`} className={cn(ghostInputCls, 'min-w-0 appearance-none pl-6 pr-1 font-medium', priorityStyle(r.priority).color)} disabled={busy} value={opts?.priorities.includes(r.priority) ? r.priority : ''} onFocus={loadOpts} onMouseDown={loadOpts}
            onChange={(e) => { if (e.target.value) void save({ priority: e.target.value }, { priority: e.target.value }) }}>
            {!opts?.priorities.includes(r.priority) && <option value="" className="bg-background text-foreground">{r.priority}</option>}
            {opts?.priorities.map((p) => <option key={p} value={p} className="bg-background text-foreground">{p}</option>)}
          </select>
          {(() => { const { Icon } = priorityStyle(r.priority); return <Icon className={cn('pointer-events-none absolute left-1 top-1/2 h-4 w-4 -translate-y-1/2', priorityStyle(r.priority).color)} strokeWidth={3} /> })()}
        </div>
      </td>
      {showDue && (
        <td className={cn('w-[88px] whitespace-nowrap px-2 align-top font-mono text-xs', pad, isOverdue ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
          <div className="pt-1">{r.due ? fmtVN(r.due) : '—'}</div>
        </td>
      )}
      <td className={cn('w-[220px] px-2 align-top', pad)}>
        <div className="flex w-[220px] items-center gap-1">
          <ParentSelect
            value={r.parent}
            options={opts ? opts.parents : null}
            loading={optsLoading}
            disabled={busy}
            vi={vi}
            project={r.project ?? r.key.split('-')[0]}
            excludeKey={r.key}
            isSubtask={opts?.isSubtask}
            onOpen={loadOpts}
            onSelect={(next) => save({ parent: next ? next.key : null }, { parent: next })}
          />
          {r.parent?.key && (
            <a
              href={issueUrl(baseUrl, r.parent.key)}
              target="_blank"
              rel="noopener noreferrer"
              title={`${vi ? 'Mở' : 'Open'} ${r.parent.key}`}
              className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-primary"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </td>
      {showDaysLate && <td className={cn('px-2 text-right align-top font-mono text-destructive', pad)}>{r.days_late ?? 0}</td>}
      <td className={cn('w-[160px] min-w-[155px] px-2 align-top', pad)}>
        <div className="flex items-center gap-1">
          <MentionCommentInput
            className={cn(ghostInputCls, 'min-w-0')}
            value={comment}
            onChange={setComment}
            onMentionAdded={(u) => setMentions((prev) => (prev.some((x) => x.accountId === u.accountId) ? prev : [...prev, u]))}
            onEnterSubmit={sendComment}
            disabled={busy}
            project={r.project ?? r.key.split('-')[0]}
            vi={vi}
            placeholder={vi ? 'Viết comment (@)…' : 'Write a comment (@)…'}
          />
          <button type="button" onClick={sendComment} disabled={busy || !comment.trim()} title={vi ? 'Gửi comment lên JIRA' : 'Post comment to JIRA'} aria-label={vi ? `Gửi bình luận vào ${r.key}` : `Post comment to ${r.key}`} className="shrink-0 rounded p-1.5 text-primary hover:bg-muted disabled:opacity-40">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </div>
      </td>
    </tr>
  )
}
