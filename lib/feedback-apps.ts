export type FeedbackStatus = 'open' | 'in_dev' | 'done'

export type FeedbackApp = { id: string; name: string; code: string; sheetId: number; url: string; writeStatus: Record<FeedbackStatus, string> }

export const FEEDBACK_STATUSES: { id: FeedbackStatus; label: { vi: string; en: string }; bar: string; text: string; soft: string }[] = [
  { id: 'open', label: { vi: 'Open', en: 'Open' }, bar: 'bg-slate-400', text: 'text-slate-600 dark:text-slate-300', soft: 'bg-slate-500/10 text-slate-600 dark:text-slate-300' },
  { id: 'in_dev', label: { vi: 'In Development', en: 'In Development' }, bar: 'bg-blue-500', text: 'text-blue-600 dark:text-blue-400', soft: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
  { id: 'done', label: { vi: 'Done', en: 'Done' }, bar: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', soft: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
]

export const FEEDBACK_APPS: FeedbackApp[] = [
  { id: 'fd', name: 'Fastener Designer', code: 'FD', sheetId: 1009318691661700, url: 'https://app.strongtie.com/fd/', writeStatus: { open: 'Open', in_dev: 'In Development', done: 'Resolved' } },
  { id: 'rws', name: 'Roof-to-Wall Selector', code: 'RWS', sheetId: 6844029628376964, url: 'https://app.strongtie.com/rws', writeStatus: { open: 'Open', in_dev: 'In-Progress', done: 'Resolved' } },
  { id: 'pbs', name: 'Post-to-Beam Selector', code: 'PBS', sheetId: 1272982522881924, url: 'https://app.strongtie.com/pbs', writeStatus: { open: 'Open', in_dev: 'In-Progress', done: 'Resolved' } },
  { id: 'pfd', name: 'Post-to-Foundation Designer', code: 'PFD', sheetId: 1321178162849668, url: 'https://app.strongtie.com/pfd', writeStatus: { open: 'Open', in_dev: 'In Progress', done: 'Closed' } },
  { id: 'ace', name: 'Adhesive Cartridge Estimator', code: 'ACE', sheetId: 2969332117464964, url: 'https://app.strongtie.com/ace/', writeStatus: { open: 'Open', in_dev: 'In-Progress', done: 'Resolved' } },
]

const DONE = /^(closed|resolved|done|rejected|won'?t do|duplicate|cannot reproduce|complete(d)?|obsolete|ready\s*(to|for)\s*launch)$/i
const IN_DEV = /develop|progress|queued|analy|estimat|ready\s*(to|for)\s*(dev|qa|test|uat)|\bqa\b|test|uat|review/i

export function classifyFeedback(status: string): FeedbackStatus {
  const s = status.trim()
  if (DONE.test(s)) return 'done'
  if (IN_DEV.test(s)) return 'in_dev'
  return 'open'
}
