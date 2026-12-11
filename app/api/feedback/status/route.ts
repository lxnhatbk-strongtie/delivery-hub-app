import { NextRequest, NextResponse } from 'next/server'
import { FeedbackStatus } from '@/lib/feedback-apps'
import { SmartsheetError, setFeedbackStatus } from '@/lib/smartsheet'

export const dynamic = 'force-dynamic'

const STATUSES: FeedbackStatus[] = ['open', 'in_dev', 'done']

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { appId?: unknown; rowId?: unknown; status?: unknown }
    const rowId = Number(body.rowId)
    if (typeof body.appId !== 'string' || !Number.isSafeInteger(rowId) || !STATUSES.includes(body.status as FeedbackStatus)) {
      return NextResponse.json({ error: 'Tham số không hợp lệ.', code: 'BAD_REQUEST' }, { status: 400 })
    }
    const value = await setFeedbackStatus(body.appId, rowId, body.status as FeedbackStatus)
    return NextResponse.json({ ok: true, value })
  } catch (e) {
    if (e instanceof SmartsheetError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    console.error('Feedback status error:', e)
    return NextResponse.json({ error: 'Đã xảy ra lỗi không mong muốn.', code: 'INTERNAL' }, { status: 500 })
  }
}
