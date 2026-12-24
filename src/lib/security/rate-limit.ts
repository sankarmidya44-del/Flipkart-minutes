import { getDb } from '@/lib/db';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: string;
}

export async function checkRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const db = await getDb();
  const now = new Date();
  const nextResetIso = new Date(now.getTime() + windowSeconds * 1000).toISOString();

  return db.transaction(async (tx) => {
    const rows = await tx.query<{ count: number; reset_at: string }>(
      `SELECT count, reset_at FROM rate_limit_buckets WHERE bucket_key = $1 ${tx.forUpdate()}`,
      [bucketKey]
    );

    if (rows.length === 0) {
      await tx.execute(
        `INSERT INTO rate_limit_buckets (bucket_key, count, reset_at) VALUES ($1, $2, $3)`,
        [bucketKey, 1, nextResetIso]
      );
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        resetAt: nextResetIso,
      };
    }

    const row = rows[0];
    const resetTime = new Date(row.reset_at).getTime();

    if (Number.isNaN(resetTime) || resetTime <= now.getTime()) {
      await tx.execute(
        `UPDATE rate_limit_buckets SET count = $1, reset_at = $2 WHERE bucket_key = $3`,
        [1, nextResetIso, bucketKey]
      );
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        resetAt: nextResetIso,
      };
    }

    if (row.count >= maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        resetAt: new Date(row.reset_at).toISOString(),
      };
    }

    const newCount = row.count + 1;
    await tx.execute(`UPDATE rate_limit_buckets SET count = $1 WHERE bucket_key = $2`, [
      newCount,
      bucketKey,
    ]);

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - newCount),
      resetAt: new Date(row.reset_at).toISOString(),
    };
  });
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return request.headers.get('x-real-ip') || 'unknown';
}
