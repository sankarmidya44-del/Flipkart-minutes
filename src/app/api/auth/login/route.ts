import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { verifyPassword } from '@/lib/security/crypto';
import { createSessionToken, getSessionCookieOptions, UserRole } from '@/lib/security/auth';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { LoginSchema } from '@/lib/validation/schemas';
import { logEvent } from '@/lib/logger';

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(`login:${ip}`, 15, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many login attempts. Please wait a minute.' },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid email or password format.' },
        { status: 400 }
      );
    }

    const { email, password } = parsed.data;
    const db = await getDb();
    const rows = await db.query<{
      id: string;
      name: string;
      email: string;
      phone: string | null;
      password_hash: string;
      role: UserRole;
    }>(`SELECT id, name, email, phone, password_hash, role FROM users WHERE email = $1`, [email]);

    if (rows.length === 0 || !verifyPassword(password, rows[0].password_hash)) {
      logEvent('warn', 'auth.login_failed', { email, ip });
      return NextResponse.json(
        { success: false, error: 'Invalid credentials.' },
        { status: 401 }
      );
    }

    const user = {
      id: rows[0].id,
      name: rows[0].name,
      email: rows[0].email,
      phone: rows[0].phone,
      role: rows[0].role,
    };

    const token = createSessionToken(user);
    const response = NextResponse.json({ success: true, user });
    response.cookies.set({ ...getSessionCookieOptions(), value: token });

    logEvent('info', 'auth.login_success', { userId: user.id, role: user.role });
    return response;
  } catch (err) {
    logEvent('error', 'auth.login_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Authentication failed.' }, { status: 500 });
  }
}

