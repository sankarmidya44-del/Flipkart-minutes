import { NextRequest, NextResponse } from 'next/server';
import { DomainError, verifyDeliveryOtp } from '@/lib/domain/order-service';
import { getSession, verifyCsrfOrigin } from '@/lib/security/auth';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { VerifyOtpSchema } from '@/lib/validation/schemas';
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
    const ip = getClientIp(request);
    const rl = await checkRateLimit(`otp_verify:${id}:${session.id}:${ip}`, 8, 300);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many OTP verification attempts. Please wait 5 minutes.' },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = VerifyOtpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'OTP must be 4 digits.' },
        { status: 400 }
      );
    }

    const result = await verifyDeliveryOtp({
      orderId: id,
      otp: parsed.data.otp,
      actor: session,
    });

    return NextResponse.json(
      {
        success: result.verified,
        message: result.message,
        order: result.order,
      },
      { status: result.verified ? 200 : 400 }
    );
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    logEvent('error', 'api.verify_otp_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'OTP verification failed.' }, { status: 500 });
  }
}
