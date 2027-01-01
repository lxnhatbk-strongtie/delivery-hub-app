'use client'

import { useEffect, useState } from 'react'
import { Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { MentionCommentInput } from '@/components/mention-comment-input'
import { triggerGlobalRefresh } from '@/lib/global-refresh'
import { classifyStage } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { AssigneeSelect } from './assignee-select'
import { ParentSelect } from './parent-select'
import { callJira, runLimited, selectCls, type BulkOptions, type IssueRowData, type ParentOption } from './shared'

export function BulkBar({
  keys,
  vi,
  onSaved,
  onDone,
}: {
  keys: string[]
  vi: boolean
  onSaved: (key: string, patch: Partial<IssueRowData>) => void
  onDone: () => void
}) {
  const [opts, setOpts] = useState<{ sig: string; data: BulkOptions } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [assignee, setAssignee] = useState('')
  const [priority, setPriority] = useState('')
  const [parentChoice, setParentChoice] = useState<'nochange' | 'clear' | ParentOption>('nochange')
  const [comment, setComment] = useState('')
  const [mentions, setMentions] = useState<{ accountId: string; name: string }[]>([])
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const sig = keys.join(',')
  const data = opts?.sig === sig ? opts.data : null

  useEffect(() => {
    if (!sig) return
    let alive = true
    const t = setTimeout(() => {
      setLoadError(null)
      fetch('/api/jira/issue/bulk-options', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys: sig.split(',') }) })
        .then(async (res) => {
          const j = await res.json().catch(() => ({}))
          if (!res.ok || j?.error) throw new Error(j?.error || `HTTP ${res.status}`)
          if (alive) setOpts({ sig, data: j as BulkOptions })
        })
        .catch((e) => alive && setLoadError(e instanceof Error ? e.message : String(e)))
    }, 400)
    return () => { alive = false; clearTimeout(t) }
  }, [sig])

  const hasChange = !!(status || assignee || priority || parentChoice !== 'nochange' || comment.trim())
  const running = progress !== null

  const apply = async () => {
    if (!data || !hasChange) return
    const text = comment.trim()
    const user = data.users.find((u) => u.accountId === assignee)
    const ok: string[] = []
    const skipped: string[] = []
    const failed: string[] = []
    setProgress({ done: 0, total: keys.length })
    await runLimited(keys, 4, async (key) => {
      const url = `/api/jira/issue/${encodeURIComponent(key)}`
      const body: Record<string, unknown> = {}
      const patch: Partial<IssueRowData> = {}
      let skip = false
      if (status) {
        const t = data.transitionsByKey[key]?.find((x) => x.name === status)
        if (t) { body.transitionId = t.id; patch.status = t.name; patch.stage = classifyStage(t.name, t.statusCategory) } else skip = true
      }
      if (assignee === '__none') { body.assignee = null; patch.assignee = 'Chưa giao' } else if (user) { body.assignee = user.accountId; patch.assignee = user.name }
      if (priority) { body.priority = priority; patch.priority = priority }
      if (parentChoice === 'clear') { body.parent = null; patch.parent = null }
      else if (parentChoice !== 'nochange') { body.parent = parentChoice.key; patch.parent = parentChoice }
      try {
        if (Object.keys(body).length) { await callJira(url, 'PATCH', body); onSaved(key, patch) }
        if (text && !skip) await callJira(`${url}/comment`, 'POST', { body: text, mentions })
        ;(skip ? skipped : ok).push(key)
      } catch (e) {
        failed.push(`${key}: ${e instanceof Error ? e.message : 'Error'}`)
      } finally {
        setProgress((p) => (p ? { ...p, done: p.done + 1 } : p))
      }
    })
    setProgress(null)
    if (ok.length) {
      toast.success(vi ? `Đã cập nhật ${ok.length} issue trên JIRA` : `Updated ${ok.length} issue(s) in JIRA`)
      triggerGlobalRefresh()
    }
    if (skipped.length) toast.warning(vi ? `Không chuyển được sang "${status}" (workflow không cho phép): ${skipped.join(', ')}` : `Cannot transition to "${status}" (not allowed by workflow): ${skipped.join(', ')}`, { duration: 10000 })
    if (failed.length) toast.error(failed.join('\n'), { duration: 12000 })
    if (!failed.length) { setStatus(''); setAssignee(''); setPriority(''); setParentChoice('nochange'); setComment(''); setMentions([]); setOpts(null); onDone() }
  }

  const disabled = !data || running
  const selectedUser = data?.users.find((u) => u.accountId === assignee)
  const bulkAssigneeName = assignee === '__none'
    ? (vi ? 'Chưa giao' : 'Unassigned')
    : selectedUser?.name ?? (vi ? '— Giữ nguyên —' : '— No change —')
  const defaultProject = keys[0]?.replace(/-\d+$/, '')

  return (
    <div className="no-print mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs">
      <div className="mr-1 self-center font-medium">{vi ? `Đã chọn ${keys.length} issue` : `${keys.length} selected`}</div>
      {!data && !loadError && <Loader2 className="h-4 w-4 animate-spin self-center text-muted-foreground" />}
      {loadError && <span className="self-center text-destructive">{loadError}</span>}
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">{vi ? 'Trạng thái' : 'Status'}</span>
        <select className={cn(selectCls, 'min-w-[150px]')} disabled={disabled} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{vi ? '— Giữ nguyên —' : '— No change —'}</option>
          {data?.statuses.map((st) => <option key={st.name} value={st.name}>{st.name}{st.available < keys.length ? ` (${st.available}/${keys.length})` : ''}</option>)}
        </select>
      </label>
      <div className="flex w-[160px] flex-col gap-1">
        <span className="text-muted-foreground">{vi ? 'Người làm' : 'Assignee'}</span>
        <AssigneeSelect
          currentName={bulkAssigneeName}
          selectedAccountId={assignee}
          users={data?.users ?? null}
          loading={!data && !loadError}
          disabled={disabled}
          vi={vi}
          allowNoChange
          onSelect={(choice) => {
            if (choice.kind === 'nochange') setAssignee('')
            else if (choice.kind === 'unassigned') setAssignee('__none')
            else setAssignee(choice.user.accountId)
          }}
        />
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">{vi ? 'Ưu tiên' : 'Priority'}</span>
        <select className={cn(selectCls, 'min-w-[110px]')} disabled={disabled} value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">{vi ? '— Giữ nguyên —' : '— No change —'}</option>
          {data?.priorities.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </label>
      <div className="flex w-[210px] flex-col gap-1">
        <span className="text-muted-foreground">{vi ? 'Mục cha' : 'Parent'}</span>
        <ParentSelect
          value={parentChoice !== 'nochange' && parentChoice !== 'clear' ? parentChoice : null}
          options={data?.parents ?? null}
          loading={!data && !loadError}
          disabled={disabled}
          vi={vi}
          project={defaultProject}
          allowNoChange
          isCleared={parentChoice === 'clear'}
          onSelect={(next) => setParentChoice(next ?? 'clear')}
          onNoChange={() => setParentChoice('nochange')}
        />
      </div>
      <label className="flex min-w-[180px] flex-1 flex-col gap-1">
        <span className="text-muted-foreground">{vi ? 'Bình luận' : 'Comment'}</span>
        <MentionCommentInput
          className={selectCls}
          disabled={disabled}
          value={comment}
          onChange={setComment}
          onMentionAdded={(u) => setMentions((prev) => (prev.some((x) => x.accountId === u.accountId) ? prev : [...prev, u]))}
          project={defaultProject}
          vi={vi}
          placeholder={vi ? 'Bình luận cho tất cả issue đã chọn (gõ @ để nhắc tên)…' : 'Comment on all selected issues (type @ to mention)…'}
        />
      </label>
      <button type="button" onClick={apply} disabled={disabled || !hasChange}
        className="inline-flex h-[30px] items-center gap-1.5 rounded-md bg-primary px-3 font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
        {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
        {running ? `${progress.done}/${progress.total}` : (vi ? 'Áp dụng' : 'Apply')}
      </button>
    </div>
  )
}
