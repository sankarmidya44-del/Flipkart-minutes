import { NextRequest, NextResponse } from 'next/server';
import {
  createAdminProduct,
  DomainError,
  listAllProductsForAdmin,
} from '@/lib/domain/order-service';
import { getSession, hasRole, verifyCsrfOrigin } from '@/lib/security/auth';
import { AdminCreateProductSchema } from '@/lib/validation/schemas';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!hasRole(session, ['DARK_STORE_PICKER', 'ADMIN'])) {
    return NextResponse.json({ success: false, error: 'Forbidden.' }, { status: 403 });
  }

  const data = await listAllProductsForAdmin();
  return NextResponse.json({ success: true, ...data });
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
    const parsed = AdminCreateProductSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid product payload.' },
        { status: 400 }
      );
    }

    const product = await createAdminProduct({
      actor: session,
      ...parsed.data,
    });

    return NextResponse.json({ success: true, product }, { status: 201 });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    logEvent('error', 'api.admin_products_post_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to create product.' }, { status: 500 });
  }
}
