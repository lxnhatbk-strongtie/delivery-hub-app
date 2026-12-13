'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { AlertOctagon, CalendarClock, CheckCircle2, ChevronDown, ClipboardCheck, ExternalLink, Layers, PackageCheck, PlusCircle } from 'lucide-react'
import { useLanguage, Lang } from '@/components/language-provider'
import { IssueKeyLink } from '@/components/issue-key-link'
import { IssueRowData, IssueTable, MeBadge } from '@/components/issue-table'
import { useMe } from '@/components/use-me'
import { StagePipeline } from '@/components/stage-pipeline'
import { CountFlash } from '@/components/count-flash'
import { STAGES, Stage, StageCounts, issueUrl, pctOf, totalOf } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN, isoWeek } from '@/lib/week'
import { CumulativeChart, CumulativePoint } from './cumulative-chart'
import { StatusPieChart } from './status-pie-chart'
import { ReleaseNotesModal, ReleaseReadinessCard, ReportActionsBar } from './release-readiness'

export type ReportIssue = {
  key: string; summary: string; status: string; stage: Stage; priority: string; assignee: string; dueDate: string | null;
  project: string; issueType: string; doneAt: string | null; statusChanged?: string | null; updated?: string | null; created?: string | null;
  fixVersions: string[]; reasons?: string[];
  parent?: { key: string; summary: string } | null
}
type VersionInfo = { name: string; project: string; releaseDate: string | null; released: boolean; overdue: boolean; done: number; total: number; pct: number }
export type Report = {
  generatedAt: string
  projects: string[]
  period: { mode: 'week' | 'month' | 'release'; start: string; end: string; version: string | null }
  stages: StageCounts
  lists: Record<Stage, ReportIssue[]>
  uat: { stages: StageCounts; lists: Record<Stage, ReportIssue[]> }
  stats: { blockers: number; created: number | null }
  blockers: ReportIssue[]
  upcoming: VersionInfo[]
  released: VersionInfo[]
  cumulative?: CumulativePoint[]
  cumulativeFrom?: string
  releases?: { project: string; version: string }[]
  baseUrl: string
}

const REASON_TR_EN: Record<string, string> = { 'Bị chặn': 'Blocked', 'Ưu tiên Blocker': 'Blocker Priority', 'Quá hạn': 'Overdue' }

function fmtAssignee(a: string, lang: Lang): string {
  return lang === 'en' && a === 'Chưa giao' ? 'Unassigned' : a
}

function projectLabel(keys: string[], names: Map<string, string>): string {
  return keys.map((k) => (names.get(k) ? `${names.get(k)} (${k})` : k)).join(', ')
}

