import { EventEmitter } from 'events';
import { Client as PgClient } from 'pg';
import type { DbClient } from '@/lib/db/types';
import { getDb } from '@/lib/db';
import { generateId } from '@/lib/security/crypto';
import { logEvent } from '@/lib/logger';

export interface PersistedEvent {
  seq: number;
  eventId: string;
  topic: string;
  orderId: string | null;
  eventType: string;
  actorId: string | null;
  actorRole: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface PersistEventInput {
  topic: string;
  orderId?: string | null;
  eventType: string;
  actorId?: string | null;
  actorRole?: string | null;
  payload: Record<string, unknown>;
}

interface GlobalBusState {
  emitter: EventEmitter;
  activeSubscribers: number;
  pgListenerStarted: boolean;
  pgListenerConnected: boolean;
  pgClient: PgClient | null;
}

const globalForBus = globalThis as unknown as { __fkEventBus?: GlobalBusState };
if (!globalForBus.__fkEventBus) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(1000);
  globalForBus.__fkEventBus = {
    emitter,
    activeSubscribers: 0,
    pgListenerStarted: false,
    pgListenerConnected: false,
    pgClient: null,
  };
}

function getBusState(): GlobalBusState {
  return globalForBus.__fkEventBus!;
}

async function ensurePgListener(): Promise<void> {
  const state = getBusState();
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl || state.pgListenerStarted) return;

  state.pgListenerStarted = true;
  const connect = async () => {
    try {
      const client = new PgClient({ connectionString: databaseUrl });
      client.on('error', (err) => {
        state.pgListenerConnected = false;
        logEvent('warn', 'sse.pg_listener_error', { error: err.message });
      });
      client.on('end', () => {
        state.pgListenerConnected = false;
        setTimeout(() => {
          state.pgListenerStarted = false;
          void ensurePgListener();
        }, 3000);
      });
      client.on('notification', async (msg) => {
        if (msg.channel !== 'fk_events' || !msg.payload) return;
        try {
          const parsed = JSON.parse(msg.payload) as { seq?: number; event?: PersistedEvent };
          if (parsed.event) {
            state.emitter.emit('event', parsed.event);
          } else if (parsed.seq) {
            const db = await getDb();
            const rows = await db.query<RawEventRow>(
              `SELECT seq, event_id, topic, order_id, event_type, actor_id, actor_role, payload, created_at
               FROM order_events WHERE seq = $1`,
              [parsed.seq]
            );
            if (rows.length > 0) {
              state.emitter.emit('event', mapRawEvent(rows[0]));
            }
          }
        } catch (err) {
          logEvent('warn', 'sse.pg_notification_parse_failed', {
            error: err instanceof Error ? err.message : 'Unknown error',
          });
        }
      });

      await client.connect();
      await client.query('LISTEN fk_events');
      state.pgClient = client;
      state.pgListenerConnected = true;
      logEvent('info', 'sse.pg_listener_connected');
    } catch (err) {
      state.pgListenerConnected = false;
      state.pgListenerStarted = false;
      logEvent('warn', 'sse.pg_listener_connect_failed', {
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  await connect();
}

interface RawEventRow {
  seq: number | string;
  event_id: string;
  topic: string;
  order_id: string | null;
  event_type: string;
  actor_id: string | null;
  actor_role: string | null;
  payload: unknown;
  created_at: string | Date;
}

function mapRawEvent(row: RawEventRow): PersistedEvent {
  let payload: Record<string, unknown> = {};
  if (typeof row.payload === 'string') {
    try {
      payload = JSON.parse(row.payload) as Record<string, unknown>;
    } catch {
      payload = {};
    }
  } else if (row.payload && typeof row.payload === 'object') {
    payload = row.payload as Record<string, unknown>;
  }

  return {
    seq: Number(row.seq),
    eventId: row.event_id,
    topic: row.topic,
    orderId: row.order_id,
    eventType: row.event_type,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    payload,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

/**
 * Inserts an immutable event inside the active transaction and registers
 * an after-commit hook so events are NEVER published before DB commit.
 */
export async function persistAndPublishEvent(
  tx: DbClient,
  input: PersistEventInput
): Promise<PersistedEvent> {
  const eventId = generateId('evt');
  const now = new Date().toISOString();

  const rows = await tx.query<RawEventRow>(
    `INSERT INTO order_events (event_id, topic, order_id, event_type, actor_id, actor_role, payload, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING seq, event_id, topic, order_id, event_type, actor_id, actor_role, payload, created_at`,
    [
      eventId,
      input.topic,
      input.orderId ?? null,
      input.eventType,
      input.actorId ?? null,
      input.actorRole ?? null,
      JSON.stringify(input.payload),
      now,
    ]
  );

  const event = mapRawEvent(rows[0]);

  tx.onAfterCommit(async () => {
    await publishCommittedEvent(event);
  });

  return event;
}

export async function publishCommittedEvent(event: PersistedEvent): Promise<void> {
  const state = getBusState();

  if (process.env.DATABASE_URL?.trim()) {
    try {
      const db = await getDb();
      if (db.kind === 'postgres') {
        const serialized = JSON.stringify({ event });
        const notifyPayload =
          Buffer.byteLength(serialized, 'utf-8') <= 7500
            ? serialized
            : JSON.stringify({ seq: event.seq });
        await db.execute(`SELECT pg_notify('fk_events', $1)`, [notifyPayload]);
        // Also emit locally if pg listener isn't connected yet
        if (!state.pgListenerConnected) {
          state.emitter.emit('event', event);
        }
        return;
      }
    } catch (err) {
      logEvent('warn', 'sse.pg_notify_failed', {
        seq: event.seq,
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  }

  state.emitter.emit('event', event);
}

export async function fetchMissedEvents(params: {
  scope: 'order' | 'admin' | 'catalog' | 'rider';
  orderId?: string;
  riderId?: string;
  afterSeq: number;
  limit?: number;
}): Promise<PersistedEvent[]> {
  const db = await getDb();
  const limit = Math.min(params.limit ?? 500, 1000);

  if (params.scope === 'order' && params.orderId) {
    const rows = await db.query<RawEventRow>(
      `SELECT seq, event_id, topic, order_id, event_type, actor_id, actor_role, payload, created_at
       FROM order_events
       WHERE topic = $1 AND seq > $2
       ORDER BY seq ASC
       LIMIT $3`,
      [`order:${params.orderId}`, params.afterSeq, limit]
    );
    return rows.map(mapRawEvent);
  }

  if (params.scope === 'admin') {
    const rows = await db.query<RawEventRow>(
      `SELECT seq, event_id, topic, order_id, event_type, actor_id, actor_role, payload, created_at
       FROM order_events
       WHERE (topic = 'admin:orders' OR topic LIKE 'order:%' OR topic = 'catalog:inventory')
         AND seq > $1
       ORDER BY seq ASC
       LIMIT $2`,
      [params.afterSeq, limit]
    );
    return rows.map(mapRawEvent);
  }

  if (params.scope === 'rider' && params.riderId) {
    const rows = await db.query<RawEventRow>(
      `SELECT e.seq, e.event_id, e.topic, e.order_id, e.event_type, e.actor_id, e.actor_role, e.payload, e.created_at
       FROM order_events e
       INNER JOIN orders o ON o.id = e.order_id
       WHERE o.rider_id = $1 AND e.seq > $2
       ORDER BY e.seq ASC
       LIMIT $3`,
      [params.riderId, params.afterSeq, limit]
    );
    return rows.map(mapRawEvent);
  }

  const rows = await db.query<RawEventRow>(
    `SELECT seq, event_id, topic, order_id, event_type, actor_id, actor_role, payload, created_at
     FROM order_events
     WHERE topic = 'catalog:inventory' AND seq > $1
     ORDER BY seq ASC
     LIMIT $2`,
    [params.afterSeq, limit]
  );
  return rows.map(mapRawEvent);
}

export async function subscribeToEvents(
  listener: (event: PersistedEvent) => void
): Promise<() => void> {
  const state = getBusState();
  await ensurePgListener();
  state.emitter.on('event', listener);
  state.activeSubscribers++;

  return () => {
    state.emitter.off('event', listener);
    state.activeSubscribers = Math.max(0, state.activeSubscribers - 1);
  };
}

export function getRealtimeStats() {
  const state = getBusState();
  return {
    activeSubscribers: state.activeSubscribers,
    pgListenerConnected: state.pgListenerConnected,
  };
}
