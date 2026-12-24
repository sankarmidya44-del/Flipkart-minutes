import { NextRequest, NextResponse } from 'next/server';
import { getOrderViewById } from '@/lib/domain/order-service';
import { canAccessOrder, getSession } from '@/lib/security/auth';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const { id } = await context.params;
    const order = await getOrderViewById(id);

    if (!order) {
      return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
    }

    if (!canAccessOrder(session, { customerId: order.customerId, riderId: order.riderTracking.riderId })) {
      return NextResponse.json({ success: false, error: 'Forbidden.' }, { status: 403 });
    }

    return NextResponse.json({ success: true, order });
  } catch (err) {
    logEvent('error', 'api.order_get_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to load order.' }, { status: 500 });
  }
}