export function periodLabel(r: Pick<Report, 'period'>, lang: Lang): string {
  const p = r.period
  const vi = lang === 'vi'
  if (p.mode === 'release') return `Release ${p.version}`
  if (p.mode === 'month') {
    const [y, m] = p.start.split('-')
    return vi ? `Tháng ${Number(m)}/${y}` : `Month ${m}/${y}`
  }
  return `${vi ? 'Tuần' : 'Week'} ${isoWeek(p.start)} (${fmtVN(p.start)} – ${fmtVN(p.end)})`
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function buildReportText(r: Report, names: Map<string, string>, lang: Lang, format: 'text' | 'html'): string {
  const vi = lang === 'vi'
  const total = totalOf(r.stages)
  const L: string[] = []
  const none = vi ? '(không có)' : '(none)'
  const keyOut = (k: string) => (format === 'html' ? `<a href="${issueUrl(r.baseUrl, k)}">${k}</a>` : `${k} (${issueUrl(r.baseUrl, k)})`)
  const t = (s: string) => (format === 'html' ? esc(s) : s)
  const head = (s: string) => (format === 'html' ? `<h3>${esc(s)}</h3>` : s)
  const items: string[] = []
  const flush = () => {
    if (format === 'html') L.push(items.length ? `<ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>` : `<p>${none}</p>`)
    else L.push(...(items.length ? items.map((x) => `  - ${x}`) : [`  ${none}`]), '')
    items.length = 0
  }
  const issue = (i: ReportIssue, extra = '') => `${keyOut(i.key)} ${t(i.summary)} — ${t(fmtAssignee(i.assignee, lang))} [${t(i.status)}]${t(extra)}`

  L.push(format === 'html' ? `<h2>${esc(`${vi ? 'BÁO CÁO' : 'REPORT'} · ${periodLabel(r, lang)}`)}</h2>` : `${vi ? 'BÁO CÁO' : 'REPORT'} · ${periodLabel(r, lang)}`)
  L.push(format === 'html' ? `<p>${esc(`${vi ? 'Dự án' : 'Projects'}: ${projectLabel(r.projects, names)}`)}</p>` : `${vi ? 'Dự án' : 'Projects'}: ${projectLabel(r.projects, names)}`)
  if (format === 'text') L.push('')
  L.push(head(vi ? 'TÓM TẮT THEO TRẠNG THÁI' : 'STATUS SUMMARY'))
  STAGES.forEach((s) => items.push(t(`${s.label[lang]}: ${r.stages[s.id]} (${pctOf(r.stages[s.id], total)}%)`)))
  flush()
  STAGES.forEach((s) => {
    const list = r.lists[s.id] ?? []
    L.push(head(`${s.label[lang].toUpperCase()} (${list.length})`))
    list.forEach((i) => items.push(issue(i, s.id === 'done' && i.doneAt ? ` (${vi ? 'xong' : 'done'} ${fmtVN(i.doneAt)})` : i.dueDate ? ` · ${vi ? 'hạn' : 'due'} ${fmtVN(i.dueDate)}` : '')))
    flush()
  })
  L.push(head(`${vi ? 'VƯỚNG MẮC / RỦI RO' : 'BLOCKERS / RISKS'} (${r.blockers.length})`))
  r.blockers.forEach((i) => items.push(issue(i, ` — ${(i.reasons ?? []).map((x) => (vi ? x : REASON_TR_EN[x] ?? x)).join(', ')}`)))
  flush()
  L.push(head(`${r.period.mode === 'release' ? 'RELEASE' : vi ? 'RELEASE SẮP TỚI' : 'UPCOMING RELEASES'} (${r.upcoming.length})`))
  r.upcoming.forEach((v) => items.push(t(`${v.project} · ${v.name} — ${fmtVN(v.releaseDate)}${v.overdue ? (vi ? ' (QUÁ HẠN)' : ' (OVERDUE)') : ''} — ${Math.round(v.pct * 100)}% (${v.done}/${v.total})`)))
  flush()
  if (r.released.length > 0) {
    L.push(head(`${vi ? 'ĐÃ PHÁT HÀNH TRONG KỲ' : 'RELEASED IN PERIOD'} (${r.released.length})`))
    r.released.forEach((v) => items.push(t(`${v.project} · ${v.name} — ${fmtVN(v.releaseDate)}`)))
    flush()
  }
  return format === 'html' ? L.join('\n') : L.join('\n').trimEnd()
}

function IssueRow({ i, baseUrl, meta, lang }: { i: ReportIssue; baseUrl: string; meta?: React.ReactNode; lang: Lang }) {
  const me = useMe()
  const mine = !!me && i.assignee.trim().toLowerCase() === me.trim().toLowerCase()
  return (
    <li className={cn('flex flex-col gap-1 rounded-md px-3 py-2 text-sm sm:flex-row sm:items-center sm:gap-3', mine ? 'bg-primary/10' : 'bg-muted/50')}>
      <IssueKeyLink baseUrl={baseUrl} issueKey={i.key} />
      <span className="min-w-0 flex-1">{i.summary}</span>
      <span className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {meta}
        <span className={cn('inline-flex items-center gap-1.5', mine && 'font-medium text-primary')}>{mine && <MeBadge lang={lang} />}{fmtAssignee(i.assignee, lang)}</span>
      </span>
    </li>
  )
}

function CollapsibleCard({ header, children, delay = 0 }: { header: React.ReactNode; children: React.ReactNode; delay?: number }) {
  const { lang } = useLanguage()
  const [open, setOpen] = useState(true)
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay }} className="print-card rounded-lg bg-card p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">{header}</div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          title={open ? (lang === 'vi' ? 'Thu gọn' : 'Collapse') : (lang === 'vi' ? 'Mở rộng' : 'Expand')}
          className="no-print shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown className={cn('h-4 w-4 transition-transform duration-200', !open && '-rotate-90')} />
        </button>
      </div>
      <div className={cn('grid transition-[grid-template-rows,opacity] duration-300 ease-out print:grid-rows-[1fr] print:opacity-100', open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')} inert={!open}>
        <div className="min-h-0 overflow-hidden print:overflow-visible">
          <div className="pt-3">{children}</div>
        </div>
      </div>
    </motion.section>
  )
}

