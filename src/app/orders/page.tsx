'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ExternalLink,
  RefreshCw,
  ShoppingBag,
  Lock,
} from 'lucide-react';
import { AuthUser, OrderView } from '@/types';
import NotificationDrawer from '@/components/NotificationDrawer';
import AuthModal from '@/components/AuthModal';

export default function OrdersHistoryPage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isDevEnvironment, setIsDevEnvironment] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const sessRes = await fetch('/api/auth/session');
      const sessData = await sessRes.json();
      setUser(sessData.user || null);
      setIsDevEnvironment(Boolean(sessData.isDevEnvironment));

      if (!sessData.user) {
        setOrders([]);
        return;
      }

      const res = await fetch('/api/orders');
      const data = await res.json();
      if (data.success && data.orders) {
        setOrders(data.orders);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadOrders();
    }, 0);
    return () => clearTimeout(t);
  }, [loadOrders]);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 px-4 py-3 shadow-xs">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2 text-xs font-black text-slate-700 hover:text-[#2874F0]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Storefront</span>
          </Link>

          <div className="flex items-center gap-1.5">
            <span className="bg-[#2874F0] text-white text-xs font-black px-2 py-0.5 rounded">
              Flipkart
            </span>
            <span className="bg-[#FFE500] text-slate-950 text-xs font-black px-1.5 py-0.5 rounded">
              MY ORDERS
            </span>
          </div>

          <button
            type="button"
            onClick={() => void loadOrders()}
            className="text-xs text-slate-500 hover:text-[#2874F0] font-bold flex items-center gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 w-full space-y-4">
        {!loading && !user ? (
          <div className="bg-white p-10 rounded-3xl border border-slate-200 text-center space-y-3">
            <Lock className="w-10 h-10 text-[#2874F0] mx-auto" />
            <h2 className="font-black text-slate-900">Sign In to View Your Orders</h2>
            <p className="text-xs text-slate-500">
              Order history is private and scoped to your authenticated account.
            </p>
            <button
              type="button"
              onClick={() => setIsAuthOpen(true)}
              className="bg-[#2874F0] text-white font-black text-xs px-6 py-2.5 rounded-full"
            >
              Sign In
            </button>
          </div>
        ) : loading ? (
          <div className="p-12 text-center text-slate-400 text-sm bg-white rounded-3xl border border-slate-200">
            Loading your orders...
          </div>
        ) : orders.length === 0 ? (
          <div className="p-16 text-center text-slate-400 text-sm bg-white rounded-3xl border border-slate-200 space-y-3">
            <ShoppingBag className="w-12 h-12 mx-auto text-slate-300" />
            <h3 className="font-black text-slate-800 text-base">No orders yet</h3>
            <Link
              href="/"
              className="inline-block bg-[#2874F0] text-white font-black text-xs px-6 py-2.5 rounded-full"
            >
              Start Shopping
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => (
              <div
                key={order.id}
                className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-sm text-slate-900">{order.id}</span>
                    <span className="bg-blue-100 text-blue-900 text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase">
                      {order.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {new Date(order.createdAt).toLocaleString()}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-600">
                    <strong>₹{order.totalAmount.toFixed(2)}</strong> • {order.items.length} item(s) •{' '}
                    {order.paymentProvider} ({order.paymentStatus})
                  </div>
                  <Link
                    href={`/order/${order.id}`}
                    className="bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-black px-4 py-2 rounded-xl flex items-center gap-1.5"
                  >
                    <span>Live Tracking</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onAuthenticated={() => void loadOrders()}
        isDevEnvironment={isDevEnvironment}
      />

      <NotificationDrawer user={user} />
    </div>
  );
}
