import { NextRequest, NextResponse } from 'next/server'
import { SmartsheetError, attachmentUrl } from '@/lib/smartsheet'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const appId = req.nextUrl.searchParams.get('app') ?? ''
    const id = Number(req.nextUrl.searchParams.get('id'))
    if (!appId || !Number.isSafeInteger(id)) return NextResponse.json({ error: 'Tham số không hợp lệ.', code: 'BAD_REQUEST' }, { status: 400 })
    const url = await attachmentUrl(appId, id)
    if (!url.startsWith('https://')) return NextResponse.json({ error: 'Đường dẫn không hợp lệ.', code: 'BAD_REQUEST' }, { status: 502 })
    return NextResponse.redirect(url)
  } catch (e) {
    if (e instanceof SmartsheetError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    console.error('Feedback attachment error:', e)
    return NextResponse.json({ error: 'Đã xảy ra lỗi không mong muốn.', code: 'INTERNAL' }, { status: 500 })
  }
}
