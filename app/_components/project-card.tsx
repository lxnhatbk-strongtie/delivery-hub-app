'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { AlertTriangle, ChevronRight, Star, Tag } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lang } from '@/components/language-provider'
import { StageBar } from '@/components/stage-pipeline'
import type { Project } from '@/lib/api-client'
import { pctOf, type StageCounts } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

export type VersionStat = {
  name: string
  released: boolean
  releaseDate: string | null
  total: number
  stages: StageCounts
  overdue: number
  doneWeek: number
  activeDevQa: number
}

export type ProjectStats = {
  total: number
  stages: StageCounts
  overdue: number
  doneWeek: number
  defaultVersion?: string
  versions?: VersionStat[]
}

export function getActiveStats(stats: ProjectStats, selectedVersion: string): ProjectStats | VersionStat {
  return selectedVersion === 'all' ? stats : stats.versions?.find((v) => v.name === selectedVersion) ?? stats
}

function CompactStageSummary({ counts, total, lang }: { counts: StageCounts; total: number; lang: Lang }) {
  const vi = lang === 'vi'
  const locale = vi ? 'vi-VN' : 'en-US'
  const buckets = [
    {
      id: 'backlog',
      label: vi ? 'Chờ làm' : 'Backlog',
      count: (counts.open ?? 0) + (counts.analysis ?? 0),
      dot: 'bg-slate-400',
      text: 'text-slate-600 dark:text-slate-300',
      hint: vi
        ? `Phân tích & ước lượng: ${counts.open ?? 0} · Ready to Dev: ${counts.analysis ?? 0}`
        : `Analysis & Estimation: ${counts.open ?? 0} · Ready to Dev: ${counts.analysis ?? 0}`,
    },
    {
      id: 'dev',
      label: vi ? 'Đang Dev' : 'In Dev',
      count: counts.in_dev ?? 0,
      dot: 'bg-blue-600',
      text: 'text-blue-600 dark:text-blue-400',
      hint: `In Development: ${counts.in_dev ?? 0}`,
    },
    {
      id: 'qa_uat',
      label: 'QA / UAT',
      count: (counts.ready_qa ?? 0) + (counts.in_qa ?? 0) + (counts.ready_uat ?? 0) + (counts.in_uat ?? 0),
      dot: 'bg-teal-600',
      text: 'text-teal-600 dark:text-teal-400',
      hint: `Ready to QA: ${counts.ready_qa ?? 0} · In QA: ${counts.in_qa ?? 0} · Ready to UAT: ${counts.ready_uat ?? 0} · In UAT: ${counts.in_uat ?? 0}`,
    },
    {
      id: 'done',
      label: vi ? 'Xong' : 'Done',
      count: counts.done ?? 0,
      dot: 'bg-green-700',
      text: 'text-green-700 dark:text-green-400',
      hint: `Done & Ready to Launch: ${counts.done ?? 0}`,
    },
  ]

  return (
    <div className="space-y-2.5">
      <StageBar counts={counts} className="h-1.5" />
      <div className="grid grid-cols-4 gap-2 pt-0.5">
        {buckets.map((b) => (
          <div key={b.id} title={b.hint} className="min-w-0">
            <div className="flex items-center gap-1">
              <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', b.dot)} />
              <span className="truncate text-[11px] text-muted-foreground">{b.label}</span>
            </div>
            <div className="mt-0.5 flex items-baseline gap-1">
              <span className={cn('font-mono text-base font-bold leading-none', b.count === 0 ? 'text-muted-foreground/45' : b.text)}>
                {b.count.toLocaleString(locale)}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">{pctOf(b.count, total)}%</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function ProjectCard({
  project,
  pinned,
  onTogglePin,
  index,
  lang,
  stats,
  failed,
  selectedVersion,
  onSelectVersion,
}: {
  project: Project
  pinned: boolean
  onTogglePin: (key: string) => void
  index: number
  lang: Lang
  stats: ProjectStats | null
  failed: boolean
  selectedVersion: string
  onSelectVersion: (key: string, version: string) => void
}) {
  const activeStats = stats ? getActiveStats(stats, selectedVersion) : null
  const total = activeStats?.total ?? 0
  const pct = pctOf(activeStats?.stages.done ?? 0, total)
  const k = encodeURIComponent(project.key)
  const reportHref = selectedVersion === 'all'
    ? `/report?mode=release&projects=${k}`
    : selectedVersion
      ? `/report?mode=release&rel=${encodeURIComponent(`${project.key}::${selectedVersion}`)}`
      : `/report?mode=release&projects=${k}`
  const overviewHref = selectedVersion && selectedVersion !== 'all'
    ? `/project/${k}?version=${encodeURIComponent(selectedVersion)}`
    : `/project/${k}`

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index, 12) * 0.03 }}
      className="group relative flex flex-col rounded-lg border border-border/60 bg-card p-5 shadow-sm transition-all duration-normal hover:-translate-y-0.5 hover:border-border hover:shadow-md"
    >
      <button
        type="button"
        onClick={() => onTogglePin(project.key)}
        aria-label={pinned ? (lang === 'vi' ? 'Bỏ ghim dự án' : 'Unpin project') : (lang === 'vi' ? 'Ghim dự án' : 'Pin project')}
        className="absolute right-3 top-3 z-10 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Star className={cn('h-4 w-4', pinned && 'fill-amber-400 text-amber-400')} />
      </button>

      <Link
        href={reportHref}
        className="flex items-start gap-3 rounded-md pr-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 font-mono text-xs font-bold text-primary">
          {project.key.slice(0, 4)}
        </span>
        <div className="min-w-0">
          <h3 className="truncate font-display font-semibold group-hover:text-primary" title={project.name}>{project.name}</h3>
          <p className="truncate text-xs text-muted-foreground">
            <span className="font-mono">{project.key}</span>{project.lead ? ` · Lead: ${project.lead}` : ''}
          </p>
        </div>
      </Link>

      {stats?.versions && stats.versions.length > 0 && (
        <div className="mt-3 flex items-center gap-2">
          <Tag className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <select
            value={selectedVersion}
            onChange={(e) => onSelectVersion(project.key, e.target.value)}
            aria-label={lang === 'vi' ? `Chọn Fix Version cho ${project.key}` : `Select Fix Version for ${project.key}`}
            className="h-7 w-full truncate rounded-md border bg-background px-2 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="all" className="bg-card text-foreground">{lang === 'vi' ? 'Tất cả Fix Version' : 'All Fix Versions'}</option>
            {stats.versions.map((v) => (
              <option key={v.name} value={v.name} className="bg-card text-foreground">
                {v.name}{v.releaseDate ? ` · ${fmtVN(v.releaseDate)}` : ''} ({v.activeDevQa} {lang === 'vi' ? 'đang làm' : 'active'} · {v.stages.done}/{v.total} {lang === 'vi' ? 'xong' : 'done'})
              </option>
            ))}
          </select>
        </div>
      )}

      <Link
        href={reportHref}
        className="mt-4 block flex-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {activeStats ? (
          <>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {lang === 'vi' ? 'Tiến độ Done' : 'Done Progress'}
                {activeStats.overdue > 0 && (
                  <span className="ml-2 inline-flex items-center gap-0.5 rounded-full bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-destructive">
                    <AlertTriangle className="h-2.5 w-2.5" />
                    {activeStats.overdue} {lang === 'vi' ? 'trễ' : 'late'}
                  </span>
                )}
              </span>
              <span className="font-mono text-sm font-bold">{pct}%</span>
            </div>
            <CompactStageSummary counts={activeStats.stages} total={total} lang={lang} />
          </>
        ) : failed ? (
          <p className="text-xs text-muted-foreground">
            {lang === 'vi' ? 'Không tải được số liệu cho dự án này.' : 'Failed to load metrics for this project.'}
          </p>
        ) : (
          <div className="space-y-2.5">
            <Skeleton className="h-2 w-full" />
            <div className="grid grid-cols-4 gap-1.5">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
          </div>
        )}
      </Link>

      <div className="mt-4 flex items-center justify-between gap-2 border-t pt-2.5 text-xs">
        <Link
          href={overviewHref}
          className="rounded px-1 font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {lang === 'vi' ? 'Dashboard dự án' : 'Project Dashboard'}
        </Link>
        <Link
          href={reportHref}
          className="inline-flex items-center rounded px-1 font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {lang === 'vi' ? 'Báo cáo release' : 'Release Report'} <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </motion.div>
  )
}
