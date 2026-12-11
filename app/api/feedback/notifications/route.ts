import { NextResponse } from 'next/server'
import { SmartsheetError, loadFeedback } from '@/lib/smartsheet'
import { addDays, todayVN } from '@/lib/week'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const data = await loadFeedback(false)
    const appCodeById = new Map(data.apps.map((a) => [a.id, a.code]))
    const cutoff = addDays(todayVN(), -30)
    const notifications = data.items
      .filter((item) => !!item.date && item.date >= cutoff)
      .slice(0, 50)
      .map((item) => ({
        id: item.id,
        appId: item.appId,
        app: item.app,
        appCode: appCodeById.get(item.appId) ?? item.appId.toUpperCase(),
        country: item.country,
        rowId: item.rowId,
        title: item.title,
        notes: item.notes,
        status: item.status,
        stage: item.stage,
        submittedBy: item.submittedBy,
        date: item.date,
        link: item.link,
      }))
    return NextResponse.json(
      { configured: true, notifications },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    if (e instanceof SmartsheetError && e.code === 'NOT_CONFIGURED') {
      return NextResponse.json(
        { configured: false, notifications: [] },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    if (e instanceof SmartsheetError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    }
    return NextResponse.json({ error: 'Smartsheet error' }, { status: 500 })
  }
}
