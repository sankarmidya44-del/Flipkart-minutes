import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';

const TEST_DB_PATH = path.join(process.cwd(), 'data', `test_${Date.now()}.sqlite`);
process.env.SQLITE_DEV_PATH = TEST_DB_PATH;
process.env.AUTH_SECRET = 'test-auth-secret-key-minimum-32-chars!!';
process.env.OTP_SECRET = 'test-otp-secret-key-minimum-32-chars!!';

import { getDb, resetDbForTests } from '../src/lib/db/index';
import {
  createAuthoritativeOrder,
  DomainError,
  getCatalog,
  getOrderViewById,
  ingestRiderLocation,
  releaseExpiredReservations,
  setRiderTrackingConsent,
  transitionOrderStatus,
  verifyDeliveryOtp,
} from '../src/lib/domain/order-service';
import {
  confirmVerifiedOrderPayment,
  recordWebhookEventIdempotent,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature,
} from '../src/lib/payments/providers';
import { fetchMissedEvents } from '../src/lib/realtime/event-bus';
import { canAccessOrder, createSessionToken, type SessionUser } from '../src/lib/security/auth';
import { POST as registerRoute } from '../src/app/api/auth/register/route';
import { POST as changePasswordRoute } from '../src/app/api/auth/password/route';
import { GET as ordersListRoute, POST as createOrderRoute } from '../src/app/api/orders/route';
import { GET as sseStreamRoute } from '../src/app/api/events/stream/route';
import {
  GET as adminProductsGetRoute,
  POST as adminProductsPostRoute,
} from '../src/app/api/admin/products/route';
import { POST as adminBulkImportRoute } from '../src/app/api/admin/products/import/route';
import { PATCH as adminProductPatchRoute } from '../src/app/api/admin/products/[id]/route';
import { POST as adminStaffPostRoute } from '../src/app/api/admin/riders/route';
import {
  DELETE as addressDeleteRoute,
  GET as addressGetRoute,
  POST as addressPostRoute,
} from '../src/app/api/addresses/route';

let customer1: SessionUser;
let customer2: SessionUser;
let picker: SessionUser;
let rider: SessionUser;
let admin: SessionUser;

before(async () => {
  await resetDbForTests();
  const db = await getDb();

  const loadUser = async (email: string): Promise<SessionUser> => {
    const rows = await db.query<SessionUser>(
      `SELECT id, name, email, phone, role FROM users WHERE email = $1`,
      [email]
    );
    return rows[0];
  };

  customer1 = await loadUser('customer@flipkartminutes.local');
  picker = await loadUser('picker@flipkartminutes.local');
  rider = await loadUser('rider@flipkartminutes.local');
  admin = await loadUser('admin@flipkartminutes.local');

  // Create a second customer via public register endpoint to verify role enforcement
  const regReq = new NextRequest('http://localhost:3000/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Second Customer',
      email: 'customer2@example.com',
      password: 'Password@123',
      role: 'ADMIN', // Attempted privilege escalation must be ignored
    }),
  });
  const regRes = await registerRoute(regReq);
  assert.equal(regRes.status, 201);
  const regBody = await regRes.json();
  assert.equal(regBody.user.role, 'CUSTOMER');
  customer2 = regBody.user;
});

after(async () => {
  await resetDbForTests();
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});

