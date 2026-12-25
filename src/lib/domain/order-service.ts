import { getDb } from '@/lib/db';
import type { DbClient } from '@/lib/db/types';
import { persistAndPublishEvent } from '@/lib/realtime/event-bus';
import {
  generateId,
  generateNumericOtp,
  hashOrderOtp,
  hashPassword,
  verifyOrderOtpHash,
} from '@/lib/security/crypto';
import type { SessionUser, UserRole } from '@/lib/security/auth';
import type {
  AdminProduct,
  Category,
  DarkStore,
  NotificationStatusEntry,
  OrderEventEntry,
  OrderItem,
  OrderStatus,
  OrderView,
  PaymentProvider,
  PaymentStatus,
  Product,
  RiderFeedHealth,
  StaffMember,
} from '@/types';
import { logEvent } from '@/lib/logger';

export class DomainError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = 'DOMAIN_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const ORDER_TRANSITIONS: Record<
  OrderStatus,
  Array<{ to: OrderStatus; allowedRoles: UserRole[] }>
> = {
  PENDING_PAYMENT: [
    { to: 'CANCELLED', allowedRoles: ['CUSTOMER', 'ADMIN'] },
  ],
  ORDER_CONFIRMED: [
    { to: 'PACKING_AT_DARK_STORE', allowedRoles: ['DARK_STORE_PICKER', 'ADMIN'] },
    { to: 'CANCELLED', allowedRoles: ['CUSTOMER', 'ADMIN'] },
  ],
  PACKING_AT_DARK_STORE: [
    { to: 'OUT_FOR_DELIVERY', allowedRoles: ['DARK_STORE_PICKER', 'ADMIN'] },
    { to: 'CANCELLED', allowedRoles: ['ADMIN'] },
  ],
  OUT_FOR_DELIVERY: [
    { to: 'ARRIVED_AT_LOCATION', allowedRoles: ['DELIVERY_RIDER', 'ADMIN'] },
    { to: 'CANCELLED', allowedRoles: ['ADMIN'] },
  ],
  ARRIVED_AT_LOCATION: [
    { to: 'CANCELLED', allowedRoles: ['ADMIN'] },
  ],
  DELIVERED: [],
  CANCELLED: [],
};

const RESERVATION_TTL_MS = 10 * 60 * 1000; // 10 minutes for pending online payments
const STALE_GPS_MS = 30_000;
const OFFLINE_GPS_MS = 120_000;

export function computeRiderFeedHealth(params: {
  status: OrderStatus;
  consentGranted: boolean;
  trackingEnabled: boolean;
  lastReportedAt: string | null;
}): RiderFeedHealth {
  if (!['OUT_FOR_DELIVERY', 'ARRIVED_AT_LOCATION'].includes(params.status)) {
    return 'NOT_STARTED';
  }
  if (!params.consentGranted || !params.trackingEnabled) {
    return 'CONSENT_PENDING';
  }
  if (!params.lastReportedAt) {
    return 'OFFLINE';
  }
  const ageMs = Date.now() - new Date(params.lastReportedAt).getTime();
  if (ageMs <= STALE_GPS_MS) return 'LIVE';
  if (ageMs <= OFFLINE_GPS_MS) return 'STALE';
  return 'OFFLINE';
}

export async function releaseExpiredReservations(tx: DbClient): Promise<number> {
  const nowIso = new Date().toISOString();
  const expired = await tx.query<{
    id: string;
    order_id: string;
    product_id: string;
    quantity: number;
  }>(
    `SELECT id, order_id, product_id, quantity
     FROM stock_reservations
     WHERE status = 'ACTIVE' AND expires_at < $1 ${tx.forUpdate()}`,
    [nowIso]
  );

  if (expired.length === 0) return 0;

  const affectedOrderIds = new Set<string>();
  const productDeltas = new Map<string, number>();

  for (const res of expired) {
    await tx.execute(
      `UPDATE stock_reservations SET status = 'EXPIRED', updated_at = $1 WHERE id = $2`,
      [nowIso, res.id]
    );
    affectedOrderIds.add(res.order_id);
    productDeltas.set(res.product_id, (productDeltas.get(res.product_id) || 0) + res.quantity);
  }

  for (const [productId, qty] of Array.from(productDeltas.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    const prodRows = await tx.query<{ stock_on_hand: number; reserved_stock: number }>(
      `SELECT stock_on_hand, reserved_stock FROM products WHERE id = $1 ${tx.forUpdate()}`,
      [productId]
    );
    if (prodRows.length > 0) {
      const nextReserved = Math.max(0, prodRows[0].reserved_stock - qty);
      await tx.execute(`UPDATE products SET reserved_stock = $1, updated_at = $2 WHERE id = $3`, [
        nextReserved,
        nowIso,
        productId,
      ]);
      const available = Math.max(0, prodRows[0].stock_on_hand - nextReserved);
      await persistAndPublishEvent(tx, {
        topic: 'catalog:inventory',
        eventType: 'INVENTORY_UPDATED',
        actorId: 'system',
        actorRole: 'SYSTEM',
        payload: {
          productId,
          stockOnHand: prodRows[0].stock_on_hand,
          reservedStock: nextReserved,
          availableStock: available,
          reason: 'RESERVATION_EXPIRED',
        },
      });
    }
  }

  for (const orderId of affectedOrderIds) {
    const orderRows = await tx.query<{ status: OrderStatus; payment_status: PaymentStatus }>(
      `SELECT status, payment_status FROM orders WHERE id = $1 ${tx.forUpdate()}`,
      [orderId]
    );
    if (orderRows.length > 0 && orderRows[0].status === 'PENDING_PAYMENT') {
      await tx.execute(
        `UPDATE orders SET status = 'CANCELLED', payment_status = 'CANCELLED', updated_at = $1 WHERE id = $2`,
        [nowIso, orderId]
      );
      await persistAndPublishEvent(tx, {
        topic: `order:${orderId}`,
        orderId,
        eventType: 'STATUS_CHANGED',
        actorId: 'system',
        actorRole: 'SYSTEM',
        payload: {
          fromStatus: 'PENDING_PAYMENT',
          toStatus: 'CANCELLED',
          reason: 'Payment reservation expired after 10 minutes',
        },
      });
    }
  }

  return expired.length;
}

export async function releaseExpiredReservationsIfAny(): Promise<number> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const pendingExpired = await db.query<{ id: string }>(
    `SELECT id FROM stock_reservations WHERE status = 'ACTIVE' AND expires_at < $1 LIMIT 1`,
    [nowIso]
  );
  if (pendingExpired.length === 0) return 0;
  return db.transaction(async (tx) => releaseExpiredReservations(tx));
}

