-- COPIA Y PEGA ESTO EN EL "SQL EDITOR" DE SUPABASE
-- Crear tabla caja_sessions
CREATE TABLE IF NOT EXISTS caja_sessions (
    id text PRIMARY KEY,
    fechaApertura bigint,
    fechaCierre bigint,
    saldoInicial numeric DEFAULT 0,
    saldoFinalEsperado numeric DEFAULT 0,
    saldoFinalReal numeric DEFAULT 0,
    diferencia numeric DEFAULT 0,
    estado text DEFAULT 'ABIERTA',
    notaCierre text DEFAULT '',
    sucursalId text DEFAULT 'default',
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);

-- Crear tabla caja_movimientos
CREATE TABLE IF NOT EXISTS caja_movimientos (
    id text PRIMARY KEY,
    sesionId text,
    tipo text,
    cantidad numeric DEFAULT 0,
    concepto text DEFAULT '',
    fecha bigint,
    sucursalId text DEFAULT 'default',
    licencia_key text,
    deleted integer DEFAULT 0,
    ultima_modificacion bigint
);

-- Índices para consultas eficientes
CREATE INDEX IF NOT EXISTS idx_caja_sessions_licencia ON caja_sessions(licencia_key);
CREATE INDEX IF NOT EXISTS idx_caja_sessions_estado ON caja_sessions(estado);
CREATE INDEX IF NOT EXISTS idx_caja_sessions_ultima_mod ON caja_sessions(ultima_modificacion);
CREATE INDEX IF NOT EXISTS idx_caja_movimientos_sesion ON caja_movimientos(sesionId);
CREATE INDEX IF NOT EXISTS idx_caja_movimientos_licencia ON caja_movimientos(licencia_key);
CREATE INDEX IF NOT EXISTS idx_caja_movimientos_ultima_mod ON caja_movimientos(ultima_modificacion);

-- Habilitar RLS
ALTER TABLE caja_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE caja_movimientos ENABLE ROW LEVEL SECURITY;

-- Políticas de acceso público (para sync con licencia)
CREATE POLICY "Public Access caja_sessions" ON caja_sessions FOR SELECT USING (true);
CREATE POLICY "Public Insert caja_sessions" ON caja_sessions FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update caja_sessions" ON caja_sessions FOR UPDATE USING (true);
CREATE POLICY "Public Access caja_movimientos" ON caja_movimientos FOR SELECT USING (true);
CREATE POLICY "Public Insert caja_movimientos" ON caja_movimientos FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update caja_movimientos" ON caja_movimientos FOR UPDATE USING (true);
