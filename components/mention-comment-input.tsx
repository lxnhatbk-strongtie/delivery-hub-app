'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export type MentionChoice = {
  accountId: string
  name: string
  email?: string
  avatar?: string | null
}

const projectUsersCache = new Map<string, Promise<MentionChoice[]>>()

function loadDefaultUsers(project?: string): Promise<MentionChoice[]> {
  const key = (project ?? '').trim().toUpperCase() || '__default__'
  let p = projectUsersCache.get(key)
  if (!p) {
    const qs = project ? `?project=${encodeURIComponent(project)}` : ''
    p = fetch(`/api/jira/users${qs}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { users: [] }))
      .then((j) => (Array.isArray(j?.users) ? (j.users as MentionChoice[]) : []))
      .catch(() => {
        projectUsersCache.delete(key)
        return []
      })
    projectUsersCache.set(key, p)
  }
  return p
}

function findMentionTrigger(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at === -1) return null
  if (at > 0 && !/\s/.test(before[at - 1])) return null
  const query = before.slice(at + 1)
  if (query.length > 40 || /[\r\n]/.test(query)) return null
  return { start: at, query }
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?'
}

export function MentionCommentInput({
  value,
  onChange,
  onMentionAdded,
  onEnterSubmit,
  disabled,
  placeholder,
  className,
  project,
  vi,
  focusTrigger,
}: {
  value: string
  onChange: (next: string) => void
  onMentionAdded: (user: { accountId: string; name: string }) => void
  onEnterSubmit?: () => void
  disabled?: boolean
  placeholder?: string
  className?: string
  project?: string
  vi: boolean
  focusTrigger?: number
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const [trigger, setTrigger] = useState<{ start: number; end: number; query: string } | null>(null)
  const [defaultUsers, setDefaultUsers] = useState<MentionChoice[]>([])
  const [remote, setRemote] = useState<{ q: string; users: MentionChoice[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const [rect, setRect] = useState<{ left: number; top: number; bottom: number; width: number } | null>(null)
  const [pendingCaret, setPendingCaret] = useState<number | null>(null)

  useEffect(() => {
    if (pendingCaret === null) return
    const el = inputRef.current
    if (el) {
      el.focus()
      el.setSelectionRange(pendingCaret, pendingCaret)
    }
    queueMicrotask(() => setPendingCaret(null))
  }, [pendingCaret])

  useEffect(() => {
    if (!focusTrigger) return
    const el = inputRef.current
    if (el) {
      el.focus()
      const end = el.value.length
      el.setSelectionRange(end, end)
    }
  }, [focusTrigger])

  const open = trigger !== null

  const updateRect = () => {
    const el = inputRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setRect({ left: r.left, top: r.top, bottom: r.bottom, width: Math.max(r.width, 260) })
  }

  useEffect(() => {
    if (!open) return
    updateRect()
    const onScrollOrResize = () => updateRect()
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    let alive = true
    queueMicrotask(() => { if (alive) setLoading(defaultUsers.length === 0) })
    loadDefaultUsers(project)
      .then((users) => { if (alive) setDefaultUsers(users) })
      .finally(() => { if (alive && !trigger?.query.trim()) setLoading(false) })
    return () => { alive = false }
  }, [open, project, defaultUsers.length, trigger?.query])

  const query = trigger?.query.trim() ?? ''

  useEffect(() => {
    if (!open || !query) return
    let alive = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      const params = new URLSearchParams({ q: query })
      if (project) params.set('project', project)
      fetch(`/api/jira/users?${params.toString()}`, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : { users: [] }))
        .then((j) => {
          if (alive) setRemote({ q: query, users: Array.isArray(j?.users) ? (j.users as MentionChoice[]) : [] })
        })
        .catch(() => { if (alive) setRemote({ q: query, users: [] }) })
        .finally(() => { if (alive) setLoading(false) })
    }, 180)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [open, query, project])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!inputRef.current?.contains(target) && !popupRef.current?.contains(target)) {
        setTrigger(null)
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [open])

  const users = useMemo(() => {
    const needle = query.toLowerCase()
    const map = new Map<string, MentionChoice>()
    const remoteList = remote?.q === query ? remote.users : []
    for (const u of remoteList) map.set(u.accountId, u)
    for (const u of defaultUsers) {
      if (map.has(u.accountId)) continue
      if (!needle || u.name.toLowerCase().includes(needle) || (u.email?.toLowerCase().includes(needle) ?? false)) {
        map.set(u.accountId, u)
      }
    }
    return Array.from(map.values()).slice(0, 12)
  }, [defaultUsers, remote, query])

  const safeIdx = Math.min(activeIdx, Math.max(0, users.length - 1))

  const syncTrigger = (nextValue: string, caret: number | null) => {
    const pos = caret ?? nextValue.length
    const hit = findMentionTrigger(nextValue, pos)
    if (hit) {
      setTrigger({ start: hit.start, end: pos, query: hit.query })
      setActiveIdx(0)
      updateRect()
    } else {
      setTrigger(null)
    }
  }

  const pickUser = (u: MentionChoice) => {
    if (!trigger) return
    const insertion = `@${u.name} `
    const next = value.slice(0, trigger.start) + insertion + value.slice(trigger.end)
    onChange(next)
    onMentionAdded({ accountId: u.accountId, name: u.name })
    setTrigger(null)
    setPendingCaret(trigger.start + insertion.length)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIdx((i) => (users.length ? (i + 1) % users.length : 0))
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIdx((i) => (users.length ? (i - 1 + users.length) % users.length : 0))
        return
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && users[safeIdx]) {
        e.preventDefault()
        pickUser(users[safeIdx])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setTrigger(null)
        return
      }
    } else if (e.key === 'Enter' && onEnterSubmit) {
      e.preventDefault()
      onEnterSubmit()
    }
  }

  const showAbove = rect ? rect.bottom + 240 > window.innerHeight && rect.top > 240 : false
  const clampedLeft = rect ? Math.min(rect.left, Math.max(8, window.innerWidth - Math.min(rect.width, 320) - 8)) : 0
  const popupWidth = rect ? Math.min(Math.max(rect.width, 260), 320) : 280

  return (
    <>
      <input
        ref={inputRef}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        className={className}
        onChange={(e) => {
          onChange(e.target.value)
          syncTrigger(e.target.value, e.target.selectionStart)
        }}
        onClick={(e) => syncTrigger(value, (e.target as HTMLInputElement).selectionStart)}
        onKeyUp={(e) => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
            syncTrigger(value, (e.target as HTMLInputElement).selectionStart)
          }
        }}
        onKeyDown={onKeyDown}
      />
      {open && rect && typeof document !== 'undefined' && createPortal(
        <div
          ref={popupRef}
          style={{
            position: 'fixed',
            left: clampedLeft,
            width: popupWidth,
            ...(showAbove ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
          }}
          className="z-[70] overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-xl"
        >
          <div className="flex items-center justify-between border-b bg-muted/40 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            <span>{vi ? 'Nhắc tên trên JIRA' : 'Mention on JIRA'}</span>
            {loading && <Loader2 className="h-3 w-3 animate-spin" />}
          </div>
          <div className="max-h-56 overflow-y-auto p-1">
            {users.length === 0 ? (
              <div className="px-2.5 py-3 text-center text-xs text-muted-foreground">
                {loading
                  ? (vi ? 'Đang tìm người dùng JIRA...' : 'Searching JIRA users...')
                  : (vi ? 'Không tìm thấy người dùng phù hợp.' : 'No matching JIRA users.')}
              </div>
            ) : (
              users.map((u, i) => (
                <button
                  key={u.accountId}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    pickUser(u)
                  }}
                  onMouseEnter={() => setActiveIdx(i)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
                    i === safeIdx ? 'bg-primary/10 text-primary' : 'hover:bg-accent',
                  )}
                >
                  {u.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={u.avatar} alt={u.name} className="h-5 w-5 shrink-0 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary">
                      {initials(u.name)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-foreground">{u.name}</span>
                    {u.email && <span className="block truncate text-[10px] text-muted-foreground">{u.email}</span>}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
