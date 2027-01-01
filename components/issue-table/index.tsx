'use client'

import { useMemo, useState } from 'react'
import { AlignJustify, ArrowDown, ArrowUp, ArrowUpDown, Check, Copy, ListChecks, PanelRightOpen, Search, X } from 'lucide-react'
import { StageBadge, TypeIcon } from '@/components/issue-badges'
import { IssueKeyLink } from '@/components/issue-key-link'
import { IssueDetailDrawer } from '@/components/issue-detail-drawer'
import { Lang } from '@/components/language-provider'
import { useMe } from '@/components/use-me'
import { useTableDensity } from '@/components/use-table-density'
import { cn } from '@/lib/utils'
import { fmtVN, todayVN } from '@/lib/week'
import { AssignmentNotifications } from './assignment-notifications'
import { BulkBar } from './bulk-bar'
import { EditableRow } from './editable-row'
import {
  AgingBadge,
  assigneeLabel,
  compareIssues,
  formatParentLabel,
  MeBadge,
  ParentCell,
  PriorityBadge,
  selectCls,
  type Dir,
  type IssueRowData,
  type ParentOption,
  type SortKey,
} from './shared'

export { StageBadge } from '@/components/issue-badges'
export { MeBadge, type IssueRowData } from './shared'

export function IssueTable({
  rows,
  baseUrl,
  lang,
  showDaysLate = false,
  editable = false,
  showAssignmentNotifications = false,
  onIssueSaved,
  empty,
}: {
  rows: IssueRowData[]
  baseUrl: string
  lang: Lang
  showDaysLate?: boolean
  editable?: boolean
  showAssignmentNotifications?: boolean
  onIssueSaved?: (key: string, patch: Partial<IssueRowData>) => void
  empty: string
}) {
  const me = useMe()
  const [sort, setSort] = useState<{ key: SortKey; dir: Dir } | null>(null)
  const vi = lang === 'vi'
  const isMe = (a: string) => !!me && a.trim().toLowerCase() === me.trim().toLowerCase()

  const [overrideBucket, setOverrideBucket] = useState<{ src: IssueRowData[]; map: Record<string, Partial<IssueRowData>> }>({ src: rows, map: {} })
  const overrides = useMemo(() => (overrideBucket.src === rows ? overrideBucket.map : {}), [overrideBucket, rows])
  const onSaved = (key: string, patch: Partial<IssueRowData>) => {
    setOverrideBucket((b) => {
      const base = b.src === rows ? b.map : {}
      return { src: rows, map: { ...base, [key]: { ...base[key], ...patch } } }
    })
    onIssueSaved?.(key, patch)
  }
  const merged = useMemo(() => rows.map((r) => (overrides[r.key] ? { ...r, ...overrides[r.key] } : r)), [rows, overrides])
  const [bulk, setBulk] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const { compact, toggleCompact } = useTableDensity()
  const today = todayVN()

  const copyIssueKey = (key: string) => {
    try {
      void navigator.clipboard.writeText(key)
      setCopiedKey(key)
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1200)
    } catch {
      // ignore clipboard errors
    }
  }

  const normAssigneeKey = (a?: string) => {
    const s = (a ?? '').trim()
    if (!s || s === 'Chưa giao' || s === 'Unassigned') return '__unassigned__'
    return s
  }

  const [q, setQ] = useState('')
  const [fAssignee, setFAssignee] = useState('')
  const [fPriority, setFPriority] = useState('')
  const [fParent, setFParent] = useState('')
  const [fType, setFType] = useState('')
  const uniq = (f: (r: IssueRowData) => string | undefined) => Array.from(new Set(merged.map(f).filter((v): v is string => !!v))).sort((a, b) => a.localeCompare(b))
  const assignees = useMemo(() => uniq((r) => normAssigneeKey(r.assignee)), [merged]) // eslint-disable-line react-hooks/exhaustive-deps
  const priorities = useMemo(() => uniq((r) => r.priority), [merged]) // eslint-disable-line react-hooks/exhaustive-deps
  const types = useMemo(() => uniq((r) => r.type), [merged]) // eslint-disable-line react-hooks/exhaustive-deps
  const parentFilterOpts = useMemo(() => {
    const map = new Map<string, ParentOption>()
    for (const r of merged) {
      if (r.parent?.key && !map.has(r.parent.key)) map.set(r.parent.key, r.parent)
    }
    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }))
  }, [merged])
  const hasNoParent = merged.some((r) => !r.parent?.key)
  const filtering = !!(q.trim() || fAssignee || fPriority || fParent || fType)
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return merged.filter((r) =>
      (!needle || r.key.toLowerCase().includes(needle) || r.summary.toLowerCase().includes(needle) || (r.parent?.key.toLowerCase().includes(needle) ?? false) || (r.parent?.summary.toLowerCase().includes(needle) ?? false)) &&
      (!fAssignee || normAssigneeKey(r.assignee) === fAssignee) &&
      (!fPriority || r.priority === fPriority) &&
      (!fParent || (fParent === '__none' ? !r.parent?.key : r.parent?.key === fParent)) &&
      (!fType || r.type === fType))
  }, [merged, q, fAssignee, fPriority, fParent, fType])

  const sorted = useMemo(() => {
    if (!sort) return filtered
    const m = sort.dir === 'asc' ? 1 : -1
    return [...filtered].sort((a, b) => m * compareIssues(a, b, sort.key) || a.key.localeCompare(b.key, undefined, { numeric: true }))
  }, [filtered, sort])

  if (rows.length === 0) return (
    <>
      {showAssignmentNotifications && <div className="no-print mb-2 flex items-center gap-2"><AssignmentNotifications vi={vi} baseUrl={baseUrl} /></div>}
      <p className="py-4 text-sm text-muted-foreground">{empty}</p>
    </>
  )

  const rowKeys = new Set(rows.map((r) => r.key))
  const selectedKeys = bulk ? sorted.map((r) => r.key).filter((k) => picked.has(k) && rowKeys.has(k)) : []
  const allOn = bulk && selectedKeys.length === sorted.length
  const onSelect = (key: string, on: boolean) => setPicked((cur) => { const n = new Set(cur); if (on) n.add(key); else n.delete(key); return n })
  const toggleAll = () => setPicked(allOn ? new Set() : new Set(sorted.map((r) => r.key)))
  const toggleBulk = () => { setBulk((b) => !b); setPicked(new Set()) }

  const toggle = (key: SortKey) => setSort((cur) => (cur?.key !== key ? { key, dir: 'asc' } : cur.dir === 'asc' ? { key, dir: 'desc' } : null))

  const hasDueDates = merged.some((r) => !!r.due)
  const cols: { key: SortKey; label: string; ariaLabel?: string; right?: boolean; show: boolean; cls?: string }[] = [
    { key: 'type', label: '', ariaLabel: vi ? 'Sắp xếp theo loại issue' : 'Sort by issue type', show: true },
    { key: 'key', label: 'Key', show: true, cls: 'w-[92px]' },
    { key: 'summary', label: vi ? 'Tiêu đề' : 'Summary', show: true, cls: 'w-[24%] max-w-[320px]' },
    { key: 'status', label: vi ? 'Trạng thái' : 'Status', show: true, cls: 'w-[196px]' },
    { key: 'assignee', label: vi ? 'Người làm' : 'Assignee', show: true, cls: 'w-[116px]' },
    { key: 'priority', label: vi ? 'Ưu tiên' : 'Priority', show: true, cls: 'w-[104px]' },
    { key: 'due', label: vi ? 'Hạn' : 'Due', show: hasDueDates && !showDaysLate, cls: 'w-[88px]' },
    { key: 'parent', label: vi ? 'Mục cha' : 'Parent', show: true, cls: 'w-[220px]' },
    { key: 'days_late', label: vi ? 'Số ngày trễ' : 'Days late', right: true, show: showDaysLate },
  ]

  const cellPad = compact ? 'py-1' : 'py-2'

  return (
    <div>
      {(editable || showAssignmentNotifications || rows.length > 3) ? (
        <div className="no-print mb-2.5 flex flex-wrap items-center gap-2 text-xs">
          {editable && (
            <button type="button" onClick={toggleBulk}
              className={cn('inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 font-medium transition-colors sm:h-[30px]', bulk ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}>
              {bulk ? <X className="h-3.5 w-3.5" /> : <ListChecks className="h-3.5 w-3.5" />}
              {bulk ? (vi ? 'Tắt sửa hàng loạt' : 'Exit bulk change') : (vi ? 'Sửa hàng loạt' : 'Bulk change')}
            </button>
          )}
          {rows.length > 3 && <>
            <div className="relative min-w-[180px] flex-1 basis-full sm:basis-auto sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input className={cn(selectCls, 'h-9 pl-8 sm:h-auto sm:pl-7')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={vi ? 'Tìm key hoặc tiêu đề' : 'Search key or summary'} placeholder={vi ? 'Tìm key hoặc tiêu đề…' : 'Search key or summary…'} />
            </div>
            <select className={cn(selectCls, 'h-9 flex-1 sm:h-auto sm:w-auto sm:flex-none')} value={fAssignee} onChange={(e) => setFAssignee(e.target.value)} aria-label={vi ? 'Lọc theo người làm' : 'Filter by assignee'}>
              <option value="">{vi ? 'Mọi người làm' : 'All assignees'}</option>
              {assignees.map((v) => <option key={v} value={v}>{v === '__unassigned__' ? (vi ? 'Chưa giao' : 'Unassigned') : assigneeLabel(v, lang)}</option>)}
            </select>
            <select className={cn(selectCls, 'h-9 flex-1 sm:h-auto sm:w-auto sm:flex-none')} value={fPriority} onChange={(e) => setFPriority(e.target.value)} aria-label={vi ? 'Lọc theo độ ưu tiên' : 'Filter by priority'}>
              <option value="">{vi ? 'Mọi ưu tiên' : 'All priorities'}</option>
              {priorities.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
            <select className={cn(selectCls, 'h-9 flex-1 sm:h-auto sm:w-auto sm:max-w-[200px] sm:flex-none')} value={fParent} onChange={(e) => setFParent(e.target.value)} aria-label={vi ? 'Lọc theo mục cha' : 'Filter by parent'}>
              <option value="">{vi ? 'Mọi mục cha' : 'All parents'}</option>
              {hasNoParent && <option value="__none">{vi ? 'Không có mục cha' : 'No parent'}</option>}
              {parentFilterOpts.map((p) => <option key={p.key} value={p.key}>{formatParentLabel(p)}</option>)}
            </select>
            {types.length > 1 && (
              <select className={cn(selectCls, 'h-9 flex-1 sm:h-auto sm:w-auto sm:flex-none')} value={fType} onChange={(e) => setFType(e.target.value)} aria-label={vi ? 'Lọc theo loại issue' : 'Filter by issue type'}>
                <option value="">{vi ? 'Mọi loại' : 'All types'}</option>
                {types.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            )}
            {filtering && (
              <>
                <span className="text-muted-foreground">{sorted.length}/{rows.length}</span>
                <button type="button" className="rounded px-2 py-1 text-primary hover:bg-muted" onClick={() => { setQ(''); setFAssignee(''); setFPriority(''); setFParent(''); setFType('') }}>{vi ? 'Xóa lọc' : 'Clear'}</button>
              </>
            )}
          </>}
          {showAssignmentNotifications && <AssignmentNotifications vi={vi} baseUrl={baseUrl} />}
          <button
            type="button"
            onClick={toggleCompact}
            aria-pressed={compact}
            title={compact ? (vi ? 'Chuyển sang mật độ thoáng' : 'Switch to comfortable density') : (vi ? 'Chuyển sang mật độ gọn' : 'Switch to compact density')}
            className={cn(
              'ml-auto hidden h-[30px] shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors md:inline-flex',
              compact ? 'border-primary/40 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <AlignJustify className="h-3.5 w-3.5" />
            <span>{compact ? (vi ? 'Gọn' : 'Compact') : (vi ? 'Thoáng' : 'Comfort')}</span>
          </button>
        </div>
      ) : null}
      {bulk && selectedKeys.length > 0 && <BulkBar keys={selectedKeys} vi={vi} onSaved={onSaved} onDone={() => setPicked(new Set())} />}
      {bulk && selectedKeys.length === 0 && <p className="no-print mb-2 text-xs text-muted-foreground">{vi ? 'Tick chọn các issue cần thay đổi hàng loạt.' : 'Tick the issues you want to change in bulk.'}</p>}

      {/* Mobile card list (< md): avoids horizontal scrolling while preserving full detail + quick actions via drawer */}
      <div className="space-y-2 md:hidden">
        {bulk && sorted.length > 0 && (
          <label className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs font-medium text-foreground">
            <input type="checkbox" className="h-4 w-4 cursor-pointer accent-primary" checked={allOn} onChange={toggleAll} />
            <span>{allOn ? (vi ? 'Bỏ chọn tất cả' : 'Deselect all') : (vi ? `Chọn tất cả (${sorted.length})` : `Select all (${sorted.length})`)}</span>
          </label>
        )}
        {sorted.map((r) => {
          const mine = isMe(r.assignee)
          const showDue = hasDueDates && !showDaysLate
          const isOverdue = !!r.due && r.stage !== 'done' && r.due < today
          const isPicked = picked.has(r.key)
          return (
            <div
              key={r.key}
              className={cn(
                'flex items-start gap-2.5 rounded-lg border border-border/70 bg-card p-3 text-xs shadow-sm transition-colors',
                mine && 'border-primary/35 bg-primary/[0.04]',
                isPicked && 'border-primary bg-primary/10',
              )}
            >
              {bulk && (
                <input
                  type="checkbox"
                  checked={isPicked}
                  onChange={(e) => onSelect(r.key, e.target.checked)}
                  aria-label={vi ? `Chọn ${r.key}` : `Select ${r.key}`}
                  className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-primary"
                />
              )}
              <button
                type="button"
                onClick={() => setDetailKey(r.key)}
                className="min-w-0 flex-1 text-left focus:outline-none"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0"><TypeIcon type={r.type} /></span>
                    <span className="shrink-0 font-mono font-semibold text-primary">{r.key}</span>
                    {r.parent?.key && (
                      <span className="truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {r.parent.key}
                      </span>
                    )}
                  </div>
                  <div className="shrink-0"><PriorityBadge priority={r.priority} /></div>
                </div>
                <p className="mt-1 line-clamp-2 text-[13px] font-medium leading-snug text-foreground">
                  {r.summary}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <StageBadge stage={r.stage} status={r.status} lang={lang} />
                  <AgingBadge stage={r.stage} statusChanged={r.statusChanged} updated={r.updated} lang={lang} />
                  {showDaysLate && (r.days_late ?? 0) > 0 && (
                    <span className="rounded-full bg-destructive/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-destructive">
                      {vi ? `Trễ ${r.days_late} ngày` : `${r.days_late}d late`}
                    </span>
                  )}
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/50 pt-1.5 text-[11px] text-muted-foreground">
                  <span className={cn('flex min-w-0 items-center gap-1 truncate', mine && 'font-medium text-primary')}>
                    {mine && <MeBadge lang={lang} />}
                    <span className="truncate">{assigneeLabel(r.assignee, lang)}</span>
                  </span>
                  {showDue && r.due && (
                    <span className={cn('shrink-0 font-mono', isOverdue && 'font-semibold text-destructive')}>
                      {fmtVN(r.due)}
                    </span>
                  )}
                </div>
              </button>
            </div>
          )
        })}
      </div>

      {/* Desktop table (md+) */}
      <div className="hidden max-h-[70vh] overflow-auto rounded-md border border-border/60 md:block">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-card/95 shadow-[inset_0_-1px_0_0_hsl(var(--border))] backdrop-blur-sm">
            <tr className="text-left text-xs text-muted-foreground">
              {bulk && (
                <th className="w-8 px-2 py-2">
                  <input type="checkbox" className="h-4 w-4 cursor-pointer accent-primary" checked={allOn} onChange={toggleAll} aria-label={vi ? 'Chọn tất cả' : 'Select all'} />
                </th>
              )}
              {cols.filter((c) => c.show).map((c) => {
                const active = sort?.key === c.key
                const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown
                return (
                  <th key={c.key} className={cn('px-2 py-2 font-medium', c.cls)} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button
                      type="button"
                      onClick={() => toggle(c.key)}
                      aria-label={c.ariaLabel}
                      title={vi ? 'Sắp xếp A→Z / Z→A / bỏ sắp xếp' : 'Sort A→Z / Z→A / clear'}
                      className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded px-1 py-0.5 hover:bg-muted hover:text-foreground', c.right && 'float-right', active && 'text-foreground')}
                    >
                      {c.label}
                      <Icon className={cn('h-3 w-3', !active && 'opacity-40')} />
                    </button>
                  </th>
                )
              })}
              {editable && <th className="w-[160px] px-2 py-2 text-xs font-medium">{vi ? 'Bình luận' : 'Comment'}</th>}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const mine = isMe(r.assignee)
              const showDue = hasDueDates && !showDaysLate
              const isOverdue = !!r.due && r.stage !== 'done' && r.due < today
              const isRowActive = detailKey === r.key
              if (editable) {
                return (
                  <EditableRow
                    key={r.key}
                    r={r}
                    baseUrl={baseUrl}
                    vi={vi}
                    mine={mine}
                    showDue={showDue}
                    isOverdue={isOverdue}
                    showDaysLate={showDaysLate}
                    onSaved={onSaved}
                    selectable={bulk}
                    selected={picked.has(r.key)}
                    onSelect={onSelect}
                    onOpenDetail={setDetailKey}
                    compact={compact}
                    active={isRowActive}
                  />
                )
              }
              return (
                <tr
                  key={r.key}
                  className={cn(
                    'group border-b border-border/60 transition-colors last:border-0 hover:bg-muted/40',
                    mine && 'bg-primary/5',
                    isRowActive && 'bg-primary/10 ring-1 ring-inset ring-primary/35',
                  )}
                >
                  <td className={cn('w-6 px-1.5 align-top', cellPad)}><TypeIcon type={r.type} /></td>
                  <td className={cn('w-[120px] whitespace-nowrap px-2 align-top', cellPad)}>
                    <div className="flex items-center gap-1">
                      <IssueKeyLink baseUrl={baseUrl} issueKey={r.key} />
                      <button
                        type="button"
                        onClick={() => setDetailKey(r.key)}
                        title={vi ? 'Xem chi tiết & comment' : 'View details & comments'}
                        className="rounded p-0.5 text-muted-foreground opacity-60 transition-opacity hover:bg-muted hover:text-primary group-hover:opacity-100 focus-visible:opacity-100"
                        aria-label={vi ? `Xem chi tiết ${r.key}` : `View details ${r.key}`}
                      >
                        <PanelRightOpen className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => copyIssueKey(r.key)}
                        title={vi ? `Sao chép ${r.key}` : `Copy ${r.key}`}
                        aria-label={vi ? `Sao chép ${r.key}` : `Copy ${r.key}`}
                        className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        {copiedKey === r.key ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                      </button>
                    </div>
                  </td>
                  <td className={cn('w-[24%] max-w-[320px] px-2 align-top text-xs', cellPad)}>{r.summary}</td>
                  <td className={cn('w-[196px] whitespace-nowrap px-2 align-top', cellPad)} title={r.status}>
                    <div className="flex items-center gap-1.5">
                      <StageBadge stage={r.stage} status={r.status} lang={lang} />
                      <AgingBadge stage={r.stage} statusChanged={r.statusChanged} updated={r.updated} lang={lang} />
                    </div>
                  </td>
                  <td className={cn('w-[116px] max-w-[116px] px-2 align-top text-xs', cellPad, mine ? 'font-medium text-primary' : 'text-muted-foreground')} title={assigneeLabel(r.assignee, lang)}>
                    <span className="flex min-w-0 items-center gap-1.5">{mine && <MeBadge lang={lang} />}<span className="truncate">{assigneeLabel(r.assignee, lang)}</span></span>
                  </td>
                  <td className={cn('w-[104px] whitespace-nowrap px-2 align-top', cellPad)}><PriorityBadge priority={r.priority} /></td>
                  {showDue && (
                    <td className={cn('w-[88px] whitespace-nowrap px-2 align-top font-mono text-xs', cellPad, isOverdue ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                      {r.due ? fmtVN(r.due) : '—'}
                    </td>
                  )}
                  <td className={cn('px-2 align-top', cellPad)}><ParentCell parent={r.parent} baseUrl={baseUrl} /></td>
                  {showDaysLate && <td className={cn('px-2 text-right align-top font-mono text-destructive', cellPad)}>{r.days_late ?? 0}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <IssueDetailDrawer
        issueKey={detailKey}
        onClose={() => setDetailKey(null)}
        lang={lang}
        siblingKeys={sorted.map((r) => r.key)}
        onSelectIssue={setDetailKey}
      />
    </div>
  )
}
