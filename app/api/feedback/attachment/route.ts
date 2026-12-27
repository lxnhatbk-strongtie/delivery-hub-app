import { NextRequest, NextResponse } from 'next/server'
import { SmartsheetError, attachmentUrl } from '@/lib/smartsheet'

export const dynamic = 'force-dynamic'

const ATTACHMENT_ID_RE = /^[1-9]\d{0,19}$/

export async function GET(req: NextRequest) {
  try {
    const appId = (req.nextUrl.searchParams.get('app') ?? '').trim()
    const id = (req.nextUrl.searchParams.get('id') ?? '').trim()
    if (!appId || !ATTACHMENT_ID_RE.test(id)) {
      return NextResponse.json({ error: 'Tham số không hợp lệ.', code: 'BAD_REQUEST' }, { status: 400 })
    }
    const url = await attachmentUrl(appId, id)
    return NextResponse.redirect(url, {
      status: 302,
      headers: {
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    })
  } catch (e) {
    if (e instanceof SmartsheetError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    console.error('Feedback attachment error:', e instanceof Error ? e.message : 'Unexpected error')
    return NextResponse.json({ error: 'Đã xảy ra lỗi không mong muốn.', code: 'INTERNAL' }, { status: 500 })
  }
}
