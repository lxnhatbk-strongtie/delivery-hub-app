'use client'

import { BellOff, BellRing, Send } from 'lucide-react'
import { toast } from 'sonner'
import { useDesktopNotifications } from '@/lib/desktop-notifications'

export function DesktopNotificationToggle({ vi }: { vi: boolean }) {
  const { status, ready, toggle, sendTest } = useDesktopNotifications(vi)

  if (!ready || status === 'unsupported') return null

  const onToggle = async () => {
    const result = await toggle()
    if (result === 'denied') {
      toast.error(
        vi
          ? 'Trình duyệt đang chặn thông báo. Hãy bật lại quyền Notifications trong biểu tượng ổ khóa trên thanh địa chỉ.'
          : 'Notifications are blocked by your browser. Allow Notifications in site settings.',
      )
    } else if (result === 'disabled') {
      toast.info(vi ? 'Đã tắt thông báo trên máy.' : 'Desktop notifications turned off.')
    }
  }

  return (
    <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2 text-xs">
      <div className="flex min-w-0 items-center gap-1.5">
        {status === 'on' ? (
          <BellRing className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <BellOff className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="truncate font-medium text-foreground">
          {status === 'on'
            ? vi ? 'Thông báo máy: Bật' : 'Desktop alerts: On'
            : status === 'denied'
              ? vi ? 'Thông báo máy: Bị chặn' : 'Desktop alerts: Blocked'
              : vi ? 'Thông báo máy: Tắt' : 'Desktop alerts: Off'}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {status === 'on' && (
          <button
            type="button"
            onClick={sendTest}
            title={vi ? 'Gửi thông báo thử nghiệm' : 'Send test notification'}
            className="inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          >
            <Send className="h-2.5 w-2.5" />
            {vi ? 'Thử' : 'Test'}
          </button>
        )}
        <button
          type="button"
          onClick={() => void onToggle()}
          className={
            status === 'on'
              ? 'rounded border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive'
              : 'rounded bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90'
          }
        >
          {status === 'on'
            ? vi ? 'Tắt' : 'Turn off'
            : vi ? 'Bật' : 'Enable'}
        </button>
      </div>
    </div>
  )
}
