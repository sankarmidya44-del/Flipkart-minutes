import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import type { DbAdapter, DbClient, QueryResultRow } from './types';
import { logEvent } from '@/lib/logger';

type SQLiteValue = string | number | bigint | Uint8Array | null;

interface SQLiteStatement {
  all(...params: SQLiteValue[]): Record<string, unknown>[];
  run(...params: SQLiteValue[]): { changes: number | bigint };
}

interface SQLiteDatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): SQLiteStatement;
  close(): void;
}

function loadSqliteClass(): new (location: string) => SQLiteDatabaseSync {
  const proc = process as unknown as {
    getBuiltinModule?: (id: string) => { DatabaseSync: new (location: string) => SQLiteDatabaseSync } | undefined;
  };
  const builtin = proc.getBuiltinModule?.('node:sqlite');
  if (builtin?.DatabaseSync) {
    return builtin.DatabaseSync;
  }
  const req = createRequire(import.meta.url);
  const mod = req('node:sqlite') as { DatabaseSync: new (location: string) => SQLiteDatabaseSync };
  return mod.DatabaseSync;
}

/**
 * Converts PostgreSQL-style `$1, $2` placeholders into SQLite `?` placeholders,
 * duplicating referenced parameter values when `$N` is reused.
 */
function convertPlaceholders(sql: string, params: unknown[]): { sql: string; values: SQLiteValue[] } {
  const values: SQLiteValue[] = [];
  const converted = sql.replace(/\$(\d+)/g, (_, indexStr: string) => {
    const idx = Number(indexStr) - 1;
    const raw = params[idx];
    if (raw === undefined || raw === null) {
      values.push(null);
    } else if (typeof raw === 'boolean') {
      values.push(raw ? 1 : 0);
    } else if (raw instanceof Date) {
      values.push(raw.toISOString());
    } else if (typeof raw === 'object' && !(raw instanceof Uint8Array)) {
      values.push(JSON.stringify(raw));
    } else {
      values.push(raw as SQLiteValue);
    }
    return '?';
  });

  return { sql: converted, values };
}

export class DevSqliteAdapter implements DbAdapter {
  readonly kind = 'sqlite' as const;
  private db: SQLiteDatabaseSync;
  private mutex: Promise<void> = Promise.resolve();

  constructor(dbPath: string) {
    const dir = path.dirname(dbPath);
    if (dbPath !== ':memory:' && !fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const DatabaseSync = loadSqliteClass();
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }

  private runLocked<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.mutex.then(fn, fn);
    this.mutex = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  execRaw(sql: string): void {
    this.db.exec(sql);
  }

  async query<T = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.runLocked(async () => {
      const { sql: q, values } = convertPlaceholders(sql, params);
      const stmt = this.db.prepare(q);
      return stmt.all(...values) as T[];
    });
  }

  async execute(sql: string, params: unknown[] = []): Promise<number> {
    return this.runLocked(async () => {
      const { sql: q, values } = convertPlaceholders(sql, params);
      const stmt = this.db.prepare(q);
      const info = stmt.run(...values);
      return Number(info.changes);
    });
  }

  async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    const afterCommitCallbacks: Array<() => void | Promise<void>> = [];

    const result = await this.runLocked(async () => {
      const txClient: DbClient = {
        kind: 'sqlite',
        query: async <R = QueryResultRow>(sql: string, params: unknown[] = []): Promise<R[]> => {
          const { sql: q, values } = convertPlaceholders(sql, params);
          const stmt = this.db.prepare(q);
          return stmt.all(...values) as R[];
        },
        execute: async (sql: string, params: unknown[] = []): Promise<number> => {
          const { sql: q, values } = convertPlaceholders(sql, params);
          const stmt = this.db.prepare(q);
          const info = stmt.run(...values);
          return Number(info.changes);
        },
        forUpdate: () => '',
        onAfterCommit: (cb) => {
          afterCommitCallbacks.push(cb);
        },
      };

      this.db.exec('BEGIN IMMEDIATE');
      try {
        const res = await fn(txClient);
        this.db.exec('COMMIT');
        return res;
      } catch (err) {
        try {
          this.db.exec('ROLLBACK');
        } catch (rollbackErr) {
          logEvent('error', 'sqlite.rollback_failed', {
            error: rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr),
          });
        }
        throw err;
      }
    });

    for (const cb of afterCommitCallbacks) {
      try {
        await cb();
      } catch (err) {
        logEvent('error', 'sqlite.after_commit_callback_failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return result;
  }

  async healthCheck() {
    const start = Date.now();
    try {
      await this.query('SELECT 1');
      return { ok: true, kind: 'sqlite' as const, latencyMs: Date.now() - start };
    } catch (err) {
      return {
        ok: false,
        kind: 'sqlite' as const,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'SQLite error',
      };
    }
  }

  async close(): Promise<void> {
    this.db.close();
  }
}
