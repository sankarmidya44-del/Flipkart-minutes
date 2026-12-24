# Backup, Restore & Migration Plan

## 1. Production Database (PostgreSQL)

### Applying Migrations
Run migrations against the PostgreSQL instance configured in `DATABASE_URL`:
```bash
npm run db:migrate
npm run db:seed
```
Migrations are tracked in `schema_migrations` inside a transaction (`BEGIN` ... `COMMIT`) so partial migrations roll back cleanly.

### Automated Backups
- **Managed PostgreSQL (Neon / Supabase)**:
  - Enable Point-in-Time Recovery (PITR) with at least a 7-day retention window.
  - Configure daily automated snapshots before peak traffic hours.
- **Self-hosted / Logical Dump**:
  ```bash
  pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges -f "backup_$(date +%Y%m%d_%H%M%S).dump"
  ```
  Store encrypted backups in off-region object storage (S3/GCS) with server-side encryption.

### Restore & Verification Procedure
1. Provision a clean target database or staging branch.
2. Restore the dump:
   ```bash
   pg_restore --dbname="$TARGET_DATABASE_URL" --clean --if-exists --no-owner backup_YYYYMMDD_HHMMSS.dump
   ```
3. Verify schema integrity and row counts:
   - Check `schema_migrations` latest version.
   - Check `products` (`reserved_stock <= stock_on_hand`), active `stock_reservations`, and `order_events` sequence continuity (`SELECT MAX(seq) FROM order_events`).
4. Run `GET /api/health` against the staging deployment to confirm connectivity.

### Disaster Recovery Targets
- **RPO (Recovery Point Objective)**: ≤ 5 minutes with managed PITR; ≤ 24 hours with daily `pg_dump`.
- **RTO (Recovery Time Objective)**: ≤ 15 minutes using Neon branching or Supabase PITR restore.