test('1. Authorization: unauthenticated and cross-user access rejected', async () => {
  const unauthOrdersRes = await ordersListRoute(
    new NextRequest('http://localhost:3000/api/orders')
  );
  assert.equal(unauthOrdersRes.status, 401);

  const unauthAdminStream = await sseStreamRoute(
    new NextRequest('http://localhost:3000/api/events/stream?scope=admin')
  );
  assert.equal(unauthAdminStream.status, 403);

  const customerToken = createSessionToken(customer1);
  const customerAdminStream = await sseStreamRoute(
    new NextRequest('http://localhost:3000/api/events/stream?scope=admin', {
      headers: { Authorization: `Bearer ${customerToken}` },
    })
  );
  assert.equal(customerAdminStream.status, 403);

  assert.equal(
    canAccessOrder(customer2, { customerId: customer1.id, riderId: rider.id }),
    false
  );
  assert.equal(
    canAccessOrder(customer1, { customerId: customer1.id, riderId: rider.id }),
    true
  );
  assert.equal(
    canAccessOrder(rider, { customerId: customer1.id, riderId: rider.id }),
    true
  );
  assert.equal(
    canAccessOrder(admin, { customerId: customer1.id, riderId: rider.id }),
    true
  );
});

test('2. Authoritative pricing & concurrency: prevents overselling under parallel orders', async () => {
  const db = await getDb();
  // Set product stock_on_hand to 3 units
  await db.execute(
    `UPDATE products SET stock_on_hand = 3, reserved_stock = 0 WHERE id = 'prod-milk-amul'`
  );

  const addr = {
    label: 'Home',
    street: '100 Main St',
    area: 'HSR Layout',
    city: 'Bengaluru',
    coordinates: { lat: 12.9121, lng: 77.6446 },
  };

  // Launch two concurrent orders each requesting 2 units (total 4 > 3 available)
  const [res1, res2] = await Promise.allSettled([
    createAuthoritativeOrder({
      customer: customer1,
      items: [{ productId: 'prod-milk-amul', quantity: 2 }],
      address: addr,
      tipRupees: 10,
      paymentProvider: 'COD',
    }),
    createAuthoritativeOrder({
      customer: customer2,
      items: [{ productId: 'prod-milk-amul', quantity: 2 }],
      address: addr,
      tipRupees: 0,
      paymentProvider: 'COD',
    }),
  ]);

  const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled');
  const rejected = [res1, res2].filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  const err = (rejected[0] as PromiseRejectedResult).reason;
  assert.ok(err instanceof DomainError);
  assert.equal(err.code, 'INSUFFICIENT_STOCK');

  // Verify authoritative server pricing: 2 * 27 (54) + 2 handling + 25 delivery (<99) + 10 tip = ₹91
  const created = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof createAuthoritativeOrder>>>).value;
  assert.equal(created.order.totalAmount, 91);
  assert.equal(created.order.totalPaise, 9100);

  // Confirm DB stock_on_hand is exactly 1
  const rows = await db.query<{ stock_on_hand: number }>(
    `SELECT stock_on_hand FROM products WHERE id = 'prod-milk-amul'`
  );
  assert.equal(Number(rows[0].stock_on_hand), 1);
});

test('3. Stock reservation & expiry: unpaid online reservations expire and release stock', async () => {
  const db = await getDb();
  await db.execute(
    `UPDATE products SET stock_on_hand = 5, reserved_stock = 0 WHERE id = 'prod-amul-butter'`
  );

  const { order } = await createAuthoritativeOrder({
    customer: customer1,
    items: [{ productId: 'prod-amul-butter', quantity: 2 }],
    address: {
      label: 'Home',
      street: '100 Main St',
      area: 'HSR Layout',
      city: 'Bengaluru',
      coordinates: { lat: 12.9121, lng: 77.6446 },
    },
    tipRupees: 0,
    paymentProvider: 'RAZORPAY',
  });

  assert.equal(order.status, 'PENDING_PAYMENT');
  const prodReserved = await db.query<{ stock_on_hand: number; reserved_stock: number }>(
    `SELECT stock_on_hand, reserved_stock FROM products WHERE id = 'prod-amul-butter'`
  );
  assert.equal(Number(prodReserved[0].stock_on_hand), 5);
  assert.equal(Number(prodReserved[0].reserved_stock), 2);

  // Force expiration timestamp into the past
  await db.execute(
    `UPDATE stock_reservations SET expires_at = $1 WHERE order_id = $2`,
    [new Date(Date.now() - 60_000).toISOString(), order.id]
  );

  await db.transaction(async (tx) => {
    await releaseExpiredReservations(tx);
  });

  const prodAfter = await db.query<{ stock_on_hand: number; reserved_stock: number }>(
    `SELECT stock_on_hand, reserved_stock FROM products WHERE id = 'prod-amul-butter'`
  );
  assert.equal(Number(prodAfter[0].reserved_stock), 0);

  const cancelledOrder = await getOrderViewById(order.id);
  assert.equal(cancelledOrder?.status, 'CANCELLED');
});

