'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Header from '@/components/Header';
import CategoryBar from '@/components/CategoryBar';
import ProductCard from '@/components/ProductCard';
import CartDrawer from '@/components/CartDrawer';
import NotificationDrawer from '@/components/NotificationDrawer';
import BannerCarousel from '@/components/BannerCarousel';
import ActiveOrderPill from '@/components/ActiveOrderPill';
import ProductDetailModal from '@/components/ProductDetailModal';
import AuthModal from '@/components/AuthModal';
import { SAVED_ADDRESSES } from '@/components/AddressModal';
import { AuthUser, Category, DarkStore, DeliveryAddress, OrderItem, Product } from '@/types';
import { Flame, ArrowRight, Filter, LayoutGrid, Zap } from 'lucide-react';
import { useEventStream } from '@/hooks/useEventStream';

export default function HomePage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [darkStore, setDarkStore] = useState<DarkStore | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedAddress, setSelectedAddress] = useState<DeliveryAddress>(SAVED_ADDRESSES[0]);
  const [selectedDetailProduct, setSelectedDetailProduct] = useState<Product | null>(null);
  const [catalogSeq, setCatalogSeq] = useState<number>(0);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [isDevEnvironment, setIsDevEnvironment] = useState<boolean>(false);
  const [isAuthOpen, setIsAuthOpen] = useState<boolean>(false);
  const [paymentAvailability, setPaymentAvailability] = useState({
    razorpayConfigured: false,
    stripeConfigured: false,
    codEnabled: true,
  });

  const [priceFilter, setPriceFilter] = useState<'all' | 'under50' | 'under100' | 'fastSelling'>('all');
  const [sortBy, setSortBy] = useState<'recommended' | 'priceLow' | 'priceHigh'>('recommended');

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/session');
      const data = await res.json();
      if (data.success) {
        setUser(data.user || null);
        setIsDevEnvironment(Boolean(data.isDevEnvironment));
      }
    } catch {
      // Quiet fail
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const res = await fetch('/api/products');
      const data = await res.json();
      if (data.success) {
        setCategories(data.categories);
        setProducts(data.products);
        setDarkStore(data.darkStore || null);
        if (typeof data.latestEventSeq === 'number') {
          setCatalogSeq(data.latestEventSeq);
        }
        if (data.providers?.payments) {
          setPaymentAvailability(data.providers.payments);
        }
        try {
          const savedRaw = localStorage.getItem('fk_minutes_cart_v1');
          if (savedRaw) {
            const savedCart = JSON.parse(savedRaw) as OrderItem[];
            if (Array.isArray(savedCart)) {
              const prodMap = new Map((data.products as Product[]).map((p) => [p.id, p]));
              const reconciled = savedCart
                .map((item) => {
                  const p = prodMap.get(item.productId);
                  if (!p || p.stock <= 0) return null;
                  return {
                    ...item,
                    name: p.name,
                    price: p.price,
                    unit: p.unit,
                    imageUrl: p.imageUrl,
                    quantity: Math.min(item.quantity, p.stock),
                  };
                })
                .filter(Boolean) as OrderItem[];
              setCart(reconciled);
            }
          }
        } catch {
          // Ignore invalid localStorage cart
        }
      } else {
        setLoadError(data.error || 'Failed to load catalog.');
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Network error loading catalog.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadSession();
      void loadCatalog();
    }, 0);
    return () => clearTimeout(t);
  }, [loadSession, loadCatalog]);

  useEffect(() => {
    try {
      localStorage.setItem('fk_minutes_cart_v1', JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  // Real-time inventory push via SSE
  const { health: streamHealth, lastEventSeq } = useEventStream({
    scope: 'catalog',
    enabled: !isLoading,
    initialLastEventSeq: catalogSeq,
    onEvent: (ev) => {
      if (ev.eventType === 'CATALOG_UPDATED') {
        void loadCatalog();
        return;
      }
      if (ev.eventType === 'INVENTORY_UPDATED' && ev.payload) {
        const productId = String(ev.payload.productId || '');
        const availableStock = Number(ev.payload.availableStock);
        const stockOnHand = Number(ev.payload.stockOnHand);
        const reservedStock = Number(ev.payload.reservedStock);
        if (!productId || Number.isNaN(availableStock)) return;

        setProducts((prev) =>
          prev.map((p) =>
            p.id === productId
              ? { ...p, stock: availableStock, stockOnHand, reservedStock }
              : p
          )
        );
      }
    },
  });

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
  };

  const handleAddToCart = (product: Product) => {
    if (product.stock <= 0) return;
    setCart((prev) => {
      const existing = prev.find((item) => item.productId === product.id);
      if (existing) {
        if (existing.quantity >= product.stock) return prev;
        return prev.map((item) =>
          item.productId === product.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          price: product.price,
          quantity: 1,
          unit: product.unit,
          imageUrl: product.imageUrl,
        },
      ];
    });
  };

  const handleUpdateQuantity = (productId: string, delta: number) => {
    const prod = products.find((p) => p.id === productId);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          if (prod && nextQty > prod.stock) return item;
          return { ...item, quantity: nextQty };
        })
        .filter(Boolean) as OrderItem[]
    );
  };

  const filteredProducts = products
    .filter((p) => {
      const matchesCategory = activeCategory === 'all' || p.categorySlug === activeCategory;
      const matchesSearch =
        searchQuery.trim() === '' ||
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.categorySlug.toLowerCase().includes(searchQuery.toLowerCase());

      let matchesPrice = true;
      if (priceFilter === 'under50') matchesPrice = p.price <= 50;
      if (priceFilter === 'under100') matchesPrice = p.price <= 100;
      if (priceFilter === 'fastSelling') matchesPrice = Boolean(p.isFastSelling);

      return matchesCategory && matchesSearch && matchesPrice;
    })
    .sort((a, b) => {
      if (sortBy === 'priceLow') return a.price - b.price;
      if (sortBy === 'priceHigh') return b.price - a.price;
      return 0;
    });

  const cartTotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const totalCartItems = cart.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-900 pb-20 md:pb-8">
      <Header
        cartCount={totalCartItems}
        cartTotal={cartTotal}
        onOpenCart={() => setIsCartOpen(true)}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        selectedAddress={selectedAddress}
        onSelectAddress={setSelectedAddress}
        user={user}
        onOpenAuth={() => setIsAuthOpen(true)}
        onLogout={handleLogout}
        streamHealth={streamHealth}
        lastEventSeq={lastEventSeq}
      />

      <CategoryBar
        categories={categories}
        activeCategory={activeCategory}
        onSelectCategory={setActiveCategory}
      />

      <main className="max-w-7xl mx-auto px-4 py-6 flex-1 w-full space-y-8">
        {!searchQuery && activeCategory === 'all' && (
          <BannerCarousel
            onQuickFilter={setActiveCategory}
            darkStore={darkStore}
            productCount={products.length}
            streamHealth={streamHealth}
            lastEventSeq={lastEventSeq}
          />
        )}

        {/* Visual Shop by Category Grid */}
        {!searchQuery && activeCategory === 'all' && categories.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <LayoutGrid className="w-4 h-4 text-[#2874F0]" />
              <h2 className="text-sm font-black text-slate-900 uppercase tracking-wide">
                Shop by Category
              </h2>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              {categories.map((cat) => {
                const count =
                  cat.slug === 'all'
                    ? products.length
                    : products.filter((p) => p.categorySlug === cat.slug).length;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.slug)}
                    className="bg-white hover:bg-blue-50/60 border border-slate-200/80 hover:border-blue-300 rounded-2xl p-3 text-center transition shadow-2xs hover:shadow-sm group flex flex-col items-center gap-1.5"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-slate-100 group-hover:bg-blue-100/70 flex items-center justify-center text-2xl transition">
                      {cat.icon}
                    </div>
                    <div className="text-[11px] font-extrabold text-slate-800 line-clamp-1">
                      {cat.name}
                    </div>
                    <span className="text-[10px] font-semibold text-slate-400">
                      {count} items
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Filter & Sort Bar */}
        <div className="bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1">
              <Filter className="w-3.5 h-3.5" />
              Filter:
            </span>
            {[
              { id: 'all', label: 'All Items' },
              { id: 'under50', label: 'Under ₹50' },
              { id: 'under100', label: 'Under ₹100' },
              { id: 'fastSelling', label: 'Best Sellers' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setPriceFilter(f.id as typeof priceFilter)}
                className={`text-xs font-black px-3 py-1.5 rounded-xl border transition ${
                  priceFilter === f.id
                    ? 'bg-[#2874F0] text-white border-[#2874F0]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-slate-500">Sort by:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="text-xs font-black bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5"
            >
              <option value="recommended">Recommended</option>
              <option value="priceLow">Price: Low to High</option>
              <option value="priceHigh">Price: High to Low</option>
            </select>
          </div>
        </div>

        {loadError && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-700 font-bold flex items-center justify-between">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadCatalog()}
              className="bg-rose-600 text-white px-3 py-1 rounded-lg"
            >
              Retry
            </button>
          </div>
        )}

        {!searchQuery && activeCategory === 'all' && priceFilter === 'all' && products.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Flame className="w-5 h-5 text-rose-600 fill-current" />
                <h2 className="text-base font-black text-slate-900">Trending & Fast Selling</h2>
              </div>
              <button
                type="button"
                onClick={() => setPriceFilter('fastSelling')}
                className="text-xs font-bold text-[#2874F0] hover:underline"
              >
                View all →
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {products
                .filter((p) => p.isFastSelling)
                .slice(0, 5)
                .map((product) => {
                  const inCart = cart.find((i) => i.productId === product.id)?.quantity || 0;
                  return (
                    <ProductCard
                      key={product.id}
                      product={product}
                      quantityInCart={inCart}
                      onAddToCart={handleAddToCart}
                      onUpdateQuantity={handleUpdateQuantity}
                      onSelect={setSelectedDetailProduct}
                    />
                  );
                })}
            </div>
          </section>
        )}

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
              <span>
                {activeCategory === 'all'
                  ? 'Live Dark Store Catalog'
                  : categories.find((c) => c.slug === activeCategory)?.name || 'Category'}
              </span>
              <span className="text-xs font-semibold text-slate-400">
                ({filteredProducts.length} items)
              </span>
            </h2>
            {(activeCategory !== 'all' || searchQuery || priceFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('all');
                  setSearchQuery('');
                  setPriceFilter('all');
                }}
                className="text-xs font-bold text-[#2874F0] hover:underline"
              >
                Reset filters
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {[...Array(10)].map((_, i) => (
                <div key={i} className="h-64 bg-slate-200/70 rounded-3xl animate-pulse" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="text-center py-16 bg-white rounded-3xl border border-slate-200 p-8 space-y-3">
              <h3 className="text-base font-black text-slate-800">No matching items</h3>
              <p className="text-xs text-slate-500">
                Try clearing your search or switching back to All Items.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setActiveCategory('all');
                  setPriceFilter('all');
                }}
                className="text-xs bg-[#2874F0] text-white font-black px-5 py-2.5 rounded-full"
              >
                Clear All Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {filteredProducts.map((product) => {
                const inCart = cart.find((i) => i.productId === product.id)?.quantity || 0;
                return (
                  <ProductCard
                    key={product.id}
                    product={product}
                    quantityInCart={inCart}
                    onAddToCart={handleAddToCart}
                    onUpdateQuantity={handleUpdateQuantity}
                    onSelect={setSelectedDetailProduct}
                  />
                );
              })}
            </div>
          )}
        </section>
      </main>

      <footer className="bg-slate-900 text-slate-300 border-t border-slate-800 mt-12">
        <div className="max-w-7xl mx-auto px-4 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 font-black text-white text-sm">
              <Zap className="w-4 h-4 text-[#FFE500] fill-current" />
              <span>Flipkart Minutes</span>
            </div>
            <p className="text-slate-400">
              Server-authoritative inventory, SSE real-time streams, and consent-based rider GPS.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-bold">
            <Link href="/orders" className="hover:text-white transition">
              My Orders
            </Link>
            <Link href="/admin" className="hover:text-white transition">
              Dark Store Ops
            </Link>
            <Link href="/rider" className="hover:text-white transition">
              Rider Console
            </Link>
            <Link href="/api/health" className="hover:text-white transition">
              System Health
            </Link>
          </div>
        </div>
      </footer>

      <ActiveOrderPill user={user} />

      {cart.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 p-3 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-2xl md:hidden">
          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="w-full bg-[#2874F0] text-white font-black py-3 px-4 rounded-2xl flex items-center justify-between"
          >
            <div className="text-left leading-tight">
              <span className="text-[11px] text-blue-200">{totalCartItems} items</span>
              <div className="text-sm font-black">₹{cartTotal}</div>
            </div>
            <div className="flex items-center gap-1.5 bg-[#FFE500] text-slate-950 px-3.5 py-1.5 rounded-xl text-xs font-black">
              <span>Checkout</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </button>
        </div>
      )}

      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        cart={cart}
        onUpdateQuantity={handleUpdateQuantity}
        onClearCart={() => setCart([])}
        selectedAddress={selectedAddress}
        user={user}
        onRequireAuth={() => {
          setIsCartOpen(false);
          setIsAuthOpen(true);
        }}
        paymentAvailability={paymentAvailability}
      />

      <ProductDetailModal
        product={selectedDetailProduct}
        onClose={() => setSelectedDetailProduct(null)}
        quantityInCart={
          selectedDetailProduct
            ? cart.find((i) => i.productId === selectedDetailProduct.id)?.quantity || 0
            : 0
        }
        onAddToCart={handleAddToCart}
        onUpdateQuantity={handleUpdateQuantity}
      />

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onAuthenticated={(u) => setUser(u)}
        isDevEnvironment={isDevEnvironment}
      />

      <NotificationDrawer user={user} />
    </div>
  );
}
