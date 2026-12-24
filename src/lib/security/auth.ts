import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { signToken, verifySignedToken } from './crypto';
import { getDb } from '@/lib/db';

export type UserRole = 'CUSTOMER' | 'DARK_STORE_PICKER' | 'DELIVERY_RIDER' | 'ADMIN';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: UserRole;
}

export const SESSION_COOKIE_NAME = 'fk_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function createSessionToken(user: SessionUser): string {
  return signToken(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    SESSION_TTL_SECONDS
  );
}

export function getSessionCookieOptions() {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  };
}

export function parseTokenFromHeaderOrCookie(
  authHeader: string | null,
  cookieHeader: string | null
): string | null {
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (cookieHeader) {
    const parts = cookieHeader.split(';');
    for (const part of parts) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k === SESSION_COOKIE_NAME) {
        return decodeURIComponent(v);
      }
    }
  }
  return null;
}

export async function getSession(request?: Request | NextRequest): Promise<SessionUser | null> {
  let token: string | null = null;

  if (request) {
    token = parseTokenFromHeaderOrCookie(
      request.headers.get('authorization'),
      request.headers.get('cookie')
    );
  } else {
    try {
      const cookieStore = await cookies();
      token = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
    } catch {
      token = null;
    }
  }

  if (!token) return null;

  const verified = verifySignedToken<{ sub: string; email: string; name: string; role: UserRole }>(token);
  if (!verified || !verified.sub) return null;

  const db = await getDb();
  const rows = await db.query<{
    id: string;
    email: string;
    name: string;
    phone: string | null;
    role: UserRole;
  }>(`SELECT id, email, name, phone, role FROM users WHERE id = $1`, [verified.sub]);

  if (rows.length === 0) return null;
  return rows[0];
}

export function hasRole(user: SessionUser | null, allowed: UserRole[]): boolean {
  if (!user) return false;
  return allowed.includes(user.role);
}

export function canAccessOrder(
  user: SessionUser | null,
  order: { customerId: string; riderId: string | null }
): boolean {
  if (!user) return false;
  if (user.role === 'ADMIN' || user.role === 'DARK_STORE_PICKER') return true;
  if (user.role === 'DELIVERY_RIDER' && order.riderId === user.id) return true;
  if (order.customerId === user.id) return true;
  return false;
}

/**
 * Verifies same-origin for state-changing requests authenticated by cookies.
 * Requests with explicit Bearer tokens or missing Origin on non-browser test clients
 * are allowed only when Origin/Referer is absent or matches Host.
 */
export function verifyCsrfOrigin(request: Request | NextRequest): { ok: boolean; reason?: string } {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true };
  }

  // Bearer token API requests are not vulnerable to cookie CSRF
  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return { ok: true };
  }

  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');

  if (!origin && !referer) {
    // Allow non-browser server-to-server / test requests when cookie isn't cross-site
    return { ok: true };
  }

  if (!host) {
    return { ok: false, reason: 'Missing Host header' };
  }

  try {
    const candidate = origin ? new URL(origin) : new URL(referer!);
    if (candidate.host !== host) {
      return { ok: false, reason: `CSRF origin mismatch: ${candidate.host} !== ${host}` };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'Invalid Origin/Referer header' };
  }
}
