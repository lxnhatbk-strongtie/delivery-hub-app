'use client'

import { UserRound } from 'lucide-react'
import { useMe } from '@/components/use-me'
import { useLanguage } from '@/components/language-provider'

export function UserBadge() {
  const me = useMe()
  const { lang } = useLanguage()
  if (!me) return null
  return (
    <div
      title={lang === 'vi' ? `Đang đăng nhập JIRA: ${me}` : `Signed in to JIRA as ${me}`}
      className="flex h-8 max-w-[220px] items-center gap-1.5 rounded-full border bg-primary/10 px-2.5 text-xs font-medium text-primary"
    >
      <UserRound className="h-4 w-4 shrink-0" />
      <span className="truncate">{me}</span>
    </div>
  )
}
