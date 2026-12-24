'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Store,
  ArrowLeft,
  RefreshCw,
  ExternalLink,
  Lock,
  AlertTriangle,
  Activity,
} from 'lucide-react';
import { AuthUser, OrderStatus, OrderView } from '@/types';
import { useEventStream } from '@/hooks/useEventStream';
import ConnectionBadge from '@/components/ConnectionBadge';
import AuthModal from '@/components/AuthModal';

interface RiderOption {
  id: string;
  name: string;
  email: string;
  phone: string | null;
}

interface HealthSummary {
  ok: boolean;
  database?: { kind: string; latencyMs: number };
  realtime?: { activeSubscribers: number; pgListenerConnected: boolean };
  operations?: {
    staleRiderFeeds: number;
    invalidWebhookAttempts: number;
    failedNotifications: number;
  };
}

export default function AdminDashboardPage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isDevEnvironment, setIsDevEnvironment] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  const [orders, setOrders] = useState<OrderView[]>([]);
  const [riders, setRiders] = useState<RiderOption[]>([]);
  const [selectedRiderByOrder, setSelectedRiderByOrder] = useState<Record<string, string>>({});
  const [healthInfo, setHealthInfo] = useState<HealthSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  const isOps = user?.role === 'ADMIN' || user?.role === 'DARK_STORE_PICKER';

  const loadAll = useCallback(async () => {
    try {
      const sessRes = await fetch('/api/auth/session');
      const sessData = await sessRes.json();
      const currentUser = sessData.user || null;
      setUser(currentUser);
      setIsDevEnvironment(Boolean(sessData.isDevEnvironment));

      if (!currentUser || !['ADMIN', 'DARK_STORE_PICKER'].includes(currentUser.role)) {
        setLoading(false);
        return;
      }

      const [ordersRes, ridersRes, healthRes] = await Promise.all([
        fetch('/api/orders'),
        fetch('/api/admin/riders'),
        fetch('/api/health'),
      ]);

      const [ordersData, ridersData, healthData] = await Promise.all([
        ordersRes.json(),
        ridersRes.json(),
        healthRes.json(),
      ]);

      if (ordersData.success) setOrders(ordersData.orders);
      if (ridersData.success) {
        setRiders(ridersData.riders);
      }
      if (healthData) setHealthInfo(healthData);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load operations data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  const { health: streamHealth, lastEventSeq } = useEventStream({
    scope: 'admin',
    enabled: Boolean(isOps),
    onEvent: () => {
      void loadAll();
    },
  });

  const handleTransition = async (orderId: string, status: OrderStatus) => {
    setErrorMsg(null);
    const riderId =
      status === 'OUT_FOR_DELIVERY'
        ? selectedRiderByOrder[orderId] || riders[0]?.id
        : undefined;

    const res = await fetch(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, riderId }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setErrorMsg(data.error || 'Transition failed.');
      return;
    }
    void loadAll();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <p className="text-xs font-bold text-slate-600">Loading Dark Store Operations...</p>
      </div>
    );
  }

  if (!isOps) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white p-6 rounded-3xl border border-slate-200 text-center space-y-4 shadow-sm">
          <Lock className="w-10 h-10 text-[#2874F0] mx-auto" />
          <h1 className="text-lg font-black text-slate-900">Dark Store Operations Access</h1>
          <p className="text-xs text-slate-500">
            Sign in with a <strong>DARK_STORE_PICKER</strong> or <strong>ADMIN</strong> account to manage fulfillment.
          </p>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() => setIsAuthOpen(true)}
              className="bg-[#2874F0] text-white text-xs font-black px-5 py-2.5 rounded-full"
            >
              Sign In
            </button>
            <Link
              href="/"
              className="bg-slate-100 text-slate-700 text-xs font-bold px-5 py-2.5 rounded-full"
            >
              Storefront
            </Link>
          </div>
        </div>
        <AuthModal
          isOpen={isAuthOpen}
          onClose={() => setIsAuthOpen(false)}
          onAuthenticated={() => void loadAll()}
          isDevEnvironment={isDevEnvironment}
        />
      </div>
    );
  }

  const filteredOrders = orders.filter(
    (o) => filterStatus === 'ALL' || o.status === filterStatus
  );

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans pb-16">
      <header className="sticky top-0 z-40 bg-slate-900 text-white px-4 py-3 shadow-md">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <Link href="/" className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20">
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="flex items-center gap-2">
              <Store className="w-5 h-5 text-amber-400" />
              <div>
                <h1 className="text-sm font-black">Dark Store Operations Console</h1>
                <p className="text-[11px] text-slate-400">
                  Signed in as {user?.name} ({user?.role})
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ConnectionBadge health={streamHealth} lastEventSeq={lastEventSeq} />
            <button
              type="button"
              onClick={() => void loadAll()}
              className="bg-white/10 hover:bg-white/20 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6 w-full space-y-6">
        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-700 font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {healthInfo && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200">
              <div className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                <Activity className="w-3.5 h-3.5 text-emerald-600" /> Database
              </div>
              <div className="text-lg font-black text-slate-900 mt-1">
                {healthInfo.database?.kind?.toUpperCase()} ({healthInfo.database?.latencyMs}ms)
              </div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-slate-200">
              <div className="text-[11px] font-bold text-slate-500 uppercase">SSE Subscribers</div>
              <div className="text-lg font-black text-[#2874F0] mt-1">
                {healthInfo.realtime?.activeSubscribers ?? 0}
              </div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-slate-200">
              <div className="text-[11px] font-bold text-slate-500 uppercase">Stale Rider Feeds</div>
              <div className="text-lg font-black text-amber-600 mt-1">
                {healthInfo.operations?.staleRiderFeeds ?? 0}
              </div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-slate-200">
              <div className="text-[11px] font-bold text-slate-500 uppercase">Failed Webhooks / Notifs</div>
              <div className="text-lg font-black text-rose-600 mt-1">
                {(healthInfo.operations?.invalidWebhookAttempts ?? 0) +
                  (healthInfo.operations?.failedNotifications ?? 0)}
              </div>
            </div>
          </div>
        )}

        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-2">
            {[
              'ALL',
              'PENDING_PAYMENT',
              'ORDER_CONFIRMED',
              'PACKING_AT_DARK_STORE',
              'OUT_FOR_DELIVERY',
              'ARRIVED_AT_LOCATION',
              'DELIVERED',
              'CANCELLED',
            ].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                  filterStatus === st
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                {st.replace(/_/g, ' ')}
              </button>
            ))}
          </div>

          <div className="divide-y divide-slate-100">
            {filteredOrders.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                No orders in this status.
              </div>
            ) : (
              filteredOrders.map((order) => (
                <div
                  key={order.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-black text-sm text-slate-900">
                        {order.id}
                      </span>
                      <span className="bg-blue-100 text-blue-900 font-black px-2 py-0.5 rounded-full text-[10px]">
                        {order.status.replace(/_/g, ' ')}
                      </span>
                      <span className="text-slate-500">
                        {order.paymentProvider} ({order.paymentStatus})
                      </span>
                    </div>
                    <div className="text-slate-700 font-semibold">
                      {order.customerName} • {order.address.street}, {order.address.area}
                    </div>
                    <div className="text-slate-500">
                      Rider GPS: <strong>{order.riderTracking.feedHealth}</strong>
                      {order.riderTracking.riderName ? ` (${order.riderTracking.riderName})` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {order.status === 'ORDER_CONFIRMED' && (
                      <button
                        type="button"
                        onClick={() => void handleTransition(order.id, 'PACKING_AT_DARK_STORE')}
                        className="bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-black px-3 py-2 rounded-xl"
                      >
                        Start Packing
                      </button>
                    )}

                    {order.status === 'PACKING_AT_DARK_STORE' && (
                      <>
                        <select
                          value={selectedRiderByOrder[order.id] || riders[0]?.id || ''}
                          onChange={(e) =>
                            setSelectedRiderByOrder((prev) => ({
                              ...prev,
                              [order.id]: e.target.value,
                            }))
                          }
                          className="text-xs font-bold border border-slate-200 rounded-xl px-2.5 py-2 bg-slate-50"
                        >
                          {riders.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={riders.length === 0}
                          onClick={() => void handleTransition(order.id, 'OUT_FOR_DELIVERY')}
                          className="bg-amber-400 hover:bg-amber-500 text-slate-950 text-xs font-black px-3 py-2 rounded-xl disabled:opacity-50"
                        >
                          Dispatch to Rider
                        </button>
                      </>
                    )}

                    {user?.role === 'ADMIN' &&
                      !['DELIVERED', 'CANCELLED'].includes(order.status) && (
                        <button
                          type="button"
                          onClick={() => void handleTransition(order.id, 'CANCELLED')}
                          className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold px-3 py-2 rounded-xl"
                        >
                          Cancel
                        </button>
                      )}

                    <Link
                      href={`/order/${order.id}`}
                      className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-3 py-2 rounded-xl flex items-center gap-1"
                    >
                      <span>View</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
