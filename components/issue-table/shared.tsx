'use client'

import { ChevronDown, ChevronsDown, ChevronsUp, ChevronUp, Clock, Equal, UserCheck } from 'lucide-react'
import { Lang } from '@/components/language-provider'
import { Stage, issueUrl } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { todayVN } from '@/lib/week'

export type ParentOption = { key: string; summary: string }
export type UserOption = { accountId: string; name: string; email?: string }
export type Transition = { id: string; name: string; statusCategory?: string | null }
export type Options = {
  transitions: Transition[]
  users: UserOption[]
  priorities: string[]
  parents: ParentOption[]
  isSubtask?: boolean
}
export type BulkOptions = {
  transitionsByKey: Record<string, Transition[]>
  statuses: { name: string; available: number }[]
  users: UserOption[]
  priorities: string[]
  parents: ParentOption[]
}

export type IssueRowData = {
  key: string
  summary: string
  assignee: string
  priority: string
  status: string
  stage: Stage
  due: string | null
  updated?: string | null
  statusChanged?: string | null
  days_late?: number
  project?: string
  type?: string
  parent?: ParentOption | null
}

export type SortKey = 'type' | 'key' | 'summary' | 'status' | 'assignee' | 'priority' | 'parent' | 'due' | 'days_late' | 'project'
export type Dir = 'asc' | 'desc'

export const selectCls = 'w-full min-w-[110px] rounded-md border border-border/80 bg-background px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-60'
export const ghostInputCls = 'w-full min-w-[110px] rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs transition-colors hover:border-border/80 hover:bg-background/90 focus:border-ring focus:bg-background focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:opacity-60'

export const assigneeLabel = (a: string, lang: Lang) => {
  if (!a || a === 'Chưa giao' || a === 'Unassigned') return lang === 'en' ? 'Unassigned' : 'Chưa giao'
  return a
}

export function formatParentLabel(parent: ParentOption): string {
  return parent.summary ? `[${parent.key}] ${parent.summary}` : `[${parent.key}]`
}

export function MeBadge({ lang }: { lang: Lang }) {
  return (
    <span title={lang === 'vi' ? 'Giao cho tôi' : 'Assigned to me'} className="inline-flex shrink-0 items-center text-primary">
      <UserCheck className="h-4 w-4" aria-label={lang === 'vi' ? 'Giao cho tôi' : 'Assigned to me'} />
    </span>
  )
}

const ACTIVE_WIP_STAGES: Stage[] = ['in_dev', 'ready_qa', 'in_qa', 'ready_uat', 'in_uat']

export function AgingBadge({ stage, statusChanged, updated, lang }: { stage: Stage; statusChanged?: string | null; updated?: string | null; lang: Lang }) {
  if (!ACTIVE_WIP_STAGES.includes(stage)) return null
  const iso = statusChanged ?? updated
  if (!iso) return null
  const t = Date.parse(iso.slice(0, 10))
  const todayMs = Date.parse(todayVN())
  if (!Number.isFinite(t) || !Number.isFinite(todayMs)) return null
  const days = Math.floor((todayMs - t) / 86400000)
  if (days < 5) return null
  const severe = days >= 10
  return (
    <span
      title={lang === 'vi' ? `Ở trạng thái này ${days} ngày chưa đổi` : `In this status for ${days} days`}
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold',
        severe ? 'bg-destructive/15 text-destructive' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
      )}
    >
      <Clock className="h-2.5 w-2.5" />
      {days}d
    </span>
  )
}

export function priorityStyle(p?: string): { Icon: typeof ChevronUp; color: string } {
  const t = (p ?? '').toLowerCase()
  if (/highest|blocker|critical/.test(t)) return { Icon: ChevronsUp, color: 'text-red-700 dark:text-red-500' }
  if (/high|major/.test(t)) return { Icon: ChevronUp, color: 'text-red-500' }
  if (/lowest|trivial/.test(t)) return { Icon: ChevronsDown, color: 'text-blue-400' }
  if (/low|minor/.test(t)) return { Icon: ChevronDown, color: 'text-blue-500' }
  return { Icon: Equal, color: 'text-yellow-500' }
}

export function PriorityBadge({ priority }: { priority: string }) {
  const { Icon, color } = priorityStyle(priority)
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium', color)} title={priority}>
      <Icon className="h-4 w-4 shrink-0" strokeWidth={3} />{priority}
    </span>
  )
}

export function ParentCell({ parent, baseUrl }: { parent?: ParentOption | null; baseUrl: string }) {
  if (!parent?.key) return <span className="text-xs text-muted-foreground">—</span>
  const label = formatParentLabel(parent)
  return (
    <a
      href={issueUrl(baseUrl, parent.key)}
      target="_blank"
      rel="noopener noreferrer"
      title={label}
      className="block max-w-[220px] truncate text-xs text-muted-foreground hover:text-primary hover:underline"
    >
      <span className="font-mono font-medium text-primary">[{parent.key}]</span>
      {parent.summary ? ` ${parent.summary}` : ''}
    </a>
  )
}

const PRIORITY_RANK: Record<string, number> = {
  blocker: 0, highest: 0, critical: 0,
  high: 1, major: 1,
  medium: 2, normal: 2,
  low: 3, minor: 3,
  lowest: 4, trivial: 4,
}

function keyParts(k: string): [string, number] {
  const m = /^(.*?)-(\d+)$/.exec(k)
  return m ? [m[1], Number(m[2])] : [k, 0]
}

export function compareIssues(a: IssueRowData, b: IssueRowData, k: SortKey): number {
  switch (k) {
    case 'key': {
      const [pa, na] = keyParts(a.key), [pb, nb] = keyParts(b.key)
      return pa.localeCompare(pb) || na - nb
    }
    case 'priority':
      return (PRIORITY_RANK[a.priority?.toLowerCase()] ?? 9) - (PRIORITY_RANK[b.priority?.toLowerCase()] ?? 9)
    case 'parent': {
      const ka = a.parent?.key ?? ''
      const kb = b.parent?.key ?? ''
      if (!ka && !kb) return 0
      if (!ka) return 1
      if (!kb) return -1
      const [pa, na] = keyParts(ka), [pb, nb] = keyParts(kb)
      return pa.localeCompare(pb) || na - nb
    }
    case 'due':
      return (a.due ?? '9999').localeCompare(b.due ?? '9999')
    case 'days_late':
      return (a.days_late ?? 0) - (b.days_late ?? 0)
    default:
      return String(a[k] ?? '').localeCompare(String(b[k] ?? ''), undefined, { sensitivity: 'base', numeric: true })
  }
}

export async function callJira(url: string, method: string, body: unknown): Promise<void> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || j?.error) throw new Error(j?.error || `HTTP ${res.status}`)
}

export async function runLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++])
  }))
}
