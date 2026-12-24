import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import {
  getNotificationProviderStatus,
  processRetryableNotificationJobs,
} from '@/lib/notifications/dispatcher';
import { getSession, hasRole, verifyCsrfOrigin } from '@/lib/security/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  }

  const db = await getDb();
  const isOps = hasRole(session, ['ADMIN', 'DARK_STORE_PICKER']);

  // Only return delivery status metadata — never plaintext OTPs or raw HTML bodies
  const rows = isOps
    ? await db.query(
        `SELECT id, order_id, channel, template, provider, status, attempts, last_error, created_at, updated_at
         FROM notification_jobs ORDER BY created_at DESC LIMIT 50`
      )
    : await db.query(
        `SELECT nj.id, nj.order_id, nj.channel, nj.template, nj.provider, nj.status, nj.attempts, nj.last_error, nj.created_at, nj.updated_at
         FROM notification_jobs nj
         INNER JOIN orders o ON o.id = nj.order_id
         WHERE o.customer_id = $1
         ORDER BY nj.created_at DESC LIMIT 30`,
        [session.id]
      );

  return NextResponse.json({
    success: true,
    providers: getNotificationProviderStatus(),
    jobs: rows,
  });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json({ success: false, error: csrf.reason }, { status: 403 });
  }

  const session = await getSession(request);
  if (!hasRole(session, ['ADMIN'])) {
    return NextResponse.json({ success: false, error: 'Admin access required.' }, { status: 403 });
  }

  const result = await processRetryableNotificationJobs();
  return NextResponse.json({ success: true, ...result });
}
