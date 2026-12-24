'use client';

import React, { useState, useEffect, useCallback, use } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Clock,
  RefreshCw,
  Mail,
  XCircle,
  Lock,
} from 'lucide-react';
import { AuthUser, OrderView } from '@/types';
import { useEventStream } from '@/hooks/useEventStream';
import ConnectionBadge from '@/components/ConnectionBadge';
import AuthModal from '@/components/AuthModal';
import NotificationDrawer from '@/components/NotificationDrawer';
import ProductImage from '@/components/ProductImage';

const TrackingMap = dynamic(() => import('@/components/TrackingMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[380px] bg-slate-100 animate-pulse rounded-2xl flex items-center justify-center text-slate-500 font-bold text-xs">
      Loading Delivery Map...
    </div>
  ),
});

export default function OrderTrackingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: orderId } = use(params);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [isDevEnvironment, setIsDevEnvironment] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  const [order, setOrder] = useState<OrderView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const loadOrder = useCallback(async () => {
    try {
      const sessRes = await fetch('/api/auth/session');
      const sessData = await sessRes.json();
      if (sessData.success) {
        setUser(sessData.user || null);
        setIsDevEnvironment(Boolean(sessData.isDevEnvironment));
      }

      if (!sessData.user) {
        setLoading(false);
        return;
      }

      const res = await fetch(`/api/orders/${orderId}`);
      const data = await res.json();
      if (res.ok && data.success && data.order) {
        setOrder(data.order);
        setError(null);
      } else {
        setError(data.error || 'Unable to load order.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error loading order.');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadOrder();
    }, 0);
    return () => clearTimeout(t);
  }, [loadOrder]);

  const orderLatestSeq = order?.events?.length
    ? order.events[order.events.length - 1].seq
    : 0;

  const { health, lastEventSeq, lastHeartbeatAt, errorMsg: streamError } = useEventStream({
    scope: 'order',
    orderId,
    enabled: Boolean(user && order),
    initialLastEventSeq: orderLatestSeq,
    onEvent: () => {
      // Fetch authoritative order state whenever a committed server event arrives
      void loadOrder();
    },
  });

  const handleCancelOrder = async () => {
    if (!order) return;
    setActionBusy(true);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'CANCELLED', reason: 'Cancelled by customer' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setActionMsg(data.error || 'Failed to cancel order.');
      } else {
        setOrder(data.order);
        setActionMsg('Order cancelled and stock released.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleResendOtp = async () => {
    if (!order) return;
    setActionBusy(true);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/orders/${order.id}/otp/resend`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setActionMsg(data.error || 'Failed to resend OTP.');
      } else {
        const statuses = (data.notifications || []) as Array<{
          channel: string;
          status: string;
        }>;
        const summary = statuses.map((s) => `${s.channel}: ${s.status}`).join(', ');
        setActionMsg(`New OTP generated and queued (${summary || 'processed'}).`);
        void loadOrder();
      }
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-[#2874F0] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-bold text-slate-600">Loading order details...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white p-6 rounded-3xl border border-slate-200 text-center space-y-4 shadow-sm">
          <Lock className="w-10 h-10 text-[#2874F0] mx-auto" />
          <h1 className="text-lg font-black text-slate-900">Sign In Required</h1>
          <p className="text-xs text-slate-500">
            Order tracking and live SSE telemetry are private to the order owner, assigned rider, and operations staff.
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
              Back to Store
            </Link>
          </div>
        </div>
        <AuthModal
          isOpen={isAuthOpen}
          onClose={() => setIsAuthOpen(false)}
          onAuthenticated={(u) => {
            setUser(u);
            void loadOrder();
          }}
          isDevEnvironment={isDevEnvironment}
        />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white p-6 rounded-3xl border border-slate-200 text-center space-y-4">
          <AlertCircle className="w-12 h-12 text-rose-500 mx-auto" />
          <h2 className="text-lg font-black text-slate-900">Unable to Load Order</h2>
          <p className="text-xs text-slate-500">{error || 'Order not found.'}</p>
          <Link
            href="/"
            className="inline-block bg-[#2874F0] text-white text-xs font-black px-6 py-2.5 rounded-full"
          >
            Return to Storefront
          </Link>
        </div>
      </div>
    );
  }

  const canCancel = ['PENDING_PAYMENT', 'ORDER_CONFIRMED'].includes(order.status);
  const canResendOtp = !['PENDING_PAYMENT', 'DELIVERED', 'CANCELLED'].includes(order.status);

  const stages = [
    { key: 'ORDER_CONFIRMED', label: 'Confirmed', icon: '✅' },
    { key: 'PACKING_AT_DARK_STORE', label: 'Packing', icon: '📦' },
    { key: 'OUT_FOR_DELIVERY', label: 'On the Way', icon: '🛵' },
    { key: 'ARRIVED_AT_LOCATION', label: 'At Gate', icon: '🏠' },
    { key: 'DELIVERED', label: 'Delivered', icon: '🎉' },
  ] as const;

  const stageIdx = stages.findIndex((s) => s.key === order.status);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 px-4 py-3 shadow-xs">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          <Link
            href="/"
            className="flex items-center gap-2 text-xs font-black text-slate-700 hover:text-[#2874F0]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Storefront</span>
          </Link>

          <div className="flex items-center gap-2">
            <span className="bg-[#2874F0] text-white text-xs font-black px-2 py-0.5 rounded">
              Flipkart
            </span>
            <span className="bg-[#FFE500] text-slate-950 text-xs font-black px-1.5 py-0.5 rounded">
              LIVE ORDER
            </span>
          </div>

          <ConnectionBadge
            health={health}
            lastEventSeq={lastEventSeq}
            lastHeartbeatAt={lastHeartbeatAt}
          />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 w-full space-y-6">
        {streamError && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-800 font-bold">
            {streamError}
          </div>
        )}

        {actionMsg && (
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl text-xs text-blue-900 font-bold">
            {actionMsg}
          </div>
        )}

        <div className="bg-slate-900 text-white rounded-3xl p-6 shadow-xl border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 bg-[#FFE500] text-slate-950 text-xs font-black px-3 py-1 rounded-full">
              <span>{order.status.replace(/_/g, ' ')}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black">Order {order.id}</h1>
            <p className="text-xs text-slate-300">
              Payment: <strong>{order.paymentProvider}</strong> ({order.paymentStatus}) • Last updated:{' '}
              {new Date(order.updatedAt).toLocaleTimeString()}
            </p>
          </div>

          <div className="bg-white/10 p-4 rounded-2xl border border-white/15 text-xs space-y-1 min-w-[210px]">
            <div className="text-amber-300 font-bold flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              <span>Estimated Delivery Target</span>
            </div>
            <div className="text-base font-black">
              {order.status === 'DELIVERED'
                ? `Delivered at ${new Date(order.otpVerifiedAt || order.updatedAt).toLocaleTimeString()}`
                : order.status === 'CANCELLED'
                ? 'Order Cancelled'
                : order.estimatedDeliveryAt
                ? new Date(order.estimatedDeliveryAt).toLocaleTimeString()
                : 'Awaiting payment confirmation'}
            </div>
            <div className="text-[11px] text-slate-300">
              Hub: {order.darkStore.name}
            </div>
          </div>
        </div>

        {/* Honest Server-Committed Delivery Stepper */}
        {order.status !== 'CANCELLED' && (
          <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-xs">
            <div className="grid grid-cols-5 gap-2">
              {stages.map((st, idx) => {
                const done = stageIdx >= idx;
                const current = stageIdx === idx;
                const matchedEvent = order.events.find(
                  (ev) =>
                    ev.payload?.toStatus === st.key ||
                    (st.key === 'ORDER_CONFIRMED' &&
                      ev.eventType === 'ORDER_CREATED' &&
                      ev.payload?.status === 'ORDER_CONFIRMED')
                );
                return (
                  <div key={st.key} className="flex flex-col items-center text-center gap-1.5">
                    <div
                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-2xl flex items-center justify-center text-base sm:text-lg border transition ${
                        current
                          ? 'bg-[#2874F0] text-white border-[#2874F0] shadow-md ring-4 ring-blue-100'
                          : done
                          ? 'bg-emerald-500 text-white border-emerald-500'
                          : 'bg-slate-100 text-slate-400 border-slate-200'
                      }`}
                    >
                      {st.icon}
                    </div>
                    <div
                      className={`text-[10px] sm:text-xs font-black ${
                        done ? 'text-slate-900' : 'text-slate-400'
                      }`}
                    >
                      {st.label}
                    </div>
                    <div className="text-[9px] text-slate-400 font-mono hidden sm:block">
                      {matchedEvent
                        ? new Date(matchedEvent.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Pending'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-3xl p-4 shadow-xs border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-slate-900 text-sm">
                Delivery Route & Rider Telemetry
              </h3>
              <button
                type="button"
                onClick={() => void loadOrder()}
                className="text-xs font-bold text-[#2874F0] flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Sync
              </button>
            </div>

            <div className="w-full h-[380px]">
              <TrackingMap
                darkStoreCoords={order.darkStore.coordinates}
                customerCoords={order.address.coordinates}
                riderCoords={order.riderTracking.currentCoords}
                riderSpeedKmH={order.riderTracking.speedKmH}
                riderName={order.riderTracking.riderName}
                feedHealth={order.riderTracking.feedHealth}
                lastReportedAt={order.riderTracking.lastReportedAt}
                accuracyMeters={order.riderTracking.accuracyMeters}
              />
            </div>

            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-black text-slate-900">
                  {order.riderTracking.riderName || 'Rider not yet assigned'}
                </div>
                <div className="text-slate-500">
                  {order.riderTracking.riderPhone
                    ? `Contact: ${order.riderTracking.riderPhone}`
                    : 'Assigned when packing completes'}
                </div>
              </div>
              <div className="text-right">
                <div className="font-bold text-slate-700">
                  GPS Status: {order.riderTracking.feedHealth.replace(/_/g, ' ')}
                </div>
                <div className="text-[11px] text-slate-500">
                  {order.riderTracking.lastReportedAt
                    ? `Last ping: ${new Date(order.riderTracking.lastReportedAt).toLocaleTimeString()}`
                    : 'No GPS coordinates received yet'}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {/* OTP Security Notice */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#2874F0]" />
                <h3 className="text-xs font-black text-slate-900 uppercase">
                  Doorstep OTP Security
                </h3>
              </div>

              {order.status === 'DELIVERED' ? (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>OTP verified at doorstep. Order delivered.</span>
                </div>
              ) : (
                <>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    For security, delivery OTPs are never displayed in public APIs or web pages. Your 4-digit OTP is sent only through configured Email/SMS channels.
                  </p>
                  <div className="space-y-1.5">
                    {order.notifications.map((n) => (
                      <div
                        key={n.id}
                        className="p-2 bg-slate-50 rounded-xl border border-slate-200 text-[11px] flex items-center justify-between"
                      >
                        <span className="font-bold text-slate-700">
                          {n.channel} ({n.provider || 'Unconfigured'})
                        </span>
                        <span
                          className={`font-black px-2 py-0.5 rounded-full ${
                            n.status === 'SENT'
                              ? 'bg-emerald-100 text-emerald-800'
                              : n.status === 'SKIPPED_UNCONFIGURED'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {n.status}
                        </span>
                      </div>
                    ))}
                  </div>
                  {canResendOtp && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleResendOtp}
                      className="w-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-black py-2.5 rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Resend Delivery OTP</span>
                    </button>
                  )}
                </>
              )}

              {canCancel && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleCancelOrder}
                  className="w-full bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-black py-2 rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Cancel Order</span>
                </button>
              )}
            </div>

            {/* Auditable Event History */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
              <h3 className="text-xs font-black text-slate-900 uppercase">
                Committed Server Event Log ({order.events.length})
              </h3>
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {order.events.map((ev) => (
                  <div
                    key={ev.eventId}
                    className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-[11px] space-y-0.5"
                  >
                    <div className="flex items-center justify-between font-black text-slate-800">
                      <span>{ev.eventType}</span>
                      <span className="font-mono text-slate-400">#{ev.seq}</span>
                    </div>
                    <div className="text-slate-500">
                      Actor: {ev.actorRole || 'SYSTEM'} •{' '}
                      {new Date(ev.createdAt).toLocaleTimeString()}
                    </div>
                    {typeof ev.payload.toStatus === 'string' && (
                      <div className="text-[#2874F0] font-bold">
                        Status → {ev.payload.toStatus}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-3xl p-6 shadow-xs border border-slate-200 space-y-4">
          <h3 className="font-black text-slate-900 text-sm">
            Items ({order.items.length}) • Total ₹{order.totalAmount.toFixed(2)}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {order.items.map((item) => (
              <div
                key={item.productId}
                className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100"
              >
                <ProductImage
                  src={item.imageUrl}
                  alt={item.name}
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200"
                />
                <div className="flex-1 min-w-0 text-xs">
                  <div className="font-bold text-slate-900 truncate">{item.name}</div>
                  <div className="text-slate-500">
                    {item.quantity} × ₹{item.price} ({item.unit})
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>

      <NotificationDrawer user={user} />
    </div>
  );
}
