/**
 * RealtimeSyncManager — Supabase Realtime (Phoenix WebSocket) para reflejar cambios Android al instante.
 * Si el WebSocket no está disponible o falla, el auto-sync por polling sigue funcionando como respaldo.
 */
const RealtimeSyncManager = {
    ws: null,
    ref: 1,
    heartbeat: null,
    reconnectTimer: null,
    lastTrigger: 0,
    started: false,
    tables: ['clientes', 'reparaciones', 'facturas', 'citas', 'reminders', 'proveedores', 'stock_items', 'stock_movements', 'stock_reservations', 'gastos', 'ingresos', 'caja_sessions', 'caja_movimientos', 'reclamaciones', 'fiscal_periods', 'users', 'sucursales', 'eventos_facturacion'],

    start() {
        if (this.started) return;
        if (typeof WebSocket === 'undefined' || !window.supabaseClient?.url) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        this.started = true;
        this.connect();
    },

    connect() {
        try {
            const base = String(window.supabaseClient.url || '').replace(/\/+$/, '');
            if (!base) return;
            const wsUrl = base.replace(/^http/i, 'ws') + `/realtime/v1/websocket?apikey=${encodeURIComponent(window.supabaseClient.anonKey || '')}&vsn=1.0.0`;
            this.ws = new WebSocket(wsUrl);
            this.ws.onopen = () => {
                this.tables.forEach((table, idx) => {
                    try {
                        this.ws.send(JSON.stringify({
                            topic: `realtime:public:${table}`,
                            event: 'phx_join',
                            payload: { config: { postgres_changes: [{ event: '*', schema: 'public', table }] } },
                            ref: String(++this.ref)
                        }));
                    } catch (_) {}
                });
                if (this.heartbeat) clearInterval(this.heartbeat);
                this.heartbeat = setInterval(() => {
                    try { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++this.ref) })); } catch (_) {}
                }, 25000);
            };
            this.ws.onmessage = (ev) => {
                try {
                    const msg = JSON.parse(ev.data);
                    const event = msg && msg.event;
                    if (event === 'postgres_changes' || event === 'INSERT' || event === 'UPDATE' || event === 'DELETE') {
                        this.triggerSync();
                    }
                } catch (_) {}
            };
            this.ws.onclose = () => {
                if (this.heartbeat) clearInterval(this.heartbeat);
                this.heartbeat = null;
                if (this.started) {
                    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
                    this.reconnectTimer = setTimeout(() => { this.connect(); }, 8000);
                }
            };
            this.ws.onerror = () => { try { this.ws.close(); } catch (_) {} };
        } catch (e) {
            console.warn('Realtime connect error:', e.message);
        }
    },

    triggerSync() {
        const now = Date.now();
        if (now - this.lastTrigger < 5000) return;
        this.lastTrigger = now;
        try {
            if (window.syncManager && !window.syncManager.isSyncing) {
                window.syncManager.sync(false, { silent: true }).catch(() => {});
            }
        } catch (_) {}
    },

    stop() {
        this.started = false;
        if (this.heartbeat) clearInterval(this.heartbeat);
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        try { if (this.ws) this.ws.close(); } catch (_) {}
        this.ws = null;
    }
};
window.RealtimeSyncManager = RealtimeSyncManager;
