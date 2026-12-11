'use client'

import { useState } from 'react'
import { ExternalLink, Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { TypeIcon } from '@/components/issue-badges'
import { IssueKeyLink } from '@/components/issue-key-link'
import { Lang } from '@/components/language-provider'
import { classifyStage, issueUrl, statusColor } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { AssigneeSelect } from './assignee-select'
import { ParentSelect } from './parent-select'
import { assigneeLabel, callJira, priorityStyle, selectCls, type IssueRowData, type Options } from './shared'

export function EditableRow({
  r,
  baseUrl,
  vi,
  mine,
  showProject,
  showDaysLate,
  onSaved,
  selectable,
  selected,
  onSelect,
}: {
  r: IssueRowData
  baseUrl: string
  vi: boolean
  mine: boolean
  showProject: boolean
  showDaysLate: boolean
  onSaved: (key: string, patch: Partial<IssueRowData>) => void
  selectable: boolean
  selected: boolean
  onSelect: (key: string, on: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  const [optsLoading, setOptsLoading] = useState(false)
  const [opts, setOpts] = useState<Options | null>(null)
  const [summary, setSummary] = useState(r.summary)
  const [comment, setComment] = useState('')
  const url = `/api/jira/issue/${encodeURIComponent(r.key)}`
  const lang: Lang = vi ? 'vi' : 'en'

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
      await callJira(`${url}/comment`, 'POST', { body: text })
      setComment('')
      toast.success(vi ? `Đã comment vào ${r.key}` : `Comment added to ${r.key}`)
    } catch (e) {
      toast.error(`${r.key}: ${e instanceof Error ? e.message : 'Error'}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <tr className={cn('border-b last:border-0 hover:bg-muted/40', mine && 'bg-primary/5', selected && 'bg-primary/10')}>
      {selectable && (
        <td className="px-2 py-2 align-top">
          <input type="checkbox" className="mt-1.5 h-4 w-4 cursor-pointer accent-primary" checked={selected} onChange={(e) => onSelect(r.key, e.target.checked)} aria-label={r.key} />
        </td>
      )}
      <td className="w-6 px-1.5 py-2 align-top"><TypeIcon type={r.type} /></td>
      <td className="w-[92px] whitespace-nowrap px-2 py-2 align-top"><IssueKeyLink baseUrl={baseUrl} issueKey={r.key} /></td>
      {showProject && <td className="whitespace-nowrap px-2 py-2 align-top font-mono text-xs text-muted-foreground">{r.project}</td>}
      <td className="min-w-[240px] px-2 py-2 align-top">
        <input
          className={cn(selectCls, 'text-sm')}
          value={summary}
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
      <td className="w-[144px] px-2 py-2 align-top">
        <div className="w-[144px]" title={r.status}>
          <select className={cn(selectCls, 'min-w-0 truncate border px-1.5 text-[11px] font-semibold uppercase tracking-tight', statusColor(r.status))} disabled={busy} value="" onFocus={loadOpts} onMouseDown={loadOpts}
            onChange={(e) => {
              const t = opts?.transitions.find((x) => x.id === e.target.value)
              if (t) save({ transitionId: t.id }, { status: t.name, stage: classifyStage(t.name, t.statusCategory) })
            }}>
            <option value="" className="bg-background text-foreground">{r.status}{opts ? '' : ' ▾'}</option>
            {opts?.transitions.map((t) => <option key={t.id} value={t.id} className="bg-background normal-case text-foreground">{t.name}</option>)}
          </select>
        </div>
      </td>
      <td className="w-[116px] px-2 py-2 align-top">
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
      <td className="w-[104px] px-2 py-2 align-top">
        <div className="relative w-[104px]" title={r.priority}>
          <select className={cn(selectCls, 'min-w-0 appearance-none pl-6 pr-1 font-medium', priorityStyle(r.priority).color)} disabled={busy} value={opts?.priorities.includes(r.priority) ? r.priority : ''} onFocus={loadOpts} onMouseDown={loadOpts}
            onChange={(e) => save({ priority: e.target.value }, { priority: e.target.value })}>
            {!opts?.priorities.includes(r.priority) && <option value="">{r.priority}</option>}
            {opts?.priorities.map((p) => <option key={p} value={p} className="text-foreground">{p}</option>)}
          </select>
          {(() => { const { Icon } = priorityStyle(r.priority); return <Icon className={cn('pointer-events-none absolute left-1 top-1/2 h-4 w-4 -translate-y-1/2', priorityStyle(r.priority).color)} strokeWidth={3} /> })()}
        </div>
      </td>
      <td className="w-[220px] px-2 py-2 align-top">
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
      {showDaysLate && <td className="px-2 py-2 text-right align-top font-mono text-destructive">{r.days_late ?? 0}</td>}
      <td className="w-[160px] min-w-[155px] px-2 py-2 align-top">
        <div className="flex items-center gap-1">
          <input
            className={cn(selectCls, 'min-w-0')}
            value={comment}
            disabled={busy}
            placeholder={vi ? 'Viết comment…' : 'Write a comment…'}
            onChange={(e) => setComment(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') sendComment() }}
          />
          <button type="button" onClick={sendComment} disabled={busy || !comment.trim()} title={vi ? 'Gửi comment lên JIRA' : 'Post comment to JIRA'} className="shrink-0 rounded p-1.5 text-primary hover:bg-muted disabled:opacity-40">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </div>
      </td>
    </tr>
  )
}