export async function getCatalog(categorySlug?: string, searchQuery?: string): Promise<{
  categories: Category[];
  products: Product[];
  darkStore: DarkStore;
  latestEventSeq: number;
}> {
  const db = await getDb();

  await releaseExpiredReservationsIfAny();

  const [catRows, dsRows, seqRows] = await Promise.all([
    db.query<{
      id: string;
      name: string;
      slug: string;
      icon: string;
      badge: string | null;
    }>(`SELECT id, name, slug, icon, badge FROM categories ORDER BY sort_order ASC`),
    db.query<{
      id: string;
      name: string;
      address: string;
      latitude: number;
      longitude: number;
    }>(`SELECT id, name, address, latitude, longitude FROM dark_stores WHERE is_active = $1 LIMIT 1`, [true]),
    db.query<{ max_seq: number | string | null }>(
      `SELECT COALESCE(MAX(seq), 0) AS max_seq FROM order_events`
    ),
  ]);

  const conditions: string[] = ['is_active = $1'];
  const params: unknown[] = [true];

  if (categorySlug && categorySlug !== 'all') {
    params.push(categorySlug);
    conditions.push(`category_slug = $${params.length}`);
  }

  if (searchQuery && searchQuery.trim().length > 0) {
    params.push(`%${searchQuery.trim().toLowerCase()}%`);
    const pIdx = `$${params.length}`;
    conditions.push(`(LOWER(name) LIKE ${pIdx} OR LOWER(description) LIKE ${pIdx})`);
  }

  interface ProductDbRow {
    id: string;
    name: string;
    description: string;
    price_paise: number;
    original_price_paise: number;
    discount: string | null;
    unit: string;
    category_slug: string;
    image_url: string;
    stock_on_hand: number;
    reserved_stock: number;
    is_active: number | boolean;
    is_fast_selling: number | boolean;
  }

  const prodRows = await db.query<ProductDbRow>(
    `SELECT id, name, description, price_paise, original_price_paise, discount, unit,
            category_slug, image_url, stock_on_hand, reserved_stock, is_active, is_fast_selling
     FROM products
     WHERE ${conditions.join(' AND ')}
     ORDER BY is_fast_selling DESC, name ASC`,
    params
  );

  const ds = dsRows[0];
  return {
    categories: catRows.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      icon: c.icon,
      badge: c.badge ?? undefined,
    })),
    products: prodRows.map(mapProductRow),
    darkStore: ds
      ? {
          id: ds.id,
          name: ds.name,
          address: ds.address,
          coordinates: { lat: Number(ds.latitude), lng: Number(ds.longitude) },
          activeRiders: 0,
        }
      : {
          id: 'ds-blr-koramangala',
          name: 'Flipkart Minutes Dark Store #04',
          address: '80 Feet Road, 4th Block, Koramangala, Bengaluru',
          coordinates: { lat: 12.9352, lng: 77.6245 },
          activeRiders: 0,
        },
    latestEventSeq: Number(seqRows[0]?.max_seq ?? 0),
  };
}

export async function createAuthoritativeOrder(params: {
  customer: SessionUser;
  items: Array<{ productId: string; quantity: number }>;
  address: {
    label: string;
    street: string;
    area: string;
    city: string;
    coordinates: { lat: number; lng: number };
  };
  deliveryInstructions?: string;
  tipRupees: number;
  paymentProvider: PaymentProvider;
  idempotencyKey?: string;
}): Promise<{ order: OrderView; plainOtp: string | null; deduplicated: boolean }> {
  const db = await getDb();

  // Deduplicate by idempotencyKey if supplied by the same customer
  if (params.idempotencyKey) {
    const existingRows = await db.query<{ id: string; customer_id: string }>(
      `SELECT id, customer_id FROM orders WHERE idempotency_key = $1`,
      [params.idempotencyKey]
    );
    if (existingRows.length > 0) {
      if (existingRows[0].customer_id !== params.customer.id) {
        throw new DomainError('Idempotency key belongs to another customer.', 409, 'IDEMPOTENCY_CONFLICT');
      }
      const existingOrder = await getOrderViewById(existingRows[0].id);
      if (existingOrder) {
        return { order: existingOrder, plainOtp: null, deduplicated: true };
      }
    }
  }

  // Merge duplicate productIds in cart input cleanly
  const requestedQtyByProduct = new Map<string, number>();
  for (const item of params.items) {
    requestedQtyByProduct.set(
      item.productId,
      (requestedQtyByProduct.get(item.productId) || 0) + item.quantity
    );
  }
  const sortedProductIds = Array.from(requestedQtyByProduct.keys()).sort();

  const orderId = `FK-MIN-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
  const plainOtp = generateNumericOtp();
  const otpHash = hashOrderOtp(orderId, plainOtp);
  const nowIso = new Date().toISOString();
  const reservationExpiresAt = new Date(Date.now() + RESERVATION_TTL_MS).toISOString();

  await db.transaction(async (tx) => {
    await releaseExpiredReservations(tx);

    const dsRows = await tx.query<{ id: string }>(
      `SELECT id FROM dark_stores WHERE is_active = $1 LIMIT 1`,
      [true]
    );
    if (dsRows.length === 0) {
      throw new DomainError('No active dark store available.', 503, 'NO_DARK_STORE');
    }
    const darkStoreId = dsRows[0].id;

    let itemTotalPaise = 0;
    const lockedItems: Array<{
      productId: string;
      name: string;
      unitPricePaise: number;
      quantity: number;
      unit: string;
      imageUrl: string;
      stockOnHand: number;
      reservedStock: number;
    }> = [];

    for (const productId of sortedProductIds) {
      const qty = requestedQtyByProduct.get(productId)!;
      const prodRows = await tx.query<{
        id: string;
        name: string;
        price_paise: number;
        unit: string;
        image_url: string;
        stock_on_hand: number;
        reserved_stock: number;
        is_active: number | boolean;
      }>(
        `SELECT id, name, price_paise, unit, image_url, stock_on_hand, reserved_stock, is_active
         FROM products WHERE id = $1 ${tx.forUpdate()}`,
        [productId]
      );

      if (prodRows.length === 0 || !prodRows[0].is_active) {
        throw new DomainError(`Product ${productId} is unavailable.`, 404, 'PRODUCT_UNAVAILABLE');
      }

      const prod = prodRows[0];
      const available = Number(prod.stock_on_hand) - Number(prod.reserved_stock);
      if (available < qty) {
        throw new DomainError(
          `Insufficient stock for "${prod.name}". Available: ${Math.max(0, available)}, requested: ${qty}.`,
          409,
          'INSUFFICIENT_STOCK'
        );
      }

      const unitPricePaise = Number(prod.price_paise);
      itemTotalPaise += unitPricePaise * qty;
      lockedItems.push({
        productId: prod.id,
        name: prod.name,
        unitPricePaise,
        quantity: qty,
        unit: prod.unit,
        imageUrl: prod.image_url,
        stockOnHand: Number(prod.stock_on_hand),
        reservedStock: Number(prod.reserved_stock),
      });
    }

    // Authoritative server-side pricing rules (never trust client totals)
    const handlingFeePaise = 200; // ₹2.00
    const deliveryFeePaise = itemTotalPaise >= 9900 ? 0 : 2500; // Free >= ₹99, else ₹25
    const tipPaise = Math.max(0, Math.min(50_000, params.tipRupees * 100));
    const totalPaise = itemTotalPaise + handlingFeePaise + deliveryFeePaise + tipPaise;

    const isCod = params.paymentProvider === 'COD';
    const initialStatus: OrderStatus = isCod ? 'ORDER_CONFIRMED' : 'PENDING_PAYMENT';
    const initialPaymentStatus: PaymentStatus = 'PENDING';
    const estimatedDeliveryAt = isCod
      ? new Date(Date.now() + 7 * 60 * 1000).toISOString()
      : null;

    await tx.execute(
      `INSERT INTO orders (
        id, customer_id, customer_name, customer_email, customer_phone,
        delivery_label, delivery_street, delivery_area, delivery_city,
        delivery_lat, delivery_lng, delivery_instructions,
        dark_store_id, rider_id,
        item_total_paise, handling_fee_paise, delivery_fee_paise, tip_paise, total_paise,
        payment_provider, payment_status, idempotency_key,
        status, delivery_otp_hash, estimated_delivery_at, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, $11, $12,
        $13, NULL,
        $14, $15, $16, $17, $18,
        $19, $20, $21,
        $22, $23, $24, $25, $26
      )`,
      [
        orderId,
        params.customer.id,
        params.customer.name,
        params.customer.email,
        params.customer.phone || 'Not provided',
        params.address.label,
        params.address.street,
        params.address.area,
        params.address.city,
        params.address.coordinates.lat,
        params.address.coordinates.lng,
        params.deliveryInstructions || null,
        darkStoreId,
        itemTotalPaise,
        handlingFeePaise,
        deliveryFeePaise,
        tipPaise,
        totalPaise,
        params.paymentProvider,
        initialPaymentStatus,
        params.idempotencyKey || null,
        initialStatus,
        otpHash,
        estimatedDeliveryAt,
        nowIso,
        nowIso,
      ]
    );

    for (const item of lockedItems) {
      await tx.execute(
        `INSERT INTO order_items (id, order_id, product_id, name, unit_price_paise, quantity, unit, image_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          generateId('oi'),
          orderId,
          item.productId,
          item.name,
          item.unitPricePaise,
          item.quantity,
          item.unit,
          item.imageUrl,
        ]
      );

      if (isCod) {
        // COD commits stock immediately inside transaction
        const nextOnHand = item.stockOnHand - item.quantity;
        await tx.execute(
          `UPDATE products SET stock_on_hand = $1, updated_at = $2 WHERE id = $3`,
          [nextOnHand, nowIso, item.productId]
        );
        await tx.execute(
          `INSERT INTO stock_reservations (id, order_id, product_id, quantity, status, expires_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'COMMITTED', $5, $6, $7)`,
          [generateId('resv'), orderId, item.productId, item.quantity, reservationExpiresAt, nowIso, nowIso]
        );
        await persistAndPublishEvent(tx, {
          topic: 'catalog:inventory',
          eventType: 'INVENTORY_UPDATED',
          actorId: params.customer.id,
          actorRole: params.customer.role,
          payload: {
            productId: item.productId,
            stockOnHand: nextOnHand,
            reservedStock: item.reservedStock,
            availableStock: Math.max(0, nextOnHand - item.reservedStock),
            reason: 'ORDER_COMMITTED',
          },
        });
      } else {
        // Online payment reserves stock with expiry until payment webhook/verification commits it
        const nextReserved = item.reservedStock + item.quantity;
        await tx.execute(
          `UPDATE products SET reserved_stock = $1, updated_at = $2 WHERE id = $3`,
          [nextReserved, nowIso, item.productId]
        );
        await tx.execute(
          `INSERT INTO stock_reservations (id, order_id, product_id, quantity, status, expires_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6, $7)`,
          [generateId('resv'), orderId, item.productId, item.quantity, reservationExpiresAt, nowIso, nowIso]
        );
        await persistAndPublishEvent(tx, {
          topic: 'catalog:inventory',
          eventType: 'INVENTORY_UPDATED',
          actorId: params.customer.id,
          actorRole: params.customer.role,
          payload: {
            productId: item.productId,
            stockOnHand: item.stockOnHand,
            reservedStock: nextReserved,
            availableStock: Math.max(0, item.stockOnHand - nextReserved),
            reason: 'STOCK_RESERVED',
          },
        });
      }
    }

    await persistAndPublishEvent(tx, {
      topic: `order:${orderId}`,
      orderId,
      eventType: 'ORDER_CREATED',
      actorId: params.customer.id,
      actorRole: params.customer.role,
      payload: {
        status: initialStatus,
        paymentProvider: params.paymentProvider,
        paymentStatus: initialPaymentStatus,
        totalPaise,
        itemCount: lockedItems.length,
      },
    });
  });

  const order = (await getOrderViewById(orderId))!;
  logEvent('info', 'order.created', {
    orderId,
    customerId: params.customer.id,
    paymentProvider: params.paymentProvider,
    totalPaise: order.totalPaise,
  });

  return { order, plainOtp, deduplicated: false };
}

