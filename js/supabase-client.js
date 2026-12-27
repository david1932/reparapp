/**
 * Supabase Client Module
 * Conexión con el backend en la nube
 */

// Configuración de Supabase
// Credenciales del proyecto
const SUPABASE_CONFIG = {
    url: 'https://yihgvgsajrncsamkwjlq.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlpaGd2Z3NhanJuY3NhbWt3amxxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkwOTc0MzQsImV4cCI6MjA4NDY3MzQzNH0.BPeBsv2QRU_aWeO5jNWvcbh-66PpVNZ4OgVczEELMJA'
};

class SupabaseClient {
    constructor() {
        this.url = SUPABASE_CONFIG.url;
        this.anonKey = SUPABASE_CONFIG.anonKey;

        // Si ya hay configuración por defecto (hardcodeada), marcar como configurado
        if (this.url && this.anonKey) {
            this.isConfigured = true;
        } else {
            this.isConfigured = false;
        }
    }

    /**
     * Verifica si el cliente está configurado
     */
    checkConfiguration() {
        this.isConfigured = this.url !== '' && this.anonKey !== '';
        return this.isConfigured;
    }

    /**
     * Configura las credenciales de Supabase
     */
    configure(url, anonKey) {
        this.url = url;
        this.anonKey = anonKey;
        SUPABASE_CONFIG.url = url;
        SUPABASE_CONFIG.anonKey = anonKey;
        this.isConfigured = true;

        // Guardar en localStorage para persistencia
        localStorage.setItem('supabase_url', url);
        localStorage.setItem('supabase_key', anonKey);
    }

    /**
     * Carga configuración guardada
     */
    loadConfiguration() {
        const savedUrl = localStorage.getItem('supabase_url');
        const savedKey = localStorage.getItem('supabase_key');

        if (savedUrl && savedKey) {
            this.configure(savedUrl, savedKey);
            return true;
        }
        return false;
    }

    /**
     * Headers comunes para requests
     */
    getHeaders() {
        return {
            'apikey': this.anonKey,
            'Authorization': `Bearer ${this.anonKey}`,
            'Content-Type': 'application/json',
            'Prefer': 'return=representation'
        };
    }

    /**
     * Hace una petición al API de Supabase
     */
    async request(endpoint, options = {}) {
        if (!this.isConfigured) {
            throw new Error(i18n.t('err_supabase_not_configured'));
        }

        const url = `${this.url}/rest/v1/${endpoint}`;

        // Obtener token de sesión actual si existe
        const session = await this.getSession();
        const token = session?.access_token;

        const headers = {
            ...this.getHeaders(),
            ...options.headers
        };

        // Si hay token de usuario, usarlo en lugar de la anon key para RLS
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await fetch(url, {
            ...options,
            headers: headers
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`${i18n.t('err_api')}: ${response.status} - ${error}`);
        }

        // DELETE y algunos otros métodos pueden no devolver JSON
        const text = await response.text();
        return text ? JSON.parse(text) : null;
    }

    /**
     * Devuelve la clave de aislamiento del usuario: licencia de pago o trial:<uid>
     */
    async getTenantKey() {
        try {
            const lic = window.licenseManager && window.licenseManager.licenseData;
            if (lic && lic.licenseKey && !/^trial/i.test(String(lic.licenseKey).trim())) {
                return String(lic.licenseKey).trim();
            }
            const session = await this.getSession();
            const uid = session && session.user ? session.user.id : null;
            return uid ? `trial:${uid}` : '';
        } catch (_) { return ''; }
    }

