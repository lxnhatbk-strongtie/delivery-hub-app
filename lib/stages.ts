export type Stage = 'open' | 'analysis' | 'in_dev' | 'ready_qa' | 'in_qa' | 'ready_uat' | 'in_uat' | 'done'

export type StageCounts = Record<Stage, number>

export const STAGES: { id: Stage; label: { vi: string; en: string }; hint: { vi: string; en: string }; bar: string; text: string; soft: string }[] = [
  {
    id: 'open',
    label: { vi: 'Analysis & Estimation', en: 'Analysis & Estimation' },
    hint: { vi: 'Open, On Hold, In Review & Estimation', en: 'Open, On Hold, In Review & Estimation' },
    bar: 'bg-slate-400', text: 'text-slate-500 dark:text-slate-300', soft: 'bg-slate-400/15 text-slate-600 dark:text-slate-300',
  },
  {
    id: 'analysis',
    label: { vi: 'Ready to Dev', en: 'Ready to Dev' },
    hint: { vi: 'Ready to Dev', en: 'Ready to Dev' },
    bar: 'bg-zinc-600', text: 'text-zinc-600 dark:text-zinc-300', soft: 'bg-zinc-600/15 text-zinc-700 dark:text-zinc-300',
  },
  {
    id: 'in_dev',
    label: { vi: 'In Development', en: 'In Development' },
    hint: { vi: 'In Development, Ready for Code Merge', en: 'In Development, Ready for Code Merge' },
    bar: 'bg-blue-600', text: 'text-blue-600 dark:text-blue-400', soft: 'bg-blue-600/10 text-blue-600 dark:text-blue-400',
  },
  {
    id: 'ready_qa',
    label: { vi: 'Ready to QA', en: 'Ready to QA' },
    hint: { vi: 'Chờ QA', en: 'Waiting for QA' },
    bar: 'bg-sky-400', text: 'text-sky-500 dark:text-sky-400', soft: 'bg-sky-400/15 text-sky-600 dark:text-sky-400',
  },
  {
    id: 'in_qa',
    label: { vi: 'In QA', en: 'In QA' },
    hint: { vi: 'Đang kiểm thử', en: 'Testing' },
    bar: 'bg-teal-600', text: 'text-teal-600 dark:text-teal-400', soft: 'bg-teal-600/10 text-teal-600 dark:text-teal-400',
  },
  {
    id: 'ready_uat',
    label: { vi: 'Ready to UAT', en: 'Ready to UAT' },
    hint: { vi: 'Chờ UAT', en: 'Waiting for UAT' },
    bar: 'bg-orange-500', text: 'text-orange-600 dark:text-orange-400', soft: 'bg-orange-500/10 text-orange-600 dark:text-orange-400',
  },
  {
    id: 'in_uat',
    label: { vi: 'In UAT', en: 'In UAT' },
    hint: { vi: 'Đang UAT', en: 'In UAT testing' },
    bar: 'bg-purple-700', text: 'text-purple-700 dark:text-purple-400', soft: 'bg-purple-700/10 text-purple-700 dark:text-purple-400',
  },
  {
    id: 'done',
    label: { vi: 'Done', en: 'Done' },
    hint: { vi: 'Done, Closed, Ready to Launch', en: 'Done, Closed, Ready to Launch' },
    bar: 'bg-green-700', text: 'text-green-700 dark:text-green-400', soft: 'bg-green-700/10 text-green-700 dark:text-green-400',
  },
]

const READY_TO_LAUNCH = /ready\s*(to|for)?\s*launch/i
const READY_TO_QA = /ready\s*(to|for)?\s*(qa|test|testing|qc)/i
const READY_TO_UAT = /ready\s*(to|for)?\s*uat/i
const IN_UAT = /\b(in\s*uat|uat)\b/i
const IN_QA = /\b(in\s*qa|qa|in\s*test|testing|in\s*qc|qc|uat|in\s*uat|verif(y|ying|ication))\b/i
const DEV_SPECIFIC = /ready\s*(to|for)?\s*(code\s*)?merge|code\s*merge|code\s*review|\bmerg(e|ing)\b/i
const READY_TO_DEV = /ready\s*(to|for)\s*dev/i
const ANALYSIS = /review|estimat|analy[sz]|refine|groom|clarif|design|triage/i
const IN_DEV = /\b(in\s*development|in\s*dev|develop(ing|ment)?|coding|implement(ing|ation)?|in\s*progress)\b/i