export async function transitionOrderStatus(params: {
  orderId: string;
  toStatus: OrderStatus;
  actor: SessionUser;
  riderId?: string;
  reason?: string;
}): Promise<OrderView> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    const orderRows = await tx.query<{
      id: string;
      customer_id: string;
      rider_id: string | null;
      status: OrderStatus;
      payment_status: PaymentStatus;
    }>(
      `SELECT id, customer_id, rider_id, status, payment_status
       FROM orders WHERE id = $1 ${tx.forUpdate()}`,
      [params.orderId]
    );

    if (orderRows.length === 0) {
      throw new DomainError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }

    const current = orderRows[0];
    if (current.status === params.toStatus) {
      return;
    }

    const allowedRules = ORDER_TRANSITIONS[current.status] || [];
    const matchingRule = allowedRules.find((r) => r.to === params.toStatus);
    if (!matchingRule) {
      throw new DomainError(
        `Invalid order transition from ${current.status} to ${params.toStatus}.`,
        409,
        'INVALID_TRANSITION'
      );
    }

    if (!matchingRule.allowedRoles.includes(params.actor.role)) {
      throw new DomainError('You are not authorized to perform this order transition.', 403, 'FORBIDDEN');
    }

    if (params.actor.role === 'CUSTOMER' && current.customer_id !== params.actor.id) {
      throw new DomainError('You can only cancel your own orders.', 403, 'FORBIDDEN');
    }

    if (
      params.actor.role === 'DELIVERY_RIDER' &&
      current.rider_id &&
      current.rider_id !== params.actor.id
    ) {
      throw new DomainError('This order is assigned to a different rider.', 403, 'FORBIDDEN');
    }

    let nextRiderId = current.rider_id;

    if (params.toStatus === 'OUT_FOR_DELIVERY') {
      const candidateRiderId = params.riderId || current.rider_id;
      if (!candidateRiderId) {
        throw new DomainError(
          'A verified DELIVERY_RIDER must be assigned before dispatching OUT_FOR_DELIVERY.',
          400,
          'RIDER_REQUIRED'
        );
      }
      const riderRows = await tx.query<{ id: string; role: string }>(
        `SELECT id, role FROM users WHERE id = $1`,
        [candidateRiderId]
      );
      if (riderRows.length === 0 || riderRows[0].role !== 'DELIVERY_RIDER') {
        throw new DomainError('Assigned rider must be an active DELIVERY_RIDER.', 400, 'INVALID_RIDER');
      }
      nextRiderId = candidateRiderId;

      await tx.execute(
        `INSERT INTO rider_tracking (order_id, rider_id, consent_granted, tracking_enabled, updated_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (order_id) DO UPDATE SET rider_id = EXCLUDED.rider_id, updated_at = EXCLUDED.updated_at`,
        [params.orderId, nextRiderId, false, false, nowIso]
      );
    }

    if (params.toStatus === 'CANCELLED') {
      // Release any active stock reservations or restock committed items if not yet delivered
      const reservations = await tx.query<{
        id: string;
        product_id: string;
        quantity: number;
        status: string;
      }>(
        `SELECT id, product_id, quantity, status FROM stock_reservations
         WHERE order_id = $1 AND status IN ('ACTIVE', 'COMMITTED') ${tx.forUpdate()}`,
        [params.orderId]
      );

      for (const r of reservations) {
        const prodRows = await tx.query<{ stock_on_hand: number; reserved_stock: number }>(
          `SELECT stock_on_hand, reserved_stock FROM products WHERE id = $1 ${tx.forUpdate()}`,
          [r.product_id]
        );
        if (prodRows.length > 0) {
          let nextOnHand = Number(prodRows[0].stock_on_hand);
          let nextReserved = Number(prodRows[0].reserved_stock);
          if (r.status === 'ACTIVE') {
            nextReserved = Math.max(0, nextReserved - r.quantity);
          } else if (r.status === 'COMMITTED') {
            nextOnHand = nextOnHand + r.quantity;
          }
          await tx.execute(
            `UPDATE products SET stock_on_hand = $1, reserved_stock = $2, updated_at = $3 WHERE id = $4`,
            [nextOnHand, nextReserved, nowIso, r.product_id]
          );
          await persistAndPublishEvent(tx, {
            topic: 'catalog:inventory',
            eventType: 'INVENTORY_UPDATED',
            actorId: params.actor.id,
            actorRole: params.actor.role,
            payload: {
              productId: r.product_id,
              stockOnHand: nextOnHand,
              reservedStock: nextReserved,
              availableStock: Math.max(0, nextOnHand - nextReserved),
              reason: 'ORDER_CANCELLED',
            },
          });
        }
        await tx.execute(
          `UPDATE stock_reservations SET status = 'RELEASED', updated_at = $1 WHERE id = $2`,
          [nowIso, r.id]
        );
      }
    }

    await tx.execute(
      `UPDATE orders SET status = $1, rider_id = $2, updated_at = $3 WHERE id = $4`,
      [params.toStatus, nextRiderId, nowIso, params.orderId]
    );

    await persistAndPublishEvent(tx, {
      topic: `order:${params.orderId}`,
      orderId: params.orderId,
      eventType: 'STATUS_CHANGED',
      actorId: params.actor.id,
      actorRole: params.actor.role,
      payload: {
        fromStatus: current.status,
        toStatus: params.toStatus,
        riderId: nextRiderId,
        reason: params.reason || null,
      },
    });
  });

  const updated = (await getOrderViewById(params.orderId))!;
  return updated;
}

