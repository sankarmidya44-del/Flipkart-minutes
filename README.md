# Flipkart Minutes — Real-Time Grocery Delivery Platform

A full-stack quick-commerce application built with **Next.js 16 (App Router)**, **TypeScript**, **Tailwind CSS**, **PostgreSQL**, **Server-Sent Events (SSE)**, and **Leaflet**.

---

## Architecture Overview

### 1. Real-Time Transport (SSE + Persist-Then-Publish)
- **Endpoint**: `GET /api/events/stream?scope=<catalog|order|admin|rider>&orderId=<id>`
- Events are persisted inside the same database transaction as state mutations (`order_events` with monotonic `seq`) and published **only after `COMMIT`**.
- **Multi-instance scaling**: On PostgreSQL, committed events emit `pg_notify('fk_events', ...)` so all server instances push updates to connected clients.
- **Reconnect & Replay**: Clients send `Last-Event-ID` (or `?lastEventId=`) to replay missed events from `order_events` and deduplicate by `seq`.
- **Health**: `GET /api/health` exposes database latency, active SSE subscribers, and operational alerts (stale rider feeds, invalid webhooks, failed notifications).

### 2. Database & Migrations
- **Production source of truth**: PostgreSQL (`DATABASE_URL`), configured via `db/migrations/001_initial_schema.sql` and mirrored in `prisma/schema.prisma`.
- **Development/Test only**: When `NODE_ENV !== 'production'` and `DATABASE_URL` is unset, a local `node:sqlite` database (`data/dev.sqlite`) is used automatically. In production, `DATABASE_URL` is mandatory.
- **Backup & Restore**: See [docs/BACKUP_AND_RESTORE.md](docs/BACKUP_AND_RESTORE.md).

### 3. Server-Authoritative Orders, Pricing & Inventory
- Client carts submit only `{ productId, quantity }`; all prices and fees are calculated server-side in integer paise.
- Stock reservations (`stock_reservations`) prevent overselling under concurrent checkouts via row-level locking (`FOR UPDATE` in PostgreSQL).
- Unpaid `PENDING_PAYMENT` reservations automatically expire after 10 minutes and return stock to available inventory.
- Order status transitions are validated by role and state machine (`CUSTOMER`, `DARK_STORE_PICKER`, `DELIVERY_RIDER`, `ADMIN`).

### 4. Real Rider GPS Tracking (`/rider`)
- Riders must authenticate, open `/rider`, and explicitly grant device geolocation consent (`POST /api/rider/tracking`) before coordinates are accepted (`POST /api/rider/location`).
- No coordinates are fabricated when GPS is absent. The customer map (`/order/[id]`) displays `NOT_STARTED`, `CONSENT_PENDING`, `LIVE` (≤30s), `STALE` (30–120s), or `OFFLINE` (>120s) with last-updated timestamps.
- See [docs/RIDER_SETUP.md](docs/RIDER_SETUP.md) for required device permissions and workflow.

### 5. Payments, OTP Security & Notifications
- **Payments**: Supports **Cash on Delivery (COD)** natively, plus **Razorpay** (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) and **Stripe** (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`) with HMAC webhook signature verification and idempotency (`payment_webhook_events`). Unconfigured online gateways are disabled honestly in checkout.
- **OTP Security**: 4-digit delivery OTPs are stored only as HMAC-SHA256 hashes (`delivery_otp_hash`), rate-limited, locked after 5 failed attempts, and never exposed in public APIs or logs.
- **Notifications**: Email (`RESEND_API_KEY` or `SMTP_*`) and SMS (`TWILIO_*`) delivery statuses are tracked in `notification_jobs`. When no provider is configured, jobs are recorded as `SKIPPED_UNCONFIGURED`.

---

## Setup & Commands

1. Copy `.env.example` to `.env.local` and configure required variables (`DATABASE_URL`, `AUTH_SECRET`, `OTP_SECRET`, and any payment/notification provider keys).
2. Run PostgreSQL migrations (for PostgreSQL):
   ```bash
   npm run db:migrate
   ```
3. Run tests, lint, and production build:
   ```bash
   npm test
   npm run lint
   npm run build
   ```
4. Start development server:
   ```bash
   npm run dev
   ```

## Local Development Seed Accounts
In non-production environments, `src/lib/db/seed.ts` seeds four test accounts (autofillable in the Sign In modal):
- Customer: `customer@flipkartminutes.local` / `Customer@1234`
- Dark Store Picker: `picker@flipkartminutes.local` / `Picker@1234`
- Delivery Rider: `rider@flipkartminutes.local` / `Rider@1234`
- Admin: `admin@flipkartminutes.local` / `Admin@1234`
