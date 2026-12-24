import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';

if (!process.env.DATABASE_URL) {
  for (const envFile of ['.env.local', '.env']) {
    const p = path.join(process.cwd(), envFile);
    if (fs.existsSync(p)) {
      process.loadEnvFile(p);
      if (process.env.DATABASE_URL) break;
    }
  }
}

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error('Error: DATABASE_URL environment variable is required to run PostgreSQL migrations.');
  process.exit(1);
}

const pool = new Pool({ connectionString: databaseUrl });

async function migrate() {
  const client = await pool.connect();
  try {
    const migrationsDir = path.join(process.cwd(), 'db', 'migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql') && !f.includes('sqlite'))
      .sort();

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    for (const file of files) {
      const version = file.replace(/\.sql$/, '');
      const existing = await client.query('SELECT version FROM schema_migrations WHERE version = $1', [version]);
      if (existing.rowCount && existing.rowCount > 0) {
        console.log(`Skipping already applied migration: ${version}`);
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
        await client.query('COMMIT');
        console.log(`Applied migration: ${version}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
    console.log('All PostgreSQL migrations applied successfully.');
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});