test('4. State transitions, event replay (Last-Event-ID), rider GPS consent, and OTP security', async () => {
  const { order, plainOtp } = await createAuthoritativeOrder({
    customer: customer1,
    items: [{ productId: 'prod-lays-magic', quantity: 2 }],
    address: {
      label: 'Home',
      street: '100 Main St',
      area: 'HSR Layout',
      city: 'Bengaluru',
      coordinates: { lat: 12.9121, lng: 77.6446 },
    },
    tipRupees: 0,
    paymentProvider: 'COD',
  });

  assert.ok(plainOtp && /^\d{4}$/.test(plainOtp));
  // Ensure OTP is NOT exposed in OrderView
  assert.equal('deliveryOtp' in order, false);

  // Customer cannot pack order
  await assert.rejects(
    () =>
      transitionOrderStatus({
        orderId: order.id,
        toStatus: 'PACKING_AT_DARK_STORE',
        actor: customer1,
      }),
    (e: DomainError) => e.statusCode === 403
  );

  // Picker cannot skip PACKING_AT_DARK_STORE
  await assert.rejects(
    () =>
      transitionOrderStatus({
        orderId: order.id,
        toStatus: 'OUT_FOR_DELIVERY',
        actor: picker,
        riderId: rider.id,
      }),
    (e: DomainError) => e.code === 'INVALID_TRANSITION'
  );

  // Valid transition: ORDER_CONFIRMED -> PACKING_AT_DARK_STORE -> OUT_FOR_DELIVERY
  await transitionOrderStatus({
    orderId: order.id,
    toStatus: 'PACKING_AT_DARK_STORE',
    actor: picker,
  });

  // Dispatch without rider must fail
  await assert.rejects(
    () =>
      transitionOrderStatus({
        orderId: order.id,
        toStatus: 'OUT_FOR_DELIVERY',
        actor: picker,
      }),
    (e: DomainError) => e.code === 'RIDER_REQUIRED'
  );

  await transitionOrderStatus({
    orderId: order.id,
    toStatus: 'OUT_FOR_DELIVERY',
    actor: picker,
    riderId: rider.id,
  });

  // Rider GPS ingestion rejected until consent is granted
  await assert.rejects(
    () =>
      ingestRiderLocation({
        orderId: order.id,
        lat: 12.931,
        lng: 77.63,
        actor: rider,
      }),
    (e: DomainError) => e.code === 'TRACKING_CONSENT_REQUIRED'
  );

  await setRiderTrackingConsent({
    orderId: order.id,
    consentGranted: true,
    trackingEnabled: true,
    actor: rider,
  });

  const withGps = await ingestRiderLocation({
    orderId: order.id,
    lat: 12.931,
    lng: 77.63,
    accuracyMeters: 8,
    speedKmH: 24,
    actor: rider,
  });
  assert.equal(withGps.riderTracking.feedHealth, 'LIVE');
  assert.deepEqual(withGps.riderTracking.currentCoords, { lat: 12.931, lng: 77.63 });

  // Rate limit rapid GPS burst (<1.5s)
  await assert.rejects(
    () =>
      ingestRiderLocation({
        orderId: order.id,
        lat: 12.932,
        lng: 77.631,
        actor: rider,
      }),
    (e: DomainError) => e.code === 'GPS_RATE_LIMITED'
  );

  // Rider marks arrived
  await transitionOrderStatus({
    orderId: order.id,
    toStatus: 'ARRIVED_AT_LOCATION',
    actor: rider,
  });

  // Event replay from Last-Event-ID
  const allEvents = await fetchMissedEvents({
    scope: 'order',
    orderId: order.id,
    afterSeq: 0,
  });
  assert.ok(allEvents.length >= 5);
  const firstSeq = allEvents[0].seq;
  const replayed = await fetchMissedEvents({
    scope: 'order',
    orderId: order.id,
    afterSeq: firstSeq,
  });
  assert.equal(replayed.length, allEvents.length - 1);
  assert.ok(replayed.every((e) => e.seq > firstSeq));

  // OTP verification: 5 wrong attempts lock verification
  const wrongOtp = plainOtp === '0000' ? '1111' : '0000';
  for (let i = 0; i < 5; i++) {
    const attempt = await verifyDeliveryOtp({ orderId: order.id, otp: wrongOtp, actor: rider });
    assert.equal(attempt.verified, false);
  }
  await assert.rejects(
    () => verifyDeliveryOtp({ orderId: order.id, otp: plainOtp, actor: rider }),
    (e: DomainError) => e.code === 'OTP_LOCKED'
  );

  // Admin unlock test / fresh order OTP success
  const db = await getDb();
  await db.execute(`UPDATE orders SET otp_locked_until = NULL, otp_attempts = 0 WHERE id = $1`, [
    order.id,
  ]);
  const success = await verifyDeliveryOtp({ orderId: order.id, otp: plainOtp, actor: rider });
  assert.equal(success.verified, true);
  assert.equal(success.order.status, 'DELIVERED');
  assert.equal(success.order.paymentStatus, 'PAID');
  assert.equal(success.order.riderTracking.trackingEnabled, false);
});

