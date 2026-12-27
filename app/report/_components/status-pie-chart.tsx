'use client'

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { PieChart as PieChartIcon } from 'lucide-react'
import { Lang } from '@/components/language-provider'
import { STAGES, STAGE_HEX, Stage, StageCounts, pctOf, totalOf } from '@/lib/stages'
import { cn } from '@/lib/utils'

type Slice = {
  id: Stage
  name: string
  value: number
  pct: number
  color: string
}

export function StatusPieChart({
  counts,
  lang,
  active,
  onSelect,
  collapsible,
}: {
  counts: StageCounts
  lang: Lang
  active?: Stage
  onSelect?: (stage: Stage) => void
  collapsible?: (body: React.ReactNode, header: React.ReactNode) => React.ReactNode
}) {
  const vi = lang === 'vi'
  const locale = vi ? 'vi-VN' : 'en-US'
  const total = totalOf(counts)

  const slices: Slice[] = STAGES.map((s) => ({
    id: s.id,
    name: s.label[lang],
    value: counts[s.id] ?? 0,
    pct: pctOf(counts[s.id] ?? 0, total),
    color: STAGE_HEX[s.id],
  })).filter((s) => s.value > 0)

  const header = (
    <h2 className="flex items-center gap-2 font-display text-base font-semibold">
      <span className="rounded-md bg-primary/10 p-1.5 text-primary">
        <PieChartIcon className="h-4 w-4" />
      </span>
      {vi ? 'Phân bổ theo trạng thái' : 'Issues by Status'}
    </h2>
  )

  const body =
    total === 0 ? (
      <p className="py-12 text-center text-sm text-muted-foreground">{vi ? 'Không có dữ liệu.' : 'No data.'}</p>
    ) : (
      <div className="flex flex-col gap-3">
        <div className="relative h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={slices}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius="54%"
                outerRadius="86%"
                paddingAngle={slices.length > 1 ? 2 : 0}
                stroke="hsl(var(--card))"
                strokeWidth={2}
                onClick={(entry: Slice) => onSelect?.(entry.id)}
                className={onSelect ? 'cursor-pointer' : undefined}
              >
                {slices.map((slice) => (
                  <Cell
                    key={slice.id}
                    fill={slice.color}
                    fillOpacity={active && active !== slice.id ? 0.85 : 1}
                  />
                ))}
              </Pie>
              <Tooltip
                formatter={(value, name, item) => {
                  const pct = (item?.payload as Slice | undefined)?.pct ?? 0
                  return [`${Number(value).toLocaleString(locale)} (${pct}%)`, String(name)]
                }}
                contentStyle={{
                  background: 'hsl(var(--popover))',
                  color: 'hsl(var(--popover-foreground))',
                  border: '1px solid hsl(var(--border))',
                  borderRadius: 8,
                  fontSize: 12,
                }}
                itemStyle={{ color: 'hsl(var(--popover-foreground))' }}
                labelStyle={{ color: 'hsl(var(--popover-foreground))' }}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono text-2xl font-bold leading-none">{total.toLocaleString(locale)}</span>
            <span className="mt-1 text-xs text-muted-foreground">{vi ? 'tổng issue' : 'total issues'}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {STAGES.map((s) => {
            const count = counts[s.id] ?? 0
            const pct = pctOf(count, total)
            const isSelected = active === s.id
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelect?.(s.id)}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors',
                  onSelect && 'hover:bg-muted/70',
                  isSelected && 'bg-muted font-semibold ring-1 ring-border',
                  count === 0 && 'opacity-45',
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STAGE_HEX[s.id] }} />
                  <span className="truncate">{s.label[lang]}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  <span className="font-semibold text-foreground">{count.toLocaleString(locale)}</span> ({pct}%)
                </span>
              </button>
            )
          })}
        </div>
      </div>
    )

  return (
    <>
      {collapsible ? (
        collapsible(body, header)
      ) : (
        <section className="print-card rounded-lg bg-card p-5 shadow-sm">
          {header}
          <div className="pt-3">{body}</div>
        </section>
      )}
    </>
  )
}
