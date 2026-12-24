import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getOrderViewById } from '@/lib/domain/order-service';
import { dispatchOrderConfirmationNotification } from '@/lib/notifications/dispatcher';
import { getSession, verifyCsrfOrigin } from '@/lib/security/auth';
import { generateNumericOtp, hashOrderOtp } from '@/lib/security/crypto';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const csrf = verifyCsrfOrigin(request);
    if (!csrf.ok) {
      return NextResponse.json({ success: false, error: csrf.reason }, { status: 403 });
    }

    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const { id } = await context.params;
    const rl = await checkRateLimit(`otp_resend:${id}:${session.id}`, 3, 180);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Please wait before requesting another OTP.' },
        { status: 429 }
      );
    }

    const order = await getOrderViewById(id);
    if (!order) {
      return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
    }

    if (session.role !== 'ADMIN' && order.customerId !== session.id) {
      return NextResponse.json({ success: false, error: 'Forbidden.' }, { status: 403 });
    }

    if (order.status === 'DELIVERED' || order.status === 'CANCELLED' || order.status === 'PENDING_PAYMENT') {
      return NextResponse.json(
        { success: false, error: `Cannot resend OTP while order is ${order.status}.` },
        { status: 409 }
      );
    }

    const freshOtp = generateNumericOtp();
    const freshHash = hashOrderOtp(id, freshOtp);
    const db = await getDb();
    await db.execute(
      `UPDATE orders SET delivery_otp_hash = $1, otp_attempts = 0, otp_locked_until = NULL, updated_at = $2 WHERE id = $3`,
      [freshHash, new Date().toISOString(), id]
    );

    const results = await dispatchOrderConfirmationNotification(order, freshOtp);
    return NextResponse.json({
      success: true,
      notifications: results,
    });
  } catch (err) {
    logEvent('error', 'api.otp_resend_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to resend OTP.' }, { status: 500 });
  }
}

