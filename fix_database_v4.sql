-- fix_database_v4.sql
-- Tabla reparacion_items para sync independiente + fecha_fin_garantia en reparaciones

CREATE TABLE IF NOT EXISTS reparacion_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reparacion_id UUID NOT NULL,
    descripcion TEXT NOT NULL DEFAULT '',
    cantidad INTEGER NOT NULL DEFAULT 1,
    precio_unitario DECIMAL(10,2) NOT NULL DEFAULT 0,
    tipo TEXT NOT NULL DEFAULT 'REPUESTO',
    ultima_modificacion BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW()) * 1000,
    licencia_key TEXT NOT NULL DEFAULT '',
    sucursal_id TEXT NOT NULL DEFAULT 'default'
);

CREATE INDEX IF NOT EXISTS idx_reparacion_items_reparacion_id ON reparacion_items(reparacion_id);
CREATE INDEX IF NOT EXISTS idx_reparacion_items_ultima_modificacion ON reparacion_items(ultima_modificacion);
CREATE INDEX IF NOT EXISTS idx_reparacion_items_licencia ON reparacion_items(licencia_key);

ALTER TABLE reparaciones ADD COLUMN IF NOT EXISTS fecha_fin_garantia BIGINT;

ALTER TABLE reparacion_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "reparacion_items_insert" ON reparacion_items
    FOR INSERT WITH CHECK (true);
CREATE POLICY "reparacion_items_select" ON reparacion_items
    FOR SELECT USING (true);
CREATE POLICY "reparacion_items_update" ON reparacion_items
    FOR UPDATE USING (true);
CREATE POLICY "reparacion_items_delete" ON reparacion_items
    FOR DELETE USING (true);
