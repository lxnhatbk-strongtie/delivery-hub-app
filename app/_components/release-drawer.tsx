'use client'

import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ClipboardCopy, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import type { Lang } from '@/components/language-provider'
import { useSwipeToClose } from '@/components/use-swipe-to-close'
import { fetchJson } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'
import { STAGES, type Stage } from '@/lib/stages'

export type ReleaseIssue = {
  key: string
  summary: string
  status: string
  stage: Stage
  assignee: string
  dueDate: string | null
  overdue: boolean
  blocked: boolean
}

export type DrawerRelease = {
  project: string
  version: string
  releaseDate: string
  done: number
  total: number
  daysLeft: number
}

export function buildReleaseSummary(r: DrawerRelease, vi: boolean, issues?: ReleaseIssue[]): string {
  const pct = r.total > 0 ? Math.round((r.done / r.total) * 100) : 0
  const left = r.total - r.done
  const when = r.daysLeft < 0 ? (vi ? `quá hạn ${-r.daysLeft} ngày` : `${-r.daysLeft}d overdue`) : vi ? `còn ${r.daysLeft} ngày` : `${r.daysLeft}d left`
  const head = `${r.project} ${r.version} · ${fmtVN(r.releaseDate)} (${when}) · ${pct}% (${r.done}/${r.total})`
  if (!issues) return head
  const byStage = STAGES.filter((s) => s.id !== 'done')
    .map((s) => ({ s, n: issues.filter((i) => i.stage === s.id).length }))
    .filter((x) => x.n > 0)
    .map((x) => `${x.n} ${x.s.label.en}`)
  const flags = [
    issues.some((i) => i.blocked) ? `${issues.filter((i) => i.blocked).length} ${vi ? 'bị chặn' : 'blocked'}` : '',
    issues.some((i) => i.overdue) ? `${issues.filter((i) => i.overdue).length} ${vi ? 'quá hạn' : 'overdue'}` : '',
  ].filter(Boolean)
  const detail = [...byStage, ...flags].join(', ')
  return `${head}${left > 0 ? ` · ${vi ? 'còn' : 'remaining'} ${left}${detail ? `: ${detail}` : ''}` : ''}`
}

export async function copyText(text: string, ok: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(ok)
  } catch {
    toast.error('Copy failed')
  }
}

export function ReleaseDrawer({
  release,
  lang,
  onClose,
  onOpenIssue,
}: {
  release: DrawerRelease | null
  lang: Lang
  onClose: () => void
  onOpenIssue?: (key: string) => void
}) {
  const vi = lang === 'vi'
  const [issues, setIssues] = useState<ReleaseIssue[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [mounted, setMounted] = useState(false)
  const project = release?.project
  const version = release?.version

  useEffect(() => {
    queueMicrotask(() => setMounted(true))
  }, [])

  useEffect(() => {
    if (!project || !version) return
    let alive = true
    queueMicrotask(() => {
      if (!alive) return
      setIssues(null)
      setFailed(false)
    })
    fetchJson<{ issues: ReleaseIssue[] }>(`/api/jira/releases/issues?project=${encodeURIComponent(project)}&version=${encodeURIComponent(version)}`)
      .then((r) => alive && setIssues(r?.issues ?? []))
      .catch(() => alive && setFailed(true))
    return () => { alive = false }
  }, [project, version])

  useEffect(() => {
    if (!release) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [release, onClose])

  const groups = useMemo(
    () =>
      STAGES.filter((s) => s.id !== 'done')
        .map((s) => ({ stage: s, items: (issues ?? []).filter((i) => i.stage === s.id) }))
        .filter((g) => g.items.length > 0),
    [issues],
  )

  const { swipeHandlers, swipeStyle } = useSwipeToClose(onClose, !!release)

  if (!release || !mounted) return null
  const pct = release.total > 0 ? Math.round((release.done / release.total) * 100) : 0

  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        {...swipeHandlers}
        style={swipeStyle}
        className="relative flex h-dvh w-full max-w-md flex-col border-l bg-background shadow-xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex items-start justify-between gap-2 border-b px-4 py-3">
          <div className="min-w-0">
            <div className="truncate font-mono text-sm font-bold text-primary">
              {release.project} - {release.version}
            </div>
            <div className="text-xs text-muted-foreground">
              {fmtVN(release.releaseDate)} · {pct}% ({release.done}/{release.total})
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => copyText(buildReleaseSummary(release, vi, issues ?? undefined), vi ? 'Đã copy tóm tắt' : 'Summary copied')}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              <ClipboardCopy className="h-3.5 w-3.5" />
              {vi ? 'Copy tóm tắt' : 'Copy summary'}
            </button>
            <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {failed ? (
            <p className="text-sm text-muted-foreground">{vi ? 'Không tải được danh sách ticket.' : 'Could not load tickets.'}</p>
          ) : !issues ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {vi ? 'Đang tải...' : 'Loading...'}
            </div>
          ) : groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">{vi ? 'Không còn ticket nào chưa xong 🎉' : 'No remaining tickets 🎉'}</p>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">
                {vi ? `Còn ${issues.length} ticket chưa xong` : `${issues.length} tickets remaining`}
              </p>
              {groups.map((g) => (
                <section key={g.stage.id}>
                  <h3 className={cn('mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide', g.stage.text)}>
                    <span className={cn('h-2 w-2 rounded-full', g.stage.bar)} />
                    {g.stage.label[lang]}
                    <span className="font-mono text-muted-foreground">{g.items.length}</span>
                  </h3>
                  <ul className="space-y-1">
                    {g.items.map((i) => (
                      <li key={i.key}>
                        <button
                          type="button"
                          onClick={() => onOpenIssue?.(i.key)}
                          className="flex w-full flex-col gap-0.5 rounded-md border bg-card px-2.5 py-1.5 text-left transition-colors hover:bg-accent"
                        >
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="font-mono font-semibold text-primary">{i.key}</span>
                            {i.blocked && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-red-500/15 px-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
                                <AlertTriangle className="h-2.5 w-2.5" />
                                {vi ? 'Bị chặn' : 'Blocked'}
                              </span>
                            )}
                            {i.overdue && (
                              <span className="rounded bg-orange-500/15 px-1 text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                                {vi ? 'Quá hạn' : 'Overdue'} {fmtVN(i.dueDate)}
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-foreground">{i.summary}</div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {i.status} · {i.assignee === 'Chưa giao' ? (vi ? 'Chưa giao' : 'Unassigned') : i.assignee}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
