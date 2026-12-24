import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { canAccessOrder, getSession, hasRole } from '@/lib/security/auth';
import {
  fetchMissedEvents,
  type PersistedEvent,
  subscribeToEvents,
} from '@/lib/realtime/event-bus';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const scopeParam = searchParams.get('scope') || 'catalog';
  const orderId = searchParams.get('orderId') || undefined;
  const lastEventIdParam =
    request.headers.get('last-event-id') || searchParams.get('lastEventId') || '0';
  const afterSeq = Math.max(0, Number.parseInt(lastEventIdParam, 10) || 0);

  if (!['order', 'admin', 'catalog', 'rider'].includes(scopeParam)) {
    return NextResponse.json({ success: false, error: 'Invalid stream scope.' }, { status: 400 });
  }
  const scope = scopeParam as 'order' | 'admin' | 'catalog' | 'rider';

  const session = await getSession(request);

  if (scope === 'admin' && !hasRole(session, ['ADMIN', 'DARK_STORE_PICKER'])) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  if (scope === 'rider' && !hasRole(session, ['DELIVERY_RIDER', 'ADMIN'])) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  if (scope === 'order') {
    if (!orderId) {
      return NextResponse.json({ success: false, error: 'orderId is required.' }, { status: 400 });
    }
    if (!session) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const db = await getDb();
    const rows = await db.query<{ customer_id: string; rider_id: string | null }>(
      `SELECT customer_id, rider_id FROM orders WHERE id = $1`,
      [orderId]
    );
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });
    }
    if (!canAccessOrder(session, { customerId: rows[0].customer_id, riderId: rows[0].rider_id })) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
  }

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  const matchesScope = (event: PersistedEvent): boolean => {
    if (scope === 'catalog') {
      return event.topic === 'catalog:inventory';
    }
    if (scope === 'order') {
      return event.topic === `order:${orderId}`;
    }
    if (scope === 'admin') {
      return (
        event.topic === 'admin:orders' ||
        event.topic.startsWith('order:') ||
        event.topic === 'catalog:inventory'
      );
    }
    if (scope === 'rider') {
      // Rider streams receive events for orders assigned to that rider (checked during replay + payload)
      if (!session) return false;
      if (session.role === 'ADMIN') return event.topic.startsWith('order:');
      const assignedRiderId = event.payload?.riderId;
      return (
        event.topic.startsWith('order:') &&
        (assignedRiderId === session.id || event.actorId === session.id)
      );
    }
    return false;
  };

  const formatSseEvent = (event: PersistedEvent): Uint8Array => {
    const line = `id: ${event.seq}\nevent: ${event.eventType}\ndata: ${JSON.stringify(event)}\n\n`;
    return encoder.encode(line);
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const buffered: PersistedEvent[] = [];
      let replayDone = false;
      let maxSentSeq = afterSeq;

      const safeEnqueue = (chunk: Uint8Array) => {
        if (closed) return;
        try {
          controller.enqueue(chunk);
        } catch {
          closed = true;
        }
      };

      const onLiveEvent = (event: PersistedEvent) => {
        if (!matchesScope(event)) return;
        if (!replayDone) {
          buffered.push(event);
          return;
        }
        if (event.seq <= maxSentSeq) return;
        maxSentSeq = event.seq;
        safeEnqueue(formatSseEvent(event));
      };

      cleanup = await subscribeToEvents(onLiveEvent);

      try {
        safeEnqueue(
          encoder.encode(
            `event: connected\ndata: ${JSON.stringify({
              scope,
              orderId: orderId || null,
              resumedFromSeq: afterSeq,
              connectedAt: new Date().toISOString(),
            })}\n\n`
          )
        );

        const missed = await fetchMissedEvents({
          scope,
          orderId,
          riderId: session?.id,
          afterSeq,
        });

        for (const ev of missed) {
          if (ev.seq > maxSentSeq) {
            maxSentSeq = ev.seq;
            safeEnqueue(formatSseEvent(ev));
          }
        }

        replayDone = true;

        for (const ev of buffered) {
          if (ev.seq > maxSentSeq) {
            maxSentSeq = ev.seq;
            safeEnqueue(formatSseEvent(ev));
          }
        }

        heartbeatTimer = setInterval(() => {
          safeEnqueue(
            encoder.encode(
              `event: heartbeat\ndata: ${JSON.stringify({ ts: new Date().toISOString() })}\n\n`
            )
          );
        }, 15_000);
      } catch (err) {
        logEvent('error', 'sse.stream_init_failed', {
          scope,
          error: err instanceof Error ? err.message : 'Unknown error',
        });
        closed = true;
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (cleanup) cleanup();
        controller.close();
      }
    },
    cancel() {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (cleanup) cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
