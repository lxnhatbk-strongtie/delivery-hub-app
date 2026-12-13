'use client'

import { useMemo } from 'react'
import { AlertTriangle, CheckCircle2, ClipboardCopy, Clock, Download, FileText, Printer, ShieldAlert, ShieldCheck, Sparkles, UserX } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Lang } from '@/components/language-provider'
import { STAGES, Stage, issueUrl, pctOf, totalOf } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN, todayVN } from '@/lib/week'
import type { Report, ReportIssue } from './report-view'
import { buildReportText, periodLabel } from './report-view'

const ACTIVE_WIP_STAGES: Stage[] = ['in_dev', 'ready_qa', 'in_qa', 'ready_uat', 'in_uat']
export const STALE_DAYS_THRESHOLD = 5

export function agingDays(iso?: string | null): number | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return null
  return Math.max(0, Math.floor((Date.now() - t) / 86400000))
}

export function isStaleWip(issue: { stage: Stage; statusChanged?: string | null; updated?: string | null }): number | null {
  if (!ACTIVE_WIP_STAGES.includes(issue.stage)) return null
  const d = agingDays(issue.statusChanged ?? issue.updated)
  return d !== null && d >= STALE_DAYS_THRESHOLD ? d : null
}

function csvCell(v: unknown): string {
  const s = String(v ?? '')
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function ReportActionsBar({
  report,
  names,
  lang,
  onOpenCreate,
  onOpenNotes,
}: {
  report: Report
  names: Map<string, string>
  lang: Lang
  onOpenCreate?: () => void
  onOpenNotes?: () => void
}) {
  const vi = lang === 'vi'

  const copyHtml = async () => {
    const html = buildReportText(report, names, lang, 'html')
    const text = buildReportText(report, names, lang, 'text')
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([text], { type: 'text/plain' }),
          }),
        ])
      } else {
        await navigator.clipboard.writeText(text)
      }
      toast.success(vi ? 'Đã copy báo cáo (giữ định dạng cho Teams / Email).' : 'Report copied (rich text for Teams / Email).')
    } catch {
      toast.error(vi ? 'Không thể copy vào clipboard.' : 'Failed to copy to clipboard.')
    }
  }

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(buildReportText(report, names, lang, 'text'))
      toast.success(vi ? 'Đã copy báo cáo dạng text.' : 'Plain text report copied.')
    } catch {
      toast.error(vi ? 'Không thể copy vào clipboard.' : 'Failed to copy to clipboard.')
    }
  }

  const exportCsv = () => {
    const headers = ['Key', 'Project', 'Type', 'Summary', 'Stage', 'Status', 'Assignee', 'Priority', 'Parent', 'Due / Done', 'Aging (days)', 'URL']
    const rows: string[][] = []
    for (const s of STAGES) {
      for (const i of report.lists[s.id] ?? []) {
        const aged = isStaleWip(i)
        rows.push([
          i.key,
          i.project,
          i.issueType,
          i.summary,
          s.label[lang],
          i.status,
          i.assignee,
          i.priority,
          i.parent ? `[${i.parent.key}] ${i.parent.summary}` : '',
          s.id === 'done' ? (i.doneAt ?? '') : (i.dueDate ?? ''),
          aged !== null ? String(aged) : '',
          issueUrl(report.baseUrl, i.key),
        ])
      }
    }
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    const slug = periodLabel(report, 'en').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48)
    a.download = `delivery-hub-${slug}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
    toast.success(vi ? `Đã xuất ${rows.length} issue ra CSV.` : `Exported ${rows.length} issues to CSV.`)
  }

  return (
    <div className="no-print flex flex-wrap items-center gap-1.5">
      <Button type="button" variant="outline" size="sm" onClick={copyHtml} title={vi ? 'Copy dạng Rich Text (dán thẳng vào Teams/Outlook)' : 'Copy Rich Text for Teams/Email'}>
        <ClipboardCopy className="mr-1.5 h-3.5 w-3.5" />
        {vi ? 'Copy Teams/Email' : 'Copy Rich'}
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={copyText}>
        <FileText className="mr-1.5 h-3.5 w-3.5" />
        {vi ? 'Copy Text' : 'Copy Text'}
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
        <Download className="mr-1.5 h-3.5 w-3.5" />
        CSV
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
        <Printer className="mr-1.5 h-3.5 w-3.5" />
        {vi ? 'In / PDF' : 'Print / PDF'}
      </Button>
      {onOpenNotes && (report.lists.done?.length ?? 0) > 0 && (
        <Button type="button" variant="outline" size="sm" onClick={onOpenNotes}>
          <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" />
          Release Notes ({report.lists.done.length})
        </Button>
      )}
      {onOpenCreate && (
        <Button type="button" size="sm" onClick={onOpenCreate}>
          + {vi ? 'Tạo JIRA' : 'New JIRA'}
        </Button>
      )}
    </div>
  )
}

export function ReleaseReadinessCard({ report, lang }: { report: Report; lang: Lang }) {
  const vi = lang === 'vi'
  const metrics = useMemo(() => {
    const allOpen: ReportIssue[] = STAGES.filter((s) => s.id !== 'done').flatMap((s) => report.lists[s.id] ?? [])
    const unassigned = allOpen.filter((i) => !i.assignee || i.assignee === 'Chưa giao' || i.assignee === 'Unassigned').length
    const staleList = allOpen.filter((i) => isStaleWip(i) !== null)
    const uatTotal = totalOf(report.uat.stages)
    const uatDone = report.uat.stages.done
    const uatPct = uatTotal > 0 ? pctOf(uatDone, uatTotal) : null
    const total = totalOf(report.stages)
    const remaining = Math.max(0, total - report.stages.done)

    // Forecast using cumulative velocity over recent points
    let forecastText: string | null = null
    let forecastRisk = false
    const pts = report.cumulative ?? []
    const nearestRel = report.upcoming.find((v) => v.releaseDate && !v.released)
    if (pts.length >= 2 && remaining > 0) {
      const last = pts[pts.length - 1]
      const prev = pts[Math.max(0, pts.length - 4)]
      const spanDays = Math.max(1, Math.round((Date.parse(last.date) - Date.parse(prev.date)) / 86400000))
      const doneDelta = last.completed - prev.completed
      const velocity = doneDelta / spanDays
      if (velocity > 0.05) {
        const daysNeeded = Math.ceil(remaining / velocity)
        if (nearestRel?.releaseDate) {
          const daysLeft = Math.round((Date.parse(nearestRel.releaseDate) - Date.parse(todayVN())) / 86400000)
          forecastRisk = daysNeeded > daysLeft
          forecastText = vi
            ? `Ước tính cần ~${daysNeeded} ngày (${velocity.toFixed(1)}/ngày) · còn ${daysLeft} ngày tới ${fmtVN(nearestRel.releaseDate)}`
            : `Est. ~${daysNeeded}d needed (${velocity.toFixed(1)}/day) · ${daysLeft}d left to ${fmtVN(nearestRel.releaseDate)}`
        } else {
          forecastText = vi
            ? `Tốc độ gần đây: ${velocity.toFixed(1)} issue/ngày (~${daysNeeded} ngày nữa xong ${remaining} issue)`
            : `Recent velocity: ${velocity.toFixed(1)}/day (~${daysNeeded}d for ${remaining} remaining)`
        }
      }
    }

    const blockers = report.blockers.length
    const health: 'ready' | 'watch' | 'risk' =
      blockers > 0 || forecastRisk || (nearestRel?.overdue && remaining > 0)
        ? 'risk'
        : staleList.length > 0 || unassigned > 0 || (uatPct !== null && uatPct < 100 && remaining > 0)
          ? 'watch'
          : 'ready'

    return { unassigned, staleCount: staleList.length, blockers, uatTotal, uatDone, uatPct, forecastText, forecastRisk, health, remaining }
  }, [report, vi])

  const healthMeta = {
    ready: {
      icon: ShieldCheck,
      cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      label: vi ? 'Sẵn sàng / Ổn định' : 'Healthy / Ready',
    },
    watch: {
      icon: AlertTriangle,
      cls: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
      label: vi ? 'Cần chú ý' : 'Needs Attention',
    },
    risk: {
      icon: ShieldAlert,
      cls: 'border-destructive/40 bg-destructive/10 text-destructive',
      label: vi ? 'Rủi ro cao' : 'At Risk',
    },
  }[metrics.health]
  const HealthIcon = healthMeta.icon

  return (
    <div className="print-card rounded-lg border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold', healthMeta.cls)}>
            <HealthIcon className="h-3.5 w-3.5" />
            {vi ? 'Đánh giá rủi ro:' : 'Release Readiness:'} {healthMeta.label}
          </span>
          {metrics.forecastText && (
            <span className={cn('text-xs', metrics.forecastRisk ? 'font-medium text-destructive' : 'text-muted-foreground')}>
              {metrics.forecastText}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-1', metrics.blockers > 0 ? 'border-destructive/40 bg-destructive/10 font-medium text-destructive' : 'bg-muted/50 text-muted-foreground')}>
            <ShieldAlert className="h-3.5 w-3.5" />
            Blockers: <span className="font-mono font-semibold">{metrics.blockers}</span>
          </span>
          <span className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-1', metrics.staleCount > 0 ? 'border-amber-500/40 bg-amber-500/10 font-medium text-amber-700 dark:text-amber-300' : 'bg-muted/50 text-muted-foreground')}>
            <Clock className="h-3.5 w-3.5" />
            {vi ? `Ngâm ≥${STALE_DAYS_THRESHOLD}d:` : `Stale ≥${STALE_DAYS_THRESHOLD}d:`} <span className="font-mono font-semibold">{metrics.staleCount}</span>
          </span>
          <span className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-1', metrics.unassigned > 0 ? 'border-amber-500/40 bg-amber-500/10 font-medium text-amber-700 dark:text-amber-300' : 'bg-muted/50 text-muted-foreground')}>
            <UserX className="h-3.5 w-3.5" />
            {vi ? 'Chưa giao:' : 'Unassigned:'} <span className="font-mono font-semibold">{metrics.unassigned}</span>
          </span>
          {metrics.uatTotal > 0 && (
            <span className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-1', metrics.uatPct === 100 ? 'border-emerald-500/40 bg-emerald-500/10 font-medium text-emerald-700 dark:text-emerald-300' : 'bg-muted/50 text-muted-foreground')}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              UAT: <span className="font-mono font-semibold">{metrics.uatDone}/{metrics.uatTotal}</span> ({metrics.uatPct}%)
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export function ReleaseNotesModal({
  open,
  onClose,
  report,
  names,
  lang,
}: {
  open: boolean
  onClose: () => void
  report: Report
  names: Map<string, string>
  lang: Lang
}) {
  const vi = lang === 'vi'
  const grouped = useMemo(() => {
    const map = new Map<string, ReportIssue[]>()
    for (const i of report.lists.done ?? []) {
      const k = i.issueType || 'Other'
      const arr = map.get(k) ?? []
      arr.push(i)
      map.set(k, arr)
    }
    return Array.from(map.entries()).sort((a, b) => b[1].length - a[1].length)
  }, [report.lists.done])

  const markdown = useMemo(() => {
    const header = `# Release Notes — ${periodLabel(report, lang)}\n`
    const projLine = `${vi ? 'Dự án' : 'Projects'}: ${report.projects.map((k) => names.get(k) ? `${names.get(k)} (${k})` : k).join(', ')}\n`
    const body = grouped
      .map(([type, list]) => {
        const lines = list.map((i) => `- [${i.key}](${issueUrl(report.baseUrl, i.key)}) ${i.summary}`)
        return `## ${type} (${list.length})\n${lines.join('\n')}`
      })
      .join('\n\n')
    return `${header}${projLine}\n${body}`
  }, [grouped, report, names, lang, vi])

  if (!open) return null

  const copyMd = async () => {
    try {
      await navigator.clipboard.writeText(markdown)
      toast.success(vi ? 'Đã copy Release Notes (Markdown).' : 'Release Notes copied (Markdown).')
    } catch {
      toast.error(vi ? 'Không thể copy.' : 'Failed to copy.')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs" onClick={onClose}>
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold">
            Release Notes · {periodLabel(report, lang)} ({report.lists.done.length} Done)
          </h3>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={copyMd}>
              <ClipboardCopy className="mr-1.5 h-3.5 w-3.5" />
              {vi ? 'Copy Markdown' : 'Copy Markdown'}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              {vi ? 'Đóng' : 'Close'}
            </Button>
          </div>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto rounded-md border bg-muted/30 p-4 text-sm">
          {grouped.map(([type, list]) => (
            <div key={type}>
              <h4 className="mb-1.5 font-semibold text-foreground">{type} ({list.length})</h4>
              <ul className="space-y-1">
                {list.map((i) => (
                  <li key={i.key} className="flex items-baseline gap-2 text-xs">
                    <a href={issueUrl(report.baseUrl, i.key)} target="_blank" rel="noopener noreferrer" className="shrink-0 font-mono font-semibold text-primary hover:underline">
                      {i.key}
                    </a>
                    <span>{i.summary}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
