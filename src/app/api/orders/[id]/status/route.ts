import { NextRequest, NextResponse } from 'next/server';
import { DomainError, transitionOrderStatus } from '@/lib/domain/order-service';
import { getSession, verifyCsrfOrigin } from '@/lib/security/auth';
import { UpdateOrderStatusSchema } from '@/lib/validation/schemas';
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

    const body = await request.json().catch(() => null);
    const parsed = UpdateOrderStatusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid status update payload.' },
        { status: 400 }
      );
    }

    const { id } = await context.params;
    const order = await transitionOrderStatus({
      orderId: id,
      toStatus: parsed.data.status,
      actor: session,
      riderId: parsed.data.riderId,
      reason: parsed.data.reason,
    });

    return NextResponse.json({
      success: true,
      order,
    });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    logEvent('error', 'api.order_status_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to update order status.' }, { status: 500 });
  }
}
