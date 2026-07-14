-- COPIA Y PEGA ESTO EN EL "SQL EDITOR" DE SUPABASE
-- Migration v3: New entity tables for Windows parity (products, gastos, ingresos_extra, proveedores, recordatorios, stock_movements, presupuestos, citas)

-- ==================== PRODUCTS (STOCK ITEMS) ====================
CREATE TABLE IF NOT EXISTS products (
    id text PRIMARY KEY,
    nombre text DEFAULT '',
    descripcion text DEFAULT '',
    categoria text DEFAULT '',
    precio numeric DEFAULT 0,
    precioCompra numeric DEFAULT 0,
    stock numeric DEFAULT 0,
    stockMinimo numeric DEFAULT 0,
    proveedorId text DEFAULT '',
    codigoBarras text DEFAULT '',
    sucursal_id text DEFAULT 'default',
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_products_licencia ON products(licencia_key);
CREATE INDEX IF NOT EXISTS idx_products_categoria ON products(categoria);
CREATE INDEX IF NOT EXISTS idx_products_ultima_mod ON products(ultima_modificacion);
CREATE INDEX IF NOT EXISTS idx_products_sucursal ON products(sucursal_id);

-- ==================== GASTOS ====================
CREATE TABLE IF NOT EXISTS gastos (
    id text PRIMARY KEY,
    fecha text DEFAULT '',
    trimestre text DEFAULT '',
    anio integer DEFAULT 0,
    proveedor text DEFAULT '',
    nif text DEFAULT '',
    concepto text DEFAULT '',
    categoria text DEFAULT '',
    deducible_irpf integer DEFAULT 0,
    base numeric DEFAULT 0,
    iva_rate numeric DEFAULT 0,
    iva_cuota numeric DEFAULT 0,
    total numeric DEFAULT 0,
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_gastos_licencia ON gastos(licencia_key);
CREATE INDEX IF NOT EXISTS idx_gastos_fecha ON gastos(fecha);
CREATE INDEX IF NOT EXISTS idx_gastos_trimestre ON gastos(trimestre);
CREATE INDEX IF NOT EXISTS idx_gastos_ultima_mod ON gastos(ultima_modificacion);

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
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_ingresos_extra_licencia ON ingresos_extra(licencia_key);
CREATE INDEX IF NOT EXISTS idx_ingresos_extra_fecha ON ingresos_extra(fecha);
CREATE INDEX IF NOT EXISTS idx_ingresos_extra_trimestre ON ingresos_extra(trimestre);
CREATE INDEX IF NOT EXISTS idx_ingresos_extra_ultima_mod ON ingresos_extra(ultima_modificacion);

-- ==================== PROVEEDORES ====================
CREATE TABLE IF NOT EXISTS proveedores (
    id text PRIMARY KEY,
    nombre text DEFAULT '',
    contacto text DEFAULT '',
    telefono text DEFAULT '',
    email text DEFAULT '',
    direccion text DEFAULT '',
    notas text DEFAULT '',
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_proveedores_licencia ON proveedores(licencia_key);
CREATE INDEX IF NOT EXISTS idx_proveedores_nombre ON proveedores(nombre);
CREATE INDEX IF NOT EXISTS idx_proveedores_ultima_mod ON proveedores(ultima_modificacion);

-- ==================== RECORDATORIOS ====================
CREATE TABLE IF NOT EXISTS recordatorios (
    id text PRIMARY KEY,
    titulo text DEFAULT '',
    descripcion text DEFAULT '',
    fecha bigint DEFAULT 0,
    completado integer DEFAULT 0,
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_recordatorios_licencia ON recordatorios(licencia_key);
CREATE INDEX IF NOT EXISTS idx_recordatorios_fecha ON recordatorios(fecha);
CREATE INDEX IF NOT EXISTS idx_recordatorios_completado ON recordatorios(completado);
CREATE INDEX IF NOT EXISTS idx_recordatorios_ultima_mod ON recordatorios(ultima_modificacion);

-- ==================== STOCK MOVEMENTS ====================
CREATE TABLE IF NOT EXISTS stock_movements (
    id text PRIMARY KEY,
    productId text DEFAULT '',
    productoNombre text DEFAULT '',
    cantidad numeric DEFAULT 0,
    tipo text DEFAULT '',
    stockAnterior numeric DEFAULT 0,
    stockNuevo numeric DEFAULT 0,
    fecha bigint DEFAULT 0,
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_licencia ON stock_movements(licencia_key);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(productId);
CREATE INDEX IF NOT EXISTS idx_stock_movements_fecha ON stock_movements(fecha);
CREATE INDEX IF NOT EXISTS idx_stock_movements_tipo ON stock_movements(tipo);
CREATE INDEX IF NOT EXISTS idx_stock_movements_ultima_mod ON stock_movements(ultima_modificacion);

-- ==================== PRESUPUESTOS ====================
CREATE TABLE IF NOT EXISTS presupuestos (
    id text PRIMARY KEY,
    numero text DEFAULT '',
    clienteId text DEFAULT '',
    clienteNombre text DEFAULT '',
    fecha bigint DEFAULT 0,
    lineas jsonb DEFAULT '[]'::jsonb,
    total numeric DEFAULT 0,
    validez text DEFAULT '',
    notas text DEFAULT '',
    estado text DEFAULT 'pendiente',
    sucursal_id text DEFAULT 'default',
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_presupuestos_licencia ON presupuestos(licencia_key);
CREATE INDEX IF NOT EXISTS idx_presupuestos_cliente ON presupuestos(clienteId);
CREATE INDEX IF NOT EXISTS idx_presupuestos_fecha ON presupuestos(fecha);
CREATE INDEX IF NOT EXISTS idx_presupuestos_estado ON presupuestos(estado);
CREATE INDEX IF NOT EXISTS idx_presupuestos_numero ON presupuestos(numero);
CREATE INDEX IF NOT EXISTS idx_presupuestos_ultima_mod ON presupuestos(ultima_modificacion);
CREATE INDEX IF NOT EXISTS idx_presupuestos_sucursal ON presupuestos(sucursal_id);

-- ==================== CITAS ====================
CREATE TABLE IF NOT EXISTS citas (
    id text PRIMARY KEY,
    cliente_nombre text DEFAULT '',
    cliente_id text DEFAULT '',
    fecha text DEFAULT '',
    hora text DEFAULT '',
    motivo text DEFAULT '',
    notas text DEFAULT '',
    estado text DEFAULT 'pendiente',
    sucursal_id text DEFAULT 'default',
    licencia_key text,
    user_id text DEFAULT '',
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);
CREATE INDEX IF NOT EXISTS idx_citas_licencia ON citas(licencia_key);
CREATE INDEX IF NOT EXISTS idx_citas_fecha ON citas(fecha);
CREATE INDEX IF NOT EXISTS idx_citas_cliente ON citas(cliente_id);
CREATE INDEX IF NOT EXISTS idx_citas_estado ON citas(estado);
CREATE INDEX IF NOT EXISTS idx_citas_ultima_mod ON citas(ultima_modificacion);
CREATE INDEX IF NOT EXISTS idx_citas_sucursal ON citas(sucursal_id);

-- ==================== ENABLE ROW LEVEL SECURITY ====================
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE gastos ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingresos_extra ENABLE ROW LEVEL SECURITY;
ALTER TABLE proveedores ENABLE ROW LEVEL SECURITY;
ALTER TABLE recordatorios ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE presupuestos ENABLE ROW LEVEL SECURITY;
ALTER TABLE citas ENABLE ROW LEVEL SECURITY;

-- ==================== RLS POLICIES (public access for sync) ====================
CREATE POLICY "Public Access products" ON products FOR SELECT USING (true);
CREATE POLICY "Public Insert products" ON products FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update products" ON products FOR UPDATE USING (true);
CREATE POLICY "Public Delete products" ON products FOR DELETE USING (true);

CREATE POLICY "Public Access gastos" ON gastos FOR SELECT USING (true);
CREATE POLICY "Public Insert gastos" ON gastos FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update gastos" ON gastos FOR UPDATE USING (true);
CREATE POLICY "Public Delete gastos" ON gastos FOR DELETE USING (true);

CREATE POLICY "Public Access ingresos_extra" ON ingresos_extra FOR SELECT USING (true);
CREATE POLICY "Public Insert ingresos_extra" ON ingresos_extra FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update ingresos_extra" ON ingresos_extra FOR UPDATE USING (true);
CREATE POLICY "Public Delete ingresos_extra" ON ingresos_extra FOR DELETE USING (true);

CREATE POLICY "Public Access proveedores" ON proveedores FOR SELECT USING (true);
CREATE POLICY "Public Insert proveedores" ON proveedores FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update proveedores" ON proveedores FOR UPDATE USING (true);
CREATE POLICY "Public Delete proveedores" ON proveedores FOR DELETE USING (true);

CREATE POLICY "Public Access recordatorios" ON recordatorios FOR SELECT USING (true);
CREATE POLICY "Public Insert recordatorios" ON recordatorios FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update recordatorios" ON recordatorios FOR UPDATE USING (true);
CREATE POLICY "Public Delete recordatorios" ON recordatorios FOR DELETE USING (true);

CREATE POLICY "Public Access stock_movements" ON stock_movements FOR SELECT USING (true);
CREATE POLICY "Public Insert stock_movements" ON stock_movements FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update stock_movements" ON stock_movements FOR UPDATE USING (true);
CREATE POLICY "Public Delete stock_movements" ON stock_movements FOR DELETE USING (true);

CREATE POLICY "Public Access presupuestos" ON presupuestos FOR SELECT USING (true);
CREATE POLICY "Public Insert presupuestos" ON presupuestos FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update presupuestos" ON presupuestos FOR UPDATE USING (true);
CREATE POLICY "Public Delete presupuestos" ON presupuestos FOR DELETE USING (true);

CREATE POLICY "Public Access citas" ON citas FOR SELECT USING (true);
CREATE POLICY "Public Insert citas" ON citas FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update citas" ON citas FOR UPDATE USING (true);
CREATE POLICY "Public Delete citas" ON citas FOR DELETE USING (true);
