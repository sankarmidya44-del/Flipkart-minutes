import { NextRequest, NextResponse } from 'next/server';
import { DomainError, getOrderViewById } from '@/lib/domain/order-service';
import {
  confirmVerifiedOrderPayment,
  verifyRazorpayCheckoutSignature,
} from '@/lib/payments/providers';
import { dispatchOrderConfirmationNotification } from '@/lib/notifications/dispatcher';
import { getSession, verifyCsrfOrigin } from '@/lib/security/auth';
import { VerifyRazorpayPaymentSchema } from '@/lib/validation/schemas';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const csrf = verifyCsrfOrigin(request);
    if (!csrf.ok) {
      return NextResponse.json({ success: false, error: csrf.reason }, { status: 403 });
    }

    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const parsed = VerifyRazorpayPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid payment payload.' },
        { status: 400 }
      );
    }

    const existing = await getOrderViewById(parsed.data.orderId);
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
    }
    if (existing.customerId !== session.id && session.role !== 'ADMIN') {
      return NextResponse.json({ success: false, error: 'Forbidden.' }, { status: 403 });
    }

    if (
      existing.paymentOrderId &&
      existing.paymentOrderId !== parsed.data.razorpayOrderId
    ) {
      return NextResponse.json(
        { success: false, error: 'Razorpay order ID mismatch.' },
        { status: 400 }
      );
    }

    const valid = verifyRazorpayCheckoutSignature({
      razorpayOrderId: parsed.data.razorpayOrderId,
      razorpayPaymentId: parsed.data.razorpayPaymentId,
      razorpaySignature: parsed.data.razorpaySignature,
    });

    if (!valid) {
      logEvent('warn', 'payment.razorpay_invalid_checkout_sig', {
        orderId: parsed.data.orderId,
        userId: session.id,
      });
      return NextResponse.json(
        { success: false, error: 'Invalid Razorpay payment signature.' },
        { status: 400 }
      );
    }

    const { order, plainOtp, newlyConfirmed } = await confirmVerifiedOrderPayment({
      orderId: parsed.data.orderId,
      provider: 'RAZORPAY',
      paymentOrderId: parsed.data.razorpayOrderId,
      paymentId: parsed.data.razorpayPaymentId,
      actorId: session.id,
      actorRole: session.role,
    });

    if (newlyConfirmed) {
      await dispatchOrderConfirmationNotification(order, plainOtp);
    }

    return NextResponse.json({ success: true, order });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    logEvent('error', 'api.razorpay_verify_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json(
      { success: false, error: 'Payment verification failed.' },
      { status: 500 }
    );
  }
}

