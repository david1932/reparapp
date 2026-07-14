-- COPIA Y PEGA ESTO EN EL "SQL EDITOR" DE SUPABASE
-- Migration v6: Missing columns on gastos + ingresos_extra

-- ==================== GASTOS (add all missing columns) ====================
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS anio integer DEFAULT 0;
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS nif text DEFAULT '';
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS deducible_irpf integer DEFAULT 0;
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS porcentajeDeducible integer DEFAULT 100;
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS base numeric DEFAULT 0;
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS iva_rate numeric DEFAULT 0;
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS iva_cuota numeric DEFAULT 0;
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS created_at bigint;
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS sucursal_id text DEFAULT 'default';
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS deleted integer DEFAULT 0;
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS ultima_modificacion bigint;
CREATE INDEX IF NOT EXISTS idx_gastos_anio ON gastos(anio);
CREATE INDEX IF NOT EXISTS idx_gastos_ultima_mod ON gastos(ultima_modificacion);
CREATE INDEX IF NOT EXISTS idx_gastos_sucursal ON gastos(sucursal_id);

-- ==================== INGRESOS EXTRA ====================
CREATE TABLE IF NOT EXISTS ingresos_extra (
    id text PRIMARY KEY,
    fecha text DEFAULT '',
    trimestre text DEFAULT '',
    anio integer DEFAULT 0,
    nfactura text DEFAULT '',
    cliente text DEFAULT '',
    nif text DEFAULT '',
    concepto text DEFAULT '',
    base numeric DEFAULT 0,
    iva_rate numeric DEFAULT 0,
    iva_cuota numeric DEFAULT 0,
    irpf_rate numeric DEFAULT 0,
    irpf_cuota numeric DEFAULT 0,
    total numeric DEFAULT 0,
    created_at bigint,
    sucursal_id text DEFAULT 'default',
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_ingresos_extra_licencia ON ingresos_extra(licencia_key);
CREATE INDEX IF NOT EXISTS idx_ingresos_extra_fecha ON ingresos_extra(fecha);
CREATE INDEX IF NOT EXISTS idx_ingresos_extra_trimestre ON ingresos_extra(trimestre);
CREATE INDEX IF NOT EXISTS idx_ingresos_extra_sucursal ON ingresos_extra(sucursal_id);
CREATE INDEX IF NOT EXISTS idx_ingresos_extra_ultima_mod ON ingresos_extra(ultima_modificacion);

ALTER TABLE ingresos_extra ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public Access ingresos_extra" ON ingresos_extra;
DROP POLICY IF EXISTS "Public Insert ingresos_extra" ON ingresos_extra;
DROP POLICY IF EXISTS "Public Update ingresos_extra" ON ingresos_extra;
DROP POLICY IF EXISTS "Public Delete ingresos_extra" ON ingresos_extra;
CREATE POLICY "Public Access ingresos_extra" ON ingresos_extra FOR SELECT USING (true);
CREATE POLICY "Public Insert ingresos_extra" ON ingresos_extra FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update ingresos_extra" ON ingresos_extra FOR UPDATE USING (true);
CREATE POLICY "Public Delete ingresos_extra" ON ingresos_extra FOR DELETE USING (true);
