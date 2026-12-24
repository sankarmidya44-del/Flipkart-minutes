import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getRealtimeStats } from '@/lib/realtime/event-bus';
import { getSession, hasRole } from '@/lib/security/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const dbHealth = await db.healthCheck();
    const realtime = getRealtimeStats();
    const session = await getSession(request);
    const isOps = hasRole(session, ['ADMIN', 'DARK_STORE_PICKER']);

    let opsMetrics: Record<string, unknown> | undefined;

    if (isOps) {
      const staleCutoff = new Date(Date.now() - 45_000).toISOString();
      const [staleRows, failedWebhooks, failedNotifs] = await Promise.all([
        db.query<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM rider_tracking rt
           INNER JOIN orders o ON o.id = rt.order_id
           WHERE o.status IN ('OUT_FOR_DELIVERY', 'ARRIVED_AT_LOCATION')
             AND (rt.last_reported_at IS NULL OR rt.last_reported_at < $1)`,
          [staleCutoff]
        ),
        db.query<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM payment_webhook_events WHERE signature_valid = $1`,
          [false]
        ),
        db.query<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM notification_jobs WHERE status = 'FAILED'`
        ),
      ]);

      opsMetrics = {
        staleRiderFeeds: Number(staleRows[0]?.cnt ?? 0),
        invalidWebhookAttempts: Number(failedWebhooks[0]?.cnt ?? 0),
        failedNotifications: Number(failedNotifs[0]?.cnt ?? 0),
      };
    }

    return NextResponse.json(
      {
        ok: dbHealth.ok,
        status: dbHealth.ok ? 'healthy' : 'degraded',
        timestamp: new Date().toISOString(),
        database: dbHealth,
        realtime,
        ...(opsMetrics ? { operations: opsMetrics } : {}),
      },
      { status: dbHealth.ok ? 200 : 503 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        status: 'unhealthy',
        error: err instanceof Error ? err.message : 'Health check failed',
      },
      { status: 503 }
    );
  }
}

