export type FeedbackStatus = 'open' | 'in_dev' | 'done'

export type FeedbackApp = { id: string; name: string; code: string; sheetId: string; url: string; writeStatus: Record<FeedbackStatus, string> }

export const FEEDBACK_STATUSES: { id: FeedbackStatus; label: { vi: string; en: string }; bar: string; text: string; soft: string }[] = [
  { id: 'open', label: { vi: 'Open', en: 'Open' }, bar: 'bg-slate-400', text: 'text-slate-600 dark:text-slate-300', soft: 'bg-slate-500/10 text-slate-600 dark:text-slate-300' },
  { id: 'in_dev', label: { vi: 'In Development', en: 'In Development' }, bar: 'bg-blue-500', text: 'text-blue-600 dark:text-blue-400', soft: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
  { id: 'done', label: { vi: 'Done', en: 'Done' }, bar: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', soft: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
]

export const FEEDBACK_APPS: FeedbackApp[] = []

const DEFAULT_WRITE_STATUS: Record<FeedbackStatus, string> = {
  open: 'Open',
  in_dev: 'In-Progress',
  done: 'Resolved',
}

export function makeFeedbackApp(input: {
  id?: string
  name?: string
  code?: string
  sheetId: string | number
  url?: string
  writeStatus?: Partial<Record<FeedbackStatus, string>>
}): FeedbackApp {
  const sheetId = String(input.sheetId).trim()
  const name = String(input.name ?? '').trim() || `Sheet ${sheetId}`
  const code =
    String(input.code ?? '').trim().toUpperCase() ||
    name.split(/\s+/).map((w) => w[0]).join('').slice(0, 4).toUpperCase() ||
    'SS'
  const rawUrl = String(input.url ?? '').trim()
  let safeUrl = ''
  if (rawUrl) {
    try {
      const u = new URL(rawUrl)
      if (u.protocol === 'https:' || u.protocol === 'http:') safeUrl = u.toString()
    } catch {
      safeUrl = ''
    }
  }
  return {
    id: String(input.id ?? '').trim() || `ss-${sheetId}`,
    name,
    code,
    sheetId,
    url: safeUrl,
    writeStatus: {
      open: input.writeStatus?.open || DEFAULT_WRITE_STATUS.open,
      in_dev: input.writeStatus?.in_dev || DEFAULT_WRITE_STATUS.in_dev,
      done: input.writeStatus?.done || DEFAULT_WRITE_STATUS.done,
    },
  }
}

const DONE = /^(closed|resolved|done|rejected|won'?t do|duplicate|cannot reproduce|complete(d)?|obsolete|ready\s*(to|for)\s*launch)$/i
const IN_DEV = /develop|progress|queued|analy|estimat|ready\s*(to|for)\s*(dev|qa|test|uat)|\bqa\b|test|uat|review/i

export function classifyFeedback(status: string): FeedbackStatus {
  const s = status.trim()
  if (DONE.test(s)) return 'done'
  if (IN_DEV.test(s)) return 'in_dev'
  return 'open'
}
