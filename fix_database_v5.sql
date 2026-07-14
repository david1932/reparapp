-- COPIA Y PEGA ESTO EN EL "SQL EDITOR" DE SUPABASE
-- Migration v5: Users sync + signature columns + missing indexes

-- ==================== USERS (Staff sync) ====================
CREATE TABLE IF NOT EXISTS users (
    id text PRIMARY KEY,
    nombre text DEFAULT '',
    role text DEFAULT 'empleado',
    pin text DEFAULT '',
    fecha_creacion bigint DEFAULT 0,
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_users_licencia ON users(licencia_key);
CREATE INDEX IF NOT EXISTS idx_users_ultima_mod ON users(ultima_modificacion);

-- ==================== SIGNATURE COLUMNS ON REPARACIONES ====================
ALTER TABLE reparaciones ADD COLUMN IF NOT EXISTS signature text;
ALTER TABLE reparaciones ADD COLUMN IF NOT EXISTS signature_strokes text;

-- ==================== SIGNATURE COLUMNS ON FACTURAS ====================
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS signature text;
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS signature_strokes text;

-- ==================== FISCAL PERIODS ====================
CREATE TABLE IF NOT EXISTS fiscal_periods (
    id text PRIMARY KEY,
    period text UNIQUE,
    year integer DEFAULT 0,
    data jsonb DEFAULT '{}'::jsonb,
    tipo text DEFAULT '',
    licencia_key text,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_fiscal_periods_licencia ON fiscal_periods(licencia_key);
CREATE INDEX IF NOT EXISTS idx_fiscal_periods_period ON fiscal_periods(period);
CREATE INDEX IF NOT EXISTS idx_fiscal_periods_year ON fiscal_periods(year);

-- ==================== ENABLE ROW LEVEL SECURITY ====================
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_periods ENABLE ROW LEVEL SECURITY;

-- ==================== RLS POLICIES ====================
CREATE POLICY "Public Access users" ON users FOR SELECT USING (true);
CREATE POLICY "Public Insert users" ON users FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update users" ON users FOR UPDATE USING (true);
CREATE POLICY "Public Delete users" ON users FOR DELETE USING (true);

CREATE POLICY "Public Access fiscal_periods" ON fiscal_periods FOR SELECT USING (true);
CREATE POLICY "Public Insert fiscal_periods" ON fiscal_periods FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update fiscal_periods" ON fiscal_periods FOR UPDATE USING (true);
