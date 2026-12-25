export type UserRole = 'CUSTOMER' | 'DARK_STORE_PICKER' | 'DELIVERY_RIDER' | 'ADMIN';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  icon: string;
  badge?: string;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  pricePaise: number;
  originalPrice: number;
  originalPricePaise: number;
  discount: string;
  unit: string;
  categorySlug: string;
  imageUrl: string;
  stock: number; // available stock = stockOnHand - reservedStock
  stockOnHand: number;
  reservedStock: number;
  deliveryTimeMinutes: number;
  isFastSelling?: boolean;
}

export interface AdminProduct extends Product {
  isActive: boolean;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  createdAt: string;
}

export interface SavedAddress extends DeliveryAddress {
  id: string;
  isDefault: boolean;
  createdAt: string;
}

export interface DarkStore {
  id: string;
  name: string;
  address: string;
  coordinates: {
    lat: number;
    lng: number;
  };
  activeRiders: number;
}

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  unitPricePaise?: number;
  quantity: number;
  unit: string;
  imageUrl: string;
}

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'ORDER_CONFIRMED'
  | 'PACKING_AT_DARK_STORE'
  | 'OUT_FOR_DELIVERY'
  | 'ARRIVED_AT_LOCATION'
  | 'DELIVERED'
  | 'CANCELLED';

export type PaymentProvider = 'RAZORPAY' | 'STRIPE' | 'COD';
export type PaymentStatus = 'PENDING' | 'AUTHORIZED' | 'PAID' | 'FAILED' | 'REFUNDED' | 'CANCELLED';

export type RiderFeedHealth = 'NOT_STARTED' | 'CONSENT_PENDING' | 'LIVE' | 'STALE' | 'OFFLINE';

export interface RiderTrackingView {
  riderId: string | null;
  riderName: string | null;
  riderPhone: string | null;
  consentGranted: boolean;
  trackingEnabled: boolean;
  feedHealth: RiderFeedHealth;
  currentCoords: {
    lat: number;
    lng: number;
  } | null;
  accuracyMeters: number | null;
  speedKmH: number | null;
  heading: number | null;
  lastReportedAt: string | null;
}

export interface DeliveryAddress {
  label: string;
  street: string;
  area: string;
  city: string;
  coordinates: {
    lat: number;
    lng: number;
  };
}

export interface OrderEventEntry {
  seq: number;
  eventId: string;
  eventType: string;
  actorId: string | null;
  actorRole: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface NotificationStatusEntry {
  id: string;
  channel: 'EMAIL' | 'SMS';
  template: string;
  provider: string | null;
  status: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED_UNCONFIGURED';
  attempts: number;
  lastError: string | null;
  updatedAt: string;
}

export interface OrderView {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  address: DeliveryAddress;
  deliveryInstructions: string | null;
  items: OrderItem[];
  itemTotal: number;
  handlingFee: number;
  deliveryFee: number;
  tipAmount: number;
  totalAmount: number;
  totalPaise: number;
  paymentProvider: PaymentProvider;
  paymentStatus: PaymentStatus;
  paymentOrderId: string | null;
  status: OrderStatus;
  otpVerifiedAt: string | null;
  otpAttempts: number;
  otpLockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  estimatedDeliveryAt: string | null;
  darkStore: DarkStore;
  riderTracking: RiderTrackingView;
  events: OrderEventEntry[];
  notifications: NotificationStatusEntry[];
}
