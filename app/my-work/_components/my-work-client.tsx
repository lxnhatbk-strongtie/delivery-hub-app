'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertOctagon, CheckCircle2, Clock, Layers, PlayCircle, Plus } from 'lucide-react'
import { PageHeader } from '@/components/layouts/page-header'
import { Button } from '@/components/ui/button'
import { RefreshButton } from '@/components/refresh-button'
import { LoadingState, StatusMessage } from '@/components/status-message'
import { useLanguage } from '@/components/language-provider'
import { IssueRowData, IssueTable } from '@/components/issue-table'
import { CreateJiraModal } from '@/components/create-jira-modal'
import { fetchJson } from '@/lib/api-client'
import { cn } from '@/lib/utils'

type Bucket = 'allOpen' | 'overdue' | 'inProgress' | 'waiting' | 'doneRecent'
type Data = {
  baseUrl: string
  generatedAt: string
  counts: Record<Bucket, number>
  lists: Record<Bucket, IssueRowData[]>
}

export function MyWorkClient() {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [bucket, setBucket] = useState<Bucket>('allOpen')
  const [createOpen, setCreateOpen] = useState(false)

  const load = useCallback((refresh = false) => {
    setLoading(true)
    setError(null)
    fetchJson<Data>(`/api/jira/my-work${refresh ? '?refresh=1' : ''}`)
      .then((d) => {
        setData(d)
        if (!refresh && d.counts.overdue > 0) setBucket('overdue')
      })
      .catch(setError)
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    queueMicrotask(() => load(false))
  }, [load])

  const tabs: { id: Bucket; label: string; icon: typeof Layers; tone: string }[] = [
    { id: 'allOpen', label: vi ? 'Tất cả đang mở' : 'All Open', icon: Layers, tone: 'text-foreground' },
    { id: 'overdue', label: vi ? 'Quá hạn' : 'Overdue', icon: AlertOctagon, tone: 'text-destructive' },
    { id: 'inProgress', label: vi ? 'Đang làm' : 'In Progress', icon: PlayCircle, tone: 'text-blue-600 dark:text-blue-400' },
    { id: 'waiting', label: vi ? 'Chờ xử lý' : 'Queued / Waiting', icon: Clock, tone: 'text-amber-600 dark:text-amber-400' },
    { id: 'doneRecent', label: vi ? 'Xong (14 ngày)' : 'Done (14d)', icon: CheckCircle2, tone: 'text-emerald-600 dark:text-emerald-400' },
  ]

  return (
    <div className="space-y-5">
      <PageHeader
        title={vi ? 'Việc của tôi' : 'My Work'}
        description={vi ? 'Tất cả JIRA issue đang giao cho bạn xuyên suốt các dự án — cập nhật nhanh trạng thái, comment và xem chi tiết.' : 'All JIRA issues assigned to you across projects — quick status updates, comments, and details.'}
        actions={
          <>
            {data?.generatedAt && (
              <span className="hidden text-xs text-muted-foreground sm:inline">
                {vi ? 'Lúc' : 'At'} {new Date(data.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
            <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              {vi ? 'Tạo JIRA' : 'New JIRA'}
            </Button>
            <RefreshButton onRefresh={() => load(true)} loading={loading} label={vi ? 'Làm mới' : 'Refresh'} />
          </>
        }
      />

      {loading && !data ? (
        <LoadingState label={vi ? 'Đang tải danh sách công việc của bạn...' : 'Loading your assigned issues...'} />
      ) : error ? (
        <StatusMessage error={error} onRetry={() => load(true)} />
      ) : data ? (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {tabs.map((t) => {
              const Icon = t.icon
              const active = bucket === t.id
              const count = data.counts[t.id]
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setBucket(t.id)}
                  className={cn(
                    'rounded-lg border p-3 text-left transition-all',
                    active ? 'border-primary bg-primary/10 shadow-sm ring-1 ring-primary' : 'bg-card hover:bg-accent',
                  )}
                >
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Icon className={cn('h-3.5 w-3.5', t.tone)} />
                    <span className={cn(active && 'font-semibold text-foreground')}>{t.label}</span>
                  </div>
                  <div className={cn('mt-1 font-mono text-2xl font-bold', t.tone)}>{count}</div>
                </button>
              )
            })}
          </div>

          <div className="rounded-lg border bg-card p-5 shadow-sm">
            <IssueTable
              rows={data.lists[bucket]}
              baseUrl={data.baseUrl}
              lang={lang}
              showProject
              showDaysLate={bucket === 'overdue'}
              editable
              showAssignmentNotifications
              empty={vi ? 'Không có issue nào trong mục này.' : 'No issues in this bucket.'}
            />
          </div>
        </>
      ) : null}

      <CreateJiraModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        lang={lang}
        onCreated={() => load(true)}
      />
    </div>
  )
}
