import { Pool, type PoolClient } from 'pg';
import type { DbAdapter, DbClient, QueryResultRow } from './types';
import { logEvent } from '@/lib/logger';

export class PostgresAdapter implements DbAdapter {
  readonly kind = 'postgres' as const;
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX || 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });

    this.pool.on('error', (err) => {
      logEvent('error', 'postgres.pool_error', { message: err.message });
    });
  }

  getPool(): Pool {
    return this.pool;
  }

  async query<T = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.pool.query(sql, params);
    return res.rows as T[];
  }

  async execute(sql: string, params: unknown[] = []): Promise<number> {
    const res = await this.pool.query(sql, params);
    return res.rowCount ?? 0;
  }

  async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    const client: PoolClient = await this.pool.connect();
    const afterCommitCallbacks: Array<() => void | Promise<void>> = [];

    const txClient: DbClient = {
      kind: 'postgres',
      async query<R = QueryResultRow>(sql: string, params: unknown[] = []): Promise<R[]> {
        const res = await client.query(sql, params);
        return res.rows as R[];
      },
      async execute(sql: string, params: unknown[] = []): Promise<number> {
        const res = await client.query(sql, params);
        return res.rowCount ?? 0;
      },
      forUpdate() {
        return 'FOR UPDATE';
      },
      onAfterCommit(cb) {
        afterCommitCallbacks.push(cb);
      },
    };

    try {
      await client.query('BEGIN');
      const result = await fn(txClient);
      await client.query('COMMIT');

      for (const cb of afterCommitCallbacks) {
        try {
          await cb();
        } catch (err) {
          logEvent('error', 'postgres.after_commit_callback_failed', {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        logEvent('error', 'postgres.rollback_failed', {
          error: rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr),
        });
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async healthCheck() {
    const start = Date.now();
    try {
      await this.pool.query('SELECT 1');
      return { ok: true, kind: 'postgres' as const, latencyMs: Date.now() - start };
    } catch (err) {
      return {
        ok: false,
        kind: 'postgres' as const,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Database connection failed',
      };
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
