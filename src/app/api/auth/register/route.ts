import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { generateId, hashPassword } from '@/lib/security/crypto';
import { createSessionToken, getSessionCookieOptions } from '@/lib/security/auth';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { RegisterSchema } from '@/lib/validation/schemas';
import { logEvent } from '@/lib/logger';

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(`register:${ip}`, 10, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many registration attempts. Please try again later.' },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = RegisterSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid registration data.' },
        { status: 400 }
      );
    }

    const { name, email, phone, password } = parsed.data;
    const db = await getDb();

    const existing = await db.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email]);
    if (existing.length > 0) {
      return NextResponse.json(
        { success: false, error: 'An account with this email already exists.' },
        { status: 409 }
      );
    }

    const now = new Date().toISOString();
    const userId = generateId('user');
    const passwordHash = hashPassword(password);

    // Public registration always creates a CUSTOMER account; staff roles must be provisioned by admin/seed.
    await db.execute(
      `INSERT INTO users (id, name, email, phone, password_hash, role, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [userId, name, email, phone || null, passwordHash, 'CUSTOMER', now, now]
    );

    const user = {
      id: userId,
      name,
      email,
      phone: phone || null,
      role: 'CUSTOMER' as const,
    };

    const token = createSessionToken(user);
    const response = NextResponse.json({ success: true, user }, { status: 201 });
    response.cookies.set({ ...getSessionCookieOptions(), value: token });

    logEvent('info', 'auth.register_success', { userId });
    return response;
  } catch (err) {
    logEvent('error', 'auth.register_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Registration failed.' }, { status: 500 });
  }
}

