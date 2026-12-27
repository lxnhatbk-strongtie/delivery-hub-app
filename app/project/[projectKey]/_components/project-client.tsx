'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CalendarDays, ExternalLink, FileText, Tag } from 'lucide-react'
import { AbacusDashboard, VizData, VizManifest, VizTile } from '@/components/viz/abacus-dashboard'
import { Button } from '@/components/ui/button'
import { RefreshButton } from '@/components/refresh-button'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { useLanguage, Lang } from '@/components/language-provider'
import { StagePipeline } from '@/components/stage-pipeline'
import { IssueRowData, IssueTable, StageBadge } from '@/components/issue-table'
import { fetchJson } from '@/lib/api-client'
import { STAGES, Stage, StageCounts, pctOf } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

type VersionOption = {
  name: string
  released: boolean
  releaseDate: string | null
  total: number
  stages: StageCounts
  activeDevQa: number
}

type Overview = {
  data_as_of: string
  project: { key: string; name: string; lead: string }
  selectedVersion?: string
  defaultVersion?: string
  versionOptions?: VersionOption[]
  summary: { total: number; stages: StageCounts; overdue: number; doneWeek: number; createdWeek: number; pctDone: number; openFetched: number }
  baseUrl: string
  data: VizData
  statuses: { status: string; stage: Stage; count: number }[]
  issues: { open: IssueRowData[]; overdue: IssueRowData[] }
}

const STATUS_MAP = {
  'Quá hạn': { tone: 'at-risk' },
  'Trong 2 tuần': { tone: 'watch' },
  'Chưa có ngày': { tone: 'watch' },
  'Đúng kế hoạch': { tone: 'healthy' },
  'Đã phát hành': { tone: 'healthy' },
  'Overdue': { tone: 'at-risk' },
  'Within 2 weeks': { tone: 'watch' },
  'Unscheduled': { tone: 'watch' },
  'On track': { tone: 'healthy' },
  'Released': { tone: 'healthy' },
}

const STATUS_TR_EN: Record<string, string> = {
  'Quá hạn': 'Overdue',
  'Trong 2 tuần': 'Within 2 weeks',
  'Chưa có ngày': 'Unscheduled',
  'Đúng kế hoạch': 'On track',
  'Đã phát hành': 'Released',
  'Chưa giao': 'Unassigned',
}

function localizeOverviewData(raw: VizData, lang: Lang): VizData {
  if (lang === 'vi') return raw
  const kpis = ((raw.kpis ?? []) as Record<string, unknown>[]).map((k) => {
    const labels: Record<string, { label: string; delta_label: string }> = {
      total: { label: 'Total Issues', delta_label: 'created in 7d' },
      done: { label: 'Done', delta_label: 'done in 7d' },
      overdue: { label: 'Overdue', delta_label: 'past due date' },
    }
    const metric = String(k.metric ?? '')
    return labels[metric] ? { ...k, ...labels[metric] } : k
  })
  const tr = (rows: unknown, field: string) => ((rows ?? []) as Record<string, unknown>[]).map((r) => ({ ...r, [field]: STATUS_TR_EN[String(r[field] ?? '')] ?? r[field] }))
  return { ...raw, kpis, version_progress: tr(raw.version_progress, 'status'), versions: tr(raw.versions, 'status'), workload: tr(raw.workload, 'category') }
}

