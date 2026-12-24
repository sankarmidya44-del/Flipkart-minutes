'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { ArrowRight, X } from 'lucide-react';
import { AuthUser, OrderView } from '@/types';
import { useEventStream } from '@/hooks/useEventStream';

export default function ActiveOrderPill({ user }: { user: AuthUser | null }) {
  const [activeOrder, setActiveOrder] = useState<OrderView | null>(null);
  const [isDismissed, setIsDismissed] = useState<boolean>(false);

  const loadLatestOrder = useCallback(async () => {
    if (!user) {
      setActiveOrder(null);
      return;
    }
    try {
      const res = await fetch('/api/orders');
      const data = await res.json();
      if (data.success && Array.isArray(data.orders)) {
        const inProgress = (data.orders as OrderView[]).find(
          (o) => !['DELIVERED', 'CANCELLED'].includes(o.status)
        );
        setActiveOrder(inProgress || null);
      }
    } catch {
      // Quiet fail
    }
  }, [user]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadLatestOrder();
    }, 0);
    return () => clearTimeout(t);
  }, [loadLatestOrder]);

  useEventStream({
    scope: 'order',
    orderId: activeOrder?.id,
    enabled: Boolean(user && activeOrder?.id),
    onEvent: (ev) => {
      if (ev.eventType === 'STATUS_CHANGED' || ev.eventType === 'PAYMENT_VERIFIED') {
        void loadLatestOrder();
      }
    },
  });

  if (!user || !activeOrder || isDismissed) return null;

  return (
    <div className="fixed bottom-20 left-4 right-4 md:left-auto md:right-6 md:bottom-20 z-40 max-w-md">
      <div className="bg-slate-950 text-white p-3.5 rounded-2xl shadow-2xl border-2 border-[#FFE500]/60 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-full bg-[#FFE500] text-slate-950 flex items-center justify-center font-black text-lg shrink-0">
            🛵
          </div>
          <div className="text-left leading-tight">
            <div className="flex items-center gap-1.5 text-xs font-black text-white">
              <span>{activeOrder.id}</span>
              <span className="bg-emerald-500 text-slate-950 text-[9px] font-black px-1.5 py-0.5 rounded-full uppercase">
                {activeOrder.status.replace(/_/g, ' ')}
              </span>
            </div>
            <p className="text-[11px] text-blue-200 mt-0.5">
              {activeOrder.items.length} item(s) • ₹{activeOrder.totalAmount}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            href={`/order/${activeOrder.id}`}
            className="bg-[#2874F0] hover:bg-blue-600 text-white text-xs font-black px-3 py-1.5 rounded-xl transition flex items-center gap-1"
          >
            <span>Track Live</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <button
            type="button"
            onClick={() => setIsDismissed(true)}
            className="text-slate-400 hover:text-white p-1 rounded-lg"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