function Section({ icon: Icon, title, count, tone, children, delay }: { icon: typeof CheckCircle2; title: string; count: number; tone: string; children: React.ReactNode; delay: number }) {
  return (
    <CollapsibleCard
      delay={delay}
      header={
        <h2 className="flex items-center gap-2 font-display text-base font-semibold">
          <span className={cn('rounded-md p-1.5', tone)}><Icon className="h-4 w-4" /></span>
          {title}
          <span className="ml-1 rounded-full bg-muted px-2 py-0.5 font-mono text-xs">{count}</span>
        </h2>
      }
    >
      {children}
    </CollapsibleCard>
  )
}

const Empty = ({ text }: { text: string }) => <p className="text-sm text-muted-foreground">{text}</p>

function StageList({ stage, list, r, lang, onIssueSaved }: { stage: Stage; list: ReportIssue[]; r: Report; lang: Lang; onIssueSaved?: (key: string, patch: Partial<IssueRowData>) => void }) {
  const vi = lang === 'vi'
  const rows: IssueRowData[] = list.map((i) => ({
    key: i.key, summary: i.summary, assignee: i.assignee, priority: i.priority, status: i.status, stage,
    due: stage === 'done' ? i.doneAt : i.dueDate, updated: i.updated, statusChanged: i.statusChanged,
    project: i.project, type: i.issueType, parent: i.parent ?? null,
  }))
  return <IssueTable rows={rows} baseUrl={r.baseUrl} lang={lang} showProject={r.projects.length > 1} editable onIssueSaved={onIssueSaved} empty={vi ? 'Không có issue nào ở trạng thái này.' : 'No issues in this status.'} />
}

function StatusTabs({ counts, total, active, onChange, lang, group }: { counts: StageCounts; total: number; active: Stage; onChange: (s: Stage) => void; lang: Lang; group: string }) {
  return (
    <div className="no-print inline-flex flex-wrap gap-1 self-start rounded-lg bg-muted/70 p-1" role="tablist">
      {STAGES.map((s) => {
        const on = active === s.id
        return (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(s.id)}
            className={cn(
              'relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              on ? cn('font-semibold shadow-sm ring-1 ring-current', s.soft) : 'font-medium text-muted-foreground hover:bg-card/70 hover:text-foreground',
            )}
          >
            {on && <motion.span layoutId={`tab-underline-${group}`} className={cn('absolute inset-x-2 -bottom-1 h-0.5 rounded-full', s.bar)} />}
            <span className={cn('h-2 w-2 rounded-full transition-transform', s.bar, on && 'scale-125')} />
            {s.label[lang]}
            <CountFlash value={counts[s.id]} className={cn('flex items-baseline gap-1 rounded-full px-2.5 py-0.5 font-mono', counts[s.id] === 0 ? 'bg-muted text-muted-foreground' : cn(s.bar, 'text-white shadow-sm'))}>
              <span className="text-base font-extrabold leading-none">{counts[s.id]}</span>
              <span className="text-[10px] font-medium opacity-90">{pctOf(counts[s.id], total)}%</span>
            </CountFlash>
          </button>
        )
      })}
    </div>
  )
}

function biggestStage(c: StageCounts): Stage {
  return STAGES.reduce((best, s) => (c[s.id] > c[best] ? s.id : best), STAGES[0].id)
}

function UatTracker({ r, lang, onIssueSaved }: { r: Report; lang: Lang; onIssueSaved?: (key: string, patch: Partial<IssueRowData>) => void }) {
  const vi = lang === 'vi'
  const [picked, setPicked] = useState<{ id: string; stage: Stage } | null>(null)
  const active = picked?.id === r.generatedAt ? picked.stage : biggestStage(r.uat.stages)
  const setActive = (stage: Stage) => setPicked({ id: r.generatedAt, stage })
  const total = totalOf(r.uat.stages)
  const list = r.uat.lists[active] ?? []
  return (
    <CollapsibleCard
      delay={0.08}
      header={
        <h2 className="flex flex-wrap items-center gap-2 font-display text-base font-semibold">
          <span className="rounded-md bg-primary/10 p-1.5 text-primary"><ClipboardCheck className="h-4 w-4" /></span>
          UAT Tracking
          <span className="ml-1 rounded-full bg-muted px-2 py-0.5 font-mono text-xs">{total}</span>
          <span className="text-xs font-normal text-muted-foreground">{vi ? 'Ticket có "UAT" trong summary' : 'Tickets with "UAT" in the summary'}</span>
        </h2>
      }
    >
      <div className="mb-4 flex flex-col gap-3">
        <StatusTabs counts={r.uat.stages} total={total} active={active} onChange={setActive} lang={lang} group="uat" />
      </div>
      <div className="no-print">
        <StageList stage={active} list={list} r={r} lang={lang} onIssueSaved={onIssueSaved} />
      </div>
      <div className="hidden space-y-4 print:block">
        {STAGES.map((s) => (
          <div key={s.id}>
            <h3 className="mb-2 text-sm font-semibold">UAT · {s.label[lang]} ({r.uat.stages[s.id]})</h3>
            <StageList stage={s.id} list={r.uat.lists[s.id] ?? []} r={r} lang={lang} onIssueSaved={onIssueSaved} />
          </div>
        ))}
      </div>
    </CollapsibleCard>
  )
}

