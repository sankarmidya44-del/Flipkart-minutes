'use client';

import React from 'react';
import { Category } from '@/types';

interface CategoryBarProps {
  categories: Category[];
  activeCategory: string;
  onSelectCategory: (slug: string) => void;
}

export default function CategoryBar({
  categories,
  activeCategory,
  onSelectCategory,
}: CategoryBarProps) {
  return (
    <div className="bg-white/95 backdrop-blur-md border-b border-slate-200 sticky top-[146px] md:top-[118px] z-30 shadow-2xs">
      <div className="max-w-7xl mx-auto px-4 py-2.5 overflow-x-auto no-scrollbar flex items-center gap-2">
        {categories.map((cat) => {
          const isActive = activeCategory === cat.slug;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(cat.slug)}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-2xl text-xs font-black whitespace-nowrap transition active:scale-95 ${
                isActive
                  ? 'bg-[#2874F0] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 border border-slate-200/60'
              }`}
            >
              <span className="text-sm">{cat.icon}</span>
              <span>{cat.name}</span>
              {cat.badge && (
                <span
                  className={`text-[9px] font-black px-1.5 py-0.5 rounded-full uppercase ${
                    isActive ? 'bg-[#FFE500] text-slate-950' : 'bg-amber-200 text-amber-900'
                  }`}
                >
                  {cat.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
