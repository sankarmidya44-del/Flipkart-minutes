import { NextRequest, NextResponse } from 'next/server';
import {
  createAuthoritativeOrder,
  DomainError,
  listOrdersForActor,
  transitionOrderStatus,
} from '@/lib/domain/order-service';
import {
  getPaymentProviderAvailability,
  initiateRazorpayOrder,
  initiateStripePaymentIntent,
} from '@/lib/payments/providers';
import { dispatchOrderConfirmationNotification } from '@/lib/notifications/dispatcher';
import { getSession, verifyCsrfOrigin } from '@/lib/security/auth';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { CreateOrderSchema } from '@/lib/validation/schemas';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const orders = await listOrdersForActor(session);
    return NextResponse.json({ success: true, orders });
  } catch (err) {
    logEvent('error', 'api.orders_list_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to list orders.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const csrf = verifyCsrfOrigin(request);
    if (!csrf.ok) {
      return NextResponse.json({ success: false, error: csrf.reason }, { status: 403 });
    }

    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Please sign in to place an order.' }, { status: 401 });
    }

    const ip = getClientIp(request);
    const rl = await checkRateLimit(`create_order:${session.id}:${ip}`, 12, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many order attempts. Please wait briefly.' },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = CreateOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid order request.' },
        { status: 400 }
      );
    }

    const providers = getPaymentProviderAvailability();
    if (parsed.data.paymentProvider === 'RAZORPAY' && !providers.razorpayConfigured) {
      return NextResponse.json(
        {
          success: false,
          error: 'Razorpay is not configured on this server. Select Cash on Delivery.',
          code: 'PAYMENT_PROVIDER_UNCONFIGURED',
        },
        { status: 503 }
      );
    }
    if (parsed.data.paymentProvider === 'STRIPE' && !providers.stripeConfigured) {
      return NextResponse.json(
        {
          success: false,
          error: 'Stripe is not configured on this server. Select Cash on Delivery.',
          code: 'PAYMENT_PROVIDER_UNCONFIGURED',
        },
        { status: 503 }
      );
    }

    const { order, plainOtp, deduplicated } = await createAuthoritativeOrder({
      customer: session,
      items: parsed.data.items,
      address: parsed.data.address,
      deliveryInstructions: parsed.data.deliveryInstructions,
      tipRupees: parsed.data.tipRupees,
      paymentProvider: parsed.data.paymentProvider,
      idempotencyKey: parsed.data.idempotencyKey,
    });

    if (deduplicated) {
      return NextResponse.json({
        success: true,
        deduplicated: true,
        order,
      });
    }

    let paymentInit: Record<string, unknown> | null = null;
    try {
      if (parsed.data.paymentProvider === 'RAZORPAY') {
        paymentInit = await initiateRazorpayOrder(order);
      } else if (parsed.data.paymentProvider === 'STRIPE') {
        paymentInit = await initiateStripePaymentIntent(order);
      }
    } catch (gatewayErr) {
      await transitionOrderStatus({
        orderId: order.id,
        toStatus: 'CANCELLED',
        actor: session,
        reason: 'Payment gateway initiation failed',
      }).catch(() => undefined);
      throw gatewayErr;
    }

    let notificationResults = null;
    if (parsed.data.paymentProvider === 'COD') {
      notificationResults = await dispatchOrderConfirmationNotification(order, plainOtp);
    }

    return NextResponse.json(
      {
        success: true,
        order,
        paymentInit,
        notifications: notificationResults,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    logEvent('error', 'api.order_create_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to create order.' }, { status: 500 });
  }
}
