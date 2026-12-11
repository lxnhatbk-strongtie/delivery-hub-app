'use client'

import { issueUrl } from '@/lib/stages'
import { cn } from '@/lib/utils'

export function IssueKeyLink({ baseUrl, issueKey, className }: { baseUrl: string; issueKey: string; className?: string }) {
  return (
    <a
      href={issueUrl(baseUrl, issueKey)}
      target="_blank"
      rel="noopener noreferrer"
      className={cn('shrink-0 whitespace-nowrap font-mono text-xs font-semibold text-primary hover:underline', className)}
    >
      {issueKey}
    </a>
  )
}
