import { NextRequest, NextResponse } from 'next/server';
import { listRidersForOps } from '@/lib/domain/order-service';
import { getSession, hasRole } from '@/lib/security/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!hasRole(session, ['DARK_STORE_PICKER', 'ADMIN'])) {
    return NextResponse.json({ success: false, error: 'Forbidden.' }, { status: 403 });
  }

  const riders = await listRidersForOps();
  return NextResponse.json({ success: true, riders });
}

