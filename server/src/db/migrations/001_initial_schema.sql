-- ============================================================================
-- Migrasi 001: Skema Relasional Awal KM. Karya Lestari (PostgreSQL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS app_metadata (
  key VARCHAR(64) PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Pengguna & Sesi Autentikasi
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(32) PRIMARY KEY,
  username VARCHAR(24) NOT NULL,
  username_normalized VARCHAR(24) NOT NULL UNIQUE,
  role VARCHAR(16) NOT NULL CHECK (role IN ('superadmin', 'admin', 'user')),
  permissions TEXT[] NOT NULL DEFAULT '{}',
  avatar TEXT NOT NULL DEFAULT '',
  phone VARCHAR(20) NOT NULL DEFAULT '',
  password_salt VARCHAR(64) NOT NULL,
  password_hash VARCHAR(128) NOT NULL,
  disabled BOOLEAN NOT NULL DEFAULT FALSE,
  notifications_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_role_created ON users (role, created_at ASC);

CREATE TABLE IF NOT EXISTS sessions (
  token VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(32) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

-- 2. Profil Usaha & Rekening Bank
CREATE TABLE IF NOT EXISTS business_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name VARCHAR(60) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  address VARCHAR(200) NOT NULL,
  about VARCHAR(400) NOT NULL DEFAULT '',
  logo TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL DEFAULT 1.7427,
  lng DOUBLE PRECISION NOT NULL DEFAULT 98.7792,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_bank_accounts (
  id SERIAL PRIMARY KEY,
  business_id SMALLINT NOT NULL DEFAULT 1 REFERENCES business_settings(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  bank VARCHAR(30) NOT NULL,
  account_number VARCHAR(30) NOT NULL,
  holder VARCHAR(60) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_banks_order ON business_bank_accounts (business_id, sort_order ASC);

-- 3. Katalog Ikan, Riwayat Harga, & Jadwal Pelayaran
CREATE TABLE IF NOT EXISTS fishes (
  id VARCHAR(32) PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 1),
  stock NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (stock >= 0),
  estimated_kg NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (estimated_kg >= 0),
  image TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fishes_active_name ON fishes (active, name ASC);

CREATE TABLE IF NOT EXISTS fish_price_history (
  id BIGSERIAL PRIMARY KEY,
  fish_id VARCHAR(32) NOT NULL REFERENCES fishes(id) ON DELETE CASCADE,
  price INTEGER NOT NULL CHECK (price >= 1),
  changed_by VARCHAR(60) NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fish_price_history_lookup ON fish_price_history (fish_id, changed_at DESC);

CREATE TABLE IF NOT EXISTS voyages (
  id VARCHAR(32) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('berlayar', 'tiba', 'selesai')),
  arrival_at VARCHAR(40) NOT NULL,
  estimated_tons NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (estimated_tons >= 0),
  note VARCHAR(300) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_voyages_arrival ON voyages (arrival_at DESC);

-- 4. Antrean Dermaga (Sesi & Tiket)
CREATE TABLE IF NOT EXISTS queue_sessions (
  id VARCHAR(32) PRIMARY KEY,
  status VARCHAR(16) NOT NULL CHECK (status IN ('buka', 'tutup')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  opened_by VARCHAR(60) NOT NULL,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_queue_sessions_single_active
  ON queue_sessions (is_active)
  WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS queue_tickets (
  id VARCHAR(32) PRIMARY KEY,
  session_id VARCHAR(32) NOT NULL REFERENCES queue_sessions(id) ON DELETE CASCADE,
  number INTEGER NOT NULL CHECK (number >= 1),
  user_id VARCHAR(32) REFERENCES users(id) ON DELETE SET NULL,
  name VARCHAR(60) NOT NULL,
  phone VARCHAR(20) NOT NULL DEFAULT '',
  walk_in BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(16) NOT NULL CHECK (status IN ('menunggu', 'dipanggil', 'dilewati', 'selesai', 'dibatalkan')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  called_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  UNIQUE (session_id, number)
);

CREATE INDEX IF NOT EXISTS idx_queue_tickets_session_number ON queue_tickets (session_id, number ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_queue_tickets_active_owner
  ON queue_tickets (session_id, user_id)
  WHERE user_id IS NOT NULL AND status IN ('menunggu', 'dipanggil', 'dilewati');

-- 5. Pesanan (Pre-Order Aplikasi) & Bukti Transfer
CREATE TABLE IF NOT EXISTS orders (
  id VARCHAR(32) PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  user_id VARCHAR(32) NOT NULL,
  user_ref VARCHAR(32) REFERENCES users(id) ON DELETE SET NULL,
  customer_name VARCHAR(60) NOT NULL,
  phone VARCHAR(20) NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  shipping_fee INTEGER NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  payment VARCHAR(16) NOT NULL CHECK (payment IN ('cod', 'transfer')),
  bank VARCHAR(30) NOT NULL DEFAULT '',
  delivery VARCHAR(16) NOT NULL CHECK (delivery IN ('dermaga', 'antar')),
  address VARCHAR(250) NOT NULL DEFAULT '',
  note VARCHAR(200) NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL CHECK (status IN ('menunggu', 'dikonfirmasi', 'ditolak', 'dibatalkan', 'selesai')),
  paid BOOLEAN NOT NULL DEFAULT FALSE,
  has_proof BOOLEAN NOT NULL DEFAULT FALSE,
  reason VARCHAR(200) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  id BIGSERIAL PRIMARY KEY,
  order_id VARCHAR(32) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  fish_id VARCHAR(32) NOT NULL,
  fish_ref VARCHAR(32) REFERENCES fishes(id) ON DELETE SET NULL,
  name VARCHAR(60) NOT NULL,
  kg NUMERIC(12, 2) NOT NULL CHECK (kg > 0),
  price INTEGER NOT NULL CHECK (price >= 1),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items (order_id, sort_order ASC);

CREATE TABLE IF NOT EXISTS order_proofs (
  order_id VARCHAR(32) PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  image TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Pencatatan Penjualan (Dermaga & Aplikasi)
CREATE TABLE IF NOT EXISTS sales (
  id VARCHAR(32) PRIMARY KEY,
  sale_date VARCHAR(10) NOT NULL,
  customer_name VARCHAR(60) NOT NULL,
  phone VARCHAR(20) NOT NULL DEFAULT '',
  address VARCHAR(200) NOT NULL DEFAULT '',
  source VARCHAR(16) NOT NULL CHECK (source IN ('dermaga', 'aplikasi')),
  payment VARCHAR(30) NOT NULL DEFAULT 'tunai',
  order_id VARCHAR(32) REFERENCES orders(id) ON DELETE SET NULL,
  total INTEGER NOT NULL CHECK (total >= 0),
  stock_managed BOOLEAN NOT NULL DEFAULT TRUE,
  recorded_by VARCHAR(60) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_date_created ON sales (sale_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS sale_items (
  id BIGSERIAL PRIMARY KEY,
  sale_id VARCHAR(32) NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  fish_id VARCHAR(32) NOT NULL,
  fish_ref VARCHAR(32) REFERENCES fishes(id) ON DELETE SET NULL,
  name VARCHAR(60) NOT NULL,
  kg NUMERIC(12, 2) NOT NULL CHECK (kg > 0),
  price_per_kg INTEGER NOT NULL CHECK (price_per_kg >= 1),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0)
);

CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items (sale_id, sort_order ASC);

-- 7. Notifikasi & Pengumuman
CREATE TABLE IF NOT EXISTS notifications (
  id VARCHAR(32) PRIMARY KEY,
  user_id VARCHAR(32) REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('pengumuman', 'pesanan', 'antrean')),
  title VARCHAR(100) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, created_at DESC);

-- 8. Asisten AI & Riwayat Percakapan
CREATE TABLE IF NOT EXISTS assistant_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name VARCHAR(40) NOT NULL,
  avatar TEXT NOT NULL DEFAULT '',
  greeting VARCHAR(400) NOT NULL,
  instruction VARCHAR(500) NOT NULL DEFAULT '',
  api_key VARCHAR(200) NOT NULL DEFAULT '',
  model VARCHAR(40) NOT NULL DEFAULT 'deepseek-flash',
  thinking BOOLEAN NOT NULL DEFAULT FALSE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id VARCHAR(32) PRIMARY KEY,
  user_id VARCHAR(32) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  username VARCHAR(60) NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  intent VARCHAR(32) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_user_created ON chat_messages (user_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_created ON chat_messages (created_at ASC);
