'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Zap,
  ChevronRight,
  ChevronLeft,
  ShieldCheck,
  Store,
  MapPin,
  PackageCheck,
  Sparkles,
} from 'lucide-react';
import { DarkStore } from '@/types';
import { ConnectionHealth } from '@/hooks/useEventStream';
import ConnectionBadge from './ConnectionBadge';

interface BannerCarouselProps {
  onQuickFilter: (slug: string) => void;
  darkStore: DarkStore | null;
  productCount: number;
  streamHealth: ConnectionHealth;
  lastEventSeq: number;
}

const BANNERS = [
  {
    id: 1,
    tag: 'MINUTES MEGA LAUNCH',
    title: 'Groceries, Fashion, Shoes & Gadgets in Minutes',
    subtitle:
      'From Amul milk & farm fruits to trendy dresses, sneakers, earbuds & smartwatches — real-time stock with live rider GPS.',
    cta: 'Explore All Deals',
    category: 'all',
    bgGradient: 'from-[#0f172a] via-[#1d4ed8] to-[#2874F0]',
    emoji: '⚡',
    highlights: ['👗 Dresses', '👟 Shoes', '🎧 Gadgets', '🥛 Groceries'],
  },
  {
    id: 2,
    tag: 'GIRLS & BOYS FASHION DROP',
    title: 'Short & Long Dresses, Sarees, Suits, Shirts & Pants',
    subtitle:
      'Kanjivaram sarees, party gowns, formal blazer suits, linen shirts, jeans & cargo pants delivered in minutes.',
    cta: 'Shop Dresses & Sarees',
    category: 'dresses-fashion',
    bgGradient: 'from-rose-700 via-pink-700 to-indigo-900',
    emoji: '👗',
    highlights: ['Short & Long Dress', 'Silk Sarees', 'Formal Suits', 'Wide Pants'],
  },
  {
    id: 3,
    tag: 'BOYS WEAR & FOOTWEAR FEST',
    title: 'Formal Suits, Shirts, Denim & Formal/Sports Shoes',
    subtitle:
      'Office & wedding blazers, formal cotton shirts, chinos, running sneakers, Oxfords & heels ready to ship.',
    cta: 'Shop Boys Fashion',
    category: 'mens-boys-fashion',
    bgGradient: 'from-emerald-700 via-teal-800 to-slate-900',
    emoji: '👔',
    highlights: ['Formal Suits', 'Shirts & Jeans', 'Oxford Shoes', 'Running Sneakers'],
  },
  {
    id: 4,
    tag: 'ELECTRONICS & SMART TECH',
    title: 'ANC Earbuds, AMOLED Watches & Fast Chargers',
    subtitle:
      'Up to 64% OFF on boAt Airdopes, Noise smartwatches, Mi 20000mAh power banks & JBL speakers.',
    cta: 'Shop Electronics',
    category: 'electronics',
    bgGradient: 'from-slate-900 via-indigo-900 to-blue-800',
    emoji: '🎧',
    highlights: ['ANC Earbuds', 'Smartwatches', 'Power Banks', '33W GaN'],
  },
  {
    id: 5,
    tag: 'DUM BIRYANI & FRESH JUICES',
    title: 'Hyderabadi, Kolkata, Mutton & Veg Biryani + Cold Juices',
    subtitle:
      'Piping hot Dum Biryani, Butter Chicken, Thalis, Masala Dosa paired with 10+ chilled fruit & sugarcane juices.',
    cta: 'Order Biryani & Meals',
    category: 'biryani-meals',
    bgGradient: 'from-orange-700 via-red-700 to-amber-900',
    emoji: '🍛',
    highlights: ['Chicken & Mutton', 'Kolkata & Egg', 'Paneer & Veg', '10+ Fresh Juices'],
  },
];

