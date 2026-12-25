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
  Package,
  Users,
  Plus,
  LogOut,
  CheckCircle2,
  Upload,
} from 'lucide-react';
import { AdminProduct, AuthUser, Category, OrderStatus, OrderView, StaffMember } from '@/types';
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

type AdminTab = 'orders' | 'catalog' | 'staff';

export default function AdminDashboardPage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isDevEnvironment, setIsDevEnvironment] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('orders');

  const [orders, setOrders] = useState<OrderView[]>([]);
  const [riders, setRiders] = useState<RiderOption[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [adminProducts, setAdminProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedRiderByOrder, setSelectedRiderByOrder] = useState<Record<string, string>>({});
  const [healthInfo, setHealthInfo] = useState<HealthSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [catalogSearch, setCatalogSearch] = useState<string>('');
  const [catalogCategory, setCatalogCategory] = useState<string>('ALL');

  // New Product & Bulk Import state
  const [showNewProduct, setShowNewProduct] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkRawText, setBulkRawText] = useState('');
  const [importingBulk, setImportingBulk] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdDesc, setNewProdDesc] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdOriginalPrice, setNewProdOriginalPrice] = useState('');
  const [newProdUnit, setNewProdUnit] = useState('500 g');
  const [newProdCategory, setNewProdCategory] = useState('dairy-bread-eggs');
  const [newProdImage, setNewProdImage] = useState('');
  const [newProdStock, setNewProdStock] = useState('25');
  const [newProdFastSelling, setNewProdFastSelling] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);

  // Price edit draft per product
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});

  // New Staff form state
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<'DELIVERY_RIDER' | 'DARK_STORE_PICKER' | 'ADMIN'>(
    'DELIVERY_RIDER'
  );
  const [savingStaff, setSavingStaff] = useState(false);

  const isOps = user?.role === 'ADMIN' || user?.role === 'DARK_STORE_PICKER';
  const isAdmin = user?.role === 'ADMIN';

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

      const [ordersRes, ridersRes, healthRes, productsRes] = await Promise.all([
        fetch('/api/orders'),
        fetch('/api/admin/riders'),
        fetch('/api/health'),
        fetch('/api/admin/products'),
      ]);

      const [ordersData, ridersData, healthData, productsData] = await Promise.all([
        ordersRes.json(),
        ridersRes.json(),
        healthRes.json(),
        productsRes.json(),
      ]);

      if (ordersData.success) setOrders(ordersData.orders);
      if (ridersData.success) {
        setRiders(ridersData.riders || []);
        setStaff(ridersData.staff || []);
      }
      if (healthData) setHealthInfo(healthData);
      if (productsData.success) {
        setAdminProducts(productsData.products || []);
        const cats = (productsData.categories || []).filter((c: Category) => c.slug !== 'all');
        setCategories(cats);
        if (cats.length > 0 && !cats.some((c: Category) => c.slug === newProdCategory)) {
          setNewProdCategory(cats[0].slug);
        }
      }
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load operations data.');
    } finally {
      setLoading(false);
    }
  }, [newProdCategory]);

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

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setOrders([]);
    setAdminProducts([]);
    setStaff([]);
    setIsAuthOpen(true);
  };

  const handleTransition = async (orderId: string, status: OrderStatus) => {
    setErrorMsg(null);
    setSuccessMsg(null);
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
    setSuccessMsg(`Order ${orderId} updated to ${status.replace(/_/g, ' ')}.`);
    void loadAll();
  };

  const handleProductPatch = async (
    productId: string,
    patch: Record<string, unknown>,
    message: string
  ) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const res = await fetch(`/api/admin/products/${productId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setErrorMsg(data.error || 'Failed to update product.');
      return;
    }
    setSuccessMsg(message);
    void loadAll();
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingProduct(true);
    try {
      const priceNum = Number(newProdPrice);
      const origNum = newProdOriginalPrice ? Number(newProdOriginalPrice) : undefined;
      const stockNum = Number.parseInt(newProdStock, 10);

      const res = await fetch('/api/admin/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newProdName,
          description: newProdDesc,
          priceRupees: priceNum,
          originalPriceRupees: origNum,
          unit: newProdUnit,
          categorySlug: newProdCategory,
          imageUrl: newProdImage,
          stockOnHand: Number.isNaN(stockNum) ? 0 : stockNum,
          isFastSelling: newProdFastSelling,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Failed to add product.');
        return;
      }

      setNewProdName('');
      setNewProdDesc('');
      setNewProdPrice('');
      setNewProdOriginalPrice('');
      setNewProdImage('');
      setNewProdStock('25');
      setNewProdFastSelling(false);
      setShowNewProduct(false);
      setSuccessMsg(`Added "${data.product.name}" to live catalog.`);
      void loadAll();
    } finally {
      setSavingProduct(false);
    }
  };

  const parseCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const handleBulkFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setBulkRawText(text);
  };

  const handleDownloadSampleCsv = () => {
    const sample = [
      'name,description,priceRupees,originalPriceRupees,unit,categorySlug,stockOnHand,imageUrl,isFastSelling',
      'Kesar Badam Thandai Mix,Traditional saffron almond milk drink mix,195,240,200 g,drinks,50,,false',
      'Men Classic Oxford Formal Shirt,Sky blue wrinkle-free cotton formal shirt,799,1599,Formal Shirt • L,mens-boys-fashion,25,,true',
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'flipkart-minutes-catalog-sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBulkImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const raw = bulkRawText.trim();
    if (!raw) {
      setErrorMsg('Paste CSV/JSON product rows or upload a file first.');
      return;
    }

    let items: Array<Record<string, unknown>> = [];
    try {
      if (raw.startsWith('[') || raw.startsWith('{')) {
        const parsed = JSON.parse(raw);
        items = Array.isArray(parsed) ? parsed : parsed.items || [];
      } else {
        const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
        const startIdx = lines[0]?.toLowerCase().includes('categoryslug') ? 1 : 0;
        items = lines.slice(startIdx).map((line) => {
          const cols = parseCsvLine(line);
          return {
            name: cols[0] || '',
            description: cols[1] || cols[0] || 'Fresh store item',
            priceRupees: Number(cols[2]),
            originalPriceRupees: cols[3] ? Number(cols[3]) : undefined,
            unit: cols[4] || '1 Unit',
            categorySlug: cols[5] || 'dairy-bread-eggs',
            stockOnHand: cols[6] ? Number.parseInt(cols[6], 10) : 25,
            imageUrl: cols[7] || '',
            isFastSelling: cols[8]?.toLowerCase() === 'true',
          };
        });
      }
    } catch {
      setErrorMsg('Could not parse CSV or JSON. Check formatting and try again.');
      return;
    }

    setImportingBulk(true);
    try {
      const res = await fetch('/api/admin/products/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Bulk import failed.');
        return;
      }
      setSuccessMsg(
        `Imported ${data.importedCount} new product(s) (${data.skippedDuplicates} duplicate name(s) skipped).`
      );
      setBulkRawText('');
      setShowBulkImport(false);
      void loadAll();
    } finally {
      setImportingBulk(false);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingStaff(true);
    try {
      const res = await fetch('/api/admin/riders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: staffName,
          email: staffEmail,
          phone: staffPhone || undefined,
          password: staffPassword,
          role: staffRole,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Failed to create staff account.');
        return;
      }
      setStaffName('');
      setStaffEmail('');
      setStaffPhone('');
      setStaffPassword('');
      setSuccessMsg(`Created ${data.user.role} account for ${data.user.email}.`);
      void loadAll();
    } finally {
      setSavingStaff(false);
    }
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
          {user ? (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900">
              Currently signed in as <strong>{user.name}</strong> ({user.email}) with role{' '}
              <strong>{user.role}</strong>. Admin or Dark Store Picker access is required.
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Sign in with a <strong>DARK_STORE_PICKER</strong> or <strong>ADMIN</strong> account
              to manage fulfillment, inventory, and riders.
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
              <span className="hidden sm:inline">Sync</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Sign Out"
              className="bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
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

        {successMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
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
              <div className="text-[11px] font-bold text-slate-500 uppercase">
                Failed Webhooks / Notifs
              </div>
              <div className="text-lg font-black text-rose-600 mt-1">
                {(healthInfo.operations?.invalidWebhookAttempts ?? 0) +
                  (healthInfo.operations?.failedNotifications ?? 0)}
              </div>
            </div>
          </div>
        )}

        {/* Operations Tab Switcher */}
        <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition ${
              activeTab === 'orders'
                ? 'bg-[#2874F0] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Store className="w-4 h-4" />
            <span>Orders &amp; Dispatch ({orders.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition ${
              activeTab === 'catalog'
                ? 'bg-[#2874F0] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>Catalog &amp; Restock ({adminProducts.length})</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('staff')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition ${
                activeTab === 'staff'
                  ? 'bg-[#2874F0] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Riders &amp; Staff ({staff.length})</span>
            </button>
          )}
        </div>

        {/* TAB 1: ORDERS */}
        {activeTab === 'orders' && (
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
                          {order.paymentProvider} ({order.paymentStatus}) • ₹{order.totalAmount}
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

                      {isAdmin && !['DELIVERED', 'CANCELLED'].includes(order.status) && (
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
        )}

        {/* TAB 2: CATALOG & RESTOCK */}
        {activeTab === 'catalog' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-4 rounded-3xl border border-slate-200">
              <div>
                <h2 className="text-sm font-black text-slate-900">
                  Live Dark Store Catalog &amp; Inventory
                </h2>
                <p className="text-xs text-slate-500">
                  Stock and price changes broadcast immediately over SSE to open customer tabs.
                </p>
              </div>
              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowBulkImport((v) => !v);
                      setShowNewProduct(false);
                    }}
                    className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-black px-4 py-2.5 rounded-xl flex items-center gap-1.5"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{showBulkImport ? 'Close Bulk Import' : 'Bulk CSV / JSON Import'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewProduct((v) => !v);
                      setShowBulkImport(false);
                    }}
                    className="bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-black px-4 py-2.5 rounded-xl flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{showNewProduct ? 'Close Form' : 'Add Product'}</span>
                  </button>
                </div>
              )}
            </div>

            {isAdmin && showBulkImport && (
              <form
                onSubmit={handleBulkImportSubmit}
                className="bg-white p-5 rounded-3xl border border-slate-200 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-black text-slate-900 uppercase tracking-wide">
                      Bulk Import Products (CSV or JSON Array — up to 500 per batch)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      CSV columns:{' '}
                      <code>
                        name,description,priceRupees,originalPriceRupees,unit,categorySlug,stockOnHand,imageUrl,isFastSelling
                      </code>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadSampleCsv}
                      className="text-xs font-bold text-[#2874F0] bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg"
                    >
                      Download Sample CSV
                    </button>
                    <label className="text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg cursor-pointer">
                      <span>Upload CSV / JSON</span>
                      <input
                        type="file"
                        accept=".csv,.json,text/csv,application/json"
                        onChange={(e) => void handleBulkFileUpload(e)}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={bulkRawText}
                  onChange={(e) => setBulkRawText(e.target.value)}
                  placeholder="Paste CSV rows or JSON array of products here..."
                  className="w-full text-xs font-mono p-3 rounded-xl border border-slate-200"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={importingBulk}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black px-5 py-2.5 rounded-xl disabled:opacity-50"
                  >
                    {importingBulk ? 'Importing...' : 'Import Products to Live Store'}
                  </button>
                </div>
              </form>
            )}

            {isAdmin && showNewProduct && (
              <form
                onSubmit={handleCreateProduct}
                className="bg-white p-5 rounded-3xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
              >
                <div className="sm:col-span-2 lg:col-span-3 text-xs font-black text-slate-800 uppercase tracking-wide">
                  Add New Storefront Item
                </div>
                <input
                  type="text"
                  required
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  placeholder="Product name (e.g. Amul Fresh Paneer)"
                  className="text-xs px-3 py-2 rounded-xl border border-slate-200"
                />
                <input
                  type="text"
                  required
                  value={newProdUnit}
                  onChange={(e) => setNewProdUnit(e.target.value)}
                  placeholder="Unit (e.g. 200 g, 1 L)"
                  className="text-xs px-3 py-2 rounded-xl border border-slate-200"
                />
                <select
                  value={newProdCategory}
                  onChange={(e) => setNewProdCategory(e.target.value)}
                  className="text-xs px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  {categories.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.icon} {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={newProdPrice}
                  onChange={(e) => setNewProdPrice(e.target.value)}
                  placeholder="Selling Price (₹)"
                  className="text-xs px-3 py-2 rounded-xl border border-slate-200"
                />
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={newProdOriginalPrice}
                  onChange={(e) => setNewProdOriginalPrice(e.target.value)}
                  placeholder="MRP / Original Price (₹, optional)"
                  className="text-xs px-3 py-2 rounded-xl border border-slate-200"
                />
                <input
                  type="number"
                  required
                  min="0"
                  value={newProdStock}
                  onChange={(e) => setNewProdStock(e.target.value)}
                  placeholder="Initial Stock Qty"
                  className="text-xs px-3 py-2 rounded-xl border border-slate-200"
                />
                <input
                  type="text"
                  required
                  value={newProdDesc}
                  onChange={(e) => setNewProdDesc(e.target.value)}
                  placeholder="Short description"
                  className="sm:col-span-2 text-xs px-3 py-2 rounded-xl border border-slate-200"
                />
                <input
                  type="text"
                  value={newProdImage}
                  onChange={(e) => setNewProdImage(e.target.value)}
                  placeholder="Image URL (https://... optional)"
                  className="text-xs px-3 py-2 rounded-xl border border-slate-200"
                />
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={newProdFastSelling}
                    onChange={(e) => setNewProdFastSelling(e.target.checked)}
                  />
                  Mark as Trending / Best Seller
                </label>
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={savingProduct}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black px-5 py-2.5 rounded-xl disabled:opacity-50"
                  >
                    {savingProduct ? 'Saving...' : 'Publish to Live Catalog'}
                  </button>
                </div>
              </form>
            )}

            <div className="bg-white p-3 rounded-2xl border border-slate-200 flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search products by name or ID..."
                className="flex-1 min-w-[200px] text-xs px-3 py-2 rounded-xl border border-slate-200"
              />
              <select
                value={catalogCategory}
                onChange={(e) => setCatalogCategory(e.target.value)}
                className="text-xs font-bold px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
              >
                <option value="ALL">All Categories ({adminProducts.length})</option>
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {adminProducts
                .filter((prod) => {
                  const matchCat =
                    catalogCategory === 'ALL' || prod.categorySlug === catalogCategory;
                  const q = catalogSearch.trim().toLowerCase();
                  const matchSearch =
                    q === '' ||
                    prod.name.toLowerCase().includes(q) ||
                    prod.id.toLowerCase().includes(q);
                  return matchCat && matchSearch;
                })
                .slice(0, 60)
                .map((prod) => {
                const draftPrice = priceDrafts[prod.id] ?? String(prod.price);
                return (
                  <div
                    key={prod.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-sm text-slate-900">{prod.name}</span>
                        <span className="text-slate-500">({prod.unit})</span>
                        {!prod.isActive && (
                          <span className="bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full text-[10px] font-black">
                            HIDDEN
                          </span>
                        )}
                      </div>
                      <div className="text-slate-500">
                        Category: <strong>{prod.categorySlug}</strong> • Available:{' '}
                        <strong
                          className={prod.stock <= 3 ? 'text-rose-600' : 'text-emerald-700'}
                        >
                          {prod.stock}
                        </strong>{' '}
                        (On Hand: {prod.stockOnHand}, Reserved: {prod.reservedStock})
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handleProductPatch(
                            prod.id,
                            { restockDelta: -1 },
                            `Reduced stock for ${prod.name}`
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-black"
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleProductPatch(
                            prod.id,
                            { restockDelta: 10 },
                            `Added +10 stock for ${prod.name}`
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-black"
                      >
                        +10 Stock
                      </button>

                      {isAdmin && (
                        <>
                          <div className="flex items-center gap-1">
                            <span className="text-slate-500 font-bold">₹</span>
                            <input
                              type="number"
                              min="1"
                              step="0.01"
                              value={draftPrice}
                              onChange={(e) =>
                                setPriceDrafts((prev) => ({ ...prev, [prod.id]: e.target.value }))
                              }
                              className="w-20 px-2 py-1.5 rounded-lg border border-slate-200 font-bold"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const parsed = Number(draftPrice);
                                if (!Number.isFinite(parsed) || parsed <= 0) return;
                                void handleProductPatch(
                                  prod.id,
                                  { priceRupees: parsed },
                                  `Updated ${prod.name} price to ₹${parsed}`
                                );
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-[#2874F0] text-white font-black"
                            >
                              Save ₹
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              void handleProductPatch(
                                prod.id,
                                { isActive: !prod.isActive },
                                `${prod.name} is now ${prod.isActive ? 'hidden' : 'visible'}`
                              )
                            }
                            className={`px-3 py-1.5 rounded-lg font-bold border ${
                              prod.isActive
                                ? 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                : 'bg-emerald-600 text-white border-emerald-600'
                            }`}
                          >
                            {prod.isActive ? 'Hide' : 'Enable'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: RIDERS & STAFF (ADMIN ONLY) */}
        {activeTab === 'staff' && isAdmin && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form
              onSubmit={handleCreateStaff}
              className="bg-white p-5 rounded-3xl border border-slate-200 space-y-3 h-fit"
            >
              <h2 className="text-sm font-black text-slate-900">Create Rider / Staff Account</h2>
              <p className="text-xs text-slate-500">
                Riders use these credentials to log into <code>/rider</code> and stream live GPS.
              </p>
              <input
                type="text"
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="Full Name"
                className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200"
              />
              <input
                type="email"
                required
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                placeholder="Email"
                className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200"
              />
              <input
                type="tel"
                value={staffPhone}
                onChange={(e) => setStaffPhone(e.target.value)}
                placeholder="Phone (optional)"
                className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200"
              />
              <input
                type="password"
                required
                minLength={8}
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                placeholder="Password (min 8 chars)"
                className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200"
              />
              <select
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value as typeof staffRole)}
                className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
              >
                <option value="DELIVERY_RIDER">DELIVERY_RIDER</option>
                <option value="DARK_STORE_PICKER">DARK_STORE_PICKER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
              <button
                type="submit"
                disabled={savingStaff}
                className="w-full bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-black py-2.5 rounded-xl disabled:opacity-50"
              >
                {savingStaff ? 'Creating...' : 'Create Staff Account'}
              </button>
            </form>

            <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 overflow-hidden">
              <div className="p-4 bg-slate-50 border-b border-slate-200 text-xs font-black text-slate-800 uppercase">
                Active Operations Team
              </div>
              <div className="divide-y divide-slate-100">
                {staff.map((member) => (
                  <div
                    key={member.id}
                    className="p-4 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-black text-slate-900">{member.name}</div>
                      <div className="text-slate-500">
                        {member.email}
                        {member.phone ? ` • ${member.phone}` : ''}
                      </div>
                    </div>
                    <span className="bg-slate-100 text-slate-800 font-black px-2.5 py-1 rounded-full text-[10px]">
                      {member.role}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
