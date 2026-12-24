import { registerHooks } from 'node:module';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const rootDir = process.cwd();
if (!process.env.DATABASE_URL) {
  for (const envFile of ['.env.local', '.env']) {
    const p = path.join(rootDir, envFile);
    if (fs.existsSync(p)) {
      process.loadEnvFile(p);
      if (process.env.DATABASE_URL) break;
    }
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const rel = specifier.slice(2);
      for (const candidate of [
        path.join(rootDir, 'src', `${rel}.ts`),
        path.join(rootDir, 'src', rel, 'index.ts'),
        path.join(rootDir, 'src', rel),
      ]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
      const base = path.resolve(parentDir, specifier);
      for (const candidate of [`${base}.ts`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error('Error: DATABASE_URL environment variable is required to seed PostgreSQL.');
  process.exit(1);
}

const { PostgresAdapter } = await import('../src/lib/db/postgres-adapter.ts');
const { seedDatabase } = await import('../src/lib/db/seed.ts');

const adapter = new PostgresAdapter(databaseUrl);
try {
  const health = await adapter.healthCheck();
  if (!health.ok) {
    throw new Error(health.error || 'Cannot connect to PostgreSQL');
  }
  await seedDatabase(adapter);
  console.log('PostgreSQL seeded successfully (dark store, categories, products).');
} finally {
  await adapter.close();
}
