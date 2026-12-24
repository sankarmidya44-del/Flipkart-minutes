'use client';

import React from 'react';
import { Wifi, WifiOff, RefreshCw } from 'lucide-react';
import { ConnectionHealth } from '@/hooks/useEventStream';

interface ConnectionBadgeProps {
  health: ConnectionHealth;
  lastEventSeq?: number;
  lastHeartbeatAt?: string | null;
}

export default function ConnectionBadge({
  health,
  lastEventSeq,
  lastHeartbeatAt,
}: ConnectionBadgeProps) {
  const styles =
    health === 'live'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : health === 'reconnecting' || health === 'connecting'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : 'bg-rose-50 text-rose-800 border-rose-200';

  const label =
    health === 'live'
      ? 'SSE Live'
      : health === 'connecting'
      ? 'Connecting...'
      : health === 'reconnecting'
      ? 'Reconnecting...'
      : 'Offline';

  return (
    <div
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${styles}`}
      title={
        lastHeartbeatAt
          ? `Last server heartbeat: ${new Date(lastHeartbeatAt).toLocaleTimeString()}${
              lastEventSeq ? ` • Event #${lastEventSeq}` : ''
            }`
          : 'Real-time event stream status'
      }
    >
      {health === 'live' ? (
        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
      ) : health === 'offline' ? (
        <WifiOff className="w-3 h-3" />
      ) : (
        <RefreshCw className="w-3 h-3 animate-spin" />
      )}
      <span>{label}</span>
      {health === 'live' && typeof lastEventSeq === 'number' && lastEventSeq > 0 && (
        <span className="text-[10px] opacity-75 font-mono">#{lastEventSeq}</span>
      )}
      {health === 'live' && <Wifi className="w-3 h-3 opacity-70" />}
    </div>
  );
}

