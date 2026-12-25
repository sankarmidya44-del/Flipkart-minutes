import fs from 'fs';
import path from 'path';
import type { DbAdapter } from './types';
import { PostgresAdapter } from './postgres-adapter';
import { DevSqliteAdapter } from './sqlite-adapter';
import { seedDatabase } from './seed';
import { logEvent } from '@/lib/logger';

interface GlobalDbState {
  adapter: DbAdapter | null;
  initPromise: Promise<DbAdapter> | null;
}

const globalForDb = globalThis as unknown as { __fkDbState?: GlobalDbState };
if (!globalForDb.__fkDbState) {
  globalForDb.__fkDbState = { adapter: null, initPromise: null };
}

function getDbState(): GlobalDbState {
  if (!globalForDb.__fkDbState) {
    globalForDb.__fkDbState = { adapter: null, initPromise: null };
  }
  return globalForDb.__fkDbState;
}

async function initializeAdapter(): Promise<DbAdapter> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const isProduction = process.env.NODE_ENV === 'production';
  const allowLocalDevDb = !isProduction || process.env.ALLOW_SQLITE_FALLBACK === 'true';

  if (databaseUrl && (databaseUrl.startsWith('postgres://') || databaseUrl.startsWith('postgresql://'))) {
    const pgAdapter = new PostgresAdapter(databaseUrl);
    const health = await pgAdapter.healthCheck();
    if (!health.ok) {
      await pgAdapter.close().catch(() => undefined);
      throw new Error(`PostgreSQL connection failed: ${health.error}`);
    }

    const pgMigrations = ['001_initial_schema', '002_user_addresses'];
    const migrationRows = await pgAdapter
      .query<{ version: string }>(`SELECT version FROM schema_migrations`)
      .catch(() => []);
    const appliedVersions = new Set(migrationRows.map((r) => r.version));

    for (const version of pgMigrations) {
      if (appliedVersions.has(version)) continue;
      if (process.env.AUTO_MIGRATE === 'true' || !isProduction) {
        const sqlPath = path.join(process.cwd(), 'db', 'migrations', `${version}.sql`);
        const migrationSql = fs.readFileSync(sqlPath, 'utf-8');
        await pgAdapter.getPool().query(migrationSql);
        await pgAdapter.execute(
          `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
          [version]
        );
        if (version === '001_initial_schema') {
          await seedDatabase(pgAdapter);
        }
      } else {
        throw new Error(`PostgreSQL schema_migrations missing ${version}. Run \`npm run db:migrate\`.`);
      }
    }

    logEvent('info', 'db.initialized', { backend: 'postgres' });
    return pgAdapter;
  }

  if (!allowLocalDevDb) {
    throw new Error(
      'DATABASE_URL (PostgreSQL) is required in production. SQLite fallback is disabled in production.'
    );
  }

  const sqlitePath = process.env.SQLITE_DEV_PATH || path.join(process.cwd(), 'data', 'dev.sqlite');
  const sqliteAdapter = new DevSqliteAdapter(sqlitePath);

  const sqliteMigrations = ['001_sqlite_schema', '002_sqlite_user_addresses'];
  for (const version of sqliteMigrations) {
    const sqlPath = path.join(process.cwd(), 'db', 'migrations', `${version}.sql`);
    const sqliteSql = fs.readFileSync(sqlPath, 'utf-8');
    sqliteAdapter.execRaw(sqliteSql);
    await sqliteAdapter.execute(
      `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
      [version]
    );
  }
  await seedDatabase(sqliteAdapter);

  logEvent('info', 'db.initialized', { backend: 'sqlite_dev', path: sqlitePath });
  return sqliteAdapter;
}

export async function getDb(): Promise<DbAdapter> {
  const state = getDbState();
  if (state.adapter) {
    return state.adapter;
  }
  if (!state.initPromise) {
    state.initPromise = initializeAdapter()
      .then((adapter) => {
        state.adapter = adapter;
        return adapter;
      })
      .catch((err) => {
        state.initPromise = null;
        throw err;
      });
  }
  return state.initPromise;
}

export async function resetDbForTests(): Promise<void> {
  const state = getDbState();
  if (state.adapter) {
    await state.adapter.close().catch(() => undefined);
  }
  state.adapter = null;
  state.initPromise = null;
}
