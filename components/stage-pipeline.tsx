'use client'

import { CountFlash } from '@/components/count-flash'
import { Lang } from '@/components/language-provider'
import { STAGES, Stage, StageCounts, pctOf, totalOf } from '@/lib/stages'
import { cn } from '@/lib/utils'

export function StageBar({ counts, className }: { counts: StageCounts; className?: string }) {
  const total = totalOf(counts)
  return (
    <div className={cn('flex h-2 overflow-hidden rounded-full bg-muted', className)} role="img" aria-label="status pipeline">
      {STAGES.map((s) => (
        <div key={s.id} className={cn(s.bar, 'transition-all duration-slow')} style={{ width: total ? `${(counts[s.id] / total) * 100}%` : '0%' }} />
      ))}
    </div>
  )
}

export function StagePipeline({
  counts, lang, compact = false, active, onSelect,
}: {
  counts: StageCounts
  lang: Lang
  compact?: boolean
  active?: Stage
  onSelect?: (s: Stage) => void
}) {
  const total = totalOf(counts)
  const locale = lang === 'vi' ? 'vi-VN' : 'en-US'
  const peak = Math.max(0, ...STAGES.filter((s) => s.id !== 'done').map((s) => counts[s.id] ?? 0))
  const heatOf = (id: Stage, n: number) => (id === 'done' || !peak || !n ? 0 : 0.08 + 0.32 * (n / peak) * Math.min(1, peak / 5))
  return (
    <div className="space-y-2">
      <StageBar counts={counts} className={compact ? 'h-2' : 'h-3'} />
      <div className={cn('grid gap-1.5', compact ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-8')}>
        {STAGES.map((s) => {
          const n = counts[s.id] ?? 0
          const Comp = onSelect ? 'button' : 'div'
          const heat = heatOf(s.id, n)
          const hot = heat > 0 && n === peak
          return (
            <Comp
              key={s.id}
              {...(onSelect ? { type: 'button' as const, onClick: () => onSelect(s.id), 'aria-pressed': active === s.id } : {})}
              title={hot ? `${s.hint[lang]} · ${lang === 'vi' ? 'Nhiều ticket nhất trong các bước đang làm' : 'Most tickets among in-progress steps'}` : s.hint[lang]}
              className={cn(
                'relative overflow-hidden rounded-md text-left transition-all duration-200',
                compact ? 'px-2 py-1.5' : 'px-3 py-2.5',
                active === s.id ? cn('-translate-y-0.5 shadow-md ring-2 ring-current', s.soft) : 'bg-muted/60',
                onSelect && active !== s.id && 'hover:-translate-y-0.5 hover:bg-accent hover:shadow-sm',
                onSelect && active && active !== s.id && 'opacity-60 hover:opacity-100',
                onSelect && 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              )}
            >
              {heat > 0 && <span aria-hidden className={cn('pointer-events-none absolute inset-0 transition-opacity duration-300', s.bar)} style={{ opacity: heat }} />}
              {active === s.id && <span className={cn('absolute inset-x-0 bottom-0 h-1', s.bar)} />}
              <div className="relative flex items-center gap-1.5">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', s.bar)} />
                <span className={cn('truncate', active === s.id ? 'font-semibold text-foreground' : 'text-muted-foreground', compact ? 'text-[10px]' : 'text-xs')}>{s.label[lang]}</span>
              </div>
              <div className="relative mt-0.5 flex items-baseline gap-1.5">
                <CountFlash value={n} className={cn('rounded font-mono font-extrabold leading-none tracking-tight', n === 0 ? 'text-muted-foreground/50' : s.text, compact ? 'text-xl' : 'text-4xl')}>{n.toLocaleString(locale)}</CountFlash>
                <span className={cn('font-mono text-muted-foreground', compact ? 'text-[10px]' : 'text-xs')}>{pctOf(n, total)}%</span>
              </div>
            </Comp>
          )
        })}
      </div>
    </div>
  )
}
