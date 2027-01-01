'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronRight,
  RefreshCw,
  Star,
  Tag,
  TrendingUp,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lang } from '@/components/language-provider'
import { StageBar } from '@/components/stage-pipeline'
import type { Project } from '@/lib/api-client'
import { pctOf, type StageCounts } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { daysBetween, fmtVN } from '@/lib/week'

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

export function getSelectedVersionStat(stats: ProjectStats | null, selectedVersion: string): VersionStat | null {
  if (!stats || selectedVersion === 'all') return null
  return stats.versions?.find((v) => v.name === selectedVersion) ?? null
}

function getVersionHrefParts(projectKey: string, selectedVersion: string) {
  const k = encodeURIComponent(projectKey)
  const reportHref =
    selectedVersion === 'all'
      ? `/report?mode=release&projects=${k}`
      : selectedVersion
        ? `/report?mode=release&rel=${encodeURIComponent(`${projectKey}::${selectedVersion}`)}`
        : `/report?mode=release&projects=${k}`
  const overviewHref =
    selectedVersion && selectedVersion !== 'all'
      ? `/project/${k}?version=${encodeURIComponent(selectedVersion)}`
      : `/project/${k}`
  return { reportHref, overviewHref }
}

function VersionReleasePill({
  version,
  today,
  lang,
}: {
  version: VersionStat
  today: string
  lang: Lang
}) {
  const vi = lang === 'vi'
  const pct = pctOf(version.stages.done ?? 0, version.total)

  if (version.released) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="h-2.5 w-2.5" />
        {vi ? 'Đã release' : 'Released'}
        {version.releaseDate ? ` · ${fmtVN(version.releaseDate).slice(0, 5)}` : ''}
      </span>
    )
  }

  if (!version.releaseDate) return null

  const daysLeft = daysBetween(today, version.releaseDate)
  const shortDate = fmtVN(version.releaseDate).slice(0, 5)
  const isDone = version.total > 0 && pct >= 100

  let tone = 'bg-muted/70 text-muted-foreground'
  let suffix = ''

  if (isDone) {
    tone = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
    suffix = daysLeft <= 0 ? (vi ? 'Sẵn sàng' : 'Ready') : vi ? `còn ${daysLeft}n` : `${daysLeft}d`
  } else if (daysLeft < 0) {
    tone = 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
    suffix = vi ? `trễ ${-daysLeft}n` : `${-daysLeft}d late`
  } else if (daysLeft === 0) {
    tone = 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
    suffix = vi ? 'Hôm nay' : 'Today'
  } else if (daysLeft <= 7) {
    tone = 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
    suffix = vi ? `còn ${daysLeft}n` : `${daysLeft}d left`
  } else {
    suffix = vi ? `còn ${daysLeft}n` : `${daysLeft}d left`
  }

  return (
    <span
      title={`${vi ? 'Ngày release' : 'Release date'}: ${fmtVN(version.releaseDate)}`}
      className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium', tone)}
    >
      <Calendar className="h-2.5 w-2.5" />
      {shortDate} · {suffix}
    </span>
  )
}

