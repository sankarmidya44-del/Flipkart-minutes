'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ShoppingBag,
  Zap,
  ChevronDown,
  Search,
  Store,
  Package,
  Bike,
  User,
  LogOut,
  Sparkles,
  KeyRound,
} from 'lucide-react';
import { AuthUser, DeliveryAddress } from '@/types';
import AddressModal from './AddressModal';
import PasswordModal from './PasswordModal';
import ConnectionBadge from './ConnectionBadge';
import { ConnectionHealth } from '@/hooks/useEventStream';

interface HeaderProps {
  cartCount: number;
  cartTotal: number;
  onOpenCart: () => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  selectedAddress: DeliveryAddress;
  onSelectAddress: (addr: DeliveryAddress) => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  streamHealth?: ConnectionHealth;
  lastEventSeq?: number;
}

const QUICK_SEARCH_CHIPS = [
  'Biryani',
  'Juice',
  'Facewash',
  'Makeup',
  'Perfume',
  'Saree',
  'Formal Suit',
  'Shoes',
  'Headphones',
];

export default function Header({
  cartCount,
  cartTotal,
  onOpenCart,
  searchQuery,
  setSearchQuery,
  selectedAddress,
  onSelectAddress,
  user,
  onOpenAuth,
  onLogout,
  streamHealth,
  lastEventSeq,
}: HeaderProps) {
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);

  const isOps = user?.role === 'ADMIN' || user?.role === 'DARK_STORE_PICKER';
  const isRider = user?.role === 'DELIVERY_RIDER' || user?.role === 'ADMIN';

  return (
    <>
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 shadow-xs">
        <div className="bg-gradient-to-r from-[#FFE500] via-yellow-400 to-[#FFE500] text-slate-950 px-4 py-1.5 text-xs font-black flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Zap className="w-4 h-4 fill-current text-slate-950" />
            <span className="truncate">
              FLIPKART MINUTES • LIVE INVENTORY & REAL-TIME DELIVERY
            </span>
          </div>
          <div className="hidden md:flex items-center gap-4 text-xs font-bold text-slate-900">
            {isOps && (
              <Link href="/admin" className="hover:underline flex items-center gap-1">
                <Store className="w-3.5 h-3.5" /> Dark Store Ops
              </Link>
            )}
            {isRider && (
              <Link href="/rider" className="hover:underline flex items-center gap-1">
                <Bike className="w-3.5 h-3.5" /> Rider GPS Console
              </Link>
            )}
            {streamHealth && (
              <ConnectionBadge health={streamHealth} lastEventSeq={lastEventSeq} />
            )}
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 lg:gap-4">
            <Link href="/" className="flex items-center gap-1.5 shrink-0">
              <div className="bg-[#2874F0] hover:bg-blue-700 text-white px-3 py-1.5 rounded-xl font-black text-base sm:text-lg tracking-tight flex items-center gap-1.5 shadow-sm transition">
                <span>Flipkart</span>
                <span className="bg-[#FFE500] text-slate-950 text-[11px] px-1.5 py-0.5 rounded-md font-black">
                  MINUTES
                </span>
              </div>
            </Link>

            <button
              type="button"
              onClick={() => setIsAddressModalOpen(true)}
              className="flex items-center gap-2 bg-slate-100 hover:bg-blue-50 px-3 py-1.5 rounded-2xl cursor-pointer transition border border-slate-200/80 text-left group"
            >
              <div className="w-7 h-7 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4 fill-current" />
              </div>
              <div className="text-left text-xs leading-tight">
                <div className="font-extrabold text-slate-900 flex items-center gap-1 group-hover:text-[#2874F0]">
                  <span>{selectedAddress.label}</span>
                  <ChevronDown className="w-3 h-3 text-slate-500" />
                </div>
                <div className="text-slate-500 truncate max-w-[110px] sm:max-w-[190px] font-medium">
                  {selectedAddress.area}, {selectedAddress.city}
                </div>
              </div>
            </button>
          </div>

          <div className="flex-1 max-w-lg relative hidden md:block">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search 'biryani', 'juice', 'facewash', 'lipstick', 'perfume', 'saree', 'shoes'..."
                className="w-full bg-slate-100 hover:bg-slate-50 focus:bg-white text-sm text-slate-900 pl-10 pr-8 py-2.5 rounded-full border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2874F0] transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 text-xs text-slate-500 bg-slate-200 hover:bg-slate-300 rounded-full w-5 h-5 flex items-center justify-center"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user && (
              <Link
                href="/orders"
                className="hidden sm:flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-700 hover:text-[#2874F0] hover:bg-blue-50 rounded-xl transition"
              >
                <Package className="w-4 h-4 text-emerald-600" />
                <span>Orders</span>
              </Link>
            )}

            {user ? (
              <div className="flex items-center gap-1.5 bg-slate-100 border border-slate-200 rounded-full pl-3 pr-1.5 py-1">
                <div className="text-left leading-tight">
                  <div className="text-[11px] font-black text-slate-800 max-w-[90px] truncate">
                    {user.name}
                  </div>
                  <div className="text-[9px] font-bold text-[#2874F0] uppercase">{user.role}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPasswordModalOpen(true)}
                  title="Change Password"
                  className="p-1.5 rounded-full bg-white hover:bg-blue-50 text-slate-600 hover:text-[#2874F0] border border-slate-200 transition"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  title="Sign Out"
                  className="p-1.5 rounded-full bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-black text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-full border border-slate-200 transition"
              >
                <User className="w-3.5 h-3.5 text-[#2874F0]" />
                <span>Sign In</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenCart}
              className="flex items-center gap-2 bg-[#2874F0] hover:bg-blue-700 text-white font-black px-3.5 sm:px-4 py-2 rounded-full shadow-md transition active:scale-95"
            >
              <div className="relative">
                <ShoppingBag className="w-4 h-4" />
                {cartCount > 0 && (
                  <span className="absolute -top-2 -right-2 bg-[#FFE500] text-slate-950 text-[10px] font-black w-4 h-4 rounded-full flex items-center justify-center">
                    {cartCount}
                  </span>
                )}
              </div>
              <span className="text-xs sm:text-sm">
                {cartCount > 0 ? `₹${cartTotal}` : 'Cart'}
              </span>
            </button>
          </div>
        </div>

        {/* Mobile Search Bar */}
        <div className="px-4 pb-2.5 md:hidden">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search groceries, snacks, drinks..."
              className="w-full bg-slate-100 focus:bg-white text-xs text-slate-900 pl-9 pr-8 py-2 rounded-full border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2874F0]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 text-xs text-slate-500 bg-slate-200 rounded-full w-4 h-4 flex items-center justify-center"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        <div className="bg-slate-50/80 border-t border-slate-100 px-4 py-2 overflow-x-auto no-scrollbar flex items-center gap-2 max-w-7xl mx-auto">
          <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider shrink-0 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-amber-500" />
            Quick:
          </span>
          {QUICK_SEARCH_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => setSearchQuery(chip)}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition border ${
                searchQuery.toLowerCase() === chip.toLowerCase()
                  ? 'bg-[#2874F0] text-white border-[#2874F0]'
                  : 'bg-white hover:bg-blue-50 border-slate-200/80 text-slate-700'
              }`}
            >
              {chip}
            </button>
          ))}
        </div>
      </header>

      <AddressModal
        isOpen={isAddressModalOpen}
        onClose={() => setIsAddressModalOpen(false)}
        selectedAddress={selectedAddress}
        onSelectAddress={onSelectAddress}
        user={user}
      />

      {user && (
        <PasswordModal
          isOpen={isPasswordModalOpen}
          onClose={() => setIsPasswordModalOpen(false)}
          userEmail={user.email}
        />
      )}
    </>
  );
}
