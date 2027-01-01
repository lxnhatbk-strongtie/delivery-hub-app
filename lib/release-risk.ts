// Simple, explainable release risk rules (no forecasting).
export type RiskLevel = 'off' | 'risk' | 'ok'

export const RISK_PCT_THRESHOLD = 70
export const OFF_TRACK_DAYS = 3
export const AT_RISK_DAYS = 7

export const BLOCK_RE = /block|hold|imped|stuck|waiting|chặn|tạm dừng/i

export type ReleaseRiskInput = {
  daysLeft: number
  done: number
  total: number
  blocked: number
}

export function releasePct(done: number, total: number): number | null {
  return total > 0 ? Math.round((done / total) * 100) : null
}

export function releaseRisk({ daysLeft, done, total, blocked }: ReleaseRiskInput): RiskLevel {
  const pct = releasePct(done, total)
  if (pct !== null && pct >= 100) return 'ok'
  if (daysLeft < 0) return 'off'
  if (pct !== null && daysLeft <= OFF_TRACK_DAYS && pct < RISK_PCT_THRESHOLD) return 'off'
  if (blocked > 0) return 'risk'
  if (pct !== null && daysLeft <= AT_RISK_DAYS && pct < RISK_PCT_THRESHOLD) return 'risk'
  return 'ok'
}

export const RISK_ORDER: Record<RiskLevel, number> = { off: 0, risk: 1, ok: 2 }
