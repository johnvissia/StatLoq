import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/api-auth';
import { getFirestoreQuotaStatus } from '@/lib/firestore-quota';

export const dynamic = 'force-dynamic';

/**
 * Returns today's tracked Firestore read/write/delete usage against safe daily soft-caps.
 * Makes ZERO Firestore calls. Restricted to Admin / CRON_SECRET callers.
 */
export async function GET(request: NextRequest) {
  const authResult = await verifyApiAuth(request);
  if (!authResult.authorized) {
    return authResult.errorResponse!;
  }

  return NextResponse.json(
    {
      success: true,
      ...getFirestoreQuotaStatus(),
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
