'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  X,
  Plus,
  Minus,
  Trash2,
  Zap,
  ShoppingBag,
  CreditCard,
  Banknote,
  MapPin,
  ShieldCheck,
  Sparkles,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { AuthUser, DeliveryAddress, OrderItem, PaymentProvider } from '@/types';
import ProductImage from './ProductImage';

interface PaymentAvailability {
  razorpayConfigured: boolean;
  stripeConfigured: boolean;
  codEnabled: boolean;
}

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cart: OrderItem[];
  onUpdateQuantity: (productId: string, delta: number) => void;
  onClearCart: () => void;
  selectedAddress: DeliveryAddress;
  user: AuthUser | null;
  onRequireAuth: () => void;
  paymentAvailability: PaymentAvailability;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

const DELIVERY_INSTRUCTIONS = [
  "Don't ring bell",
  'Leave at door',
  'Call on arrival',
  'Security gate drop',
];

export default function CartDrawer({
  isOpen,
  onClose,
  cart,
  onUpdateQuantity,
  onClearCart,
  selectedAddress,
  user,
  onRequireAuth,
  paymentAvailability,
}: CartDrawerProps) {
  const router = useRouter();
  const [tipAmount, setTipAmount] = useState<number>(0);
  const [paymentProvider, setPaymentProvider] = useState<PaymentProvider>('COD');
  const [selectedInstruction, setSelectedInstruction] = useState<string>("Don't ring bell");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const itemTotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const handlingFee = itemTotal > 0 ? 2 : 0;
  const isFreeDelivery = itemTotal >= 99;
  const deliveryFee = itemTotal === 0 ? 0 : isFreeDelivery ? 0 : 25;
  const grandTotal = itemTotal + handlingFee + deliveryFee + tipAmount;

  const handleCheckout = async () => {
    setErrorMsg(null);
    if (cart.length === 0) return;
    if (!user) {
      onRequireAuth();
      return;
    }

    setIsSubmitting(true);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ord_${Date.now()}_${Math.random().toString(36).slice(2)}`;

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
          address: selectedAddress,
          deliveryInstructions: selectedInstruction,
          tipRupees: tipAmount,
          paymentProvider,
          idempotencyKey,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success || !data.order) {
        setErrorMsg(data.error || 'Order creation failed.');
        setIsSubmitting(false);
        return;
      }

      const orderId: string = data.order.id;

      if (paymentProvider === 'RAZORPAY' && data.paymentInit?.razorpayOrderId) {
        const loaded = await loadRazorpayScript();
        if (!loaded || !window.Razorpay) {
          setErrorMsg('Failed to load Razorpay Checkout SDK. Order saved as Pending Payment.');
          setIsSubmitting(false);
          return;
        }

        const rzp = new window.Razorpay({
          key: data.paymentInit.keyId,
          amount: data.paymentInit.amountPaise,
          currency: 'INR',
          name: 'Flipkart Minutes',
          description: `Order ${orderId}`,
          order_id: data.paymentInit.razorpayOrderId,
          prefill: {
            name: user.name,
            email: user.email,
            contact: user.phone || '',
          },
          handler: async (response: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            const verifyRes = await fetch('/api/payments/razorpay/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                orderId,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
            });
            const verifyData = await verifyRes.json();
            if (!verifyRes.ok || !verifyData.success) {
              setErrorMsg(verifyData.error || 'Payment signature verification failed.');
              setIsSubmitting(false);
              return;
            }
            onClearCart();
            onClose();
            router.push(`/order/${orderId}`);
          },
          modal: {
            ondismiss: () => {
              setErrorMsg('Payment cancelled. Your stock reservation will auto-expire if unpaid.');
              setIsSubmitting(false);
            },
          },
        });
        rzp.open();
        return;
      }

      if (paymentProvider === 'STRIPE') {
        // Redirect to order page where Stripe status updates via webhook once completed
        onClearCart();
        onClose();
        router.push(`/order/${orderId}`);
        return;
      }

      // COD confirmed server-side immediately
      onClearCart();
      onClose();
      router.push(`/order/${orderId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Checkout request failed.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col">
        <div className="p-4 bg-[#2874F0] text-white flex items-center justify-between shadow-md">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-white/20 rounded-xl">
              <ShoppingBag className="w-5 h-5 text-[#FFE500]" />
            </div>
            <div>
              <h2 className="font-black text-base">My Flipkart Minutes Cart</h2>
              <p className="text-xs text-blue-100">
                Server-validated prices & transactional stock reservation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {itemTotal > 0 && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 flex items-center justify-between text-xs font-bold text-amber-950">
            {isFreeDelivery ? (
              <span className="flex items-center gap-1.5 text-emerald-700">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                Free delivery unlocked (order ₹99+)
              </span>
            ) : (
              <span>Add ₹{99 - itemTotal} more for free delivery</span>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50">
          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-700 font-bold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {cart.length === 0 ? (
            <div className="text-center py-20 space-y-4">
              <div className="w-20 h-20 bg-blue-50 text-[#2874F0] rounded-3xl flex items-center justify-center mx-auto text-3xl border border-blue-100">
                🛒
              </div>
              <h3 className="font-black text-slate-900 text-lg">Your cart is empty</h3>
              <button
                type="button"
                onClick={onClose}
                className="bg-[#2874F0] text-white font-black text-xs px-6 py-2.5 rounded-full"
              >
                Browse Products
              </button>
            </div>
          ) : (
            <>
              <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#2874F0] mt-0.5 shrink-0" />
                <div className="text-xs">
                  <div className="font-black text-slate-900">Deliver to: {selectedAddress.label}</div>
                  <div className="text-slate-500">
                    {selectedAddress.street}, {selectedAddress.area}, {selectedAddress.city}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                <div className="p-3 bg-slate-100/60 text-xs font-black text-slate-700 flex items-center justify-between">
                  <span>Items ({cart.length})</span>
                  <button
                    type="button"
                    onClick={onClearCart}
                    className="text-[11px] text-rose-600 font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" /> Clear
                  </button>
                </div>
                {cart.map((item) => (
                  <div key={item.productId} className="p-3 flex items-center justify-between gap-3">
                    <ProductImage
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-12 h-12 rounded-xl object-cover border border-slate-100 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-black text-slate-800 truncate">{item.name}</h4>
                      <p className="text-[11px] text-slate-500">{item.unit}</p>
                      <p className="text-xs font-black text-[#2874F0]">
                        ₹{item.price * item.quantity}
                      </p>
                    </div>
                    <div className="flex items-center bg-blue-50 border border-blue-200 rounded-xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(item.productId, -1)}
                        className="px-2 py-1 text-blue-700 hover:bg-blue-100"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-2 text-xs font-black text-blue-900">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(item.productId, 1)}
                        className="px-2 py-1 text-blue-700 hover:bg-blue-100"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-2">
                <span className="text-xs font-black text-slate-800 block">Delivery Instructions</span>
                <div className="grid grid-cols-2 gap-2">
                  {DELIVERY_INSTRUCTIONS.map((inst) => (
                    <button
                      key={inst}
                      type="button"
                      onClick={() => setSelectedInstruction(inst)}
                      className={`p-2 rounded-xl text-xs font-bold border text-left transition ${
                        selectedInstruction === inst
                          ? 'bg-blue-50 border-[#2874F0] text-[#2874F0]'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      {inst}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-2">
                <span className="text-xs font-black text-slate-800 block">
                  Rider Tip (optional)
                </span>
                <div className="flex gap-2">
                  {[0, 10, 20, 30, 50].map((amount) => (
                    <button
                      key={amount}
                      type="button"
                      onClick={() => setTipAmount(amount)}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-black border ${
                        tipAmount === amount
                          ? 'bg-[#2874F0] text-white border-[#2874F0]'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {amount === 0 ? 'None' : `₹${amount}`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-2">
                <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-[#2874F0]" />
                  Payment Method
                </h4>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setPaymentProvider('COD')}
                    className={`w-full p-2.5 rounded-xl border text-xs font-bold flex items-center justify-between ${
                      paymentProvider === 'COD'
                        ? 'bg-blue-50 border-[#2874F0] text-[#2874F0]'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Banknote className="w-4 h-4" />
                      Cash / UPI on Delivery (Verified via OTP)
                    </span>
                    <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                      Ready
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!paymentAvailability.razorpayConfigured}
                    onClick={() => setPaymentProvider('RAZORPAY')}
                    className={`w-full p-2.5 rounded-xl border text-xs font-bold flex items-center justify-between disabled:opacity-50 ${
                      paymentProvider === 'RAZORPAY'
                        ? 'bg-blue-50 border-[#2874F0] text-[#2874F0]'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4" />
                      Razorpay (UPI / Cards / Netbanking)
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full ${
                        paymentAvailability.razorpayConfigured
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {paymentAvailability.razorpayConfigured ? 'Configured' : 'Needs Keys'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!paymentAvailability.stripeConfigured}
                    onClick={() => setPaymentProvider('STRIPE')}
                    className={`w-full p-2.5 rounded-xl border text-xs font-bold flex items-center justify-between disabled:opacity-50 ${
                      paymentProvider === 'STRIPE'
                        ? 'bg-blue-50 border-[#2874F0] text-[#2874F0]'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4" />
                      Stripe Checkout
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full ${
                        paymentAvailability.stripeConfigured
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {paymentAvailability.stripeConfigured ? 'Configured' : 'Needs Keys'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-1.5 text-xs">
                <h4 className="font-black text-slate-800 border-b border-slate-100 pb-1">
                  Estimated Bill (Verified Server-Side)
                </h4>
                <div className="flex justify-between text-slate-600">
                  <span>Items</span>
                  <span>₹{itemTotal}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Handling Fee</span>
                  <span>₹{handlingFee}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Delivery Fee</span>
                  <span>{deliveryFee === 0 ? 'FREE' : `₹${deliveryFee}`}</span>
                </div>
                {tipAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Rider Tip</span>
                    <span>₹{tipAmount}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-black text-slate-900 pt-2 border-t border-slate-200">
                  <span>Total</span>
                  <span className="text-[#2874F0]">₹{grandTotal}</span>
                </div>
              </div>

              <div className="text-[11px] text-slate-500 flex items-center gap-1.5 bg-blue-50/50 p-2.5 rounded-xl border border-blue-100">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Card details are never handled by our servers; online payments require verified gateway webhooks.
                </span>
              </div>
            </>
          )}
        </div>

        {cart.length > 0 && (
          <div className="p-4 bg-white border-t border-slate-200 shadow-lg">
            {!user ? (
              <button
                type="button"
                onClick={onRequireAuth}
                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-black text-sm py-3.5 px-4 rounded-2xl flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4 text-[#FFE500]" />
                <span>Sign In to Place Order (₹{grandTotal})</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleCheckout}
                className="w-full bg-gradient-to-r from-[#2874F0] to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-black text-sm py-3.5 px-4 rounded-2xl shadow-xl transition flex items-center justify-between disabled:opacity-50"
              >
                <div className="text-left">
                  <div className="text-xs text-blue-200 font-bold">Total: ₹{grandTotal}</div>
                  <div className="text-sm font-black flex items-center gap-1">
                    <span>{paymentProvider === 'COD' ? 'Confirm Order' : 'Proceed to Pay'}</span>
                    <Zap className="w-3.5 h-3.5 fill-current text-[#FFE500]" />
                  </div>
                </div>
                <span className="bg-[#FFE500] text-slate-950 px-3.5 py-1.5 rounded-xl text-xs font-black">
                  {isSubmitting ? 'Processing...' : 'Place Order →'}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
