import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSession, verifyCsrfOrigin } from '@/lib/security/auth';
import { hashPassword, verifyPassword } from '@/lib/security/crypto';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { ChangePasswordSchema } from '@/lib/validation/schemas';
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

    const ip = getClientIp(request);
    const rl = await checkRateLimit(`pwd:${session.id}:${ip}`, 10, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many attempts. Please wait a minute.' },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = ChangePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid password input.' },
        { status: 400 }
      );
    }

    const db = await getDb();
    const rows = await db.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [session.id]
    );
    if (rows.length === 0 || !verifyPassword(parsed.data.currentPassword, rows[0].password_hash)) {
      return NextResponse.json(
        { success: false, error: 'Current password is incorrect.' },
        { status: 401 }
      );
    }

    const newHash = hashPassword(parsed.data.newPassword);
    await db.execute(`UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3`, [
      newHash,
      new Date().toISOString(),
      session.id,
    ]);

    logEvent('info', 'auth.password_changed', { userId: session.id });
    return NextResponse.json({ success: true });
  } catch (err) {
    logEvent('error', 'auth.password_change_error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json({ success: false, error: 'Failed to update password.' }, { status: 500 });
  }
}
