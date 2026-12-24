-- Flipkart Minutes Production Schema Migration 001
-- Target: PostgreSQL 14+ (Neon / Supabase / Self-hosted)

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('CUSTOMER', 'DARK_STORE_PICKER', 'DELIVERY_RIDER', 'ADMIN')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  icon TEXT NOT NULL,
  badge TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dark_stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_paise INTEGER NOT NULL CHECK (price_paise > 0),
  original_price_paise INTEGER NOT NULL CHECK (original_price_paise >= price_paise),
  discount TEXT,
  unit TEXT NOT NULL,
  category_slug TEXT NOT NULL REFERENCES categories(slug) ON UPDATE CASCADE,
  image_url TEXT NOT NULL,
  stock_on_hand INTEGER NOT NULL CHECK (stock_on_hand >= 0),
  reserved_stock INTEGER NOT NULL DEFAULT 0 CHECK (reserved_stock >= 0 AND reserved_stock <= stock_on_hand),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_fast_selling BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_slug) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_products_search ON products USING GIN (to_tsvector('english', name || ' ' || description));

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  delivery_label TEXT NOT NULL DEFAULT 'Home',
  delivery_street TEXT NOT NULL,
  delivery_area TEXT NOT NULL,
  delivery_city TEXT NOT NULL,
  delivery_lat DOUBLE PRECISION NOT NULL,
  delivery_lng DOUBLE PRECISION NOT NULL,
  delivery_instructions TEXT,
  dark_store_id TEXT NOT NULL REFERENCES dark_stores(id),
  rider_id TEXT REFERENCES users(id),
  item_total_paise INTEGER NOT NULL CHECK (item_total_paise >= 0),
  handling_fee_paise INTEGER NOT NULL CHECK (handling_fee_paise >= 0),
  delivery_fee_paise INTEGER NOT NULL CHECK (delivery_fee_paise >= 0),
  tip_paise INTEGER NOT NULL DEFAULT 0 CHECK (tip_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise > 0),
  payment_provider TEXT NOT NULL CHECK (payment_provider IN ('RAZORPAY', 'STRIPE', 'COD')),
  payment_status TEXT NOT NULL CHECK (payment_status IN ('PENDING', 'AUTHORIZED', 'PAID', 'FAILED', 'REFUNDED', 'CANCELLED')),
  payment_order_id TEXT,
  payment_id TEXT,
  idempotency_key TEXT UNIQUE,
  status TEXT NOT NULL CHECK (status IN (
    'PENDING_PAYMENT',
    'ORDER_CONFIRMED',
    'PACKING_AT_DARK_STORE',
    'OUT_FOR_DELIVERY',
    'ARRIVED_AT_LOCATION',
    'DELIVERED',
    'CANCELLED'
  )),
  delivery_otp_hash TEXT NOT NULL,
  otp_attempts INTEGER NOT NULL DEFAULT 0 CHECK (otp_attempts >= 0),
  otp_locked_until TIMESTAMPTZ,
  otp_verified_at TIMESTAMPTZ,
  estimated_delivery_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_rider_status ON orders(rider_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_payment_order ON orders(payment_order_id) WHERE payment_order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  name TEXT NOT NULL,
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise > 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  image_url TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS stock_reservations (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'COMMITTED', 'RELEASED', 'EXPIRED')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_reservations_active_exp ON stock_reservations(status, expires_at) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_stock_reservations_order ON stock_reservations(order_id);

CREATE TABLE IF NOT EXISTS order_events (
  seq BIGSERIAL PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  topic TEXT NOT NULL,
  order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  actor_id TEXT,
  actor_role TEXT,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_events_topic_seq ON order_events(topic, seq);
CREATE INDEX IF NOT EXISTS idx_order_events_order_seq ON order_events(order_id, seq);

CREATE TABLE IF NOT EXISTS rider_tracking (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  rider_id TEXT NOT NULL REFERENCES users(id),
  consent_granted BOOLEAN NOT NULL DEFAULT FALSE,
  tracking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  last_lat DOUBLE PRECISION,
  last_lng DOUBLE PRECISION,
  accuracy_meters DOUBLE PRECISION,
  speed_kmh DOUBLE PRECISION,
  heading DOUBLE PRECISION,
  last_reported_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rider_tracking_enabled ON rider_tracking(tracking_enabled, last_reported_at);

CREATE TABLE IF NOT EXISTS rider_location_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  rider_id TEXT NOT NULL REFERENCES users(id),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  accuracy_meters DOUBLE PRECISION,
  speed_kmh DOUBLE PRECISION,
  heading DOUBLE PRECISION,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rider_loc_hist_order ON rider_location_history(order_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('RAZORPAY', 'STRIPE')),
  event_type TEXT NOT NULL,
  signature_valid BOOLEAN NOT NULL,
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_jobs (
  id TEXT PRIMARY KEY,
  order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('EMAIL', 'SMS')),
  recipient TEXT NOT NULL,
  template TEXT NOT NULL,
  subject TEXT,
  payload_json JSONB NOT NULL,
  provider TEXT,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED_UNCONFIGURED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  provider_message_id TEXT,
  next_retry_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_jobs_retry ON notification_jobs(status, next_retry_at) WHERE status IN ('PENDING', 'FAILED');
CREATE INDEX IF NOT EXISTS idx_notification_jobs_order ON notification_jobs(order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at TIMESTAMPTZ NOT NULL
);

