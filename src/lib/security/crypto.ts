import crypto from 'crypto';

function getSigningSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.SESSION_SECRET;
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET (at least 16 chars) is required in production.');
  }
  return 'dev-only-insecure-auth-secret-change-in-production';
}

function getOtpSecret(): string {
  const secret = process.env.OTP_SECRET || process.env.AUTH_SECRET;
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('OTP_SECRET (or AUTH_SECRET) is required in production.');
  }
  return 'dev-only-otp-hmac-secret-change-in-production';
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  const expected = Buffer.from(hexHash, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function generateNumericOtp(): string {
  return crypto.randomInt(1000, 10000).toString();
}

export function hashOrderOtp(orderId: string, otp: string): string {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${orderId}:${otp.trim()}`)
    .digest('hex');
}

export function verifyOrderOtpHash(orderId: string, otp: string, expectedHash: string): boolean {
  const actualHex = hashOrderOtp(orderId, otp);
  const actual = Buffer.from(actualHex, 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function signToken(payload: Record<string, unknown>, ttlSeconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySignedToken<T extends Record<string, unknown>>(token: string): (T & { exp: number }) | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as T & { exp?: number };
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed as T & { exp: number };
  } catch {
    return null;
  }
}

export function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