export async function verifyDeliveryOtp(params: {
  orderId: string;
  otp: string;
  actor: SessionUser;
}): Promise<{ verified: boolean; order: OrderView; message: string }> {
  const db = await getDb();
  const now = new Date();
  const nowIso = now.toISOString();

  if (!['DELIVERY_RIDER', 'ADMIN'].includes(params.actor.role)) {
    throw new DomainError('Only assigned delivery riders or admins can verify delivery OTP.', 403, 'FORBIDDEN');
  }

  let verified = false;
  let message = '';

  await db.transaction(async (tx) => {
    const rows = await tx.query<{
      id: string;
      status: OrderStatus;
      rider_id: string | null;
      payment_provider: PaymentProvider;
      payment_status: PaymentStatus;
      delivery_otp_hash: string;
      otp_attempts: number;
      otp_locked_until: string | null;
    }>(
      `SELECT id, status, rider_id, payment_provider, payment_status, delivery_otp_hash, otp_attempts, otp_locked_until
       FROM orders WHERE id = $1 ${tx.forUpdate()}`,
      [params.orderId]
    );

    if (rows.length === 0) {
      throw new DomainError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }

    const order = rows[0];
    if (params.actor.role === 'DELIVERY_RIDER' && order.rider_id !== params.actor.id) {
      throw new DomainError('You are not the assigned rider for this order.', 403, 'FORBIDDEN');
    }

    if (order.status === 'DELIVERED') {
      verified = true;
      message = 'Order is already delivered.';
      return;
    }

    if (!['OUT_FOR_DELIVERY', 'ARRIVED_AT_LOCATION'].includes(order.status)) {
      throw new DomainError(
        `Cannot verify OTP while order is in ${order.status}.`,
        409,
        'INVALID_STATE_FOR_OTP'
      );
    }

    if (order.otp_locked_until && new Date(order.otp_locked_until).getTime() > now.getTime()) {
      throw new DomainError(
        'Too many incorrect OTP attempts. OTP verification is temporarily locked for 15 minutes.',
        429,
        'OTP_LOCKED'
      );
    }

    const isMatch = verifyOrderOtpHash(params.orderId, params.otp, order.delivery_otp_hash);

    if (!isMatch) {
      const nextAttempts = Number(order.otp_attempts) + 1;
      const shouldLock = nextAttempts >= 5;
      const lockUntil = shouldLock
        ? new Date(now.getTime() + 15 * 60 * 1000).toISOString()
        : null;

      await tx.execute(
        `UPDATE orders SET otp_attempts = $1, otp_locked_until = $2, updated_at = $3 WHERE id = $4`,
        [nextAttempts, lockUntil, nowIso, params.orderId]
      );

      await persistAndPublishEvent(tx, {
        topic: `order:${params.orderId}`,
        orderId: params.orderId,
        eventType: 'OTP_FAILED',
        actorId: params.actor.id,
        actorRole: params.actor.role,
        payload: {
          attempts: nextAttempts,
          locked: shouldLock,
          lockedUntil: lockUntil,
        },
      });

      verified = false;
      message = shouldLock
        ? 'Incorrect OTP. Verification locked for 15 minutes due to repeated failures.'
        : `Incorrect OTP. ${5 - nextAttempts} attempt(s) remaining.`;
      return;
    }

    const nextPaymentStatus: PaymentStatus =
      order.payment_provider === 'COD' ? 'PAID' : order.payment_status;

    await tx.execute(
      `UPDATE orders
       SET status = 'DELIVERED', payment_status = $1, otp_verified_at = $2, otp_locked_until = NULL, updated_at = $3
       WHERE id = $4`,
      [nextPaymentStatus, nowIso, nowIso, params.orderId]
    );

    // Stop live rider tracking once delivered
    await tx.execute(
      `UPDATE rider_tracking SET tracking_enabled = $1, updated_at = $2 WHERE order_id = $3`,
      [false, nowIso, params.orderId]
    );

    await persistAndPublishEvent(tx, {
      topic: `order:${params.orderId}`,
      orderId: params.orderId,
      eventType: 'OTP_VERIFIED',
      actorId: params.actor.id,
      actorRole: params.actor.role,
      payload: { verifiedAt: nowIso, riderId: order.rider_id },
    });

    await persistAndPublishEvent(tx, {
      topic: `order:${params.orderId}`,
      orderId: params.orderId,
      eventType: 'STATUS_CHANGED',
      actorId: params.actor.id,
      actorRole: params.actor.role,
      payload: {
        fromStatus: order.status,
        toStatus: 'DELIVERED',
        riderId: order.rider_id,
      },
    });

    verified = true;
    message = 'OTP verified and order marked as DELIVERED.';
  });

  const updatedOrder = (await getOrderViewById(params.orderId))!;
  return { verified, order: updatedOrder, message };
}

