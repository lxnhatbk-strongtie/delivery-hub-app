'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, Loader2, Search, Tag, User, UserCheck, X } from 'lucide-react'
import { toast } from 'sonner'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Lang } from '@/components/language-provider'
import { fetchJson } from '@/lib/api-client'
import { statusColor } from '@/lib/stages'
import { cn } from '@/lib/utils'

type TransitionOption = { id: string; name: string; statusCategory: string | null }
type UserOption = { accountId: string; name: string; email?: string }
type VersionOption = { id: string; name: string; released: boolean; releaseDate: string | null }

type IssueEditMeta = {
  transitions: TransitionOption[]
  users: UserOption[]
  versions: VersionOption[]
}

export function useIssueEditMeta(issueKey: string | null) {
  const [meta, setMeta] = useState<IssueEditMeta | null>(null)
  const [loading, setLoading] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  const reload = useCallback(() => {
    setReloadTick((t) => t + 1)
  }, [])

  useEffect(() => {
    if (!issueKey) {
      queueMicrotask(() => setMeta(null))
      return
    }
    let alive = true
    queueMicrotask(() => setLoading(true))
    fetchJson<IssueEditMeta>(`/api/jira/issue/${encodeURIComponent(issueKey)}`)
      .then((res) => {
        if (alive) {
          setMeta({
            transitions: res?.transitions ?? [],
            users: res?.users ?? [],
            versions: res?.versions ?? [],
          })
        }
      })
      .catch(() => {
        if (alive) setMeta((cur) => cur ?? { transitions: [], users: [], versions: [] })
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => { alive = false }
  }, [issueKey, reloadTick])

  return { meta, loading, reload }
}

export function StatusQuickSelect({
  issueKey,
  status,
  statusCategory,
  transitions,
  metaLoading,
  lang,
  onUpdated,
}: {
  issueKey: string
  status: string
  statusCategory: string
  transitions: TransitionOption[]
  metaLoading: boolean
  lang: Lang
  onUpdated: () => void | Promise<void>
}) {
  const vi = lang === 'vi'
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const handleTransition = async (t: TransitionOption) => {
    if (saving || t.name.toLowerCase() === status.toLowerCase()) {
      setOpen(false)
      return
    }
    setSaving(true)
    try {
      await fetchJson(`/api/jira/issue/${encodeURIComponent(issueKey)}`, {
        method: 'PATCH',
        body: JSON.stringify({ transitionId: t.id }),
      })
      setOpen(false)
      toast.success(vi ? `${issueKey}: đã chuyển sang "${t.name}"` : `${issueKey}: moved to "${t.name}"`)
      await onUpdated()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={saving}
          title={vi ? 'Đổi trạng thái issue' : 'Change issue status'}
          className={cn(
            'inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
            statusColor(status, statusCategory),
          )}
        >
          {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
          <span>{status}</span>
          <ChevronDown className="h-3 w-3 opacity-75" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-1.5 text-xs">
        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          {vi ? 'Chuyển trạng thái' : 'Change status'}
        </div>
        {metaLoading && transitions.length === 0 ? (
          <div className="flex items-center gap-1.5 px-2 py-3 text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {vi ? 'Đang tải...' : 'Loading...'}
          </div>
        ) : transitions.length === 0 ? (
          <div className="px-2 py-2 text-muted-foreground">
            {vi ? 'Không có trạng thái khả dụng.' : 'No transitions available.'}
          </div>
        ) : (
          <div className="max-h-60 space-y-0.5 overflow-y-auto">
            {transitions.map((t) => {
              const current = t.name.toLowerCase() === status.toLowerCase()
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={saving}
                  onClick={() => void handleTransition(t)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent',
                    current && 'bg-accent/60 font-medium',
                  )}
                >
                  <span className={cn('rounded border px-1.5 py-0.5 text-[11px] font-medium', statusColor(t.name, t.statusCategory ?? ''))}>
                    {t.name}
                  </span>
                  {current && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </button>
              )
            })}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

export function AssigneeQuickSelect({
  issueKey,
  assignee,
  assigneeAccountId,
  currentUserAccountId,
  users,
  metaLoading,
  lang,
  onUpdated,
}: {
  issueKey: string
  assignee: string
  assigneeAccountId?: string | null
  currentUserAccountId?: string | null
  users: UserOption[]
  metaLoading: boolean
  lang: Lang
  onUpdated: () => void | Promise<void>
}) {
  const vi = lang === 'vi'
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [saving, setSaving] = useState(false)

  const unassignedLabel = vi ? 'Chưa giao' : 'Unassigned'
  const displayName = !assignee || assignee === 'Chưa giao' || assignee === 'Unassigned' ? unassignedLabel : assignee

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return users
    return users.filter(
      (u) => u.name.toLowerCase().includes(needle) || (u.email ?? '').toLowerCase().includes(needle),
    )
  }, [users, q])

  const updateAssignee = async (accountId: string | null, label: string) => {
    if (saving) return
    setSaving(true)
    try {
      await fetchJson(`/api/jira/issue/${encodeURIComponent(issueKey)}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignee: accountId }),
      })
      setOpen(false)
      setQ('')
      toast.success(
        accountId
          ? (vi ? `${issueKey}: đã giao cho ${label}` : `${issueKey}: assigned to ${label}`)
          : (vi ? `${issueKey}: đã bỏ gán người làm` : `${issueKey}: unassigned`),
      )
      await onUpdated()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQ('') }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={saving}
          title={vi ? 'Đổi người làm (Assignee)' : 'Change assignee'}
          className="inline-flex min-w-0 max-w-full items-center gap-1 rounded px-1 py-0.5 text-left font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> : null}
          <span className="truncate">{displayName}</span>
          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2 text-xs">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            {vi ? 'Chọn người làm' : 'Assign to'}
          </span>
          {currentUserAccountId && assigneeAccountId !== currentUserAccountId && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void updateAssignee(currentUserAccountId, vi ? 'bạn' : 'you')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
            >
              <UserCheck className="h-3 w-3" />
              {vi ? 'Giao cho tôi' : 'Assign to me'}
            </button>
          )}
        </div>
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={vi ? 'Tìm tên hoặc email...' : 'Search name or email...'}
            className="h-7 pl-7 text-xs"
          />
        </div>
        <div className="max-h-56 space-y-0.5 overflow-y-auto">
          <button
            type="button"
            disabled={saving}
            onClick={() => void updateAssignee(null, unassignedLabel)}
            className={cn(
              'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
              !assigneeAccountId && 'bg-accent/60 font-medium text-foreground',
            )}
          >
            <span className="inline-flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 opacity-60" />
              {unassignedLabel}
            </span>
            {!assigneeAccountId && <Check className="h-3.5 w-3.5 text-primary" />}
          </button>
          {metaLoading && users.length === 0 ? (
            <div className="flex items-center gap-1.5 px-2 py-3 text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {vi ? 'Đang tải...' : 'Loading...'}
            </div>
          ) : (
            filtered.map((u) => {
              const selected = assigneeAccountId === u.accountId
              return (
                <button
                  key={u.accountId}
                  type="button"
                  disabled={saving}
                  onClick={() => void updateAssignee(u.accountId, u.name)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent',
                    selected && 'bg-accent/60 font-medium',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-foreground">{u.name}</div>
                    {u.email && <div className="truncate text-[10px] text-muted-foreground">{u.email}</div>}
                  </div>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </button>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function FixVersionQuickSelect({
  issueKey,
  fixVersions,
  versions,
  metaLoading,
  lang,
  onUpdated,
}: {
  issueKey: string
  fixVersions: string[]
  versions: VersionOption[]
  metaLoading: boolean
  lang: Lang
  onUpdated: () => void | Promise<void>
}) {
  const vi = lang === 'vi'
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [draft, setDraft] = useState<string[]>(fixVersions)
  const [saving, setSaving] = useState(false)

  const handleOpen = (next: boolean) => {
    if (next) setDraft(fixVersions)
    else setQ('')
    setOpen(next)
  }

  const toggleVersion = (name: string) => {
    setDraft((prev) => (prev.includes(name) ? prev.filter((v) => v !== name) : [...prev, name]))
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return versions
    return versions.filter((v) => v.name.toLowerCase().includes(needle))
  }, [versions, q])

  const saveVersions = async () => {
    if (saving) return
    setSaving(true)
    try {
      await fetchJson(`/api/jira/issue/${encodeURIComponent(issueKey)}`, {
        method: 'PATCH',
        body: JSON.stringify({ fixVersions: draft }),
      })
      setOpen(false)
      toast.success(
        draft.length > 0
          ? (vi ? `${issueKey}: đã cập nhật Fix Version (${draft.join(', ')})` : `${issueKey}: Fix Version set to ${draft.join(', ')}`)
          : (vi ? `${issueKey}: đã xóa Fix Version` : `${issueKey}: Fix Version cleared`),
      )
      await onUpdated()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={saving}
          title={vi ? 'Chỉnh Fix Version' : 'Edit Fix Version'}
          className={cn(
            'inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
            fixVersions.length > 0
              ? 'bg-primary/10 text-primary hover:bg-primary/20'
              : 'border border-dashed border-border text-muted-foreground hover:border-primary/50 hover:text-foreground',
          )}
        >
          {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Tag className="h-3 w-3" />}
          <span>{fixVersions.length > 0 ? fixVersions.join(', ') : (vi ? '+ Fix Version' : '+ Fix Version')}</span>
          <ChevronDown className="h-3 w-3 opacity-70" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2.5 text-xs">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Fix Version
          </span>
          {draft.length > 0 && (
            <button
              type="button"
              onClick={() => setDraft([])}
              className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <X className="h-3 w-3" />
              {vi ? 'Xóa chọn' : 'Clear'}
            </button>
          )}
        </div>
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={vi ? 'Tìm version...' : 'Search version...'}
            className="h-7 pl-7 text-xs"
          />
        </div>
        {metaLoading && versions.length === 0 ? (
          <div className="flex items-center gap-1.5 px-2 py-3 text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {vi ? 'Đang tải...' : 'Loading...'}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-2 py-2 text-muted-foreground">
            {vi ? 'Không tìm thấy version phù hợp.' : 'No matching versions.'}
          </div>
        ) : (
          <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
            {filtered.map((v) => {
              const checked = draft.includes(v.name)
              return (
                <label
                  key={v.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent"
                >
                  <Checkbox checked={checked} onCheckedChange={() => toggleVersion(v.name)} />
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">{v.name}</span>
                  <span
                    className={cn(
                      'shrink-0 rounded px-1.5 py-0.5 text-[10px]',
                      v.released ? 'bg-muted text-muted-foreground' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
                    )}
                  >
                    {v.released ? (vi ? 'Đã phát hành' : 'Released') : (vi ? 'Đang mở' : 'Unreleased')}
                  </span>
                </label>
              )
            })}
          </div>
        )}
        <div className="mt-2.5 flex justify-end gap-1.5 border-t pt-2">
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setOpen(false)}>
            {vi ? 'Hủy' : 'Cancel'}
          </Button>
          <Button type="button" size="sm" className="h-7 px-2.5 text-xs" disabled={saving} onClick={() => void saveVersions()}>
            {saving && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
            {vi ? 'Lưu' : 'Save'}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