    /**
     * Vincula la licencia de pago activada en este equipo al usuario autenticado
     * (el servidor escribe usuarios.licencia_key; necesario para RLS).
     */
    async linkLicenseToUser(licenseKey, hardwareId) {
        try {
            const cleanKey = String(licenseKey || '').trim();
            if (!this.isConfigured || !cleanKey || !hardwareId) return { success: false };
            const session = await this.getSession();
            const token = session && session.access_token;
            if (!token) return { success: false, error: 'no_session' };
            let sucursalId = null;
            try {
                if (typeof db !== 'undefined' && db && db.getConfig) sucursalId = await db.getConfig('sucursal_id');
            } catch (_) {}
            const response = await fetch(`${this.url}/functions/v1/license-gate/validate`, {
                method: 'POST',
                headers: {
                    'apikey': this.anonKey,
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ Key: cleanKey, HardwareId: hardwareId, SucursalId: sucursalId || undefined })
            });
            const data = await response.json().catch(() => ({}));
            return { success: !!response.ok && !!data.success, status: response.status, data };
        } catch (e) {
            return { success: false, error: e.message || String(e) };
        }
    }

    // ==================== AUTHENTICATION ====================

    /**
     * Iniciar sesión con email y contraseña
     */
    // ── Sesión cifrada con safeStorage (DPAPI) en el proceso principal ──
    _purgeLegacySessionKeys() {
        try {
            ['supabase_access_token','supabase_expires_in','supabase_expires_at','supabase_user','supabase_refresh_token']
                .forEach(k => localStorage.removeItem(k));
        } catch (_) {}
    }

    async _writeStoredSession(sess) {
        try {
            if (window.api?.secrets?.set) {
                await window.api.secrets.set('supabase_session', JSON.stringify(sess || {}));
                this._purgeLegacySessionKeys();
                return;
            }
            localStorage.setItem('supabase_access_token', sess.access_token);
            localStorage.setItem('supabase_expires_at', String(sess.expires_at || 0));
            localStorage.setItem('supabase_user', JSON.stringify(sess.user || null));
            if (sess.refresh_token) localStorage.setItem('supabase_refresh_token', sess.refresh_token);
        } catch (_) {}
    }

    async _readStoredSession() {
        try {
            if (window.api?.secrets?.get) {
                const raw = await window.api.secrets.get('supabase_session').catch(() => '');
                if (raw) {
                    try { return JSON.parse(raw); } catch (_) { return null; }
                }
            }
            const token = localStorage.getItem('supabase_access_token');
            if (token) {
                const legacy = {
                    access_token: token,
                    refresh_token: localStorage.getItem('supabase_refresh_token') || null,
                    expires_at: parseInt(localStorage.getItem('supabase_expires_at') || '0', 10) || 0,
                    user: JSON.parse(localStorage.getItem('supabase_user') || 'null')
                };
                await this._writeStoredSession(legacy);
                return legacy;
            }
        } catch (_) {}
        return null;
    }

    async signIn(email, password) {
        if (!this.isConfigured) throw new Error(i18n.t('err_supabase_not_configured'));

        const response = await fetch(`${this.url}/auth/v1/token?grant_type=password`, {
            method: 'POST',
            headers: {
                'apikey': this.anonKey,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ email, password })
        });

        const data = await response.json();
        if (!response.ok) throw new Error(data.error_description || data.msg || i18n.t('err_login'));

        await this.saveSession(data);
        return data;
    }

    /**
     * Registrarse con email y contraseña
     */
    async signUp(email, password) {
        if (!this.isConfigured) throw new Error(i18n.t('err_supabase_not_configured'));

        const response = await fetch(`${this.url}/auth/v1/signup`, {
            method: 'POST',
            headers: {
                'apikey': this.anonKey,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ email, password })
        });

        const data = await response.json();
        if (!response.ok) throw new Error(data.msg || data.error?.message || i18n.t('err_signup'));

        // Si autoconfirm está activado, guardamos sesión si viene
        if (data.access_token) {
            await this.saveSession(data);
        }

        return data;
    }

    /**
     * Cerrar sesión
     */
    async signOut() {
        if (!this.isConfigured) return;

        const storedSession = await this._readStoredSession();
        const token = storedSession?.access_token || '';
        if (token) {
            try {
                await fetch(`${this.url}/auth/v1/logout`, {
                    method: 'POST',
                    headers: {
                        'apikey': this.anonKey,
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    }
                });
            } catch (e) {
                console.error('Error logout:', e);
            }
        }

        await this.clearSession();
    }

    /**
     * Obtener usuario actual
     */
    async getUser() {
        const session = await this.getSession();
        return session?.user || null;
    }

    /**
     * Refresca el token JWT usando el refresh_token
     */
    async refreshSession() {
        const stored = await this._readStoredSession();
        const refreshToken = stored?.refresh_token;
        if (!refreshToken) {
            console.warn('⚠️ No refresh token available, clearing session');
            await this.clearSession();
            return null;
        }

        try {
            console.log('🔄 Refreshing expired JWT token...');
            const response = await fetch(`${this.url}/auth/v1/token?grant_type=refresh_token`, {
                method: 'POST',
                headers: {
                    'apikey': this.anonKey,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ refresh_token: refreshToken })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                console.error('❌ Token refresh failed:', response.status, errorData);
                await this.clearSession();
                return null;
            }

            const data = await response.json();
            if (data.access_token) {
                console.log('✅ Token refreshed successfully');
                if (!data.refresh_token && stored?.refresh_token) data.refresh_token = stored.refresh_token;
                await this.saveSession(data);
                return {
                    access_token: data.access_token,
                    user: data.user
                };
            }

            await this.clearSession();
            return null;
        } catch (e) {
            console.error('❌ Token refresh error:', e);
            await this.clearSession();
            return null;
        }
    }

    /**
     * Obtener sesión actual (valida expiración, auto-refresca si es necesario)
     */
    async getSession() {
        const stored = await this._readStoredSession();
        if (!stored || !stored.access_token) return null;

        const expiresAt = Number(stored.expires_at || 0);
        const now = Date.now() / 1000;
        if (expiresAt && now > expiresAt - 60) {
            console.log('⏰ Token expired or expiring soon, attempting refresh...');
            return await this.refreshSession();
        }

        return {
            access_token: stored.access_token,
            user: stored.user || null
        };
    }

    async saveSession(data) {
        if (!data || !data.access_token) return;
        const prev = await this._readStoredSession().catch(() => null);
        const sess = {
            access_token: data.access_token,
            refresh_token: data.refresh_token || prev?.refresh_token || null,
            expires_at: Math.floor(Date.now() / 1000) + (Number(data.expires_in) || 3600),
            user: data.user || prev?.user || null
        };
        await this._writeStoredSession(sess);
    }

    async clearSession() {
        await this._writeStoredSession({});
        this._purgeLegacySessionKeys();
    }

    // ==================== CLIENTES ====================

    /**
     * Obtiene todos los clientes
     */
    async getClientes() {
        return this.request('clientes?select=*');
    }

    buildLicenseFilter(licenseKey) {
        if (!licenseKey) return '';
        const keys = new Set([licenseKey]);
        const clauses = Array.from(keys).map(k => `licencia_key.eq.${encodeURIComponent(k)}`);
        clauses.push('licencia_key.is.null');
        return `&or=(${clauses.join(',')})`;
    }

    async getClientesModifiedAfter(timestamp, licenseKey = '') {
        let query = `clientes?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) {
            query += this.buildLicenseFilter(licenseKey);
        }
        return this.request(query);
    }

    /**
     * Obtiene un cliente por ID
     */
    async getCliente(id) {
        const result = await this.request(`clientes?id=eq.${id}`);
        return result[0] || null;
    }

    /**
     * Crea un cliente
     */
    async createCliente(cliente) {
        const result = await this.request('clientes', {
            method: 'POST',
            body: JSON.stringify(cliente)
        });
        return result[0];
    }

    /**
     * Actualiza un cliente
     */
    async updateCliente(id, cliente) {
        const result = await this.request(`clientes?id=eq.${id}`, {
            method: 'PATCH',
            body: JSON.stringify(cliente)
        });
        return result[0];
    }

    /**
     * Upsert cliente (crear o actualizar)
     * Fallback: Si el POST falla por RLS, intenta PATCH
     */
    async upsertCliente(cliente) {
        try {
            const result = await this.request('clientes', {
                method: 'POST',
                headers: {
                    'Prefer': 'resolution=merge-duplicates,return=representation'
                },
                body: JSON.stringify(cliente)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security') || error.message.includes('401') || error.message.includes('403'))) {
                console.warn('⚠️ Upsert cliente failed (RLS), falling back to PATCH for id:', cliente.id);
                const patchData = { ...cliente };
                delete patchData.id;
                const result = await this.request(`clientes?id=eq.${cliente.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
                return result ? result[0] : null;
            }
            throw error;
        }
    }

    /**
     * Elimina un cliente
     */
    async deleteCliente(id) {
        await this.request(`clientes?id=eq.${id}`, {
            method: 'DELETE'
        });
        return true;
    }

    // ==================== REPARACIONES ====================

    /**
     * Obtiene todas las reparaciones
     */
    async getReparaciones() {
        return this.request('reparaciones?select=*');
    }

    async getReparacionesModifiedAfter(timestamp, licenseKey = '') {
        let query = `reparaciones?select=*`;
        if (timestamp > 0) {
            query += `&ultima_modificacion=gt.${timestamp}`;
        }
        if (licenseKey) {
            query += this.buildLicenseFilter(licenseKey);
        }
        return this.request(query);
    }

    /**
     * Obtiene una reparación por ID
     */
    async getReparacion(id) {
        const result = await this.request(`reparaciones?id=eq.${id}`);
        return result[0] || null;
    }

    /**
     * Obtiene reparaciones por cliente
     */
    async getReparacionesByCliente(clienteId) {
        return this.request(`reparaciones?cliente_id=eq.${clienteId}`);
    }

    /**
     * Crea una reparación
     */
    async createReparacion(reparacion) {
        const result = await this.request('reparaciones', {
            method: 'POST',
            body: JSON.stringify(reparacion)
        });
        return result[0];
    }

    /**
     * Actualiza una reparación
     */
    async updateReparacion(id, reparacion) {
        const result = await this.request(`reparaciones?id=eq.${id}`, {
            method: 'PATCH',
            body: JSON.stringify(reparacion)
        });
        return result[0];
    }

    /**
     * Upsert reparación (crear o actualizar)
     * Fallback: Si el POST falla por RLS, intenta PATCH
     */
    async upsertReparacion(reparacion) {
        try {
            const result = await this.request('reparaciones', {
                method: 'POST',
                headers: {
                    'Prefer': 'resolution=merge-duplicates,return=representation'
                },
                body: JSON.stringify(reparacion)
            });
            return result ? result[0] : null;
        } catch (error) {
            // Si falla por RLS (401/403) o conflicto, intentar PATCH
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security') || error.message.includes('401') || error.message.includes('403'))) {
                console.warn('⚠️ Upsert failed (RLS), falling back to PATCH for id:', reparacion.id);
                const patchData = { ...reparacion };
                delete patchData.id; // No enviar id en el body del PATCH
                const result = await this.request(`reparaciones?id=eq.${reparacion.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
                return result ? result[0] : null;
            }
            throw error; // Re-throw si es otro tipo de error
        }
    }

    /**
     * Elimina una reparación
     */
    async deleteReparacion(id) {
        await this.request(`reparaciones?id=eq.${id}`, {
            method: 'DELETE'
        });
        return true;
    }

    // ==================== TEST CONNECTION ====================

    /**
     * Prueba la conexión con Supabase
     */
    async testConnection() {
        try {
            await this.request('clientes?limit=1');
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    // ==================== FACTURAS ====================

    /**
     * Obtiene todas las facturas
     */
    async getFacturas() {
        return this.request('facturas?select=*');
    }

    async getFacturasModifiedAfter(timestamp, licenseKey = '') {
        let query = `facturas?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertFactura(factura) {
        try {
            const result = await this.request('facturas', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(factura)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security') || error.message.includes('401') || error.message.includes('403'))) {
                const patchData = { ...factura };
                delete patchData.id;
                const result = await this.request(`facturas?id=eq.${factura.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
                return result ? result[0] : null;
            }
            throw error;
        }
    }

    /**
     * Obtiene una factura por ID
     */
    async getFactura(id) {
        const result = await this.request(`facturas?id=eq.${id}`);
        return result[0] || null;
    }

    /**
     * Crea una factura
     */
    async createFactura(factura) {
        const result = await this.request('facturas', {
            method: 'POST',
            body: JSON.stringify(factura)
        });
        return result[0];
    }

    /**
     * Actualiza una factura
     */
    async updateFactura(id, factura) {
        const result = await this.request(`facturas?id=eq.${id}`, {
            method: 'PATCH',
            body: JSON.stringify(factura)
        });
        return result[0];
    }

    /**
     * Elimina una factura
     */
    async deleteFactura(id) {
        await this.request(`facturas?id=eq.${id}`, {
            method: 'DELETE'
        });
        return true;
    }

    // ==================== SUCURSALES ====================

    async getSucursales(licenseKey) {
        return this.request(`sucursales?licencia_key=eq.${licenseKey}&select=*`);
    }

    async upsertSucursal(sucursal) {
        try {
            const result = await this.request('sucursales', {
                method: 'POST',
                headers: {
                    'Prefer': 'resolution=merge-duplicates,return=representation'
                },
                body: JSON.stringify(sucursal)
            });
            return result ? result[0] : null;
        } catch (error) {
            console.warn('⚠️ Upsert sucursal failed, falling back to PATCH', error);
            const patchData = { ...sucursal };
            delete patchData.id;
            const result = await this.request(`sucursales?id=eq.${sucursal.id}`, {
                method: 'PATCH',
                body: JSON.stringify(patchData)
            });
            return result ? result[0] : null;
        }
    }

    async deleteSucursal(id) {
        try {
            await this.request(`sucursales?id=eq.${id}`, {
                method: 'DELETE'
            });
            return true;
        } catch (e) {
            console.error('Failed to delete sucursal from cloud:', e);
            return false;
        }
    }

    // ==================== APP_CONFIG (configuración global por licencia) ====================

    async getAppConfig(licenseKey) {
        if (!licenseKey) return null;
        try {
            const rows = await this.request(`app_config?licencia_key=eq.${encodeURIComponent(licenseKey)}&select=*`);
            return Array.isArray(rows) && rows.length ? rows[0] : null;
        } catch (e) {
            console.warn('getAppConfig error:', e);
            return null;
        }
    }

    async saveAppConfig(licenseKey, prefs) {
        if (!licenseKey) return null;
        const payload = {
            licencia_key: licenseKey,
            prefs: prefs || {},
            updated_at: Date.now()
        };
        try {
            const result = await this.request('app_config', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(payload)
            });
            return result ? result[0] : null;
        } catch (e) {
            console.warn('saveAppConfig error:', e);
            return null;
        }
    }

    async getCloudStatus(licenseKey, sucursalId) {
        const result = {};
        const tables = [
            'clientes', 'reparaciones', 'facturas', 'reminders', 'citas',
            'gastos', 'ingresos', 'stock_items', 'stock_movements', 'proveedores',
            'caja_sessions', 'caja_movimientos', 'users', 'fiscal_periods', 'stock_reservations'
        ];
        if (!licenseKey || !sucursalId) return result;
        await Promise.all(tables.map(async (table) => {
            try {
                const rows = await this.request(
                    `${table}?licencia_key=eq.${encodeURIComponent(licenseKey)}&sucursal_id=eq.${encodeURIComponent(sucursalId)}&select=id`
                );
                result[table] = Array.isArray(rows) ? rows.length : 0;
            } catch (e) {
                result[table] = 0;
            }
        }));
        return result;
    }

    // ==================== CAJA SESSIONS ====================

    async getCajaSessionsModifiedAfter(timestamp, licenseKey = '') {
        let query = `caja_sessions?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertCajaSession(session) {
        try {
            const result = await this.request('caja_sessions', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(session)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...session };
                delete patchData.id;
                return this.request(`caja_sessions?id=eq.${session.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteCajaSession(id) {
        return this.request(`caja_sessions?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== CAJA MOVIMIENTOS ====================

    async getCajaMovimientosModifiedAfter(timestamp, licenseKey = '') {
        let query = `caja_movimientos?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertCajaMovimiento(mov) {
        try {
            const result = await this.request('caja_movimientos', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(mov)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...mov };
                delete patchData.id;
                return this.request(`caja_movimientos?id=eq.${mov.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteCajaMovimiento(id) {
        return this.request(`caja_movimientos?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== PRODUCTS (STOCK ITEMS) ====================

    async getProductsModifiedAfter(timestamp, licenseKey = '') {
        let query = `stock_items?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        try {
            return await this.request(query);
        } catch (err) {
            console.warn('Error fetching stock_items from Supabase:', err);
            return [];
        }
    }

    async upsertProduct(product) {
        try {
            const result = await this.request('stock_items', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(product)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...product };
                delete patchData.id;
                return this.request(`stock_items?id=eq.${product.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteProduct(id) {
        return this.request(`stock_items?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== GASTOS ====================

    async getGastosModifiedAfter(timestamp, licenseKey = '') {
        let query = `gastos?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertGasto(gasto) {
        try {
            const result = await this.request('gastos', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(gasto)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...gasto };
                delete patchData.id;
                return this.request(`gastos?id=eq.${gasto.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteGasto(id) {
        return this.request(`gastos?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== INGRESOS EXTRA ====================

    async getIngresosExtraModifiedAfter(timestamp, licenseKey = '') {
        let query = `ingresos?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertIngresoExtra(ingreso) {
        try {
            const result = await this.request('ingresos', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(ingreso)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...ingreso };
                delete patchData.id;
                return this.request(`ingresos?id=eq.${ingreso.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteIngresoExtra(id) {
        return this.request(`ingresos?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== PROVEEDORES ====================

    async getProveedoresModifiedAfter(timestamp, licenseKey = '') {
        let query = `proveedores?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertProveedor(proveedor) {
        try {
            const result = await this.request('proveedores', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(proveedor)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...proveedor };
                delete patchData.id;
                return this.request(`proveedores?id=eq.${proveedor.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteProveedor(id) {
        return this.request(`proveedores?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== RECORDATORIOS ====================

    async getRecordatoriosModifiedAfter(timestamp, licenseKey = '') {
        let query = `reminders?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertRecordatorio(recordatorio) {
        try {
            const result = await this.request('reminders', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(recordatorio)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...recordatorio };
                delete patchData.id;
                return this.request(`reminders?id=eq.${recordatorio.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteRecordatorio(id) {
        return this.request(`reminders?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== STOCK MOVEMENTS ====================

    async getStockMovementsModifiedAfter(timestamp, licenseKey = '') {
        let query = `stock_movements?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertStockMovement(movement) {
        try {
            const result = await this.request('stock_movements', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(movement)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...movement };
                delete patchData.id;
                return this.request(`stock_movements?id=eq.${movement.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteStockMovement(id) {
        return this.request(`stock_movements?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== STOCK RESERVATIONS ====================

    async getStockReservationsModifiedAfter(timestamp, licenseKey = '') {
        let query = `stock_reservations?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertStockReservation(reservation) {
        try {
            const result = await this.request('stock_reservations', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(reservation)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...reservation };
                delete patchData.id;
                return this.request(`stock_reservations?id=eq.${reservation.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteStockReservation(id) {
        return this.request(`stock_reservations?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== PRESUPUESTOS ====================

    async getPresupuestosModifiedAfter(timestamp, licenseKey = '') {
        let query = `facturas?select=*&tipo_documento=eq.PRE`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertPresupuesto(presupuesto) {
        return this.upsertFactura(presupuesto);
    }

    async deletePresupuesto(id) {
        return this.request(`facturas?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== CITAS ====================

    async getCitasModifiedAfter(timestamp, licenseKey = '') {
        let query = `citas?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertCita(cita) {
        try {
            const result = await this.request('citas', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(cita)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...cita };
                delete patchData.id;
                return this.request(`citas?id=eq.${cita.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteCita(id) {
        return this.request(`citas?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== REPARACION ITEMS ====================

    async getReparacionItemsModifiedAfter(timestamp, licenseKey = '') {
        let query = `reparacion_items?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertReparacionItem(item) {
        try {
            const result = await this.request('reparacion_items', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(item)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...item };
                delete patchData.id;
                return this.request(`reparacion_items?id=eq.${item.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteReparacionItem(id) {
        return this.request(`reparacion_items?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== USERS (Staff sync) ====================

    async getUsersModifiedAfter(timestamp, licenseKey = '') {
        let query = `users?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertUser(user) {
        try {
            const result = await this.request('users', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(user)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...user };
                delete patchData.id;
                return this.request(`users?id=eq.${user.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteUser(id) {
        return this.request(`users?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== FISCAL PERIODS (carry-forward sync) ====================

    async getFiscalPeriodsModifiedAfter(timestamp, licenseKey = '') {
        let query = `fiscal_periods?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertFiscalPeriod(period) {
        try {
            const result = await this.request('fiscal_periods', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(period)
            });
            return result ? result[0] : null;
        } catch (error) {
            if (error.message && (error.message.includes('42501') || error.message.includes('row-level security'))) {
                const patchData = { ...period };
                delete patchData.id;
                return this.request(`fiscal_periods?id=eq.${period.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(patchData)
                });
            }
            throw error;
        }
    }

    async deleteFiscalPeriod(id) {
        return this.request(`fiscal_periods?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== RECLAMACIONES RMA ====================

    async getReclamacionesModifiedAfter(timestamp, licenseKey = '') {
        let query = `reclamaciones?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertReclamacion(reclamacion) {
        return this.request('reclamaciones', {
            method: 'POST',
            headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
            body: JSON.stringify(reclamacion)
        });
    }

    async deleteReclamacion(id) {
        return this.request(`reclamaciones?id=eq.${id}`, { method: 'DELETE' });
    }

    // ==================== EVENTOS FACTURACION (INSERT-ONLY) ====================

    async getEventosFacturacionModifiedAfter(timestamp, licenseKey = '') {
        let query = `eventos_facturacion?select=*`;
        if (timestamp > 0) query += `&ultima_modificacion=gt.${timestamp}`;
        if (licenseKey) query += this.buildLicenseFilter(licenseKey);
        return this.request(query);
    }

    async upsertEventoFacturacion(evento) {
        return this.request('eventos_facturacion', {
            method: 'POST',
            headers: { 'Prefer': 'resolution=ignore-duplicates,return=representation' },
            body: JSON.stringify(evento)
        });
    }
}

// Instancia global
window.supabaseClient = new SupabaseClient();
