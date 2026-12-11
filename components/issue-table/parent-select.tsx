'use client'

import { useEffect, useState } from 'react'
import { Check, ChevronsUpDown, Loader2, Search, X } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { formatParentLabel, selectCls, type ParentOption } from './shared'

const PARENT_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i

export function ParentSelect({
  value,
  options,
  loading,
  disabled,
  vi,
  project,
  excludeKey,
  isSubtask,
  allowNoChange = false,
  isCleared = false,
  onOpen,
  onSelect,
  onNoChange,
}: {
  value?: ParentOption | null
  options: ParentOption[] | null
  loading: boolean
  disabled: boolean
  vi: boolean
  project?: string
  excludeKey?: string
  isSubtask?: boolean
  allowNoChange?: boolean
  isCleared?: boolean
  onOpen?: () => void
  onSelect: (next: ParentOption | null) => void
  onNoChange?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [remote, setRemote] = useState<{ q: string; items: ParentOption[] } | null>(null)
  const [searching, setSearching] = useState(false)

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (nextOpen) {
      setQuery('')
      setRemote(null)
      onOpen?.()
    }
  }

  const trimmed = query.trim()

  useEffect(() => {
    if (!open || trimmed.length < 2) return
    let alive = true
    const timer = window.setTimeout(() => {
      setSearching(true)
      const params = new URLSearchParams({ q: trimmed })
      if (project) params.set('project', project)
      if (excludeKey) params.set('exclude', excludeKey)
      if (isSubtask) params.set('subtask', '1')
      fetch(`/api/jira/parents?${params.toString()}`, { cache: 'no-store' })
        .then(async (res) => {
          const j = await res.json().catch(() => ({}))
          if (!res.ok) return []
          return Array.isArray(j?.parents) ? (j.parents as ParentOption[]) : []
        })
        .then((items) => { if (alive) setRemote({ q: trimmed, items }) })
        .catch(() => { if (alive) setRemote({ q: trimmed, items: [] }) })
        .finally(() => { if (alive) setSearching(false) })
    }, 250)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [open, trimmed, project, excludeKey, isSubtask])

  const isSearching = open && trimmed.length >= 2 && searching
  const needle = trimmed.toLowerCase()
  const baseList = options ?? []
  const localFiltered = needle
    ? baseList.filter((p) => p.key.toLowerCase().includes(needle) || p.summary.toLowerCase().includes(needle))
    : baseList

  const remoteItems = remote?.q === trimmed ? remote.items : []
  const mergedMap = new Map<string, ParentOption>()
  for (const p of remoteItems) mergedMap.set(p.key, p)
  for (const p of localFiltered) if (!mergedMap.has(p.key)) mergedMap.set(p.key, p)
  const filtered = Array.from(mergedMap.values())

  const customKey =
    PARENT_KEY_RE.test(trimmed) && !filtered.some((p) => p.key.toUpperCase() === trimmed.toUpperCase())
      ? trimmed.toUpperCase()
      : null

  const triggerTitle = isCleared
    ? (vi ? 'Bỏ Parent' : 'Clear Parent')
    : value?.key
      ? formatParentLabel(value)
      : allowNoChange
        ? (vi ? '— Giữ nguyên —' : '— No change —')
        : (vi ? 'Chọn Parent' : 'Select Parent')

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          title={triggerTitle}
          className={cn(
            selectCls,
            'flex min-w-0 flex-1 items-center justify-between gap-1 text-left',
          )}
        >
          <span className="min-w-0 truncate">
            {isCleared ? (
              <span className="text-destructive">{vi ? 'Bỏ Parent' : 'Clear Parent'}</span>
            ) : value?.key ? (
              <>
                <span className="font-mono font-medium text-primary">[{value.key}]</span>
                {value.summary ? ` ${value.summary}` : ''}
              </>
            ) : (
              <span className="text-muted-foreground">{allowNoChange ? (vi ? '— Giữ nguyên —' : '— No change —') : '—'}</span>
            )}
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <div className="relative border-b p-2">
          {isSearching ? (
            <Loader2 className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : (
            <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          )}
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={vi ? 'Tìm key/dự án/tiêu đề parent…' : 'Search parent key, project, or summary…'}
            className="w-full rounded-md border bg-background py-1.5 pl-7 pr-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            autoFocus
          />
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          {loading && !options ? (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {vi ? 'Đang tải danh sách parent…' : 'Loading parents…'}
            </div>
          ) : (
            <>
              {allowNoChange && !trimmed && (
                <button
                  type="button"
                  onClick={() => { onNoChange?.(); setOpen(false) }}
                  className={cn(
                    'mb-0.5 flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent',
                    !value?.key && !isCleared && 'bg-accent/60 font-medium text-foreground',
                  )}
                >
                  <Check className={cn('h-3.5 w-3.5 shrink-0 text-primary', (value?.key || isCleared) && 'opacity-0')} />
                  <span>{vi ? '— Giữ nguyên —' : '— No change —'}</span>
                </button>
              )}
              {(allowNoChange || value?.key) && !trimmed && (
                <button
                  type="button"
                  onClick={() => { onSelect(null); setOpen(false) }}
                  className={cn(
                    'mb-0.5 flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent hover:text-destructive',
                    isCleared && 'bg-accent/60 font-medium text-destructive',
                  )}
                >
                  <X className="h-3.5 w-3.5 shrink-0" />
                  <span>{vi ? 'Bỏ Parent' : 'Clear Parent'}</span>
                </button>
              )}
              {filtered.map((p) => {
                const isCurrent = !isCleared && value?.key === p.key
                return (
                  <button
                    key={p.key}
                    type="button"
                    title={formatParentLabel(p)}
                    onClick={() => { if (!isCurrent) onSelect(p); setOpen(false) }}
                    className={cn(
                      'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent',
                      isCurrent && 'bg-accent/60 font-medium',
                    )}
                  >
                    <Check className={cn('h-3.5 w-3.5 shrink-0 text-primary', !isCurrent && 'opacity-0')} />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-mono font-medium text-primary">[{p.key}]</span>
                      {p.summary ? ` ${p.summary}` : ''}
                    </span>
                  </button>
                )
              })}
              {customKey && (
                <button
                  type="button"
                  onClick={() => { onSelect({ key: customKey, summary: '' }); setOpen(false) }}
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-primary hover:bg-accent"
                >
                  <span className="truncate">
                    {vi ? `Gán parent [${customKey}]` : `Set parent [${customKey}]`}
                  </span>
                </button>
              )}
              {filtered.length === 0 && !customKey && !isSearching && (
                <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                  {vi ? 'Không tìm thấy ticket parent phù hợp.' : 'No matching parent tickets.'}
                </p>
              )}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
