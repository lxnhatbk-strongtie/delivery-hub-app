'use client'

import { useState } from 'react'
import { Check, ChevronsUpDown, Loader2, Search } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { selectCls, type UserOption } from './shared'

export function AssigneeSelect({
  currentName,
  selectedAccountId,
  users,
  loading,
  disabled,
  vi,
  allowNoChange = false,
  onOpen,
  onSelect,
}: {
  currentName: string
  selectedAccountId?: string
  users: UserOption[] | null
  loading: boolean
  disabled: boolean
  vi: boolean
  allowNoChange?: boolean
  onOpen?: () => void
  onSelect: (value: { kind: 'nochange' } | { kind: 'unassigned' } | { kind: 'user'; user: UserOption }) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (nextOpen) {
      setQuery('')
      onOpen?.()
    }
  }

  const needle = query.trim().toLowerCase()
  const list = users ?? []
  const filtered = needle
    ? list.filter((u) => u.name.toLowerCase().includes(needle) || (u.email?.toLowerCase().includes(needle) ?? false))
    : list
  const unassignedLabel = vi ? 'Chưa giao' : 'Unassigned'
  const showUnassigned = !needle || unassignedLabel.toLowerCase().includes(needle) || 'unassigned'.includes(needle) || 'chưa giao'.includes(needle)

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          title={currentName}
          className={cn(
            selectCls,
            'flex min-w-0 flex-1 items-center justify-between gap-1 text-left',
          )}
        >
          <span className="min-w-0 truncate">{currentName}</span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <div className="relative border-b p-2">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={vi ? 'Tìm tên hoặc email…' : 'Search name or email…'}
            className="w-full rounded-md border bg-background py-1.5 pl-7 pr-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            autoFocus
          />
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          {loading && !users ? (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {vi ? 'Đang tải danh sách…' : 'Loading users…'}
            </div>
          ) : (
            <>
              {allowNoChange && !needle && (
                <button
                  type="button"
                  onClick={() => { onSelect({ kind: 'nochange' }); setOpen(false) }}
                  className={cn(
                    'mb-0.5 flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent',
                    selectedAccountId === '' && 'bg-accent/60 font-medium text-foreground',
                  )}
                >
                  <Check className={cn('h-3.5 w-3.5 shrink-0 text-primary', selectedAccountId !== '' && 'opacity-0')} />
                  <span>{vi ? '— Giữ nguyên —' : '— No change —'}</span>
                </button>
              )}
              {showUnassigned && (
                <button
                  type="button"
                  onClick={() => { onSelect({ kind: 'unassigned' }); setOpen(false) }}
                  className={cn(
                    'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent',
                    (allowNoChange ? selectedAccountId === '__none' : currentName === unassignedLabel) && 'bg-accent/60 font-medium text-foreground',
                  )}
                >
                  <Check className={cn('h-3.5 w-3.5 shrink-0 text-primary', !(allowNoChange ? selectedAccountId === '__none' : currentName === unassignedLabel) && 'opacity-0')} />
                  <span>{unassignedLabel}</span>
                </button>
              )}
              {filtered.map((u) => {
                const isCurrent = allowNoChange ? selectedAccountId === u.accountId : currentName === u.name
                const display = u.email ? `${u.name} (${u.email})` : u.name
                return (
                  <button
                    key={u.accountId}
                    type="button"
                    title={display}
                    onClick={() => { onSelect({ kind: 'user', user: u }); setOpen(false) }}
                    className={cn(
                      'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent',
                      isCurrent && 'bg-accent/60 font-medium',
                    )}
                  >
                    <Check className={cn('h-3.5 w-3.5 shrink-0 text-primary', !isCurrent && 'opacity-0')} />
                    <span className="min-w-0 flex-1 truncate">
                      <span>{u.name}</span>
                      {u.email && <span className="text-muted-foreground"> ({u.email})</span>}
                    </span>
                  </button>
                )
              })}
              {filtered.length === 0 && !showUnassigned && (
                <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                  {vi ? 'Không tìm thấy người làm phù hợp.' : 'No matching assignees.'}
                </p>
              )}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