export async function setRiderTrackingConsent(params: {
  orderId: string;
  consentGranted: boolean;
  trackingEnabled: boolean;
  actor: SessionUser;
}): Promise<OrderView> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    const rows = await tx.query<{ id: string; rider_id: string | null; status: OrderStatus }>(
      `SELECT id, rider_id, status FROM orders WHERE id = $1 ${tx.forUpdate()}`,
      [params.orderId]
    );
    if (rows.length === 0) {
      throw new DomainError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }
    const order = rows[0];
    if (params.actor.role === 'DELIVERY_RIDER' && order.rider_id !== params.actor.id) {
      throw new DomainError('You are not assigned to this delivery.', 403, 'FORBIDDEN');
    }
    if (!['OUT_FOR_DELIVERY', 'ARRIVED_AT_LOCATION'].includes(order.status)) {
      throw new DomainError('Tracking can only be enabled during active delivery.', 409, 'INVALID_STATE');
    }

    const effectiveEnabled = params.consentGranted && params.trackingEnabled;

    await tx.execute(
      `INSERT INTO rider_tracking (order_id, rider_id, consent_granted, tracking_enabled, updated_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (order_id) DO UPDATE SET
         consent_granted = EXCLUDED.consent_granted,
         tracking_enabled = EXCLUDED.tracking_enabled,
         updated_at = EXCLUDED.updated_at`,
      [params.orderId, order.rider_id || params.actor.id, params.consentGranted, effectiveEnabled, nowIso]
    );

    await persistAndPublishEvent(tx, {
      topic: `order:${params.orderId}`,
      orderId: params.orderId,
      eventType: 'RIDER_TRACKING_TOGGLED',
      actorId: params.actor.id,
      actorRole: params.actor.role,
      payload: {
        riderId: order.rider_id,
        consentGranted: params.consentGranted,
        trackingEnabled: effectiveEnabled,
      },
    });
  });

  return (await getOrderViewById(params.orderId))!;
}