test('5. Webhook signature verification & idempotent payment confirmation', async () => {
  const payload = JSON.stringify({ event: 'payment.captured', id: 'evt_rzp_1' });
  const rzpSecret = 'rzp_webhook_secret_123';
  const rzpSig = crypto.createHmac('sha256', rzpSecret).update(payload).digest('hex');

  assert.equal(verifyRazorpayWebhookSignature(payload, rzpSig, rzpSecret), true);
  assert.equal(verifyRazorpayWebhookSignature(payload, 'bad_sig', rzpSecret), false);

  const checkoutSig = crypto
    .createHmac('sha256', rzpSecret)
    .update('order_abc|pay_xyz')
    .digest('hex');
  assert.equal(
    verifyRazorpayCheckoutSignature({
      razorpayOrderId: 'order_abc',
      razorpayPaymentId: 'pay_xyz',
      razorpaySignature: checkoutSig,
      secret: rzpSecret,
    }),
    true
  );

  const stripeSecret = 'whsec_test_123';
  const nowSec = 1_700_000_000;
  const stripeSigHash = crypto
    .createHmac('sha256', stripeSecret)
    .update(`${nowSec}.${payload}`)
    .digest('hex');
  assert.equal(
    verifyStripeWebhookSignature(payload, `t=${nowSec},v1=${stripeSigHash}`, stripeSecret, nowSec + 10),
    true
  );
  // Reject stale timestamp > 300s
  assert.equal(
    verifyStripeWebhookSignature(payload, `t=${nowSec},v1=${stripeSigHash}`, stripeSecret, nowSec + 400),
    false
  );

  // Idempotent webhook recording + payment confirmation
  const { order } = await createAuthoritativeOrder({
    customer: customer1,
    items: [{ productId: 'prod-kurkure-masala', quantity: 1 }],
    address: {
      label: 'Home',
      street: '100 Main St',
      area: 'HSR Layout',
      city: 'Bengaluru',
      coordinates: { lat: 12.9121, lng: 77.6446 },
    },
    tipRupees: 0,
    paymentProvider: 'RAZORPAY',
  });

  const first = await recordWebhookEventIdempotent({
    webhookEventId: 'wh_evt_unique_1',
    provider: 'RAZORPAY',
    eventType: 'payment.captured',
    signatureValid: true,
    orderId: order.id,
    payload: { ok: true },
  });
  const second = await recordWebhookEventIdempotent({
    webhookEventId: 'wh_evt_unique_1',
    provider: 'RAZORPAY',
    eventType: 'payment.captured',
    signatureValid: true,
    orderId: order.id,
    payload: { ok: true },
  });
  assert.equal(first.alreadyProcessed, false);
  assert.equal(second.alreadyProcessed, true);

  const conf1 = await confirmVerifiedOrderPayment({
    orderId: order.id,
    provider: 'RAZORPAY',
    paymentId: 'pay_test_1',
    amountPaise: order.totalPaise,
    actorId: 'webhook:razorpay',
    actorRole: 'SYSTEM',
  });
  const conf2 = await confirmVerifiedOrderPayment({
    orderId: order.id,
    provider: 'RAZORPAY',
    paymentId: 'pay_test_1',
    amountPaise: order.totalPaise,
    actorId: 'webhook:razorpay',
    actorRole: 'SYSTEM',
  });
  assert.equal(conf1.newlyConfirmed, true);
  assert.equal(conf1.order.status, 'ORDER_CONFIRMED');
  assert.equal(conf2.newlyConfirmed, false);
});

