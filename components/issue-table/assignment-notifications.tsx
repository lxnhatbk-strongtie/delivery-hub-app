'use client'

import { useEffect, useRef, useState } from 'react'
import { Bell, BellRing, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { issueUrl } from '@/lib/stages'
import { cn } from '@/lib/utils'

export function AssignmentNotifications({ vi, baseUrl }: { vi: boolean; baseUrl: string }) {
  const [enabled, setEnabled] = useState(false)
  const [ready, setReady] = useState(false)
  const seen = useRef(new Set<string>())
  const initialized = useRef(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setEnabled(window.localStorage.getItem('jira-assignment-notifications') === 'on')
      setReady(true)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!ready || !enabled) return
    let alive = true
    const poll = async () => {
      try {
        const res = await fetch('/api/jira/my-assignments', { cache: 'no-store' })
        const data = await res.json().catch(() => ({})) as { issues?: { key: string; summary: string; project: string }[]; error?: string }
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
        if (!alive) return
        for (const issue of data.issues ?? []) {
          if (initialized.current && !seen.current.has(issue.key) && 'Notification' in window && Notification.permission === 'granted') {
            const notification = new Notification(vi ? 'Issue mới được giao cho bạn' : 'New issue assigned to you', {
              body: `${issue.key} · ${issue.summary}`,
              tag: `jira-assignment-${issue.key}`,
            })
            notification.onclick = () => {
              window.focus()
              const url = issueUrl(baseUrl, issue.key)
              if (url !== '#') window.open(url, '_blank', 'noopener,noreferrer')
              notification.close()
            }
          }
          seen.current.add(issue.key)
        }
        initialized.current = true
      } catch {
        // Keep polling quietly; transient Jira/network errors should not spam notifications.
      }
    }
    void poll()
    const timer = window.setInterval(poll, 60_000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [enabled, ready, vi, baseUrl])

  const toggle = async () => {
    if (enabled) {
      window.localStorage.removeItem('jira-assignment-notifications')
      setEnabled(false)
      toast.success(vi ? 'Đã tắt thông báo giao issue' : 'Assignment notifications turned off')
      return
    }
    if (!('Notification' in window)) {
      toast.error(vi ? 'Trình duyệt này không hỗ trợ thông báo.' : 'This browser does not support notifications.')
      return
    }
    setBusy(true)
    try {
      let permission = Notification.permission
      if (permission === 'default') permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        toast.error(vi ? 'Bạn cần cho phép thông báo trong trình duyệt.' : 'Allow browser notifications to enable alerts.')
        return
      }
      const res = await fetch('/api/jira/my-assignments', { cache: 'no-store' })
      const data = await res.json().catch(() => ({})) as { issues?: { key: string }[]; error?: string }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      seen.current = new Set((data.issues ?? []).map((issue) => issue.key))
      initialized.current = true
      window.localStorage.setItem('jira-assignment-notifications', 'on')
      setEnabled(true)
      toast.success(vi ? 'Đã bật thông báo. Theo dõi khi trang này đang mở.' : 'Notifications enabled. Keep this page open to monitor Jira.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'JIRA error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" onClick={toggle} disabled={busy || !ready}
      title={enabled ? (vi ? 'Tắt thông báo khi issue được giao cho bạn' : 'Turn off assignment notifications') : (vi ? 'Bật thông báo khi issue mới được giao cho bạn' : 'Enable alerts for newly assigned issues')}
      className={cn('inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-md border px-2.5 font-medium transition-colors hover:bg-muted disabled:opacity-50', enabled && 'border-primary bg-primary/10 text-primary')}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : enabled ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
      {enabled ? (vi ? 'Đang nhận thông báo' : 'Notifications on') : (vi ? 'Thông báo giao việc' : 'Assignment alerts')}
    </button>
  )
}