export async function ingestRiderLocation(params: {
  orderId: string;
  lat: number;
  lng: number;
  accuracyMeters?: number;
  speedKmH?: number;
  heading?: number;
  actor: SessionUser;
}): Promise<OrderView> {
  const db = await getDb();
  const now = new Date();
  const nowIso = now.toISOString();

  await db.transaction(async (tx) => {
    const orderRows = await tx.query<{ id: string; rider_id: string | null; status: OrderStatus }>(
      `SELECT id, rider_id, status FROM orders WHERE id = $1 ${tx.forUpdate()}`,
      [params.orderId]
    );
    if (orderRows.length === 0) {
      throw new DomainError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }
    const order = orderRows[0];

    if (params.actor.role === 'DELIVERY_RIDER' && order.rider_id !== params.actor.id) {
      throw new DomainError('You are not assigned to this delivery.', 403, 'FORBIDDEN');
    }
    if (!['OUT_FOR_DELIVERY', 'ARRIVED_AT_LOCATION'].includes(order.status)) {
      throw new DomainError('Location ingestion is only active while order is out for delivery.', 409, 'NOT_IN_DELIVERY');
    }

    const trackRows = await tx.query<{
      consent_granted: number | boolean;
      tracking_enabled: number | boolean;
      last_reported_at: string | null;
    }>(
      `SELECT consent_granted, tracking_enabled, last_reported_at
       FROM rider_tracking WHERE order_id = $1 ${tx.forUpdate()}`,
      [params.orderId]
    );

    if (trackRows.length === 0 || !trackRows[0].consent_granted || !trackRows[0].tracking_enabled) {
      throw new DomainError(
        'Rider tracking consent and live sharing must be enabled before sending GPS coordinates.',
        403,
        'TRACKING_CONSENT_REQUIRED'
      );
    }

    if (trackRows[0].last_reported_at) {
      const elapsedMs = now.getTime() - new Date(trackRows[0].last_reported_at).getTime();
      if (elapsedMs < 1500) {
        throw new DomainError('Location updates are rate-limited (min 1.5s interval).', 429, 'GPS_RATE_LIMITED');
      }
    }

    await tx.execute(
      `UPDATE rider_tracking
       SET last_lat = $1, last_lng = $2, accuracy_meters = $3, speed_kmh = $4, heading = $5,
           last_reported_at = $6, updated_at = $7
       WHERE order_id = $8`,
      [
        params.lat,
        params.lng,
        params.accuracyMeters ?? null,
        params.speedKmH ?? null,
        params.heading ?? null,
        nowIso,
        nowIso,
        params.orderId,
      ]
    );

    await tx.execute(
      `INSERT INTO rider_location_history (id, order_id, rider_id, lat, lng, accuracy_meters, speed_kmh, heading, recorded_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        generateId('loc'),
        params.orderId,
        order.rider_id || params.actor.id,
        params.lat,
        params.lng,
        params.accuracyMeters ?? null,
        params.speedKmH ?? null,
        params.heading ?? null,
        nowIso,
      ]
    );

    await persistAndPublishEvent(tx, {
      topic: `order:${params.orderId}`,
      orderId: params.orderId,
      eventType: 'RIDER_LOCATION',
      actorId: params.actor.id,
      actorRole: params.actor.role,
      payload: {
        riderId: order.rider_id,
        lat: params.lat,
        lng: params.lng,
        accuracyMeters: params.accuracyMeters ?? null,
        speedKmH: params.speedKmH ?? null,
        heading: params.heading ?? null,
        reportedAt: nowIso,
      },
    });
  });

  return (await getOrderViewById(params.orderId))!;
}

export async function getOrderViewById(orderId: string): Promise<OrderView | null> {
  const db = await getDb();

  const orderRows = await db.query<{
    id: string;
    customer_id: string;
    customer_name: string;
    customer_email: string;
    customer_phone: string;
    delivery_label: string;
    delivery_street: string;
    delivery_area: string;
    delivery_city: string;
    delivery_lat: number;
    delivery_lng: number;
    delivery_instructions: string | null;
    dark_store_id: string;
    rider_id: string | null;
    item_total_paise: number;
    handling_fee_paise: number;
    delivery_fee_paise: number;
    tip_paise: number;
    total_paise: number;
    payment_provider: PaymentProvider;
    payment_status: PaymentStatus;
    payment_order_id: string | null;
    status: OrderStatus;
    otp_attempts: number;
    otp_locked_until: string | null;
    otp_verified_at: string | null;
    estimated_delivery_at: string | null;
    created_at: string;
    updated_at: string;
    ds_name: string;
    ds_address: string;
    ds_lat: number;
    ds_lng: number;
    rider_name: string | null;
    rider_phone: string | null;
    rt_consent: number | boolean | null;
    rt_enabled: number | boolean | null;
    rt_lat: number | null;
    rt_lng: number | null;
    rt_accuracy: number | null;
    rt_speed: number | null;
    rt_heading: number | null;
    rt_last_reported_at: string | null;
  }>(
    `SELECT o.id, o.customer_id, o.customer_name, o.customer_email, o.customer_phone,
            o.delivery_label, o.delivery_street, o.delivery_area, o.delivery_city,
            o.delivery_lat, o.delivery_lng, o.delivery_instructions,
            o.dark_store_id, o.rider_id,
            o.item_total_paise, o.handling_fee_paise, o.delivery_fee_paise, o.tip_paise, o.total_paise,
            o.payment_provider, o.payment_status, o.payment_order_id,
            o.status, o.otp_attempts, o.otp_locked_until, o.otp_verified_at, o.estimated_delivery_at,
            o.created_at, o.updated_at,
            ds.name AS ds_name, ds.address AS ds_address, ds.latitude AS ds_lat, ds.longitude AS ds_lng,
            ru.name AS rider_name, ru.phone AS rider_phone,
            rt.consent_granted AS rt_consent, rt.tracking_enabled AS rt_enabled,
            rt.last_lat AS rt_lat, rt.last_lng AS rt_lng,
            rt.accuracy_meters AS rt_accuracy, rt.speed_kmh AS rt_speed, rt.heading AS rt_heading,
            rt.last_reported_at AS rt_last_reported_at
     FROM orders o
     INNER JOIN dark_stores ds ON ds.id = o.dark_store_id
     LEFT JOIN users ru ON ru.id = o.rider_id
     LEFT JOIN rider_tracking rt ON rt.order_id = o.id
     WHERE o.id = $1`,
    [orderId]
  );

  if (orderRows.length === 0) return null;
  const o = orderRows[0];

  const [itemRows, eventRows, notifRows] = await Promise.all([
    db.query<{
      product_id: string;
      name: string;
      unit_price_paise: number;
      quantity: number;
      unit: string;
      image_url: string;
    }>(
      `SELECT product_id, name, unit_price_paise, quantity, unit, image_url
       FROM order_items WHERE order_id = $1`,
      [orderId]
    ),
    db.query<{
      seq: number | string;
      event_id: string;
      event_type: string;
      actor_id: string | null;
      actor_role: string | null;
      payload: unknown;
      created_at: string;
    }>(
      `SELECT seq, event_id, event_type, actor_id, actor_role, payload, created_at
       FROM order_events WHERE order_id = $1 ORDER BY seq ASC`,
      [orderId]
    ),
    db.query<{
      id: string;
      channel: 'EMAIL' | 'SMS';
      template: string;
      provider: string | null;
      status: NotificationStatusEntry['status'];
      attempts: number;
      last_error: string | null;
      updated_at: string;
    }>(
      `SELECT id, channel, template, provider, status, attempts, last_error, updated_at
       FROM notification_jobs WHERE order_id = $1 ORDER BY created_at DESC`,
      [orderId]
    ),
  ]);

  const items: OrderItem[] = itemRows.map((i) => ({
    productId: i.product_id,
    name: i.name,
    price: Number(i.unit_price_paise) / 100,
    unitPricePaise: Number(i.unit_price_paise),
    quantity: Number(i.quantity),
    unit: i.unit,
    imageUrl: i.image_url,
  }));

  const events: OrderEventEntry[] = eventRows.map((ev) => ({
    seq: Number(ev.seq),
    eventId: ev.event_id,
    eventType: ev.event_type,
    actorId: ev.actor_id,
    actorRole: ev.actor_role,
    payload:
      typeof ev.payload === 'string'
        ? (JSON.parse(ev.payload) as Record<string, unknown>)
        : ((ev.payload as Record<string, unknown>) || {}),
    createdAt: String(ev.created_at),
  }));

  const notifications: NotificationStatusEntry[] = notifRows.map((n) => ({
    id: n.id,
    channel: n.channel,
    template: n.template,
    provider: n.provider,
    status: n.status,
    attempts: Number(n.attempts),
    lastError: n.last_error,
    updatedAt: String(n.updated_at),
  }));

  const consentGranted = Boolean(o.rt_consent);
  const trackingEnabled = Boolean(o.rt_enabled);
  const lastReportedAt = o.rt_last_reported_at ? String(o.rt_last_reported_at) : null;

  return {
    id: o.id,
    customerId: o.customer_id,
    customerName: o.customer_name,
    customerEmail: o.customer_email,
    customerPhone: o.customer_phone,
    address: {
      label: o.delivery_label,
      street: o.delivery_street,
      area: o.delivery_area,
      city: o.delivery_city,
      coordinates: { lat: Number(o.delivery_lat), lng: Number(o.delivery_lng) },
    },
    deliveryInstructions: o.delivery_instructions,
    items,
    itemTotal: Number(o.item_total_paise) / 100,
    handlingFee: Number(o.handling_fee_paise) / 100,
    deliveryFee: Number(o.delivery_fee_paise) / 100,
    tipAmount: Number(o.tip_paise) / 100,
    totalAmount: Number(o.total_paise) / 100,
    totalPaise: Number(o.total_paise),
    paymentProvider: o.payment_provider,
    paymentStatus: o.payment_status,
    paymentOrderId: o.payment_order_id,
    status: o.status,
    otpVerifiedAt: o.otp_verified_at ? String(o.otp_verified_at) : null,
    otpAttempts: Number(o.otp_attempts),
    otpLockedUntil: o.otp_locked_until ? String(o.otp_locked_until) : null,
    createdAt: String(o.created_at),
    updatedAt: String(o.updated_at),
    estimatedDeliveryAt: o.estimated_delivery_at ? String(o.estimated_delivery_at) : null,
    darkStore: {
      id: o.dark_store_id,
      name: o.ds_name,
      address: o.ds_address,
      coordinates: { lat: Number(o.ds_lat), lng: Number(o.ds_lng) },
      activeRiders: 0,
    },
    riderTracking: {
      riderId: o.rider_id,
      riderName: o.rider_name,
      riderPhone: o.rider_phone,
      consentGranted,
      trackingEnabled,
      feedHealth: computeRiderFeedHealth({
        status: o.status,
        consentGranted,
        trackingEnabled,
        lastReportedAt,
      }),
      currentCoords:
        o.rt_lat !== null && o.rt_lng !== null
          ? { lat: Number(o.rt_lat), lng: Number(o.rt_lng) }
          : null,
      accuracyMeters: o.rt_accuracy !== null ? Number(o.rt_accuracy) : null,
      speedKmH: o.rt_speed !== null ? Number(o.rt_speed) : null,
      heading: o.rt_heading !== null ? Number(o.rt_heading) : null,
      lastReportedAt,
    },
    events,
    notifications,
  };
}

export async function listOrdersForActor(actor: SessionUser): Promise<OrderView[]> {
  const db = await getDb();

  await releaseExpiredReservationsIfAny();

  let rows: Array<{ id: string }> = [];
  if (actor.role === 'ADMIN' || actor.role === 'DARK_STORE_PICKER') {
    rows = await db.query<{ id: string }>(`SELECT id FROM orders ORDER BY created_at DESC LIMIT 100`);
  } else if (actor.role === 'DELIVERY_RIDER') {
    rows = await db.query<{ id: string }>(
      `SELECT id FROM orders WHERE rider_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [actor.id]
    );
  } else {
    rows = await db.query<{ id: string }>(
      `SELECT id FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [actor.id]
    );
  }

  const results = await Promise.all(rows.map((r) => getOrderViewById(r.id)));
  return results.filter((o): o is OrderView => o !== null);
}

export async function listRidersForOps(): Promise<
  Array<{ id: string; name: string; email: string; phone: string | null }>
> {
  const db = await getDb();
  return db.query<{ id: string; name: string; email: string; phone: string | null }>(
    `SELECT id, name, email, phone FROM users WHERE role = 'DELIVERY_RIDER' ORDER BY name ASC`
  );
}

interface ProductRow {
  id: string;
  name: string;
  description: string;
  price_paise: number;
  original_price_paise: number;
  discount: string | null;
  unit: string;
  category_slug: string;
  image_url: string;
  stock_on_hand: number;
  reserved_stock: number;
  is_active: number | boolean;
  is_fast_selling: number | boolean;
}

function mapProductRow(p: ProductRow): AdminProduct {
  const available = Math.max(0, Number(p.stock_on_hand) - Number(p.reserved_stock));
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    price: Number(p.price_paise) / 100,
    pricePaise: Number(p.price_paise),
    originalPrice: Number(p.original_price_paise) / 100,
    originalPricePaise: Number(p.original_price_paise),
    discount: p.discount || '',
    unit: p.unit,
    categorySlug: p.category_slug,
    imageUrl: p.image_url,
    stock: available,
    stockOnHand: Number(p.stock_on_hand),
    reservedStock: Number(p.reserved_stock),
    deliveryTimeMinutes: 5,
    isFastSelling: Boolean(p.is_fast_selling),
    isActive: Boolean(p.is_active),
  };
}

function computeDiscountLabel(
  pricePaise: number,
  originalPricePaise: number,
  explicitDiscount?: string | null
): string | null {
  if (explicitDiscount !== undefined) {
    return explicitDiscount?.trim() || null;
  }
  if (originalPricePaise > pricePaise) {
    const pct = Math.round(((originalPricePaise - pricePaise) / originalPricePaise) * 100);
    return pct > 0 ? `${pct}% OFF` : null;
  }
  return null;
}

export async function listAllProductsForAdmin(): Promise<{
  products: AdminProduct[];
  categories: Category[];
}> {
  const db = await getDb();
  const [prodRows, catRows] = await Promise.all([
    db.query<ProductRow>(
      `SELECT id, name, description, price_paise, original_price_paise, discount, unit,
              category_slug, image_url, stock_on_hand, reserved_stock, is_active, is_fast_selling
       FROM products
       ORDER BY is_active DESC, is_fast_selling DESC, name ASC`
    ),
    db.query<{ id: string; name: string; slug: string; icon: string; badge: string | null }>(
      `SELECT id, name, slug, icon, badge FROM categories ORDER BY sort_order ASC`
    ),
  ]);

  return {
    products: prodRows.map(mapProductRow),
    categories: catRows.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      icon: c.icon,
      badge: c.badge ?? undefined,
    })),
  };
}

export async function createAdminProduct(params: {
  actor: SessionUser;
  name: string;
  description: string;
  priceRupees: number;
  originalPriceRupees?: number;
  discount?: string;
  unit: string;
  categorySlug: string;
  imageUrl?: string;
  stockOnHand: number;
  isFastSelling?: boolean;
}): Promise<AdminProduct> {
  if (params.actor.role !== 'ADMIN') {
    throw new DomainError('Only ADMIN can create products.', 403, 'FORBIDDEN');
  }

  const db = await getDb();
  const productId = generateId('prod');
  const pricePaise = Math.round(params.priceRupees * 100);
  const originalPricePaise = Math.max(
    pricePaise,
    Math.round((params.originalPriceRupees ?? params.priceRupees) * 100)
  );
  const discount = computeDiscountLabel(pricePaise, originalPricePaise, params.discount);
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    const catRows = await tx.query<{ slug: string }>(
      `SELECT slug FROM categories WHERE slug = $1`,
      [params.categorySlug]
    );
    if (catRows.length === 0) {
      throw new DomainError(`Unknown category "${params.categorySlug}".`, 400, 'INVALID_CATEGORY');
    }

    await tx.execute(
      `INSERT INTO products (
        id, name, description, price_paise, original_price_paise, discount, unit,
        category_slug, image_url, stock_on_hand, reserved_stock, is_active, is_fast_selling,
        created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        productId,
        params.name,
        params.description,
        pricePaise,
        originalPricePaise,
        discount,
        params.unit,
        params.categorySlug,
        params.imageUrl || '',
        params.stockOnHand,
        0,
        true,
        Boolean(params.isFastSelling),
        now,
        now,
      ]
    );

    await persistAndPublishEvent(tx, {
      topic: 'catalog:inventory',
      eventType: 'CATALOG_UPDATED',
      actorId: params.actor.id,
      actorRole: params.actor.role,
      payload: {
        action: 'CREATED',
        productId,
        stockOnHand: params.stockOnHand,
        reservedStock: 0,
        availableStock: params.stockOnHand,
      },
    });
  });

  const rows = await db.query<ProductRow>(
    `SELECT id, name, description, price_paise, original_price_paise, discount, unit,
            category_slug, image_url, stock_on_hand, reserved_stock, is_active, is_fast_selling
     FROM products WHERE id = $1`,
    [productId]
  );
  return mapProductRow(rows[0]);
}

