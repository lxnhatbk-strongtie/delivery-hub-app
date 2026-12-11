'use client'

import { ArrowUpCircle, Bookmark, Bug, CheckSquare, GitBranch, Zap } from 'lucide-react'
import { Lang } from '@/components/language-provider'
import { STAGES, Stage, statusColor } from '@/lib/stages'
import { cn } from '@/lib/utils'

export function StageBadge({ stage, status, lang }: { stage: Stage; status?: string; lang: Lang }) {
  const s = STAGES.find((x) => x.id === stage) ?? STAGES[0]
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide', status ? statusColor(status) : s.soft)} title={s.label[lang]}>
      {status || s.label[lang]}
    </span>
  )
}

export function TypeIcon({ type }: { type?: string }) {
  const t = (type ?? '').toLowerCase()
  const [Icon, color] = /bug|defect/.test(t) ? [Bug, 'bg-red-500']
    : /epic/.test(t) ? [Zap, 'bg-purple-500']
    : /sub/.test(t) ? [GitBranch, 'bg-sky-500']
    : /story/.test(t) ? [Bookmark, 'bg-emerald-500']
    : /improve|enhance/.test(t) ? [ArrowUpCircle, 'bg-green-600']
    : /feature|task/.test(t) ? [CheckSquare, 'bg-green-500']
    : [CheckSquare, 'bg-blue-500']
  return (
    <span title={type || 'Issue'} className={cn('inline-flex h-4 w-4 items-center justify-center rounded-[3px] text-white', color)}>
      <Icon className="h-3 w-3" aria-label={type || 'Issue'} />
    </span>
  )
}
