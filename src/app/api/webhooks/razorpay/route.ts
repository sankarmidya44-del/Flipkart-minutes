import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import {
  confirmVerifiedOrderPayment,
  recordWebhookEventIdempotent,
  verifyRazorpayWebhookSignature,
} from '@/lib/payments/providers';
import { dispatchOrderConfirmationNotification } from '@/lib/notifications/dispatcher';
import { persistAndPublishEvent } from '@/lib/realtime/event-bus';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('x-razorpay-signature');
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();

    if (!webhookSecret) {
      return NextResponse.json(
        { success: false, error: 'RAZORPAY_WEBHOOK_SECRET is not configured.' },
        { status: 503 }
      );
    }

    const signatureValid = verifyRazorpayWebhookSignature(rawBody, signature, webhookSecret);
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON body.' }, { status: 400 });
    }

    const eventType = String(payload.event || 'unknown');
    const eventId =
      request.headers.get('x-razorpay-event-id') ||
      `rzp_${crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 24)}`;

    const paymentEntity = (payload.payload as {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          amount?: number;
          notes?: { orderId?: string };
        };
      };
    })?.payment?.entity;

    let orderId = paymentEntity?.notes?.orderId || null;
    if (!orderId && paymentEntity?.order_id) {
      const db = await getDb();
      const rows = await db.query<{ id: string }>(
        `SELECT id FROM orders WHERE payment_order_id = $1`,
        [paymentEntity.order_id]
      );
      orderId = rows[0]?.id || null;
    }

    if (!signatureValid) {
      await recordWebhookEventIdempotent({
        webhookEventId: `invalid_${eventId}_${Date.now()}`,
        provider: 'RAZORPAY',
        eventType,
        signatureValid: false,
        orderId,
        payload: { rejected: true },
      });
      logEvent('warn', 'webhook.razorpay_invalid_signature', { eventType, orderId });
      return NextResponse.json({ success: false, error: 'Invalid signature.' }, { status: 401 });
    }

    const { alreadyProcessed } = await recordWebhookEventIdempotent({
      webhookEventId: eventId,
      provider: 'RAZORPAY',
      eventType,
      signatureValid: true,
      orderId,
      payload,
    });

    if (alreadyProcessed) {
      return NextResponse.json({ success: true, deduplicated: true });
    }

    if ((eventType === 'payment.captured' || eventType === 'order.paid') && orderId && paymentEntity?.id) {
      const { order, plainOtp, newlyConfirmed } = await confirmVerifiedOrderPayment({
        orderId,
        provider: 'RAZORPAY',
        paymentOrderId: paymentEntity.order_id,
        paymentId: paymentEntity.id,
        amountPaise: paymentEntity.amount,
        actorId: 'webhook:razorpay',
        actorRole: 'SYSTEM',
      });
      if (newlyConfirmed) {
        await dispatchOrderConfirmationNotification(order, plainOtp);
      }
    } else if (eventType === 'payment.failed' && orderId) {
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
          actorId: 'webhook:razorpay',
          actorRole: 'SYSTEM',
          payload: { provider: 'RAZORPAY' },
        });
      });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    logEvent('error', 'webhook.razorpay_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Webhook processing failed.' }, { status: 500 });
  }
}

