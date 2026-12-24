import { NextRequest, NextResponse } from 'next/server';
import { getCatalog } from '@/lib/domain/order-service';
import { getPaymentProviderAvailability } from '@/lib/payments/providers';
import { getNotificationProviderStatus } from '@/lib/notifications/dispatcher';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category') || undefined;
    const query = searchParams.get('q') || undefined;

    const catalog = await getCatalog(category, query);

    return NextResponse.json({
      success: true,
      ...catalog,
      providers: {
        payments: getPaymentProviderAvailability(),
        notifications: getNotificationProviderStatus(),
      },
    });
  } catch (err) {
    logEvent('error', 'api.products_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json(
      { success: false, error: 'Failed to load catalog.' },
      { status: 500 }
    );
  }
}