export function classifyStage(status?: string | null, statusCategory?: string | null): Stage {
  const s = (status ?? '').trim()
  if (statusCategory === 'done' || READY_TO_LAUNCH.test(s)) return 'done'
  if (READY_TO_UAT.test(s)) return 'ready_uat'
  if (IN_UAT.test(s)) return 'in_uat'
  if (READY_TO_QA.test(s)) return 'ready_qa'
  if (IN_QA.test(s)) return 'in_qa'
  if (DEV_SPECIFIC.test(s)) return 'in_dev'
  if (READY_TO_DEV.test(s)) return 'analysis'
  if (ANALYSIS.test(s)) return 'open'
  if (IN_DEV.test(s) || statusCategory === 'indeterminate') return 'in_dev'
  return 'open'
}

export function emptyCounts(): StageCounts {
  return { open: 0, analysis: 0, in_dev: 0, ready_qa: 0, in_qa: 0, ready_uat: 0, in_uat: 0, done: 0 }
}

export function totalOf(c: StageCounts): number {
  return STAGES.reduce((a, s) => a + (c[s.id] ?? 0), 0)
}

export function pctOf(n: number, total: number): number {
  return total ? Math.round((n / total) * 1000) / 10 : 0
}

export const STAGE_HEX: Record<Stage, string> = {
  open: '#94a3b8',
  analysis: '#52525b',
  in_dev: '#2563eb',
  ready_qa: '#38bdf8',
  in_qa: '#0d9488',
  ready_uat: '#f97316',
  in_uat: '#7e22ce',
  done: '#15803d',
}

const STATUS_COLORS: [RegExp, string][] = [
  [/^open$/i, 'bg-slate-600 text-white border-slate-700'],
  [/review|estimat/i, 'bg-slate-600 text-white border-slate-700'],
  [/ready\s*(to|for)\s*dev/i, 'bg-zinc-600 text-white border-zinc-700'],
  [/hold/i, 'bg-neutral-100 text-neutral-700 border-neutral-400 border-dashed dark:bg-neutral-800 dark:text-neutral-200'],
  [/in\s*development|in\s*dev\b/i, 'bg-blue-600 text-white border-blue-700'],
  [/code\s*merge/i, 'bg-indigo-600 text-white border-indigo-700'],
  [/ready\s*(to|for)\s*qa/i, 'bg-sky-600 text-white border-sky-700'],
  [/in\s*qa/i, 'bg-teal-600 text-white border-teal-700'],
  [/ready\s*(to|for)\s*uat/i, 'bg-orange-600 text-white border-orange-700'],
  [/in\s*uat/i, 'bg-purple-700 text-white border-purple-800'],
  [/ready\s*(to|for)\s*launch/i, 'bg-emerald-600 text-white border-emerald-700'],
  [/closed|done/i, 'bg-green-700 text-white border-green-800'],
  [/reject/i, 'bg-lime-200 text-lime-900 border-lime-400 dark:bg-lime-900 dark:text-lime-100 dark:border-lime-700'],
]

const CATEGORY_COLORS: Record<string, string> = {
  done: 'bg-green-600 text-white border-green-700',
  indeterminate: 'bg-blue-500 text-white border-blue-600',
}

export function statusColor(status?: string | null, statusCategory?: string | null): string {
  const s = (status ?? '').trim()
  const hit = STATUS_COLORS.find(([re]) => re.test(s))
  if (hit) return hit[1]
  return CATEGORY_COLORS[statusCategory ?? ''] ?? 'bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-700 dark:text-slate-100 dark:border-slate-600'
}

export function safeHttpUrl(raw?: string | null): string | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  try {
    const u = new URL(s)
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString()
  } catch {
    return null
  }
  return null
}

export function issueUrl(baseUrl: string, key: string): string {
  const safeBase = safeHttpUrl(baseUrl)
  if (!safeBase) return '#'
  return `${safeBase.replace(/\/+$/, '')}/browse/${encodeURIComponent(key)}`
}
