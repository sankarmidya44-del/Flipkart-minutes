import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSession, verifyCsrfOrigin } from '@/lib/security/auth';
import { generateId } from '@/lib/security/crypto';
import { CreateSavedAddressSchema } from '@/lib/validation/schemas';
import { logEvent } from '@/lib/logger';
import type { SavedAddress } from '@/types';

export const dynamic = 'force-dynamic';

interface AddressRow {
  id: string;
  label: string;
  street: string;
  area: string;
  city: string;
  latitude: number;
  longitude: number;
  is_default: number | boolean;
  created_at: string;
}

function mapAddress(row: AddressRow): SavedAddress {
  return {
    id: row.id,
    label: row.label,
    street: row.street,
    area: row.area,
    city: row.city,
    coordinates: {
      lat: Number(row.latitude),
      lng: Number(row.longitude),
    },
    isDefault: Boolean(row.is_default),
    createdAt: String(row.created_at),
  };
}

export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  }

  const db = await getDb();
  const rows = await db.query<AddressRow>(
    `SELECT id, label, street, area, city, latitude, longitude, is_default, created_at
     FROM user_addresses
     WHERE user_id = $1
     ORDER BY is_default DESC, created_at DESC`,
    [session.id]
  );

  return NextResponse.json({
    success: true,
    addresses: rows.map(mapAddress),
  });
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

    const body = await request.json().catch(() => null);
    const parsed = CreateSavedAddressSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid address.' },
        { status: 400 }
      );
    }

    const db = await getDb();
    const id = generateId('addr');
    const now = new Date().toISOString();
    const { label, street, area, city, coordinates, isDefault } = parsed.data;

    await db.transaction(async (tx) => {
      if (isDefault) {
        await tx.execute(`UPDATE user_addresses SET is_default = $1 WHERE user_id = $2`, [
          false,
          session.id,
        ]);
      }
      await tx.execute(
        `INSERT INTO user_addresses (
          id, user_id, label, street, area, city, latitude, longitude, is_default, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, session.id, label, street, area, city, coordinates.lat, coordinates.lng, isDefault, now]
      );
    });

    const rows = await db.query<AddressRow>(
      `SELECT id, label, street, area, city, latitude, longitude, is_default, created_at
       FROM user_addresses WHERE id = $1`,
      [id]
    );

    return NextResponse.json({ success: true, address: mapAddress(rows[0]) }, { status: 201 });
  } catch (err) {
    logEvent('error', 'api.addresses_post_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to save address.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json({ success: false, error: csrf.reason }, { status: 403 });
  }

  const session = await getSession(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const addressId = searchParams.get('id');
  if (!addressId) {
    return NextResponse.json({ success: false, error: 'Address id is required.' }, { status: 400 });
  }

  const db = await getDb();
  const affected = await db.execute(`DELETE FROM user_addresses WHERE id = $1 AND user_id = $2`, [
    addressId,
    session.id,
  ]);
  if (affected === 0) {
    return NextResponse.json({ success: false, error: 'Address not found.' }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}