function VersionSelect({
  projectKey,
  versions,
  selectedVersion,
  onSelectVersion,
  lang,
  className,
}: {
  projectKey: string
  versions: VersionStat[]
  selectedVersion: string
  onSelectVersion: (key: string, version: string) => void
  lang: Lang
  className?: string
}) {
  const vi = lang === 'vi'
  const activeVersions = versions.filter((v) => !v.released)
  const releasedVersions = versions.filter((v) => v.released)

  const formatOption = (v: VersionStat) => {
    const datePart = v.releaseDate ? ` · ${fmtVN(v.releaseDate).slice(0, 5)}` : ''
    return `${v.name}${datePart} (${v.stages.done}/${v.total})`
  }

  return (
    <select
      value={selectedVersion}
      onChange={(e) => onSelectVersion(projectKey, e.target.value)}
      aria-label={vi ? `Chọn Fix Version cho ${projectKey}` : `Select Fix Version for ${projectKey}`}
      className={cn(
        'h-7 min-w-0 flex-1 truncate rounded-md border bg-background px-2 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary',
        className,
      )}
    >
      <option value="all" className="bg-card text-foreground">
        {vi ? 'Tất cả Fix Version' : 'All Fix Versions'}
      </option>
      {activeVersions.length > 0 && releasedVersions.length > 0 ? (
        <>
          <optgroup label={vi ? 'Chưa release' : 'Unreleased'}>
            {activeVersions.map((v) => (
              <option key={v.name} value={v.name} className="bg-card text-foreground">
                {formatOption(v)}
              </option>
            ))}
          </optgroup>
          <optgroup label={vi ? 'Đã release' : 'Released'}>
            {releasedVersions.map((v) => (
              <option key={v.name} value={v.name} className="bg-card text-foreground">
                {formatOption(v)}
              </option>
            ))}
          </optgroup>
        </>
      ) : (
        versions.map((v) => (
          <option key={v.name} value={v.name} className="bg-card text-foreground">
            {formatOption(v)}
          </option>
        ))
      )}
    </select>
  )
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
    <div className="space-y-2">
      <StageBar counts={counts} className="h-1.5" />
      <div className="grid grid-cols-4 gap-2 pt-0.5">
        {buckets.map((b) => (
          <div key={b.id} title={b.hint} className="min-w-0">
            <div className="flex items-center gap-1">
              <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', b.dot)} />
              <span className="truncate text-[11px] text-muted-foreground">{b.label}</span>
            </div>
            <div className="mt-0.5 flex items-baseline gap-1">
              <span className={cn('font-mono text-sm font-bold leading-none', b.count === 0 ? 'text-muted-foreground/45' : b.text)}>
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

function cardAccentClass(activeStats: ProjectStats | VersionStat | null, pct: number): string {
  if (!activeStats) return 'border-l-border'
  if (activeStats.overdue > 0) return 'border-l-rose-500 dark:border-l-rose-400'
  if (activeStats.total > 0 && pct >= 100) return 'border-l-emerald-500 dark:border-l-emerald-400'
  return 'border-l-primary/55'
}

export function ProjectCard({
  project,
  pinned,
  onTogglePin,
  index,
  lang,
  today,
  stats,
  failed,
  retrying,
  onRetry,
  selectedVersion,
  onSelectVersion,
}: {
  project: Project
  pinned: boolean
  onTogglePin: (key: string) => void
  index: number
  lang: Lang
  today: string
  stats: ProjectStats | null
  failed: boolean
  retrying?: boolean
  onRetry?: (key: string) => void
  selectedVersion: string
  onSelectVersion: (key: string, version: string) => void
}) {
  const vi = lang === 'vi'
  const locale = vi ? 'vi-VN' : 'en-US'
  const activeStats = stats ? getActiveStats(stats, selectedVersion) : null
  const versionStat = getSelectedVersionStat(stats, selectedVersion)
  const total = activeStats?.total ?? 0
  const pct = pctOf(activeStats?.stages.done ?? 0, total)
  const { reportHref, overviewHref } = getVersionHrefParts(project.key, selectedVersion)

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: Math.min(index, 12) * 0.025 }}
      className={cn(
        'group relative flex flex-col rounded-lg border border-border/70 border-l-[3px] bg-card p-4 shadow-sm transition-all duration-normal hover:-translate-y-0.5 hover:border-border hover:shadow-md',
        cardAccentClass(activeStats, pct),
      )}
    >
      <button
        type="button"
        onClick={() => onTogglePin(project.key)}
        aria-label={pinned ? (vi ? 'Bỏ ghim dự án' : 'Unpin project') : (vi ? 'Ghim dự án' : 'Pin project')}
        title={pinned ? (vi ? 'Bỏ ghim dự án' : 'Unpin project') : (vi ? 'Ghim dự án' : 'Pin project')}
        className="absolute right-2.5 top-2.5 z-10 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Star className={cn('h-4 w-4', pinned && 'fill-amber-400 text-amber-400')} />
      </button>

      <Link
        href={overviewHref}
        className="flex items-start gap-3 rounded-md pr-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 font-mono text-xs font-bold text-primary">
          {project.key.slice(0, 4)}
        </span>
        <div className="min-w-0">
          <h3 className="truncate font-display text-sm font-semibold leading-snug transition-colors group-hover:text-primary" title={project.name}>
            {project.name}
          </h3>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            <span className="font-mono">{project.key}</span>
            {project.lead ? ` · ${project.lead}` : ''}
          </p>
        </div>
      </Link>

      {stats?.versions && stats.versions.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Tag className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <VersionSelect
              projectKey={project.key}
              versions={stats.versions}
              selectedVersion={selectedVersion}
              onSelectVersion={onSelectVersion}
              lang={lang}
            />
          </div>
          {versionStat && (versionStat.released || versionStat.releaseDate) && (
            <div className="flex items-center justify-between gap-2 pl-5">
              <VersionReleasePill version={versionStat} today={today} lang={lang} />
            </div>
          )}
        </div>
      )}

      <div className="mt-3.5 flex-1">
        {activeStats ? (
          <Link
            href={overviewHref}
            className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span>{vi ? 'Tiến độ Done' : 'Done'}</span>
                {activeStats.overdue > 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="h-2.5 w-2.5" />
                    {activeStats.overdue} {vi ? 'trễ' : 'late'}
                  </span>
                )}
                {activeStats.doneWeek > 0 && (
                  <span
                    title={vi ? 'Số issue hoàn thành trong 7 ngày qua' : 'Issues completed in the last 7 days'}
                    className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                  >
                    <TrendingUp className="h-2.5 w-2.5" />+{activeStats.doneWeek} {vi ? 'tuần này' : '7d'}
                  </span>
                )}
              </div>
              <span className="font-mono text-sm font-bold text-foreground">{pct}%</span>
            </div>
            <CompactStageSummary counts={activeStats.stages} total={total} lang={lang} />
          </Link>
        ) : failed ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-muted-foreground">
            <span>{vi ? 'Không tải được số liệu.' : 'Failed to load metrics.'}</span>
            {onRetry && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={retrying}
                onClick={() => onRetry(project.key)}
                className="gap-1"
              >
                <RefreshCw className={cn('h-3 w-3', retrying && 'animate-spin')} />
                {vi ? 'Thử lại' : 'Retry'}
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <Skeleton className="h-2 w-full" />
            <div className="grid grid-cols-4 gap-1.5">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="mt-3.5 flex items-center justify-between gap-2 border-t pt-2.5 text-xs">
        <Link
          href={overviewHref}
          className="inline-flex items-center gap-1.5 rounded px-1 font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{vi ? 'Chi tiết dự án' : 'Project Dashboard'}</span>
          {activeStats && (
            <span className="font-mono text-[11px] text-muted-foreground/80">
              · {total.toLocaleString(locale)}
            </span>
          )}
        </Link>
        <Link
          href={reportHref}
          className="inline-flex items-center rounded px-1 font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {vi ? 'Báo cáo release' : 'Release Report'} <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </motion.div>
  )
}

export function ProjectListRow({
  project,
  pinned,
  onTogglePin,
  lang,
  today,
  stats,
  failed,
  retrying,
  onRetry,
  selectedVersion,
  onSelectVersion,
}: {
  project: Project
  pinned: boolean
  onTogglePin: (key: string) => void
  lang: Lang
  today: string
  stats: ProjectStats | null
  failed: boolean
  retrying?: boolean
  onRetry?: (key: string) => void
  selectedVersion: string
  onSelectVersion: (key: string, version: string) => void
}) {
  const vi = lang === 'vi'
  const activeStats = stats ? getActiveStats(stats, selectedVersion) : null
  const versionStat = getSelectedVersionStat(stats, selectedVersion)
  const total = activeStats?.total ?? 0
  const done = activeStats?.stages.done ?? 0
  const pct = pctOf(done, total)
  const { reportHref, overviewHref } = getVersionHrefParts(project.key, selectedVersion)

  return (
    <div
      className={cn(
        'group flex flex-col gap-2.5 border-l-[3px] px-3.5 py-2.5 text-xs transition-colors hover:bg-accent/40 lg:flex-row lg:items-center lg:gap-3',
        cardAccentClass(activeStats, pct),
      )}
    >
      {/* Pin + Project identity */}
      <div className="flex min-w-0 items-center gap-2.5 lg:w-[270px] lg:shrink-0">
        <button
          type="button"
          onClick={() => onTogglePin(project.key)}
          aria-label={pinned ? (vi ? 'Bỏ ghim dự án' : 'Unpin project') : (vi ? 'Ghim dự án' : 'Pin project')}
          className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Star className={cn('h-3.5 w-3.5', pinned && 'fill-amber-400 text-amber-400')} />
        </button>
        <Link href={overviewHref} className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary">
            {project.key}
          </span>
          <div className="min-w-0">
            <div className="truncate font-semibold text-foreground transition-colors group-hover:text-primary" title={project.name}>
              {project.name}
            </div>
            {project.lead && <div className="truncate text-[11px] text-muted-foreground">{project.lead}</div>}
          </div>
        </Link>
      </div>

      {/* Fix Version */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 lg:w-[240px] lg:shrink-0">
        {stats?.versions && stats.versions.length > 0 ? (
          <>
            <VersionSelect
              projectKey={project.key}
              versions={stats.versions}
              selectedVersion={selectedVersion}
              onSelectVersion={onSelectVersion}
              lang={lang}
              className="h-7 text-[11px]"
            />
            {versionStat && (versionStat.released || versionStat.releaseDate) && (
              <VersionReleasePill version={versionStat} today={today} lang={lang} />
            )}
          </>
        ) : (
          <span className="text-[11px] text-muted-foreground">—</span>
        )}
      </div>

      {/* Progress & metrics */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {activeStats ? (
          <>
            <Link href={overviewHref} className="flex min-w-0 flex-1 items-center gap-2.5">
              <StageBar counts={activeStats.stages} className="h-1.5 flex-1" />
              <span className="w-[84px] shrink-0 text-right font-mono text-[11px] font-semibold text-foreground">
                {pct}% · {done}/{total}
              </span>
            </Link>
            <div className="flex shrink-0 items-center gap-1.5">
              {activeStats.overdue > 0 ? (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="h-2.5 w-2.5" />
                  {activeStats.overdue}
                </span>
              ) : (
                <span className="hidden w-8 text-center font-mono text-[10px] text-muted-foreground/45 sm:inline">0</span>
              )}
              {activeStats.doneWeek > 0 ? (
                <span
                  title={vi ? 'Hoàn thành 7 ngày qua' : 'Completed in last 7 days'}
                  className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  +{activeStats.doneWeek}
                </span>
              ) : (
                <span className="hidden w-8 text-center font-mono text-[10px] text-muted-foreground/45 sm:inline">0</span>
              )}
            </div>
          </>
        ) : failed ? (
          <div className="flex flex-1 items-center justify-between gap-2 text-muted-foreground">
            <span>{vi ? 'Lỗi tải số liệu' : 'Failed to load'}</span>
            {onRetry && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={retrying}
                onClick={() => onRetry(project.key)}
                className="h-6 gap-1 px-2 text-[11px]"
              >
                <RefreshCw className={cn('h-3 w-3', retrying && 'animate-spin')} />
                {vi ? 'Thử lại' : 'Retry'}
              </Button>
            )}
          </div>
        ) : (
          <Skeleton className="h-2 flex-1" />
        )}
      </div>

      {/* Actions */}
      <div className="flex shrink-0 items-center justify-end gap-2 lg:w-[110px]">
        <Link href={reportHref} className="inline-flex items-center font-medium text-primary hover:underline">
          {vi ? 'Báo cáo' : 'Report'}
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  )
}
