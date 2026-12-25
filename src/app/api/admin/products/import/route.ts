import { NextRequest, NextResponse } from 'next/server';
import { bulkImportAdminProducts, DomainError } from '@/lib/domain/order-service';
import { getSession, verifyCsrfOrigin } from '@/lib/security/auth';
import { AdminBulkImportProductsSchema } from '@/lib/validation/schemas';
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
    if (session.role !== 'ADMIN') {
      return NextResponse.json({ success: false, error: 'Admin role required.' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = AdminBulkImportProductsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid import payload.' },
        { status: 400 }
      );
    }

    const result = await bulkImportAdminProducts({
      actor: session,
      items: parsed.data.items,
    });

    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    logEvent('error', 'api.admin_products_import_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Bulk import failed.' }, { status: 500 });
  }
}
