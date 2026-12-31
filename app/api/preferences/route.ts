import { NextResponse } from 'next/server'
import { getOwnerKey } from '@/lib/jira'
import { patchFirestorePrefs, readFirestorePrefs, sanitizePreferencesPatch } from '@/lib/firestore-prefs'

export const dynamic = 'force-dynamic'

export async function GET() {
  const ownerKey = await getOwnerKey()
  const res = await readFirestorePrefs(ownerKey)
  return NextResponse.json(
    { synced: res.enabled, prefs: res.prefs },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function PATCH(req: Request) {
  const ownerKey = await getOwnerKey()
  const raw = await req.json().catch(() => null)
  const patch = sanitizePreferencesPatch(raw)
  if (!patch) {
    return NextResponse.json({ error: 'Dữ liệu preferences không hợp lệ.' }, { status: 400 })
  }
  const res = await patchFirestorePrefs(ownerKey, patch)
  return NextResponse.json(
    { synced: res.enabled, prefs: res.prefs },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
