import { NextRequest, NextResponse } from 'next/server';
import { DomainError, setRiderTrackingConsent } from '@/lib/domain/order-service';
import { getSession, hasRole, verifyCsrfOrigin } from '@/lib/security/auth';
import { RiderTrackingConsentSchema } from '@/lib/validation/schemas';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const csrf = verifyCsrfOrigin(request);
    if (!csrf.ok) {
      return NextResponse.json({ success: false, error: csrf.reason }, { status: 403 });
    }

    const session = await getSession(request);
    if (!hasRole(session, ['DELIVERY_RIDER', 'ADMIN'])) {
      return NextResponse.json({ success: false, error: 'Forbidden.' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = RiderTrackingConsentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid consent payload.' },
        { status: 400 }
      );
    }

    const order = await setRiderTrackingConsent({
      orderId: parsed.data.orderId,
      consentGranted: parsed.data.consentGranted,
      trackingEnabled: parsed.data.trackingEnabled,
      actor: session!,
    });

    return NextResponse.json({ success: true, order });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    logEvent('error', 'api.rider_tracking_consent_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to update tracking consent.' }, { status: 500 });
  }
}