export async function updateAdminProduct(params: {
  actor: SessionUser;
  productId: string;
  patch: {
    name?: string;
    description?: string;
    priceRupees?: number;
    originalPriceRupees?: number;
    discount?: string | null;
    unit?: string;
    categorySlug?: string;
    imageUrl?: string;
    stockOnHand?: number;
    restockDelta?: number;
    isActive?: boolean;
    isFastSelling?: boolean;
  };
}): Promise<AdminProduct> {
  const { actor, productId, patch } = params;
  const isMetadataEdit =
    patch.name !== undefined ||
    patch.description !== undefined ||
    patch.priceRupees !== undefined ||
    patch.originalPriceRupees !== undefined ||
    patch.discount !== undefined ||
    patch.unit !== undefined ||
    patch.categorySlug !== undefined ||
    patch.imageUrl !== undefined ||
    patch.isActive !== undefined ||
    patch.isFastSelling !== undefined;

  if (actor.role !== 'ADMIN' && (actor.role !== 'DARK_STORE_PICKER' || isMetadataEdit)) {
    throw new DomainError(
      actor.role === 'DARK_STORE_PICKER'
        ? 'Only ADMIN can edit pricing, metadata, or visibility; pickers can only adjust stock.'
        : 'Forbidden.',
      403,
      'FORBIDDEN'
    );
  }

  const db = await getDb();
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    const rows = await tx.query<ProductRow>(
      `SELECT id, name, description, price_paise, original_price_paise, discount, unit,
              category_slug, image_url, stock_on_hand, reserved_stock, is_active, is_fast_selling
       FROM products WHERE id = $1 ${tx.forUpdate()}`,
      [productId]
    );
    if (rows.length === 0) {
      throw new DomainError('Product not found.', 404, 'PRODUCT_NOT_FOUND');
    }
    const cur = rows[0];

    if (patch.categorySlug !== undefined && patch.categorySlug !== cur.category_slug) {
      const cats = await tx.query<{ slug: string }>(
        `SELECT slug FROM categories WHERE slug = $1`,
        [patch.categorySlug]
      );
      if (cats.length === 0) {
        throw new DomainError(`Unknown category "${patch.categorySlug}".`, 400, 'INVALID_CATEGORY');
      }
    }

    const reserved = Number(cur.reserved_stock);
    let nextStockOnHand = Number(cur.stock_on_hand);
    if (patch.stockOnHand !== undefined) {
      nextStockOnHand = patch.stockOnHand;
    } else if (patch.restockDelta !== undefined) {
      nextStockOnHand = Math.max(0, nextStockOnHand + patch.restockDelta);
    }

    if (nextStockOnHand < reserved) {
      throw new DomainError(
        `Cannot reduce stock on hand (${nextStockOnHand}) below active reserved stock (${reserved}).`,
        409,
        'STOCK_BELOW_RESERVED'
      );
    }

    const nextPricePaise =
      patch.priceRupees !== undefined ? Math.round(patch.priceRupees * 100) : Number(cur.price_paise);
    const nextOriginalPricePaise =
      patch.originalPriceRupees !== undefined
        ? Math.max(nextPricePaise, Math.round(patch.originalPriceRupees * 100))
        : Math.max(nextPricePaise, Number(cur.original_price_paise));
    const nextDiscount = computeDiscountLabel(
      nextPricePaise,
      nextOriginalPricePaise,
      patch.discount !== undefined ? patch.discount : cur.discount
    );
    const nextIsActive = patch.isActive !== undefined ? patch.isActive : Boolean(cur.is_active);
    const nextFastSelling =
      patch.isFastSelling !== undefined ? patch.isFastSelling : Boolean(cur.is_fast_selling);

    await tx.execute(
      `UPDATE products
       SET name = $1, description = $2, price_paise = $3, original_price_paise = $4,
           discount = $5, unit = $6, category_slug = $7, image_url = $8,
           stock_on_hand = $9, is_active = $10, is_fast_selling = $11, updated_at = $12
       WHERE id = $13`,
      [
        patch.name ?? cur.name,
        patch.description ?? cur.description,
        nextPricePaise,
        nextOriginalPricePaise,
        nextDiscount,
        patch.unit ?? cur.unit,
        patch.categorySlug ?? cur.category_slug,
        patch.imageUrl !== undefined ? patch.imageUrl : cur.image_url,
        nextStockOnHand,
        nextIsActive,
        nextFastSelling,
        now,
        productId,
      ]
    );

    const available = Math.max(0, nextStockOnHand - reserved);
    await persistAndPublishEvent(tx, {
      topic: 'catalog:inventory',
      eventType: isMetadataEdit ? 'CATALOG_UPDATED' : 'INVENTORY_UPDATED',
      actorId: actor.id,
      actorRole: actor.role,
      payload: {
        action: 'UPDATED',
        productId,
        stockOnHand: nextStockOnHand,
        reservedStock: reserved,
        availableStock: available,
        pricePaise: nextPricePaise,
        isActive: nextIsActive,
      },
    });
  });

  const updated = await db.query<ProductRow>(
    `SELECT id, name, description, price_paise, original_price_paise, discount, unit,
            category_slug, image_url, stock_on_hand, reserved_stock, is_active, is_fast_selling
     FROM products WHERE id = $1`,
    [productId]
  );
  return mapProductRow(updated[0]);
}

