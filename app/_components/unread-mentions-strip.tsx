'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, AtSign, CheckCheck } from 'lucide-react'
import type { Lang } from '@/components/language-provider'
import { TypeIcon } from '@/components/issue-badges'
import { useMentionSeen } from '@/components/use-mention-seen'
import { fetchJson } from '@/lib/api-client'
import {
  groupMentionsByIssue,
  isMentionGroupUnread,
  type Mention,
  type MentionGroup,
} from '@/lib/mention-notifications'

export function UnreadMentionsStrip({
  lang,
  onOpenIssue,
}: {
  lang: Lang
  onOpenIssue: (key: string) => void
}) {
  const vi = lang === 'vi'
  const [mentions, setMentions] = useState<Mention[]>([])
  const { seen, ready, markRead } = useMentionSeen()

  useEffect(() => {
    let alive = true
    fetchJson<{ mentions: Mention[] }>('/api/jira/mentions')
      .then((res) => { if (alive) setMentions(res?.mentions ?? []) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  const unreadGroups = useMemo(() => {
    if (!ready) return [] as MentionGroup[]
    return groupMentionsByIssue(mentions).filter((g) => isMentionGroupUnread(g, seen))
  }, [mentions, seen, ready])

  if (unreadGroups.length === 0) return null

  return (
    <section className="rounded-lg border border-primary/25 bg-card p-4 shadow-sm">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-sm font-semibold">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/10 text-primary">
            <AtSign className="h-3.5 w-3.5" />
          </span>
          {vi ? `Cần chú ý · ${unreadGroups.length} @Mentions chưa đọc` : `Needs attention · ${unreadGroups.length} unread @Mentions`}
        </h2>
        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={() => markRead(mentions)}
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            {vi ? 'Đánh dấu đã đọc' : 'Mark all read'}
          </button>
          <Link href="/my-work" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            {vi ? 'Mở hộp thư' : 'Open Inbox'} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
      <ul className="divide-y">
        {unreadGroups.slice(0, 4).map((group) => {
          const m = group.latest
          return (
            <li key={group.key}>
              <button
                type="button"
                onClick={() => {
                  markRead(group.mentions)
                  onOpenIssue(m.key)
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-xs transition-colors hover:bg-accent"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                <span className="shrink-0"><TypeIcon type={m.issueType} /></span>
                <span className="shrink-0 font-mono font-semibold text-primary">{m.key}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  <span className="font-medium text-foreground">{m.author}:</span> {m.text || m.summary}
                </span>
                {group.count > 1 && (
                  <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    ×{group.count}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
