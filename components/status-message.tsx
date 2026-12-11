'use client'

import Link from 'next/link'
import { AlertTriangle, KeyRound, Loader2, RefreshCw, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api-client'
import { useLanguage } from '@/components/language-provider'

export function LoadingState({ label }: { label?: string }) {
  const { lang } = useLanguage()
  const defaultLabel = lang === 'vi' ? 'Đang tải dữ liệu từ JIRA...' : 'Loading data from JIRA...'
  return (
    <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-lg bg-card p-10 text-sm text-muted-foreground shadow-sm">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
      {label ?? defaultLabel}
    </div>
  )
}

const CODE_MESSAGES_EN: Record<string, string> = {
  NOT_CONFIGURED: 'JIRA API token is not configured. Please open Settings to enter your token.',
  UNAUTHORIZED: 'JIRA authentication failed: email or API token is invalid or expired.',
  FORBIDDEN: 'Your account does not have permission to access this resource in JIRA.',
  NOT_FOUND: 'Data not found in JIRA (project may not exist or you lack permission).',
  RATE_LIMIT: 'JIRA is rate limiting requests. Please try again in a few minutes.',
  NETWORK: 'Could not connect to JIRA (network error).',
  INTERNAL: 'An unexpected error occurred.',
}

export function StatusMessage({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { lang } = useLanguage()
  const err = error instanceof ApiError ? error : null
  const code = err?.code ?? 'ERROR'
  const rawMessage = err?.message ?? (error instanceof Error ? error.message : lang === 'vi' ? 'Đã xảy ra lỗi.' : 'An error occurred.')
  const message = lang === 'en' && CODE_MESSAGES_EN[code] ? CODE_MESSAGES_EN[code] : rawMessage
  const needsSetup = code === 'NOT_CONFIGURED' || code === 'UNAUTHORIZED'
  const Icon = code === 'NOT_CONFIGURED' ? KeyRound : code === 'UNAUTHORIZED' || code === 'FORBIDDEN' ? ShieldAlert : AlertTriangle

  return (
    <div className="flex min-h-[260px] flex-col items-center justify-center gap-4 rounded-lg bg-card p-10 text-center shadow-sm">
      <span className={needsSetup ? 'rounded-full bg-primary/10 p-3 text-primary' : 'rounded-full bg-destructive/10 p-3 text-destructive'}>
        <Icon className="h-6 w-6" />
      </span>
      <div className="max-w-md">
        <h2 className="font-display text-lg font-semibold">
          {code === 'NOT_CONFIGURED'
            ? lang === 'vi' ? 'Cần kết nối JIRA' : 'JIRA Connection Required'
            : lang === 'vi' ? 'Xin lỗi, không tải được dữ liệu' : 'Sorry, failed to load data'}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{message}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {needsSetup && (
          <Button asChild>
            <Link href="/settings"><KeyRound className="mr-2 h-4 w-4" />{lang === 'vi' ? 'Mở trang Cài đặt' : 'Open Settings'}</Link>
          </Button>
        )}
        {onRetry && (
          <Button variant="outline" onClick={onRetry}><RefreshCw className="mr-2 h-4 w-4" />{lang === 'vi' ? 'Thử lại' : 'Retry'}</Button>
        )}
      </div>
    </div>
  )
}
