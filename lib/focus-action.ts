import type { FocusLastAction } from '@/app/api/jira/in-focus/route'
import type { Lang } from '@/components/language-provider'

export function formatFocusAction(action: FocusLastAction | null | undefined, lang: Lang): string {
  if (!action) return ''
  const vi = lang === 'vi'
  const detail = (action.detail ?? '').trim()
  switch (action.type) {
    case 'comment':
      return detail
        ? (vi ? `Đã bình luận: "${detail}"` : `Commented: "${detail}"`)
        : (vi ? 'Đã bình luận' : 'Commented')
    case 'status':
      return detail
        ? (vi ? `Đổi trạng thái → ${detail}` : `Moved → ${detail}`)
        : (vi ? 'Đổi trạng thái' : 'Changed status')
    case 'worklog':
      return detail
        ? (vi ? `Log work ${detail}` : `Logged ${detail}`)
        : (vi ? 'Đã log work' : 'Logged work')
    case 'assignee':
      return detail
        ? (vi ? `Chuyển người làm → ${detail}` : `Reassigned → ${detail}`)
        : (vi ? 'Bỏ gán người làm' : 'Unassigned')
    case 'update':
      return detail
        ? (vi ? `Cập nhật ${detail}` : `Updated ${detail}`)
        : (vi ? 'Đã cập nhật' : 'Updated ticket')
    case 'created':
      return vi ? 'Đã tạo ticket' : 'Created ticket'
    case 'assigned':
      return vi ? 'Đang giao cho bạn' : 'Assigned to you'
    case 'prev_assigned':
      return vi ? 'Từng giao cho bạn' : 'Previously assigned'
  }
}