function buildManifest(o: Overview, lang: Lang): VizManifest {
  const vi = lang === 'vi'
  const s = o.summary
  const pct = pctOf(s.stages.done, s.total)
  const versions = (o.data?.versions ?? []) as { status?: string }[]
  const pending = versions.filter((v) => v?.status !== 'Đã phát hành').length
  const late = versions.filter((v) => v?.status === 'Quá hạn').length
  const workload = (o.data?.workload ?? []) as { category?: string; value?: number }[]
  const topLoad = workload[0]
  const topLoadName = topLoad ? (vi ? topLoad.category : (STATUS_TR_EN[topLoad.category ?? ''] ?? topLoad.category)) : ''
  const trend = (o.data?.trend ?? []) as { created?: number; resolved?: number }[]
  const created8 = trend.reduce((a, t) => a + (t?.created ?? 0), 0)
  const resolved8 = trend.reduce((a, t) => a + (t?.resolved ?? 0), 0)
  const biggest = [...STAGES].filter((st) => st.id !== 'done').sort((a, b) => s.stages[b.id] - s.stages[a.id])[0]

  const tiles: VizTile[] = [
    { id: 'kpi_total', type: 'kpi', span: 4, data: 'kpis', where: { metric: 'total' }, accent: 'ink', icon: 'box' },
    { id: 'kpi_done', type: 'kpi', span: 4, data: 'kpis', where: { metric: 'done' }, accent: 'pos', icon: 'check' },
    { id: 'kpi_overdue', type: 'kpi', span: 4, data: 'kpis', where: { metric: 'overdue' }, accent: 'neg', icon: 'alert' },
    {
      id: 'trend', type: 'area', span: 8, data: 'trend', x: 'week',
      title: vi ? 'Issue tạo mới so với hoàn thành theo tuần' : 'Weekly Issues Created vs. Completed',
      subtitle: vi ? '8 tuần gần nhất · Done gồm Ready to Launch' : 'Last 8 weeks · Done includes Ready to Launch',
      format: 'integer', end_values: true,
      series: [
        { field: 'created', label: vi ? 'Tạo mới' : 'Created' },
        { field: 'resolved', label: 'Done' },
      ],
      insight: resolved8 >= created8
        ? (vi ? `Đã hoàn thành ${resolved8} issue, nhiều hơn ${created8} issue tạo mới — backlog đang giảm.` : `Resolved ${resolved8} issues vs ${created8} created — backlog is shrinking.`)
        : (vi ? `${created8} issue tạo mới nhưng chỉ ${resolved8} issue hoàn thành — backlog đang tăng.` : `${created8} issues created vs ${resolved8} resolved — backlog is growing.`),
    },
    {
      id: 'stage_mix', type: 'donut', span: 4, data: 'stage_mix', category: 'category', value: 'value',
      title: vi ? 'Phân bổ theo trạng thái' : 'Status Distribution',
      subtitle: o.selectedVersion && o.selectedVersion !== 'all' ? `Fix Version: ${o.selectedVersion}` : (vi ? 'Toàn bộ issue' : 'All issues'),
      center: `${pct}%`, center_label: 'Done', format: 'integer',
      insight: biggest
        ? (vi ? `Nhiều issue nhất đang ở ${biggest.label.vi}: ${s.stages[biggest.id]} (${pctOf(s.stages[biggest.id], s.total)}%).` : `Most issues are in ${biggest.label.en}: ${s.stages[biggest.id]} (${pctOf(s.stages[biggest.id], s.total)}%).`)
        : '',
    },
  ]
  const releaseTiles: string[] = []
  if ((o.data?.version_progress ?? []).length > 0) {
    tiles.push({
      id: 'version_progress', type: 'progress', span: 12, data: 'version_progress', category: 'category', value: 'value',
      format: 'percent', color: 'status',
      title: vi ? 'Tiến độ các version sắp phát hành' : 'Upcoming Version Progress',
      subtitle: vi ? '% issue Done trong từng fix version' : '% of issues Done per fix version',
      insight: late > 0
        ? (vi ? `${late} version đã quá ngày release dự kiến mà chưa đóng.` : `${late} version(s) are past their planned release date.`)
        : (vi ? `${pending} version chưa phát hành, không có version nào trễ hạn.` : `${pending} unreleased version(s), none overdue.`),
    })
    releaseTiles.push('version_progress')
  }
  tiles.push({
    id: 'versions', type: 'table', span: 12, data: 'versions',
    title: vi ? 'Danh sách Version / Release' : 'Version / Release List',
    subtitle: vi ? 'Version chưa phát hành và phát hành trong 60 ngày qua · % theo trạng thái' : 'Unreleased and released in last 60 days · % by status',
    columns: [
      { field: 'version', label: 'Version' },
      { field: 'release_date', label: vi ? 'Ngày release' : 'Release Date' },
      { field: 'status', label: vi ? 'Tình trạng' : 'Status', format: 'status', status_map: STATUS_MAP },
      { field: 'total', label: vi ? 'Tổng' : 'Total', format: 'integer' },
      { field: 'p_open', label: 'Analysis & Est.', format: 'percent' },
      { field: 'p_analysis', label: 'Ready to Dev', format: 'percent' },
      { field: 'p_in_dev', label: 'In Dev', format: 'percent' },
      { field: 'p_ready_qa', label: 'Ready to QA', format: 'percent' },
      { field: 'p_in_qa', label: 'In QA', format: 'percent' },
      { field: 'p_ready_uat', label: 'Ready to UAT', format: 'percent' },
      { field: 'p_in_uat', label: 'In UAT', format: 'percent' },
      { field: 'pct', label: 'Done', format: 'percent', bar: true },
    ],
    insight: versions.length
      ? (vi ? `${versions.length} version đang được theo dõi, ${pending} chưa phát hành.` : `${versions.length} version(s) tracked, ${pending} unreleased.`)
      : (vi ? 'Dự án chưa khai báo version nào trên JIRA.' : 'No versions defined for this project in JIRA.'),
  })
  releaseTiles.push('versions')
  tiles.push({
    id: 'workload', type: 'bar', span: 12, data: 'workload', category: 'category', value: 'value', sort: 'desc', format: 'integer',
    title: vi ? 'Khối lượng việc mở theo người' : 'Open Workload by Assignee',
    subtitle: vi ? 'Issue chưa Done' : 'Issues not yet Done',
    insight: topLoad
      ? (vi ? `${topLoadName} đang giữ nhiều việc mở nhất với ${topLoad.value} issue.` : `${topLoadName} holds the most open work with ${topLoad.value} issues.`)
      : (vi ? 'Không có issue mở.' : 'No open issues.'),
  })

  return {
    title: vi
      ? `${o.project.name}: ${pct}% Done — ${s.stages.in_dev} In Development, ${s.stages.ready_qa + s.stages.in_qa} đang ở QA.`
      : `${o.project.name}: ${pct}% Done — ${s.stages.in_dev} in development, ${s.stages.ready_qa + s.stages.in_qa} in QA.`,
    eyebrow: `${o.project.key}${o.project.lead ? ` · Lead: ${o.project.lead}` : ''}${o.selectedVersion && o.selectedVersion !== 'all' ? ` · Fix Version: ${o.selectedVersion}` : ''} · ${vi ? 'Dữ liệu JIRA' : 'JIRA Data'}`,
    subtitle: vi ? 'Tiến độ theo trạng thái, release và khối lượng việc của dự án.' : 'Status progress, releases, and workload of the project.',
    sources: [{ id: 'jira', label: 'JIRA Cloud REST API' }],
    colors: {
      'Analysis & Estimation': 'ink', 'Ready to Dev': 'accent-3', 'In Development': 'accent', 'Ready to QA': 'accent-2',
      'In QA': 'accent-2', 'Ready to UAT': 'accent-3', 'In UAT': 'accent', 'Done': 'pos',
      'Quá hạn': 'neg', 'Trong 2 tuần': 'accent-3', 'Đúng kế hoạch': 'pos', 'Chưa có ngày': 'ink',
      'Overdue': 'neg', 'Within 2 weeks': 'accent-3', 'On track': 'pos', 'Unscheduled': 'ink',
    },
    sections: [
      { id: 'overview', title: vi ? 'Tổng quan tiến độ' : 'Progress Overview', tiles: ['trend', 'stage_mix'] },
      { id: 'release', title: 'Release', tiles: releaseTiles },
      { id: 'work', title: vi ? 'Khối lượng việc' : 'Workload', tiles: ['workload'] },
    ],
    tiles,
  }
}

