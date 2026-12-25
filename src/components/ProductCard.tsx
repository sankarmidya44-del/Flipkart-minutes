'use client';

import React from 'react';
import {
  Plus,
  Minus,
  Zap,
  Check,
  AlertTriangle,
  Flame,
  Eye,
} from 'lucide-react';
import { Product } from '@/types';
import ProductImage from './ProductImage';

interface ProductCardProps {
  product: Product;
  quantityInCart: number;
  onAddToCart: (product: Product) => void;
  onUpdateQuantity: (productId: string, delta: number) => void;
  onSelect?: (product: Product) => void;
}

export default function ProductCard({
  product,
  quantityInCart,
  onAddToCart,
  onUpdateQuantity,
  onSelect,
}: ProductCardProps) {
  const isOutOfStock = product.stock <= 0;
  const isLowStock = product.stock > 0 && product.stock <= 5;
  const atMaxAvailable = quantityInCart >= product.stock;
  const savings = Math.max(0, Math.round(product.originalPrice - product.price));

  return (
    <div
      className={`bg-white rounded-3xl border p-3 shadow-xs transition-all duration-300 group flex flex-col justify-between relative overflow-hidden ${
        isOutOfStock
          ? 'border-slate-200 opacity-75'
          : 'border-slate-200/90 hover:border-[#2874F0]/50 hover:shadow-xl hover:-translate-y-1'
      }`}
    >
      {/* Top Badges */}
      <div className="flex items-start justify-between gap-1 z-10 mb-1.5">
        <div className="flex items-center gap-1 flex-wrap">
          {product.discount ? (
            <span className="bg-gradient-to-r from-[#2874F0] to-blue-600 text-white text-[10px] font-black px-2 py-0.5 rounded-lg shadow-2xs">
              {product.discount}
            </span>
          ) : null}
          {product.isFastSelling && (
            <span className="bg-rose-50 text-rose-600 border border-rose-200 text-[9px] font-black px-1.5 py-0.5 rounded-lg flex items-center gap-0.5">
              <Flame className="w-2.5 h-2.5 fill-current" />
              <span>HOT</span>
            </span>
          )}
        </div>

        <span className="bg-[#FFE500] text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-full flex items-center gap-0.5 border border-yellow-400/80 shrink-0 shadow-2xs">
          <Zap className="w-2.5 h-2.5 fill-current text-slate-950" />
          <span>{product.deliveryTimeMinutes}M</span>
        </span>
      </div>

      {/* Product Image */}
      <div
        onClick={() => onSelect && onSelect(product)}
        className="w-full h-40 relative rounded-2xl overflow-hidden mb-3 bg-gradient-to-b from-slate-50 to-slate-100 flex items-center justify-center cursor-pointer"
      >
        <ProductImage
          src={product.imageUrl}
          alt={product.name}
          className={`w-full h-full object-cover transition duration-500 ${
            isOutOfStock ? 'grayscale' : 'group-hover:scale-108'
          }`}
          loading="lazy"
        />
        {!isOutOfStock && (
          <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-2 right-2 bg-white/90 backdrop-blur-xs text-slate-800 text-[10px] font-black px-2.5 py-1 rounded-full shadow-sm flex items-center gap-1">
            <Eye className="w-3 h-3 text-[#2874F0]" />
            <span>Quick View</span>
          </div>
        )}
        {isOutOfStock && (
          <div className="absolute inset-0 bg-slate-900/50 flex items-center justify-center">
            <span className="bg-white text-slate-900 text-[11px] font-black px-3 py-1 rounded-full shadow">
              Out of Stock
            </span>
          </div>
        )}
      </div>

      {/* Product Information */}
      <div className="flex-1 flex flex-col justify-between">
        <div onClick={() => onSelect && onSelect(product)} className="cursor-pointer space-y-1.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md truncate max-w-[120px]">
              {product.unit}
            </span>
            {savings > 0 && (
              <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md">
                Save ₹{savings}
              </span>
            )}
          </div>
          <h3 className="text-xs font-extrabold text-slate-900 line-clamp-2 group-hover:text-[#2874F0] transition leading-snug min-h-[32px]">
            {product.name}
          </h3>
        </div>

        {/* Pricing & Action */}
        <div className="mt-3 flex items-end justify-between gap-2 pt-2.5 border-t border-slate-100">
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-base font-black text-slate-950 leading-none">
                ₹{product.price}
              </span>
              {product.originalPrice > product.price && (
                <span className="text-[11px] text-slate-400 line-through">
                  ₹{product.originalPrice}
                </span>
              )}
            </div>
            <div
              className={`text-[10px] font-bold flex items-center gap-0.5 mt-1 ${
                isOutOfStock
                  ? 'text-rose-600'
                  : isLowStock
                  ? 'text-amber-600'
                  : 'text-emerald-600'
              }`}
            >
              {isOutOfStock ? (
                <span>Unavailable</span>
              ) : isLowStock ? (
                <>
                  <AlertTriangle className="w-2.5 h-2.5" />
                  <span>Only {product.stock} left</span>
                </>
              ) : (
                <>
                  <Check className="w-2.5 h-2.5" />
                  <span>{product.stock} in stock</span>
                </>
              )}
            </div>
          </div>

          {isOutOfStock ? (
            <button
              type="button"
              disabled
              className="text-[11px] font-bold text-slate-400 bg-slate-100 px-3 py-1.5 rounded-xl cursor-not-allowed"
            >
              Sold Out
            </button>
          ) : quantityInCart === 0 ? (
            <button
              type="button"
              onClick={() => onAddToCart(product)}
              className="bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-700 border-2 border-emerald-500 font-black text-xs px-4 py-1.5 rounded-xl transition active:scale-95 shadow-2xs"
            >
              ADD
            </button>
          ) : (
            <div className="flex items-center bg-emerald-600 text-white rounded-xl overflow-hidden shadow-sm">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => onUpdateQuantity(product.id, -1)}
                className="px-2.5 py-1.5 hover:bg-emerald-700 transition font-black"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="px-2 text-xs font-black min-w-[20px] text-center">
                {quantityInCart}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                disabled={atMaxAvailable}
                onClick={() => onUpdateQuantity(product.id, 1)}
                className="px-2.5 py-1.5 hover:bg-emerald-700 transition font-black disabled:opacity-40"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
