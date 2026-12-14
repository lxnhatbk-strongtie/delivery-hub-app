'use client'

import { useEffect, useState } from 'react'
import { Loader2, Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Lang } from '@/components/language-provider'
import { fetchJson, Project } from '@/lib/api-client'

type Meta = {
  issueTypes: string[]
  priorities: string[]
  versions: { name: string; released: boolean; releaseDate: string | null }[]
  assignees: { accountId: string; name: string; email?: string }[]
}

export function CreateJiraModal({
  open,
  onClose,
  lang,
  defaultProject = '',
  defaultVersion = '',
  defaultSummary = '',
  defaultDescription = '',
  defaultIssueType = 'Task',
  endpoint = '/api/jira/issue/create',
  extraBody,
  title,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  lang: Lang
  defaultProject?: string
  defaultVersion?: string
  defaultSummary?: string
  defaultDescription?: string
  defaultIssueType?: string
  endpoint?: string
  extraBody?: Record<string, unknown>
  title?: string
  onCreated?: (res: { key: string; smartsheetUpdated?: boolean; smartsheetWarning?: string }) => void
}) {
  const vi = lang === 'vi'
  const [projects, setProjects] = useState<Project[]>([])
  const [projectKey, setProjectKey] = useState(defaultProject)
  const [summary, setSummary] = useState(defaultSummary)
  const [description, setDescription] = useState(defaultDescription)
  const [issueType, setIssueType] = useState(defaultIssueType)
  const [priority, setPriority] = useState('')
  const [fixVersion, setFixVersion] = useState(defaultVersion)
  const [assigneeAccountId, setAssigneeAccountId] = useState('')
  const [meta, setMeta] = useState<Meta | null>(null)
  const [loadingMeta, setLoadingMeta] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    queueMicrotask(() => {
      setProjectKey(defaultProject)
      setSummary(defaultSummary)
      setDescription(defaultDescription)
      setIssueType(defaultIssueType)
      setFixVersion(defaultVersion)
      setPriority('')
      setAssigneeAccountId('')
    })
  }, [open, defaultProject, defaultVersion, defaultSummary, defaultDescription, defaultIssueType])

  useEffect(() => {
    if (!open) return
    let alive = true
    fetchJson<{ projects: Project[] }>('/api/jira/projects?scope=all')
      .then((r) => {
        if (!alive) return
        const list = r?.projects ?? []
        setProjects(list)
        if (!defaultProject && list.length > 0) setProjectKey((cur) => cur || list[0].key)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [open, defaultProject])

  useEffect(() => {
    if (!open || !projectKey) {
      queueMicrotask(() => setMeta(null))
      return
    }
    let alive = true
    queueMicrotask(() => { if (alive) setLoadingMeta(true) })
    fetchJson<Meta>(`/api/jira/issue/create?project=${encodeURIComponent(projectKey)}`)
      .then((m) => {
        if (!alive) return
        setMeta(m)
        if (m.issueTypes.length > 0) {
          setIssueType((cur) => (m.issueTypes.includes(cur) ? cur : m.issueTypes[0]))
        }
      })
      .catch(() => alive && setMeta(null))
      .finally(() => alive && setLoadingMeta(false))
    return () => { alive = false }
  }, [open, projectKey])

  if (!open) return null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!projectKey || !summary.trim()) {
      toast.error(vi ? 'Vui lòng chọn dự án và nhập Summary.' : 'Please select a project and enter a summary.')
      return
    }
    setSubmitting(true)
    try {
      const res = await fetchJson<{ key: string; smartsheetUpdated?: boolean; smartsheetWarning?: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          ...extraBody,
          projectKey,
          summary: summary.trim(),
          description: description.trim(),
          issueType,
          priority: priority || undefined,
          fixVersion: fixVersion || undefined,
          assigneeAccountId: assigneeAccountId || undefined,
        }),
      })
      if (res.smartsheetWarning) {
        toast.warning(`${res.key}: ${res.smartsheetWarning}`)
      } else {
        toast.success(vi ? `Đã tạo JIRA ${res.key}` : `Created JIRA ${res.key}`)
      }
      onCreated?.(res)
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const selectCls = 'h-9 w-full rounded-md border bg-background px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-lg border bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold">{title ?? (vi ? 'Tạo JIRA Issue mới' : 'Create JIRA Issue')}</h3>
          <button type="button" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={vi ? 'Đóng' : 'Close'}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3.5 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{vi ? 'Dự án' : 'Project'} *</Label>
              <select className={selectCls} value={projectKey} onChange={(e) => { setProjectKey(e.target.value); setFixVersion('') }} required>
                <option value="">{vi ? 'Chọn dự án...' : 'Select project...'}</option>
                {projects.map((p) => (
                  <option key={p.key} value={p.key}>{p.key} — {p.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{vi ? 'Loại' : 'Issue Type'}</Label>
              <select className={selectCls} value={issueType} onChange={(e) => setIssueType(e.target.value)} disabled={loadingMeta}>
                {(meta?.issueTypes ?? [defaultIssueType, 'Task', 'Bug', 'Story']).filter((v, idx, a) => a.indexOf(v) === idx).map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <Label>{vi ? 'Tiêu đề' : 'Summary'} *</Label>
            <Input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder={vi ? 'Tiêu đề issue...' : 'Issue summary...'} required />
          </div>

          <div className="space-y-1">
            <Label>{vi ? 'Mô tả' : 'Description'}</Label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder={vi ? 'Chi tiết yêu cầu hoặc lỗi...' : 'Details...'}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>Fix Version</Label>
              <select className={selectCls} value={fixVersion} onChange={(e) => setFixVersion(e.target.value)} disabled={loadingMeta}>
                <option value="">{vi ? 'Không chọn' : 'None'}</option>
                {(meta?.versions ?? []).map((v) => (
                  <option key={v.name} value={v.name}>{v.name}{v.released ? (vi ? ' (đã phát hành)' : ' (released)') : ''}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{vi ? 'Ưu tiên' : 'Priority'}</Label>
              <select className={selectCls} value={priority} onChange={(e) => setPriority(e.target.value)} disabled={loadingMeta}>
                <option value="">{vi ? 'Mặc định' : 'Default'}</option>
                {(meta?.priorities ?? []).map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{vi ? 'Người làm' : 'Assignee'}</Label>
              <select className={selectCls} value={assigneeAccountId} onChange={(e) => setAssigneeAccountId(e.target.value)} disabled={loadingMeta}>
                <option value="">{vi ? 'Chưa giao' : 'Unassigned'}</option>
                {(meta?.assignees ?? []).map((u) => (
                  <option key={u.accountId} value={u.accountId}>{u.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t pt-3">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
              {vi ? 'Hủy' : 'Cancel'}
            </Button>
            <Button type="submit" size="sm" disabled={submitting || !projectKey || !summary.trim()}>
              {submitting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1.5 h-3.5 w-3.5" />}
              {vi ? 'Tạo JIRA' : 'Create JIRA'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
