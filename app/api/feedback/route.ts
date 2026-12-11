import { NextRequest, NextResponse } from 'next/server'
import { getJiraConfig } from '@/lib/jira'
import { SmartsheetError, loadFeedback } from '@/lib/smartsheet'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const data = await loadFeedback(req.nextUrl.searchParams.get('refresh') === '1')
    const baseUrl = await getJiraConfig().then((c) => c.baseUrl).catch(() => '')
    return NextResponse.json({ ...data, baseUrl })
  } catch (e) {
    if (e instanceof SmartsheetError) {
      if (e.code === 'NOT_CONFIGURED') return NextResponse.json({ error: e.message, code: e.code })
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    }
    console.error('Feedback API error:', e)
    return NextResponse.json({ error: 'Đã xảy ra lỗi không mong muốn.', code: 'INTERNAL' }, { status: 500 })
  }
}