test('6. Live SSE HTTP stream replays missed events via Last-Event-ID and streams live commits', async () => {
  const { order } = await createAuthoritativeOrder({
    customer: customer1,
    items: [{ productId: 'prod-coca-cola', quantity: 1 }],
    address: {
      label: 'Home',
      street: '100 Main St',
      area: 'HSR Layout',
      city: 'Bengaluru',
      coordinates: { lat: 12.9121, lng: 77.6446 },
    },
    tipRupees: 0,
    paymentProvider: 'COD',
  });

  const token = createSessionToken(customer1);
  const res = await sseStreamRoute(
    new NextRequest(`http://localhost:3000/api/events/stream?scope=order&orderId=${order.id}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Last-Event-ID': '0',
      },
    })
  );

  assert.equal(res.status, 200);
  assert.ok(res.headers.get('content-type')?.includes('text/event-stream'));

  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let collected = '';

  // Read initial connected + replayed ORDER_CREATED frame
  for (let i = 0; i < 4; i++) {
    const chunk = await reader.read();
    if (chunk.done) break;
    collected += decoder.decode(chunk.value, { stream: true });
    if (collected.includes('event: ORDER_CREATED')) break;
  }

  assert.ok(collected.includes('event: connected'));
  assert.ok(collected.includes('event: ORDER_CREATED'));

  // Trigger a live committed transition while stream is open
  await transitionOrderStatus({
    orderId: order.id,
    toStatus: 'PACKING_AT_DARK_STORE',
    actor: picker,
  });

  for (let i = 0; i < 4; i++) {
    const chunk = await reader.read();
    if (chunk.done) break;
    collected += decoder.decode(chunk.value, { stream: true });
    if (collected.includes('event: STATUS_CHANGED')) break;
  }

  assert.ok(collected.includes('event: STATUS_CHANGED'));
  await reader.cancel();
});

test('7. Unconfigured payment providers fail fast without reserving stock and catalog returns latestEventSeq', async () => {
  const db = await getDb();
  const beforeRows = await db.query<{ reserved_stock: number }>(
    `SELECT reserved_stock FROM products WHERE id = 'prod-redbull'`
  );
  const beforeReserved = Number(beforeRows[0].reserved_stock);

  const token = createSessionToken(customer1);
  const res = await createOrderRoute(
    new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        items: [{ productId: 'prod-redbull', quantity: 2 }],
        address: {
          label: 'Home',
          street: '100 Main St',
          area: 'HSR Layout',
          city: 'Bengaluru',
          coordinates: { lat: 12.9121, lng: 77.6446 },
        },
        tipRupees: 0,
        paymentProvider: 'RAZORPAY',
      }),
    })
  );

  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.code, 'PAYMENT_PROVIDER_UNCONFIGURED');

  const afterRows = await db.query<{ reserved_stock: number }>(
    `SELECT reserved_stock FROM products WHERE id = 'prod-redbull'`
  );
  assert.equal(Number(afterRows[0].reserved_stock), beforeReserved);

  const catalog = await getCatalog();
  assert.ok(catalog.latestEventSeq > 0);
  const nonAllCategories = catalog.categories.filter((c) => c.slug !== 'all');
  assert.equal(nonAllCategories.length, 14);
  const uniqueNames = new Set(catalog.products.map((p) => p.name));
  assert.equal(uniqueNames.size, catalog.products.length, 'Every catalog product name must be unique');
  for (const cat of nonAllCategories) {
    const count = catalog.products.filter((p) => p.categorySlug === cat.slug).length;
    assert.ok(count >= 19, `Expected at least 19 unique products in ${cat.slug}, got ${count}`);
  }
});

test('8. Admin catalog CRUD, picker restock-only permissions, and staff creation', async () => {
  const adminToken = createSessionToken(admin);
  const pickerToken = createSessionToken(picker);
  const custToken = createSessionToken(customer1);

  // Customer cannot view admin catalog
  const custRes = await adminProductsGetRoute(
    new NextRequest('http://localhost:3000/api/admin/products', {
      headers: { Authorization: `Bearer ${custToken}` },
    })
  );
  assert.equal(custRes.status, 403);

  // Picker cannot create new product (ADMIN only)
  const pickerCreate = await adminProductsPostRoute(
    new NextRequest('http://localhost:3000/api/admin/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pickerToken}` },
      body: JSON.stringify({
        name: 'Test Item',
        description: 'Fresh test item',
        priceRupees: 45,
        unit: '250 g',
        categorySlug: 'dairy-bread-eggs',
        stockOnHand: 10,
      }),
    })
  );
  assert.equal(pickerCreate.status, 403);

  // Admin creates product
  const adminCreate = await adminProductsPostRoute(
    new NextRequest('http://localhost:3000/api/admin/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Organic Cow Ghee',
        description: 'Pure A2 cultured ghee',
        priceRupees: 299,
        originalPriceRupees: 350,
        unit: '200 ml',
        categorySlug: 'dairy-bread-eggs',
        stockOnHand: 5,
        isFastSelling: true,
      }),
    })
  );
  assert.equal(adminCreate.status, 201);
  const createdBody = await adminCreate.json();
  const prodId = createdBody.product.id as string;
  assert.equal(createdBody.product.stock, 5);

  // Picker can restock (+5)
  const pickerRestock = await adminProductPatchRoute(
    new NextRequest(`http://localhost:3000/api/admin/products/${prodId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pickerToken}` },
      body: JSON.stringify({ restockDelta: 5 }),
    }),
    { params: Promise.resolve({ id: prodId }) }
  );
  assert.equal(pickerRestock.status, 200);
  const restockJson = await pickerRestock.json();
  assert.equal(restockJson.product.stockOnHand, 10);

  // Picker cannot change price
  const pickerPriceEdit = await adminProductPatchRoute(
    new NextRequest(`http://localhost:3000/api/admin/products/${prodId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pickerToken}` },
      body: JSON.stringify({ priceRupees: 100 }),
    }),
    { params: Promise.resolve({ id: prodId }) }
  );
  assert.equal(pickerPriceEdit.status, 403);

  // Admin creates a new rider account
  const staffRes = await adminStaffPostRoute(
    new NextRequest('http://localhost:3000/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Suresh Rider',
        email: `rider_${Date.now()}@flipkartminutes.test`,
        password: 'RiderPass@123',
        role: 'DELIVERY_RIDER',
      }),
    })
  );
  assert.equal(staffRes.status, 201);
  const staffJson = await staffRes.json();
  assert.equal(staffJson.user.role, 'DELIVERY_RIDER');
});

