import { NextResponse } from 'next/server';
import { isLocalMode } from '@/lib/settings-store';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      mode: isLocalMode() ? 'local' : 'cloud',
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
