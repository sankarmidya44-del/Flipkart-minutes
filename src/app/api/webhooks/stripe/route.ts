import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import {
  confirmVerifiedOrderPayment,
  recordWebhookEventIdempotent,
  verifyStripeWebhookSignature,
} from '@/lib/payments/providers';
import { dispatchOrderConfirmationNotification } from '@/lib/notifications/dispatcher';
import { persistAndPublishEvent } from '@/lib/realtime/event-bus';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('stripe-signature');
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();

    if (!webhookSecret) {
      return NextResponse.json(
        { success: false, error: 'STRIPE_WEBHOOK_SECRET is not configured.' },
        { status: 503 }
      );
    }

    const signatureValid = verifyStripeWebhookSignature(rawBody, signature, webhookSecret);
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON body.' }, { status: 400 });
    }

    const eventId = String(payload.id || `stripe_${Date.now()}`);
    const eventType = String(payload.type || 'unknown');
    const intent = (payload.data as {
      object?: {
        id?: string;
        amount_received?: number;
        amount?: number;
        metadata?: { orderId?: string };
      };
    })?.object;

    let orderId = intent?.metadata?.orderId || null;
    if (!orderId && intent?.id) {
      const db = await getDb();
      const rows = await db.query<{ id: string }>(
        `SELECT id FROM orders WHERE payment_order_id = $1`,
        [intent.id]
      );
      orderId = rows[0]?.id || null;
    }

    if (!signatureValid) {
      await recordWebhookEventIdempotent({
        webhookEventId: `invalid_${eventId}_${Date.now()}`,
        provider: 'STRIPE',
        eventType,
        signatureValid: false,
        orderId,
        payload: { rejected: true },
      });
      logEvent('warn', 'webhook.stripe_invalid_signature', { eventType, orderId });
      return NextResponse.json({ success: false, error: 'Invalid signature.' }, { status: 401 });
    }

    const { alreadyProcessed } = await recordWebhookEventIdempotent({
      webhookEventId: eventId,
      provider: 'STRIPE',
      eventType,
      signatureValid: true,
      orderId,
      payload,
    });

    if (alreadyProcessed) {
      return NextResponse.json({ success: true, deduplicated: true });
    }

    if (eventType === 'payment_intent.succeeded' && orderId && intent?.id) {
      const { order, plainOtp, newlyConfirmed } = await confirmVerifiedOrderPayment({
        orderId,
        provider: 'STRIPE',
        paymentOrderId: intent.id,
        paymentId: intent.id,
        amountPaise: intent.amount_received ?? intent.amount,
        actorId: 'webhook:stripe',
        actorRole: 'SYSTEM',
      });
      if (newlyConfirmed) {
        await dispatchOrderConfirmationNotification(order, plainOtp);
      }
    } else if (eventType === 'payment_intent.payment_failed' && orderId) {
      const db = await getDb();
      await db.transaction(async (tx) => {
        await tx.execute(
          `UPDATE orders SET payment_status = 'FAILED', updated_at = $1 WHERE id = $2 AND payment_status = 'PENDING'`,
          [new Date().toISOString(), orderId]
        );
        await persistAndPublishEvent(tx, {
          topic: `order:${orderId}`,
          orderId,
          eventType: 'PAYMENT_FAILED',
          actorId: 'webhook:stripe',
          actorRole: 'SYSTEM',
          payload: { provider: 'STRIPE' },
        });
      });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    logEvent('error', 'webhook.stripe_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Webhook processing failed.' }, { status: 500 });
  }
}