export default function BannerCarousel({
  onQuickFilter,
  darkStore,
  productCount,
  streamHealth,
  lastEventSeq,
}: BannerCarouselProps) {
  const [currentSlide, setCurrentSlide] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % BANNERS.length);
    }, 5500);
    return () => clearInterval(timer);
  }, []);

  const banner = BANNERS[currentSlide];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Main Hero Carousel */}
      <div className="lg:col-span-8 relative rounded-3xl overflow-hidden shadow-xl text-white border border-blue-900/15">
        <div
          className={`bg-gradient-to-br ${banner.bgGradient} p-6 sm:p-8 h-full min-h-[268px] transition-all duration-700 flex flex-col sm:flex-row items-center justify-between gap-6 relative`}
        >
          <div className="absolute -top-20 -right-20 w-72 h-72 bg-[#FFE500]/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-16 -left-16 w-56 h-56 bg-white/10 rounded-full blur-2xl pointer-events-none" />

          <div className="space-y-3 text-center sm:text-left z-10 max-w-xl">
            <div className="inline-flex items-center gap-1.5 bg-[#FFE500] text-slate-950 px-3 py-1 rounded-full text-[11px] font-black tracking-wide shadow-sm">
              <Zap className="w-3.5 h-3.5 fill-current" />
              <span>{banner.tag}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
              {banner.title}
            </h1>

            <p className="text-xs sm:text-sm text-blue-50/90 font-medium leading-relaxed">
              {banner.subtitle}
            </p>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
              {banner.highlights.map((chip) => (
                <span
                  key={chip}
                  className="text-[10px] font-extrabold bg-white/15 backdrop-blur-xs border border-white/20 px-2.5 py-1 rounded-full"
                >
                  {chip}
                </span>
              ))}
            </div>

            <div className="pt-1 flex flex-wrap items-center gap-3 justify-center sm:justify-start">
              <button
                type="button"
                onClick={() => onQuickFilter(banner.category)}
                className="bg-[#FFE500] hover:bg-yellow-300 text-slate-950 font-black text-xs px-5 py-2.5 rounded-full transition shadow-md flex items-center gap-1.5 active:scale-95"
              >
                <span>{banner.cta}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] text-white/90 font-semibold flex items-center gap-1">
                <ShieldCheck className="w-4 h-4 text-emerald-300" />
                <span>OTP-secured doorstep handover</span>
              </span>
            </div>
          </div>

          <div className="z-10 flex flex-col items-center gap-2 shrink-0">
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-white/15 backdrop-blur-md border border-white/25 shadow-2xl flex items-center justify-center text-5xl sm:text-6xl">
              {banner.emoji}
            </div>
            <span className="inline-flex items-center gap-1 text-[10px] font-black bg-black/25 px-2.5 py-1 rounded-full border border-white/15">
              <Sparkles className="w-3 h-3 text-[#FFE500]" />
              <span>5–7 MIN DELIVERY</span>
            </span>
          </div>

          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-20">
            {BANNERS.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Go to slide ${idx + 1}`}
                onClick={() => setCurrentSlide(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 ${currentSlide === idx ? 'w-6 bg-[#FFE500]' : 'w-2 bg-white/40 hover:bg-white/70'
                  }`}
              />
            ))}
          </div>

          <button
            type="button"
            aria-label="Previous slide"
            onClick={() => setCurrentSlide((prev) => (prev === 0 ? BANNERS.length - 1 : prev - 1))}
            className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/25 hover:bg-black/45 text-white transition z-20"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Next slide"
            onClick={() => setCurrentSlide((prev) => (prev + 1) % BANNERS.length)}
            className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/25 hover:bg-black/45 text-white transition z-20"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Dark Store Status Card */}
      <div className="lg:col-span-4 bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-2xl bg-blue-50 text-[#2874F0] flex items-center justify-center border border-blue-100">
                <Store className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  Fulfillment Hub
                </span>
                <h2 className="text-xs font-black text-slate-900">
                  {darkStore?.name || 'Flipkart Minutes Hub #04'}
                </h2>
              </div>
            </div>
            <ConnectionBadge health={streamHealth} lastEventSeq={lastEventSeq} />
          </div>

          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100 text-xs text-slate-600 flex items-start gap-2">
            <MapPin className="w-4 h-4 text-[#2874F0] shrink-0 mt-0.5" />
            <span className="leading-snug">
              {darkStore?.address || '80 Feet Road, 4th Block, Koramangala, Bengaluru'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-100">
              <span className="text-[10px] font-bold text-emerald-700 uppercase block">
                Active SKUs
              </span>
              <span className="text-lg font-black text-emerald-950">{productCount}</span>
            </div>
            <div className="p-3 rounded-2xl bg-amber-50/80 border border-amber-100">
              <span className="text-[10px] font-bold text-amber-800 uppercase block">
                Stock Integrity
              </span>
              <span className="text-xs font-black text-amber-950 flex items-center gap-1 mt-1">
                <PackageCheck className="w-4 h-4 text-amber-600" />
                Live Locked
              </span>
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
          <Link
            href="/orders"
            className="flex-1 text-center py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-800 transition"
          >
            Track Orders
          </Link>
          <Link
            href="/admin"
            className="flex-1 text-center py-2 rounded-xl bg-blue-50 hover:bg-blue-100 font-bold text-[#2874F0] transition"
          >
            Ops Hub
          </Link>
          <Link
            href="/rider"
            className="flex-1 text-center py-2 rounded-xl bg-amber-100 hover:bg-amber-200 font-bold text-slate-900 transition"
          >
            Rider GPS
          </Link>
        </div>
      </div>
    </div>
  );
}
