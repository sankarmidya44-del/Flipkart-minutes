'use client';

import { useEffect, useRef, useState } from 'react';

export type ConnectionHealth = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface StreamEvent {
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

interface UseEventStreamOptions {
  scope: 'order' | 'admin' | 'catalog' | 'rider';
  orderId?: string;
  enabled?: boolean;
  initialLastEventSeq?: number;
  onEvent: (event: StreamEvent) => void;
}

export function useEventStream({
  scope,
  orderId,
  enabled = true,
  initialLastEventSeq = 0,
  onEvent,
}: UseEventStreamOptions) {
  const [health, setHealth] = useState<ConnectionHealth>(enabled ? 'connecting' : 'offline');
  const [lastEventSeq, setLastEventSeq] = useState<number>(initialLastEventSeq);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onEventRef = useRef(onEvent);
  const lastSeqRef = useRef<number>(initialLastEventSeq);
  const seenSeqsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (initialLastEventSeq > lastSeqRef.current) {
      lastSeqRef.current = initialLastEventSeq;
    }
  }, [initialLastEventSeq]);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!enabled || (scope === 'order' && !orderId)) {
      return;
    }

    let eventSource: EventSource | null = null;
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let watchdogTimer: ReturnType<typeof setInterval> | null = null;
    let lastActivityMs = Date.now();
    let backoffMs = 1000;

    const connect = () => {
      if (closed) return;
      setHealth((prev) => (prev === 'live' ? 'reconnecting' : 'connecting'));

      const params = new URLSearchParams({ scope });
      if (orderId) params.set('orderId', orderId);
      if (lastSeqRef.current > 0) params.set('lastEventId', String(lastSeqRef.current));

      const es = new EventSource(`/api/events/stream?${params.toString()}`, {
        withCredentials: true,
      });
      eventSource = es;

      const handleEvent = (raw: MessageEvent) => {
        lastActivityMs = Date.now();
        try {
          const parsed = JSON.parse(raw.data) as StreamEvent;
          if (!parsed || typeof parsed.seq !== 'number') return;

          // Deduplicate and reject out-of-order replays
          if (seenSeqsRef.current.has(parsed.seq) || parsed.seq <= lastSeqRef.current) {
            return;
          }
          seenSeqsRef.current.add(parsed.seq);
          if (seenSeqsRef.current.size > 2000) {
            const oldest = seenSeqsRef.current.values().next().value;
            if (typeof oldest === 'number') seenSeqsRef.current.delete(oldest);
          }

          lastSeqRef.current = parsed.seq;
          setLastEventSeq(parsed.seq);
          setLastHeartbeatAt(new Date().toISOString());
          onEventRef.current(parsed);
        } catch {
          // Ignore malformed event frame
        }
      };

      const eventTypes = [
        'ORDER_CREATED',
        'PAYMENT_VERIFIED',
        'PAYMENT_FAILED',
        'STATUS_CHANGED',
        'RIDER_ASSIGNED',
        'RIDER_LOCATION',
        'RIDER_TRACKING_TOGGLED',
        'INVENTORY_UPDATED',
        'OTP_VERIFIED',
        'OTP_FAILED',
      ];

      for (const type of eventTypes) {
        es.addEventListener(type, handleEvent);
      }

      es.addEventListener('connected', () => {
        lastActivityMs = Date.now();
        backoffMs = 1000;
        setHealth('live');
        setErrorMsg(null);
        setLastHeartbeatAt(new Date().toISOString());
      });

      es.addEventListener('heartbeat', (raw: MessageEvent) => {
        lastActivityMs = Date.now();
        setHealth('live');
        try {
          const parsed = JSON.parse(raw.data) as { ts?: string };
          setLastHeartbeatAt(parsed.ts || new Date().toISOString());
        } catch {
          setLastHeartbeatAt(new Date().toISOString());
        }
      });

      es.onerror = () => {
        if (closed) return;
        es.close();
        setHealth('reconnecting');
        setErrorMsg('Real-time connection interrupted. Reconnecting...');
        const delay = backoffMs;
        backoffMs = Math.min(backoffMs * 2, 15_000);
        reconnectTimer = setTimeout(connect, delay);
      };
    };

    const onOnline = () => {
      if (!closed && (!eventSource || eventSource.readyState === EventSource.CLOSED)) {
        backoffMs = 1000;
        connect();
      }
    };
    const onOffline = () => {
      setHealth('offline');
      setErrorMsg('Browser is offline.');
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const initTimer = setTimeout(connect, 0);

    watchdogTimer = setInterval(() => {
      if (!navigator.onLine) {
        setHealth('offline');
        return;
      }
      if (Date.now() - lastActivityMs > 35_000 && eventSource) {
        setHealth('reconnecting');
        eventSource.close();
        connect();
      }
    }, 10_000);

    return () => {
      closed = true;
      clearTimeout(initTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (watchdogTimer) clearInterval(watchdogTimer);
      if (eventSource) eventSource.close();
    };
  }, [scope, orderId, enabled]);

  const effectiveHealth: ConnectionHealth =
    !enabled || (scope === 'order' && !orderId) ? 'offline' : health;

  return {
    health: effectiveHealth,
    lastEventSeq,
    lastHeartbeatAt,
    errorMsg,
  };
}
