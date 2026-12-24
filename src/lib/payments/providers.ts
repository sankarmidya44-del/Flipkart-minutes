import crypto from 'crypto';
import { getDb } from '@/lib/db';
import { persistAndPublishEvent } from '@/lib/realtime/event-bus';
import { generateNumericOtp, hashOrderOtp } from '@/lib/security/crypto';
import { DomainError, getOrderViewById } from '@/lib/domain/order-service';
import type { OrderView, PaymentProvider } from '@/types';
import { logEvent } from '@/lib/logger';

export interface PaymentProviderAvailability {
  razorpayConfigured: boolean;
  stripeConfigured: boolean;
  codEnabled: boolean;
}

export function getPaymentProviderAvailability(): PaymentProviderAvailability {
  return {
    razorpayConfigured: Boolean(
      process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim()
    ),
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
    codEnabled: true,
  };
}

export async function initiateRazorpayOrder(order: OrderView): Promise<{
  keyId: string;
  razorpayOrderId: string;
  amountPaise: number;
  currency: 'INR';
}> {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) {
    throw new DomainError(
      'Razorpay is not configured on this server. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET, or choose Cash on Delivery.',
      503,
      'PAYMENT_PROVIDER_UNCONFIGURED'
    );
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: order.totalPaise,
      currency: 'INR',
      receipt: order.id,
      notes: {
        orderId: order.id,
        customerId: order.customerId,
      },
    }),
  });

  const data = (await res.json()) as { id?: string; error?: { description?: string } };
  if (!res.ok || !data.id) {
    throw new DomainError(
      data.error?.description || `Razorpay order creation failed (${res.status})`,
      502,
      'RAZORPAY_ERROR'
    );
  }

  const db = await getDb();
  await db.execute(
    `UPDATE orders SET payment_order_id = $1, updated_at = $2 WHERE id = $3`,
    [data.id, new Date().toISOString(), order.id]
  );

  return {
    keyId,
    razorpayOrderId: data.id,
    amountPaise: order.totalPaise,
    currency: 'INR',
  };
}

export async function initiateStripePaymentIntent(order: OrderView): Promise<{
  publishableKey: string;
  paymentIntentId: string;
  clientSecret: string;
  amountPaise: number;
  currency: 'inr';
}> {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || '';
  if (!secretKey) {
    throw new DomainError(
      'Stripe is not configured on this server. Set STRIPE_SECRET_KEY, or choose Cash on Delivery.',
      503,
      'PAYMENT_PROVIDER_UNCONFIGURED'
    );
  }

  const form = new URLSearchParams({
    amount: String(order.totalPaise),
    currency: 'inr',
    'metadata[orderId]': order.id,
    'metadata[customerId]': order.customerId,
    'automatic_payment_methods[enabled]': 'true',
  });

  const res = await fetch('https://api.stripe.com/v1/payment_intents', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': `pi_${order.id}`,
    },
    body: form.toString(),
  });

  const data = (await res.json()) as {
    id?: string;
    client_secret?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.id || !data.client_secret) {
    throw new DomainError(
      data.error?.message || `Stripe PaymentIntent creation failed (${res.status})`,
      502,
      'STRIPE_ERROR'
    );
  }

  const db = await getDb();
  await db.execute(
    `UPDATE orders SET payment_order_id = $1, updated_at = $2 WHERE id = $3`,
    [data.id, new Date().toISOString(), order.id]
  );

  return {
    publishableKey,
    paymentIntentId: data.id,
    clientSecret: data.client_secret,
    amountPaise: order.totalPaise,
    currency: 'inr',
  };
}

export function verifyRazorpayCheckoutSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  secret?: string;
}): boolean {
  const keySecret = params.secret ?? process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keySecret) return false;
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${params.razorpayOrderId}|${params.razorpayPaymentId}`)
    .digest('hex');

  const actualBuf = Buffer.from(params.razorpaySignature, 'utf-8');
  const expectedBuf = Buffer.from(expected, 'utf-8');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret?: string
): boolean {
  const webhookSecret = secret ?? process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!webhookSecret || !signatureHeader) return false;

  const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  const actualBuf = Buffer.from(signatureHeader, 'utf-8');
  const expectedBuf = Buffer.from(expected, 'utf-8');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret?: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): boolean {
  const webhookSecret = secret ?? process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!webhookSecret || !signatureHeader) return false;

  const parts = signatureHeader.split(',').map((p) => p.trim());
  const timestampPart = parts.find((p) => p.startsWith('t='));
  const signatures = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));

  if (!timestampPart || signatures.length === 0) return false;
  const timestamp = Number.parseInt(timestampPart.slice(2), 10);
  if (Number.isNaN(timestamp) || Math.abs(nowSeconds - timestamp) > 300) {
    return false;
  }

  const signedPayload = `${timestamp}.${rawBody}`;
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(signedPayload)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf-8');

  return signatures.some((sig) => {
    const actualBuf = Buffer.from(sig, 'utf-8');
    return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
  });
}

export async function confirmVerifiedOrderPayment(params: {
  orderId: string;
  provider: PaymentProvider;
  paymentOrderId?: string;
  paymentId: string;
  amountPaise?: number;
  actorId: string;
  actorRole: string;
}): Promise<{ order: OrderView; plainOtp: string | null; newlyConfirmed: boolean }> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const freshOtp = generateNumericOtp();
  const freshOtpHash = hashOrderOtp(params.orderId, freshOtp);
  let newlyConfirmed = false;

  await db.transaction(async (tx) => {
    const orderRows = await tx.query<{
      id: string;
      status: string;
      payment_status: string;
      payment_order_id: string | null;
      total_paise: number;
    }>(
      `SELECT id, status, payment_status, payment_order_id, total_paise
       FROM orders WHERE id = $1 ${tx.forUpdate()}`,
      [params.orderId]
    );

    if (orderRows.length === 0) {
      throw new DomainError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }

    const order = orderRows[0];
    if (order.payment_status === 'PAID') {
      return;
    }

    if (params.amountPaise !== undefined && Number(params.amountPaise) !== Number(order.total_paise)) {
      throw new DomainError(
        `Paid amount mismatch: expected ${order.total_paise}, got ${params.amountPaise}.`,
        400,
        'AMOUNT_MISMATCH'
      );
    }

    if (order.status === 'CANCELLED') {
      throw new DomainError('Order was cancelled before payment completed.', 409, 'ORDER_CANCELLED');
    }

    // Commit ACTIVE stock reservations for this order
    const reservations = await tx.query<{
      id: string;
      product_id: string;
      quantity: number;
    }>(
      `SELECT id, product_id, quantity FROM stock_reservations
       WHERE order_id = $1 AND status = 'ACTIVE' ${tx.forUpdate()}`,
      [params.orderId]
    );

    for (const resv of reservations) {
      const prodRows = await tx.query<{ stock_on_hand: number; reserved_stock: number }>(
        `SELECT stock_on_hand, reserved_stock FROM products WHERE id = $1 ${tx.forUpdate()}`,
        [resv.product_id]
      );
      if (prodRows.length > 0) {
        const nextOnHand = Math.max(0, Number(prodRows[0].stock_on_hand) - Number(resv.quantity));
        const nextReserved = Math.max(0, Number(prodRows[0].reserved_stock) - Number(resv.quantity));
        await tx.execute(
          `UPDATE products SET stock_on_hand = $1, reserved_stock = $2, updated_at = $3 WHERE id = $4`,
          [nextOnHand, nextReserved, nowIso, resv.product_id]
        );
        await persistAndPublishEvent(tx, {
          topic: 'catalog:inventory',
          eventType: 'INVENTORY_UPDATED',
          actorId: params.actorId,
          actorRole: params.actorRole,
          payload: {
            productId: resv.product_id,
            stockOnHand: nextOnHand,
            reservedStock: nextReserved,
            availableStock: Math.max(0, nextOnHand - nextReserved),
            reason: 'PAYMENT_COMMITTED',
          },
        });
      }
      await tx.execute(
        `UPDATE stock_reservations SET status = 'COMMITTED', updated_at = $1 WHERE id = $2`,
        [nowIso, resv.id]
      );
    }

    const etaIso = new Date(Date.now() + 7 * 60 * 1000).toISOString();
    await tx.execute(
      `UPDATE orders
       SET status = 'ORDER_CONFIRMED', payment_status = 'PAID', payment_id = $1,
           payment_order_id = COALESCE($2, payment_order_id),
           delivery_otp_hash = $3, estimated_delivery_at = $4, updated_at = $5
       WHERE id = $6`,
      [params.paymentId, params.paymentOrderId || null, freshOtpHash, etaIso, nowIso, params.orderId]
    );

    await persistAndPublishEvent(tx, {
      topic: `order:${params.orderId}`,
      orderId: params.orderId,
      eventType: 'PAYMENT_VERIFIED',
      actorId: params.actorId,
      actorRole: params.actorRole,
      payload: {
        provider: params.provider,
        paymentId: params.paymentId,
        amountPaise: Number(order.total_paise),
      },
    });

    await persistAndPublishEvent(tx, {
      topic: `order:${params.orderId}`,
      orderId: params.orderId,
      eventType: 'STATUS_CHANGED',
      actorId: params.actorId,
      actorRole: params.actorRole,
      payload: {
        fromStatus: order.status,
        toStatus: 'ORDER_CONFIRMED',
      },
    });

    newlyConfirmed = true;
  });

  const updated = (await getOrderViewById(params.orderId))!;
  logEvent('info', 'payment.confirmed', {
    orderId: params.orderId,
    provider: params.provider,
    newlyConfirmed,
  });

  return {
    order: updated,
    plainOtp: newlyConfirmed ? freshOtp : null,
    newlyConfirmed,
  };
}

export async function recordWebhookEventIdempotent(params: {
  webhookEventId: string;
  provider: 'RAZORPAY' | 'STRIPE';
  eventType: string;
  signatureValid: boolean;
  orderId?: string | null;
  payload: unknown;
}): Promise<{ alreadyProcessed: boolean }> {
  const db = await getDb();
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM payment_webhook_events WHERE id = $1`,
    [params.webhookEventId]
  );
  if (existing.length > 0) {
    return { alreadyProcessed: true };
  }

  await db.execute(
    `INSERT INTO payment_webhook_events (id, provider, event_type, signature_valid, order_id, payload, processed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      params.webhookEventId,
      params.provider,
      params.eventType,
      params.signatureValid,
      params.orderId || null,
      JSON.stringify(params.payload),
      new Date().toISOString(),
    ]
  );

  return { alreadyProcessed: false };
}
