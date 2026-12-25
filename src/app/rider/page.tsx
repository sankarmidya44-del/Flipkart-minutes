'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  Bike,
  ArrowLeft,
  Navigation,
  ShieldCheck,
  Lock,
  AlertCircle,
  CheckCircle2,
  MapPin,
} from 'lucide-react';
import { AuthUser, OrderView } from '@/types';
import { useEventStream } from '@/hooks/useEventStream';
import ConnectionBadge from '@/components/ConnectionBadge';
import AuthModal from '@/components/AuthModal';

export default function RiderConsolePage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isDevEnvironment, setIsDevEnvironment] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [otpByOrder, setOtpByOrder] = useState<Record<string, string>>({});

  const [watchingOrderId, setWatchingOrderId] = useState<string | null>(null);
  const [lastSentCoords, setLastSentCoords] = useState<{ lat: number; lng: number; at: string } | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const lastPingMsRef = useRef<number>(0);

  const isRider = user?.role === 'DELIVERY_RIDER' || user?.role === 'ADMIN';

  const loadAssignedOrders = useCallback(async () => {
    try {
      const sessRes = await fetch('/api/auth/session');
      const sessData = await sessRes.json();
      const currentUser = sessData.user || null;
      setUser(currentUser);
      setIsDevEnvironment(Boolean(sessData.isDevEnvironment));

      if (!currentUser || !['DELIVERY_RIDER', 'ADMIN'].includes(currentUser.role)) {
        setLoading(false);
        return;
      }

      const res = await fetch('/api/orders');
      const data = await res.json();
      if (data.success) {
        setOrders(data.orders || []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load deliveries.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAssignedOrders();
    }, 0);
    return () => {
      clearTimeout(t);
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [loadAssignedOrders]);

  const { health: streamHealth, lastEventSeq } = useEventStream({
    scope: 'rider',
    enabled: Boolean(isRider),
    onEvent: () => {
      void loadAssignedOrders();
    },
  });

  const stopGpsWatch = () => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setWatchingOrderId(null);
  };

  const toggleConsentAndGps = async (order: OrderView, enable: boolean) => {
    setErrorMsg(null);
    setStatusMsg(null);

    if (enable && (typeof navigator === 'undefined' || !navigator.geolocation)) {
      setErrorMsg('Browser Geolocation API is not available on this device.');
      return;
    }

    const res = await fetch('/api/rider/tracking', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: order.id,
        consentGranted: enable,
        trackingEnabled: enable,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setErrorMsg(data.error || 'Failed to update GPS consent.');
      return;
    }

    if (!enable) {
      stopGpsWatch();
      setStatusMsg(`Stopped live GPS sharing for ${order.id}.`);
      void loadAssignedOrders();
      return;
    }

    stopGpsWatch();
    setWatchingOrderId(order.id);
    setStatusMsg(`Live GPS sharing enabled for ${order.id}. Waiting for device fix...`);

    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const nowMs = Date.now();
        if (nowMs - lastPingMsRef.current < 2500) return;
        lastPingMsRef.current = nowMs;

        const payload = {
          orderId: order.id,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy ?? undefined,
          speedKmH:
            typeof pos.coords.speed === 'number' && pos.coords.speed >= 0
              ? pos.coords.speed * 3.6
              : undefined,
          heading:
            typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)
              ? pos.coords.heading
              : undefined,
        };

        const locRes = await fetch('/api/rider/location', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (locRes.ok) {
          setLastSentCoords({
            lat: payload.lat,
            lng: payload.lng,
            at: new Date().toISOString(),
          });
        }
      },
      (geoErr) => {
        setErrorMsg(`Device GPS error (${geoErr.code}): ${geoErr.message}`);
        stopGpsWatch();
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    void loadAssignedOrders();
  };

  const handleMarkArrived = async (orderId: string) => {
    setErrorMsg(null);
    const res = await fetch(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'ARRIVED_AT_LOCATION' }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setErrorMsg(data.error || 'Failed to mark arrived.');
      return;
    }
    void loadAssignedOrders();
  };

  const handleVerifyOtp = async (orderId: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const otp = (otpByOrder[orderId] || '').trim();
    const res = await fetch(`/api/orders/${orderId}/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ otp }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setErrorMsg(data.message || data.error || 'OTP verification failed.');
      void loadAssignedOrders();
      return;
    }
    stopGpsWatch();
    setStatusMsg(`Order ${orderId} verified and marked DELIVERED.`);
    void loadAssignedOrders();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <p className="text-xs font-bold text-slate-600">Loading Rider Console...</p>
      </div>
    );
  }

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setOrders([]);
    setIsAuthOpen(true);
  };

  if (!isRider) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white p-6 rounded-3xl border border-slate-200 text-center space-y-4 shadow-sm">
          <Lock className="w-10 h-10 text-[#2874F0] mx-auto" />
          <h1 className="text-lg font-black text-slate-900">Rider Delivery Console</h1>
          {user ? (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900">
              Currently signed in as <strong>{user.name}</strong> ({user.email}) with role{' '}
              <strong>{user.role}</strong>. Delivery Rider or Admin access is required.
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Sign in with a <strong>DELIVERY_RIDER</strong> or <strong>ADMIN</strong> account to
              stream device GPS and complete OTP handovers.
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {user ? (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="bg-[#2874F0] text-white text-xs font-black px-5 py-2.5 rounded-full"
              >
                Sign Out &amp; Switch Account
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsAuthOpen(true)}
                className="bg-[#2874F0] text-white text-xs font-black px-5 py-2.5 rounded-full"
              >
                Sign In
              </button>
            )}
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
          onAuthenticated={() => void loadAssignedOrders()}
          isDevEnvironment={isDevEnvironment}
        />
      </div>
    );
  }

  const activeDeliveries = orders.filter((o) =>
    ['OUT_FOR_DELIVERY', 'ARRIVED_AT_LOCATION'].includes(o.status)
  );

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans pb-16">
      <header className="sticky top-0 z-40 bg-slate-900 text-white px-4 py-3 shadow-md">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <Link href="/" className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20">
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="flex items-center gap-2">
              <Bike className="w-5 h-5 text-[#FFE500]" />
              <div>
                <h1 className="text-sm font-black">Rider GPS & Handover Console</h1>
                <p className="text-[11px] text-slate-400">
                  {user?.name} ({user?.role})
                </p>
              </div>
            </div>
          </div>

          <ConnectionBadge health={streamHealth} lastEventSeq={lastEventSeq} />
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 w-full space-y-5">
        <div className="bg-blue-50 border border-blue-200 p-4 rounded-2xl text-xs text-blue-950 space-y-1">
          <div className="font-black flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#2874F0]" />
            <span>Device Geolocation Consent Required</span>
          </div>
          <p className="text-blue-800">
            Coordinates are sent to the server only while an order is in active delivery and you explicitly toggle GPS sharing ON. Grant browser location permission when prompted.
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-700 font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {lastSentCoords && (
          <div className="bg-white p-3 rounded-2xl border border-slate-200 text-xs text-slate-700 flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-bold">
              <MapPin className="w-4 h-4 text-emerald-600" />
              Last Device GPS Sent: {lastSentCoords.lat.toFixed(5)}, {lastSentCoords.lng.toFixed(5)}
            </span>
            <span className="text-slate-400">
              {new Date(lastSentCoords.at).toLocaleTimeString()}
            </span>
          </div>
        )}

        {activeDeliveries.length === 0 ? (
          <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center text-xs text-slate-500">
            No active deliveries assigned right now. Wait for Dark Store Operations to dispatch an order.
          </div>
        ) : (
          activeDeliveries.map((order) => {
            const isSharing = watchingOrderId === order.id || order.riderTracking.trackingEnabled;
            return (
              <div
                key={order.id}
                className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="font-mono font-black text-sm text-slate-900">{order.id}</div>
                    <div className="text-xs text-slate-600">
                      {order.customerName} • {order.address.street}, {order.address.area}
                    </div>
                  </div>
                  <span className="bg-amber-100 text-amber-900 text-[10px] font-black px-2.5 py-1 rounded-full">
                    {order.status.replace(/_/g, ' ')}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleConsentAndGps(order, !isSharing)}
                    className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition ${isSharing
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#2874F0] text-white hover:bg-blue-700'
                      }`}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>
                      {isSharing ? 'GPS Sharing Active (Click to Stop)' : 'Consent & Start Live GPS'}
                    </span>
                  </button>

                  {order.status === 'OUT_FOR_DELIVERY' && (
                    <button
                      type="button"
                      onClick={() => void handleMarkArrived(order.id)}
                      className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-black px-4 py-2 rounded-xl"
                    >
                      Mark Arrived at Gate
                    </button>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <label className="text-xs font-black text-slate-800 block">
                    Enter Customer&apos;s 4-Digit Delivery OTP to Complete Handover
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={4}
                      value={otpByOrder[order.id] || ''}
                      onChange={(e) =>
                        setOtpByOrder((prev) => ({ ...prev, [order.id]: e.target.value }))
                      }
                      placeholder="4-digit OTP"
                      className="w-36 text-center font-mono text-base font-black tracking-widest px-3 py-2 border border-slate-300 rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={() => void handleVerifyOtp(order.id)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black px-4 py-2 rounded-xl"
                    >
                      Verify OTP & Deliver
                    </button>
                  </div>
                  {order.otpAttempts > 0 && (
                    <p className="text-[11px] text-amber-700 font-semibold">
                      Failed OTP attempts: {order.otpAttempts} / 5
                    </p>
                  )}
                </div>
              </div>
            );
          })
        )}
      </main>
    </div>
  );
}