export function ProjectClient({ projectKey, initialVersion = null }: { projectKey: string; initialVersion?: string | null }) {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [selectedVersion, setSelectedVersion] = useState<string | null>(initialVersion)
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [stageFilter, setStageFilter] = useState<Stage | 'all'>('in_dev')

  const load = useCallback(async (ver?: string | null, refresh = false) => {
    setLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams()
      if (ver) qs.set('version', ver)
      if (refresh) qs.set('refresh', '1')
      const res = await fetchJson<Overview>(`/api/jira/projects/${encodeURIComponent(projectKey)}/overview${qs.size ? `?${qs}` : ''}`)
      setData(res)
      if (!ver && res?.selectedVersion) setSelectedVersion(res.selectedVersion)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [projectKey])

  useEffect(() => {
    let alive = true
    queueMicrotask(() => { if (alive) void load(initialVersion) })
    return () => { alive = false }
  }, [load, initialVersion])
  const localizedData = useMemo(() => (data?.data ? localizeOverviewData(data.data, lang) : {}), [data, lang])
  const manifest = useMemo(() => (data ? buildManifest(data, lang) : null), [data, lang])
  const filteredIssues = useMemo(
    () => (data?.issues.open ?? []).filter((i) => stageFilter === 'all' || i.stage === stageFilter),
    [data, stageFilter],
  )

  const handleVersionChange = (ver: string) => {
    setSelectedVersion(ver)
    load(ver)
  }

  const ver = selectedVersion ?? data?.selectedVersion ?? 'all'
  const reportHref = ver !== 'all'
    ? `/report?mode=release&projects=${encodeURIComponent(projectKey)}&version=${encodeURIComponent(ver)}`
    : `/report?mode=release&projects=${encodeURIComponent(projectKey)}`
  const selectedOpt = ver !== 'all' ? data?.versionOptions?.find((v) => v.name === ver) : undefined
  const stageInfo = STAGES.find((s) => s.id === stageFilter)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/"><ArrowLeft className="mr-1.5 h-4 w-4" />{vi ? 'Tất cả dự án' : 'All Projects'}</Link>
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {data?.versionOptions && data.versionOptions.length > 0 && (
            <div className="flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1 text-xs shadow-sm">
              <Tag className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="text-muted-foreground">Fix Version:</span>
              <select
                value={ver}
                onChange={(e) => handleVersionChange(e.target.value)}
                disabled={loading}
                aria-label={vi ? 'Chọn Fix Version' : 'Select Fix Version'}
                className="bg-transparent font-medium text-foreground focus:outline-none"
              >
                <option value="all" className="bg-card text-foreground">{vi ? 'Tất cả Fix Version' : 'All Fix Versions'}</option>
                {data.versionOptions.map((v) => (
                  <option key={v.name} value={v.name} className="bg-card text-foreground">
                    {v.name}{v.releaseDate ? ` · ${fmtVN(v.releaseDate)}` : ''} ({v.activeDevQa} {vi ? 'đang làm' : 'active'} · {v.stages.done}/{v.total} {vi ? 'xong' : 'done'})
                  </option>
                ))}
              </select>
            </div>
          )}
          <RefreshButton onRefresh={() => load(selectedVersion, true)} loading={loading} label={vi ? 'Làm mới' : 'Refresh'} />
          <Button variant="outline" size="sm" asChild>
            <Link href={reportHref}><FileText className="mr-1.5 h-4 w-4" />{vi ? 'Báo cáo' : 'Report'}</Link>
          </Button>
          {data?.baseUrl && (
            <Button size="sm" asChild>
              <a href={`${data.baseUrl}/browse/${encodeURIComponent(projectKey)}`} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-1.5 h-4 w-4" />{vi ? 'Mở trên JIRA' : 'Open in JIRA'}
              </a>
            </Button>
          )}
        </div>
      </div>

      {loading && !data ? (
        <LoadingState label={vi ? `Đang tổng hợp dữ liệu dự án ${projectKey}...` : `Aggregating data for project ${projectKey}...`} />
      ) : error ? (
        <StatusMessage error={error} onRetry={() => load(selectedVersion)} />
      ) : data && manifest ? (
        <>
          <section className="rounded-lg bg-card p-5 shadow-sm">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-base font-semibold">{vi ? 'Pipeline trạng thái' : 'Status Pipeline'}</h2>
              <span className="text-xs text-muted-foreground">
                {data.summary.total.toLocaleString(vi ? 'vi-VN' : 'en-US')} {vi ? 'issue' : data.summary.total === 1 ? 'issue' : 'issues'}{data.selectedVersion && data.selectedVersion !== 'all' ? ` · Fix Version: ${data.selectedVersion}` : ''}
                {selectedOpt && (
                  <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                    <CalendarDays className="h-3 w-3" />
                    {vi ? 'Ngày release' : 'Release date'}: {selectedOpt.releaseDate ? fmtVN(selectedOpt.releaseDate) : (vi ? 'chưa có' : 'not set')}
                    {selectedOpt.released ? (vi ? ' · đã phát hành' : ' · released') : ''}
                  </span>
                )}
              </span>
            </div>
            <StagePipeline counts={data.summary.stages} lang={lang} active={stageFilter === 'all' ? undefined : stageFilter} onSelect={setStageFilter} />
          </section>

          <AbacusDashboard manifest={manifest} data={localizedData} dataAsOf={data.data_as_of} className="rounded-lg" />

          <section className="rounded-lg bg-card p-5 shadow-sm">
            <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="font-display text-base font-semibold">
                {vi ? 'Danh sách issue' : 'Issues'} · {stageFilter === 'all' ? (vi ? 'Tất cả đang mở' : 'All open') : stageInfo?.label[lang]}
                <span className="ml-2 rounded-full bg-muted px-2 py-0.5 font-mono text-xs">{filteredIssues.length}</span>
              </h2>
              <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted/70 p-1" role="tablist">
                {[...STAGES.filter((s) => s.id !== 'done').map((s) => ({ id: s.id as Stage | 'all', label: s.label[lang] })), { id: 'all' as const, label: vi ? 'Tất cả đang mở' : 'All open' }].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={stageFilter === t.id}
                    onClick={() => setStageFilter(t.id)}
                    className={cn('rounded-md px-2.5 py-1 text-xs font-medium transition-colors', stageFilter === t.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            {stageFilter === 'done' ? (
              <p className="py-4 text-sm text-muted-foreground">
                {vi ? 'Danh sách issue Done có trong mục ' : 'Done issues are listed in '}
                <Link href={reportHref} className="text-primary hover:underline">{vi ? 'Báo cáo' : 'Report'}</Link>.
              </p>
            ) : (
              <>
                {stageFilter !== 'all' && filteredIssues.length < data.summary.stages[stageFilter] && (
                  <p className="mb-2 text-xs text-muted-foreground">
                    {vi ? `Hiển thị ${filteredIssues.length} / ${data.summary.stages[stageFilter]} issue (ưu tiên cao nhất trước).` : `Showing ${filteredIssues.length} of ${data.summary.stages[stageFilter]} issues (highest priority first).`}
                  </p>
                )}
                <IssueTable rows={filteredIssues} baseUrl={data.baseUrl} lang={lang} empty={vi ? 'Không có issue nào ở trạng thái này.' : 'No issues in this status.'} />
              </>
            )}
          </section>

          <section className="rounded-lg bg-card p-5 shadow-sm">
            <h2 className="mb-3 font-display text-base font-semibold">
              {vi ? 'Issue quá hạn' : 'Overdue Issues'}
              <span className="ml-2 rounded-full bg-muted px-2 py-0.5 font-mono text-xs">{data.summary.overdue}</span>
            </h2>
            <IssueTable rows={data.issues.overdue} baseUrl={data.baseUrl} lang={lang} showDaysLate empty={vi ? 'Không có issue nào quá hạn.' : 'No overdue issues.'} />
          </section>

          {data.statuses.length > 0 && (
            <details className="rounded-lg bg-card p-5 text-sm shadow-sm">
              <summary className="cursor-pointer font-medium">{vi ? 'Cách phân loại status JIRA vào pipeline' : 'How JIRA statuses map to the pipeline'}</summary>
              <div className="mt-3 flex flex-wrap gap-2">
                {data.statuses.map((s) => (
                  <span key={s.status} className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-1 text-xs">
                    <StageBadge stage={s.stage} status={s.status} lang={lang} />
                    → {STAGES.find((x) => x.id === s.stage)?.label[lang]} <span className="font-mono text-muted-foreground">({s.count})</span>
                  </span>
                ))}
              </div>
            </details>
          )}
        </>
      ) : null}
    </div>
  )
}
