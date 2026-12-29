'use client'

import { AlertCircle, BarChart3, Lock, ShieldCheck } from 'lucide-react'
import { useLanguage } from '@/components/language-provider'

const ERROR_MESSAGES: Record<string, { vi: string; en: string }> = {
  not_allowed: {
    vi: 'Email Google này không nằm trong danh sách ALLOWED_EMAILS được phép truy cập.',
    en: 'This Google account is not in the ALLOWED_EMAILS allowlist.',
  },
  invalid_state: {
    vi: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.',
    en: 'Login session state was invalid or expired. Please try again.',
  },
  access_denied: {
    vi: 'Bạn đã hủy đăng nhập Google.',
    en: 'Google sign-in was cancelled.',
  },
  not_configured: {
    vi: 'Server chưa cấu hình đủ biến môi trường Google Sign-In (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SECRET, ALLOWED_EMAILS).',
    en: 'Server is missing required Google Sign-In environment variables (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SECRET, ALLOWED_EMAILS).',
  },
  auth_failed: {
    vi: 'Xác thực Google thất bại. Vui lòng kiểm tra cấu hình OAuth hoặc thử lại.',
    en: 'Google authentication failed. Please check OAuth configuration or try again.',
  },
}

export function LoginClient({ error, configured }: { error: string | null; configured: boolean }) {
  const { lang, setLang } = useLanguage()
  const vi = lang === 'vi'
  const errMsg = error ? (ERROR_MESSAGES[error]?.[lang] ?? ERROR_MESSAGES.auth_failed[lang]) : null

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-orange-600 text-primary-foreground shadow-sm dark:from-[#537FC4] dark:to-[#3A62A8] dark:text-white">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div className="leading-tight">
              <div className="font-display text-base font-bold tracking-tight">Delivery Hub</div>
              <div className="text-[11px] text-muted-foreground">JIRA · Smartsheet</div>
            </div>
          </div>
          <div className="inline-flex rounded-md border bg-muted/50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setLang('vi')}
              className={`rounded px-2 py-0.5 font-medium transition-colors ${vi ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              VI
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`rounded px-2 py-0.5 font-medium transition-colors ${!vi ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              EN
            </button>
          </div>
        </div>

        <div className="mt-6 space-y-1.5">
          <h1 className="font-display text-xl font-semibold tracking-tight">
            {vi ? 'Đăng nhập để tiếp tục' : 'Sign in to continue'}
          </h1>
          <p className="text-sm text-muted-foreground">
            {vi
              ? 'Chỉ tài khoản Google được cấp phép mới có thể truy cập bảng điều khiển này.'
              : 'Only authorized Google accounts can access this workspace.'}
          </p>
        </div>

        {errMsg && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errMsg}</span>
          </div>
        )}

        <div className="mt-6">
          <a
            href={configured ? '/api/auth/google/login' : undefined}
            aria-disabled={!configured}
            className={`inline-flex h-10 w-full items-center justify-center gap-2.5 rounded-md border bg-background px-4 text-sm font-medium text-foreground shadow-sm transition-colors ${
              configured
                ? 'hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                : 'pointer-events-none opacity-50'
            }`}
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45c-.28 1.49-1.12 2.75-2.38 3.6v2.99h3.85c2.25-2.07 3.57-5.12 3.57-8.62z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.85-2.99c-1.07.72-2.44 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.28v3.08C3.25 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.25 14.28A7.2 7.2 0 0 1 4.87 12c0-.79.14-1.56.38-2.28V6.64H1.28A11.98 11.98 0 0 0 0 12c0 1.94.46 3.78 1.28 5.36l3.97-3.08z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.7 1.28 6.64l3.97 3.08c.95-2.85 3.61-4.97 6.75-4.97z"
              />
            </svg>
            {vi ? 'Tiếp tục với Google' : 'Continue with Google'}
          </a>
        </div>

        <div className="mt-6 space-y-2 border-t pt-4 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              {vi
                ? 'Phiên đăng nhập được ký HMAC-SHA256 & lưu HttpOnly cookie.'
                : 'Session signed with HMAC-SHA256 in an HttpOnly cookie.'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span>
              {vi
                ? 'API token JIRA & Smartsheet chỉ đọc từ GCP Secret Manager.'
                : 'JIRA & Smartsheet tokens are read-only from GCP Secret Manager.'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