test('9. Saved customer addresses CRUD and authenticated password change', async () => {
  const token1 = createSessionToken(customer1);
  const token2 = createSessionToken(customer2);

  // Create saved address for customer1
  const postRes = await addressPostRoute(
    new NextRequest('http://localhost:3000/api/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({
        label: 'Gym',
        street: '2nd Floor, Cult Arena',
        area: 'Koramangala',
        city: 'Bengaluru',
        coordinates: { lat: 12.934, lng: 77.624 },
        isDefault: true,
      }),
    })
  );
  assert.equal(postRes.status, 201);
  const saved = (await postRes.json()).address;

  // customer2 cannot see or delete customer1's address
  const list2 = await addressGetRoute(
    new NextRequest('http://localhost:3000/api/addresses', {
      headers: { Authorization: `Bearer ${token2}` },
    })
  );
  assert.equal((await list2.json()).addresses.length, 0);

  const del2 = await addressDeleteRoute(
    new NextRequest(`http://localhost:3000/api/addresses?id=${saved.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token2}` },
    })
  );
  assert.equal(del2.status, 404);

  // customer1 sees & deletes address
  const list1 = await addressGetRoute(
    new NextRequest('http://localhost:3000/api/addresses', {
      headers: { Authorization: `Bearer ${token1}` },
    })
  );
  assert.equal((await list1.json()).addresses.length, 1);

  const del1 = await addressDeleteRoute(
    new NextRequest(`http://localhost:3000/api/addresses?id=${saved.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token1}` },
    })
  );
  assert.equal(del1.status, 200);

  // Password change rejects wrong current password and accepts valid update
  const badPwd = await changePasswordRoute(
    new NextRequest('http://localhost:3000/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ currentPassword: 'WrongPassword1', newPassword: 'NewPassword@123' }),
    })
  );
  assert.equal(badPwd.status, 401);

  const goodPwd = await changePasswordRoute(
    new NextRequest('http://localhost:3000/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ currentPassword: 'Customer@1234', newPassword: 'NewPassword@123' }),
    })
  );
  assert.equal(goodPwd.status, 200);
});