export async function listStaffForAdmin(): Promise<StaffMember[]> {
  const db = await getDb();
  const rows = await db.query<{
    id: string;
    name: string;
    email: string;
    phone: string | null;
    role: UserRole;
    created_at: string;
  }>(
    `SELECT id, name, email, phone, role, created_at
     FROM users
     WHERE role IN ('ADMIN', 'DARK_STORE_PICKER', 'DELIVERY_RIDER')
     ORDER BY role ASC, name ASC`
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    role: r.role,
    createdAt: String(r.created_at),
  }));
}

export async function createStaffAccount(params: {
  actor: SessionUser;
  name: string;
  email: string;
  phone?: string;
  password: string;
  role: 'DELIVERY_RIDER' | 'DARK_STORE_PICKER' | 'ADMIN';
}): Promise<StaffMember> {
  if (params.actor.role !== 'ADMIN') {
    throw new DomainError('Only ADMIN can create staff accounts.', 403, 'FORBIDDEN');
  }

  const db = await getDb();
  const existing = await db.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [
    params.email,
  ]);
  if (existing.length > 0) {
    throw new DomainError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
  }

  const id = generateId('user');
  const now = new Date().toISOString();
  const passwordHash = hashPassword(params.password);

  await db.execute(
    `INSERT INTO users (id, name, email, phone, password_hash, role, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, params.name, params.email, params.phone || null, passwordHash, params.role, now, now]
  );

  logEvent('info', 'admin.staff_created', {
    actorId: params.actor.id,
    createdUserId: id,
    role: params.role,
  });

  return {
    id,
    name: params.name,
    email: params.email,
    phone: params.phone || null,
    role: params.role,
    createdAt: now,
  };
}

export async function bulkImportAdminProducts(params: {
  actor: SessionUser;
  items: Array<{
    name: string;
    description: string;
    priceRupees: number;
    originalPriceRupees?: number;
    discount?: string;
    unit: string;
    categorySlug: string;
    imageUrl?: string;
    stockOnHand: number;
    isFastSelling?: boolean;
  }>;
}): Promise<{ importedCount: number; skippedDuplicates: number }> {
  if (params.actor.role !== 'ADMIN') {
    throw new DomainError('Only ADMIN can bulk import products.', 403, 'FORBIDDEN');
  }

  const db = await getDb();
  const now = new Date().toISOString();
  let importedCount = 0;
  let skippedDuplicates = 0;

  await db.transaction(async (tx) => {
    const [catRows, existingRows] = await Promise.all([
      tx.query<{ slug: string }>(`SELECT slug FROM categories`),
      tx.query<{ name: string }>(`SELECT LOWER(name) AS name FROM products`),
    ]);
    const validSlugs = new Set(catRows.map((c) => c.slug));
    const existingNames = new Set(existingRows.map((r) => String(r.name).toLowerCase()));

    for (const item of params.items) {
      if (!validSlugs.has(item.categorySlug)) {
        throw new DomainError(
          `Unknown category "${item.categorySlug}" for "${item.name}".`,
          400,
          'INVALID_CATEGORY'
        );
      }

      const key = item.name.trim().toLowerCase();
      if (existingNames.has(key)) {
        skippedDuplicates++;
        continue;
      }
      existingNames.add(key);

      const productId = generateId('prod');
      const pricePaise = Math.round(item.priceRupees * 100);
      const originalPricePaise = Math.max(
        pricePaise,
        Math.round((item.originalPriceRupees ?? item.priceRupees) * 100)
      );
      const discount = computeDiscountLabel(pricePaise, originalPricePaise, item.discount);

      await tx.execute(
        `INSERT INTO products (
          id, name, description, price_paise, original_price_paise, discount, unit,
          category_slug, image_url, stock_on_hand, reserved_stock, is_active, is_fast_selling,
          created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          productId,
          item.name,
          item.description,
          pricePaise,
          originalPricePaise,
          discount,
          item.unit,
          item.categorySlug,
          item.imageUrl || '',
          item.stockOnHand,
          0,
          true,
          Boolean(item.isFastSelling),
          now,
          now,
        ]
      );
      importedCount++;
    }

    if (importedCount > 0) {
      await persistAndPublishEvent(tx, {
        topic: 'catalog:inventory',
        eventType: 'CATALOG_UPDATED',
        actorId: params.actor.id,
        actorRole: params.actor.role,
        payload: {
          action: 'BULK_IMPORTED',
          importedCount,
        },
      });
    }
  });

  logEvent('info', 'admin.products_bulk_imported', {
    actorId: params.actor.id,
    importedCount,
    skippedDuplicates,
  });

  return { importedCount, skippedDuplicates };
}
