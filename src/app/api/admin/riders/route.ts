import { NextRequest, NextResponse } from 'next/server';
import {
  createStaffAccount,
  DomainError,
  listRidersForOps,
  listStaffForAdmin,
} from '@/lib/domain/order-service';
import { getSession, hasRole, verifyCsrfOrigin } from '@/lib/security/auth';
import { AdminCreateStaffSchema } from '@/lib/validation/schemas';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!hasRole(session, ['DARK_STORE_PICKER', 'ADMIN'])) {
    return NextResponse.json({ success: false, error: 'Forbidden.' }, { status: 403 });
  }

  const [riders, staff] = await Promise.all([
    listRidersForOps(),
    session?.role === 'ADMIN' ? listStaffForAdmin() : Promise.resolve([]),
  ]);
  return NextResponse.json({ success: true, riders, staff });
}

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
    if (session.role !== 'ADMIN') {
      return NextResponse.json({ success: false, error: 'Admin role required.' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = AdminCreateStaffSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid staff details.' },
        { status: 400 }
      );
    }

    const staffMember = await createStaffAccount({
      actor: session,
      ...parsed.data,
    });

    return NextResponse.json({ success: true, user: staffMember }, { status: 201 });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    logEvent('error', 'api.admin_staff_post_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to create staff user.' }, { status: 500 });
  }
}