test('10. Admin bulk product import requires ADMIN and skips duplicate product names', async () => {
  const pickerToken = createSessionToken(picker);
  const adminToken = createSessionToken(admin);

  const denied = await adminBulkImportRoute(
    new NextRequest('http://localhost:3000/api/admin/products/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pickerToken}` },
      body: JSON.stringify({
        items: [
          {
            name: 'Bulk Denied Item',
            description: 'Should fail for picker role',
            priceRupees: 99,
            unit: '100 g',
            categorySlug: 'munchies',
            stockOnHand: 10,
          },
        ],
      }),
    })
  );
  assert.equal(denied.status, 403);

  const imported = await adminBulkImportRoute(
    new NextRequest('http://localhost:3000/api/admin/products/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        items: [
          {
            name: 'Amul Taaza Homogenised Toned Milk', // Existing name must be skipped
            description: 'Duplicate check',
            priceRupees: 27,
            unit: '500 ml',
            categorySlug: 'dairy-bread-eggs',
            stockOnHand: 50,
          },
          {
            name: 'Bulk Imported Silk Dupatta Set',
            description: 'Unique imported fashion item',
            priceRupees: 899,
            originalPriceRupees: 1599,
            unit: 'Free Size',
            categorySlug: 'dresses-fashion',
            stockOnHand: 25,
            isFastSelling: true,
          },
        ],
      }),
    })
  );
  assert.equal(imported.status, 201);
  const body = await imported.json();
  assert.equal(body.importedCount, 1);
  assert.equal(body.skippedDuplicates, 1);
});
