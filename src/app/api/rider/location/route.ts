import { NextRequest, NextResponse } from 'next/server';
import { DomainError, ingestRiderLocation } from '@/lib/domain/order-service';
import { getSession, hasRole, verifyCsrfOrigin } from '@/lib/security/auth';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { RiderLocationSchema } from '@/lib/validation/schemas';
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
    const parsed = RiderLocationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid GPS coordinates.' },
        { status: 400 }
      );
    }

    const rl = await checkRateLimit(`rider_gps:${session!.id}:${parsed.data.orderId}`, 30, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'GPS ingestion rate limit exceeded (max 30 updates/min).' },
        { status: 429 }
      );
    }

    const order = await ingestRiderLocation({
      orderId: parsed.data.orderId,
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      accuracyMeters: parsed.data.accuracyMeters,
      speedKmH: parsed.data.speedKmH,
      heading: parsed.data.heading,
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
    logEvent('error', 'api.rider_location_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to ingest location.' }, { status: 500 });
  }
}