export function ReportView({ report: r, names, onIssueSaved, onOpenCreate }: { report: Report; names: Map<string, string>; onIssueSaved?: (key: string, patch: Partial<IssueRowData>) => void; onOpenCreate?: () => void }) {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [picked, setPicked] = useState<{ id: string; stage: Stage } | null>(null)
  const [notesOpen, setNotesOpen] = useState(false)
  const active = picked?.id === r.generatedAt ? picked.stage : biggestStage(r.stages)
  const setActive = (stage: Stage) => setPicked({ id: r.generatedAt, stage })
  const total = totalOf(r.stages)
  const isRelease = r.period.mode === 'release'
  const scopeQuery = (() => {
    const q = new URLSearchParams({ mode: r.period.mode })
    if (isRelease) (r.releases ?? []).forEach((x) => q.append('rel', `${x.project}::${x.version}`))
    else q.set('projects', r.projects.join(','))
    return q.toString()
  })()

  return (
    <div className="space-y-4">
      <div className="print-card rounded-lg bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {vi ? 'Báo cáo' : 'Report'} · {periodLabel(r, lang)}
            </p>
            <h2 className="mt-1 font-display text-xl font-bold tracking-tight">{projectLabel(r.projects, names)}</h2>
          </div>
          <ReportActionsBar report={r} names={names} lang={lang} onOpenCreate={onOpenCreate} onOpenNotes={() => setNotesOpen(true)} />
        </div>
        <div className="no-print mt-2 flex flex-wrap gap-2">
          {r.projects.map((k) => (
            <a
              key={k}
              href={`${r.baseUrl.replace(/\/+$/, '')}/browse/${encodeURIComponent(k)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-xs font-medium transition-colors hover:border-primary hover:bg-primary/10 hover:text-primary"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {vi ? 'Mở' : 'Open'} {k} {vi ? 'trên JIRA' : 'in JIRA'}
            </a>
          ))}
        </div>
        {isRelease && r.upcoming.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {r.upcoming.map((v) => (
              <span key={`${v.project}-${v.name}`} className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2.5 py-1 text-xs">
                <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="font-mono text-muted-foreground">{v.project}</span>
                <span className="font-medium">{v.name}</span>
                <span className="text-muted-foreground">· {vi ? 'Release' : 'Release'}:</span>
                <span className={cn('font-medium', v.overdue ? 'text-destructive' : 'text-foreground')}>
                  {v.releaseDate ? fmtVN(v.releaseDate) : (vi ? 'Chưa có ngày' : 'No date')}
                  {v.released ? (vi ? ' · đã phát hành' : ' · released') : v.overdue ? (vi ? ' · quá hạn' : ' · overdue') : ''}
                </span>
              </span>
            ))}
          </div>
        )}
        <p className="mt-1 text-xs text-muted-foreground">
          {isRelease
            ? (vi ? `${total} issue trong Fix Version này.` : `${total} issues in this Fix Version.`)
            : (vi
              ? `${total} issue = việc đang mở hiện tại + ${r.stages.done} issue Done trong kỳ${r.stats.created !== null ? ` · ${r.stats.created} issue tạo mới trong kỳ` : ''}.`
              : `${total} issues = currently open work + ${r.stages.done} Done in period${r.stats.created !== null ? ` · ${r.stats.created} created in period` : ''}.`)}
        </p>
        <div className="mt-4">
          <StagePipeline counts={r.stages} lang={lang} active={active} onSelect={setActive} />
        </div>
      </div>

      <ReleaseReadinessCard report={r} lang={lang} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <CumulativeChart points={r.cumulative ?? []} defaultFrom={r.cumulativeFrom} scopeQuery={scopeQuery} lang={lang} collapsible={(body, header) => <CollapsibleCard header={header}>{body}</CollapsibleCard>} />
        </div>
        <div className="xl:col-span-5">
          <StatusPieChart counts={r.stages} lang={lang} active={active} onSelect={setActive} collapsible={(body, header) => <CollapsibleCard header={header}>{body}</CollapsibleCard>} />
        </div>
      </div>

      <CollapsibleCard
        delay={0.05}
        header={
          <h2 className="flex items-center gap-2 font-display text-base font-semibold">
            <span className="rounded-md bg-primary/10 p-1.5 text-primary"><Layers className="h-4 w-4" /></span>
            {vi ? 'Issue theo trạng thái' : 'Issues by Status'}
          </h2>
        }
      >
        <div className="mb-4 flex flex-col gap-3">
          <StatusTabs counts={r.stages} total={total} active={active} onChange={setActive} lang={lang} group="issues" />
        </div>
        <div className="no-print">
          {active === 'done' && !isRelease && (
            <p className="mb-2 text-xs text-muted-foreground">{vi ? 'Issue chuyển sang Done trong kỳ.' : 'Issues moved to Done in this period.'}</p>
          )}
          {(r.lists[active]?.length ?? 0) < r.stages[active] && (
            <p className="mb-2 text-xs text-muted-foreground">
              {vi ? `Hiển thị ${r.lists[active]?.length ?? 0} / ${r.stages[active]} issue (ưu tiên cao nhất trước).` : `Showing ${r.lists[active]?.length ?? 0} of ${r.stages[active]} issues (highest priority first).`}
            </p>
          )}
          <StageList stage={active} list={r.lists[active] ?? []} r={r} lang={lang} onIssueSaved={isRelease ? onIssueSaved : undefined} />
        </div>
        <div className="hidden space-y-4 print:block">
          {STAGES.map((s) => (
            <div key={s.id}>
              <h3 className="mb-2 text-sm font-semibold">{s.label[lang]} ({r.stages[s.id]} · {pctOf(r.stages[s.id], total)}%)</h3>
              <StageList stage={s.id} list={r.lists[s.id] ?? []} r={r} lang={lang} onIssueSaved={isRelease ? onIssueSaved : undefined} />
            </div>
          ))}
        </div>
      </CollapsibleCard>

      <UatTracker r={r} lang={lang} onIssueSaved={isRelease ? onIssueSaved : undefined} />

      <Section icon={AlertOctagon} title={vi ? 'Vướng mắc / Rủi ro' : 'Blockers / Risks'} count={r.blockers.length} tone="bg-destructive/10 text-destructive" delay={0.1}>
        {r.blockers.length === 0 ? (
          <Empty text={vi ? 'Không có issue bị chặn hoặc quá hạn.' : 'No blocked or overdue issues.'} />
        ) : (
          <ul className="space-y-1.5">
            {r.blockers.map((i) => (
              <IssueRow
                key={i.key}
                i={i}
                lang={lang}
                baseUrl={r.baseUrl}
                meta={
                  <>
                    {(i.reasons ?? []).map((reason) => (
                      <span key={reason} className="rounded bg-destructive/10 px-1.5 py-0.5 text-destructive">{vi ? reason : (REASON_TR_EN[reason] ?? reason)}</span>
                    ))}
                    {i.dueDate && <span>{vi ? 'hạn' : 'due'} {fmtVN(i.dueDate)}</span>}
                  </>
                }
              />
            ))}
          </ul>
        )}
      </Section>

      {r.released.length > 0 && (
        <Section icon={PackageCheck} title={vi ? 'Đã phát hành trong kỳ' : 'Released in Period'} count={r.released.length} tone="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" delay={0.2}>
          <ul className="space-y-1.5">
            {r.released.map((v) => (
              <li key={`${v.project}-${v.name}`} className="flex justify-between rounded-md bg-muted/50 px-3 py-2 text-sm">
                <span><span className="font-mono text-xs text-muted-foreground">{v.project}</span> · {v.name}</span>
                <span className="text-xs text-muted-foreground">{fmtVN(v.releaseDate)} · {v.total} issue</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <PlusCircle className="h-3.5 w-3.5" />
        {vi
          ? '"Ready to Launch" được tính là Done. "Vướng mắc" gồm issue có trạng thái/nhãn Blocked/On hold, ưu tiên Blocker hoặc đã quá due date.'
          : '"Ready to Launch" counts as Done. "Blockers" include issues with Blocked/On hold status or label, Blocker priority, or past due date.'}
      </p>

      <ReleaseNotesModal open={notesOpen} onClose={() => setNotesOpen(false)} report={r} names={names} lang={lang} />
    </div>
  )
}
