import { NextRequest, NextResponse } from 'next/server'
import { FeedbackStatus } from '@/lib/feedback-apps'
import { SmartsheetError, setFeedbackStatus } from '@/lib/smartsheet'

export const dynamic = 'force-dynamic'

const STATUSES: FeedbackStatus[] = ['open', 'in_dev', 'done']

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as { appId?: unknown; rowId?: unknown; status?: unknown } | null
    if (
      !body ||
      typeof body.appId !== 'string' ||
      !body.appId.trim() ||
      typeof body.rowId !== 'number' ||
      !Number.isSafeInteger(body.rowId) ||
      body.rowId <= 0 ||
      !STATUSES.includes(body.status as FeedbackStatus)
    ) {
      return NextResponse.json({ error: 'Tham số không hợp lệ.', code: 'BAD_REQUEST' }, { status: 400 })
    }
    const value = await setFeedbackStatus(body.appId.trim(), body.rowId, body.status as FeedbackStatus)
    return NextResponse.json({ ok: true, value })
  } catch (e) {
    if (e instanceof SmartsheetError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    console.error('Feedback status error:', e instanceof Error ? e.message : 'Unexpected error')
    return NextResponse.json({ error: 'Đã xảy ra lỗi không mong muốn.', code: 'INTERNAL' }, { status: 500 })
  }
}
