import { NextRequest, NextResponse } from 'next/server';
import { DomainError, updateAdminProduct } from '@/lib/domain/order-service';
import { getSession, hasRole, verifyCsrfOrigin } from '@/lib/security/auth';
import { AdminUpdateProductSchema } from '@/lib/validation/schemas';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function PATCH(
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
    if (!hasRole(session, ['DARK_STORE_PICKER', 'ADMIN'])) {
      return NextResponse.json({ success: false, error: 'Forbidden.' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = AdminUpdateProductSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid product update.' },
        { status: 400 }
      );
    }

    const { id } = await context.params;
    const product = await updateAdminProduct({
      actor: session,
      productId: id,
      patch: parsed.data,
    });

    return NextResponse.json({ success: true, product });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    logEvent('error', 'api.admin_products_patch_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to update product.' }, { status: 500 });
  }
}
