'use client';

import React from 'react';
import { X, Zap, ShieldCheck, Plus, Minus } from 'lucide-react';
import { Product } from '@/types';
import ProductImage from './ProductImage';

interface ProductDetailModalProps {
  product: Product | null;
  onClose: () => void;
  quantityInCart: number;
  onAddToCart: (p: Product) => void;
  onUpdateQuantity: (id: string, delta: number) => void;
}

export default function ProductDetailModal({
  product,
  onClose,
  quantityInCart,
  onAddToCart,
  onUpdateQuantity,
}: ProductDetailModalProps) {
  if (!product) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-white max-w-lg w-full rounded-3xl shadow-2xl overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
        {/* Header Bar */}
        <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="bg-[#FFE500] text-slate-950 text-xs font-black px-2 py-0.5 rounded-full flex items-center gap-1">
              <Zap className="w-3 h-3 fill-current" />
              <span>{product.deliveryTimeMinutes} MINS DELIVERY</span>
            </span>
            {product.discount && (
              <span className="bg-[#2874F0] text-white text-xs font-black px-2 py-0.5 rounded-full">
                {product.discount}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto p-5 space-y-5 flex-1">
          {/* Main Product Image */}
          <div className="w-full h-56 bg-slate-50 rounded-2xl overflow-hidden flex items-center justify-center p-4 border border-slate-100">
            <ProductImage
              src={product.imageUrl}
              alt={product.name}
              className="w-full h-full object-contain"
            />
          </div>

          {/* Title & Unit */}
          <div>
            <span className="text-xs font-black text-slate-400 uppercase tracking-wider">
              {product.unit}
            </span>
            <h2 className="text-lg font-black text-slate-900 mt-0.5">
              {product.name}
            </h2>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              {product.description}
            </p>
          </div>

          {/* Pricing & Stock Banner */}
          <div className="flex items-center justify-between p-3.5 bg-blue-50/60 rounded-2xl border border-blue-100">
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-950">₹{product.price}</span>
                {product.originalPrice > product.price && (
                  <span className="text-xs text-slate-400 line-through">
                    ₹{product.originalPrice}
                  </span>
                )}
              </div>
              <span className="text-[10px] text-emerald-700 font-bold block">
                Inclusive of all taxes • In stock ({product.stock} units)
              </span>
            </div>

            {/* Stepper */}
            {quantityInCart === 0 ? (
              <button
                type="button"
                onClick={() => onAddToCart(product)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs px-5 py-2.5 rounded-xl transition shadow-sm active:scale-95"
              >
                ADD TO CART
              </button>
            ) : (
              <div className="flex items-center bg-emerald-600 text-white rounded-xl overflow-hidden shadow-sm">
                <button
                  type="button"
                  onClick={() => onUpdateQuantity(product.id, -1)}
                  className="px-3 py-2 hover:bg-emerald-700 font-black"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="px-3 text-xs font-black">{quantityInCart}</span>
                <button
                  type="button"
                  onClick={() => onUpdateQuantity(product.id, 1)}
                  className="px-3 py-2 hover:bg-emerald-700 font-black"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Key Product Highlights */}
          <div className="space-y-2.5 text-xs">
            <h4 className="font-black text-slate-900 uppercase tracking-wide">
              Product Highlights
            </h4>
            <div className="grid grid-cols-2 gap-2 text-slate-700">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 font-bold block">Fulfillment</span>
                <span className="font-bold">Koramangala Hub #04</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 font-bold block">Packaging</span>
                <span className="font-bold">Tamper-Proof Sealed</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 font-bold block">Storage</span>
                <span className="font-bold">Chilled & Temperature Safe</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 font-bold block">Return Policy</span>
                <span className="font-bold">Doorstep Return Allowed</span>
              </div>
            </div>
          </div>

          {/* Real-Time Inventory Breakdown */}
          <div className="space-y-2.5 text-xs pt-2 border-t border-slate-100">
            <h4 className="font-black text-slate-900 uppercase tracking-wide">
              Server Inventory Status
            </h4>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 bg-emerald-50 rounded-xl border border-emerald-100">
                <div className="text-[10px] text-emerald-700 font-bold">Available</div>
                <div className="text-sm font-black text-emerald-900">{product.stock}</div>
              </div>
              <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-100">
                <div className="text-[10px] text-amber-700 font-bold">Reserved</div>
                <div className="text-sm font-black text-amber-900">{product.reservedStock}</div>
              </div>
              <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                <div className="text-[10px] text-slate-500 font-bold">On Hand</div>
                <div className="text-sm font-black text-slate-900">{product.stockOnHand}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Guarantee */}
        <div className="p-3 bg-slate-100 border-t border-slate-200 text-center text-[11px] text-slate-500 font-medium flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Flipkart Minutes 5-Minute Quality & Freshness Guarantee</span>
        </div>
      </div>
    </div>
  );
}

