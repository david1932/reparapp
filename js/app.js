/**
 * Main Application Module
 * Punto de entrada y coordinación general
 */

// Oculta la UI normal desde el primer instante si el asistente va a mostrarse
// (primera instalación, sesión de rescate o ?wizard=1 / force_setup_wizard),
// evitando que se vea la app normal antes de que aparezca el wizard.
(function markWizardPending() {
    try {
        const params = new URLSearchParams(window.location.search || '');
        const forced = params.get('wizard') === '1' || localStorage.getItem('force_setup_wizard') === '1';
        let rescue = false;
        const session = localStorage.getItem('employee_session');
        if (session) {
            try {
                const u = JSON.parse(session);
                rescue = u.nombre === 'Jefe (Rescate)' && u.pin === '1234';
            } catch (_) { /* noop */ }
        }
        const done = localStorage.getItem('onboarding_completed') === 'true';
        if (forced || rescue || !done) {
            document.documentElement.classList.add('wizard-pending');
        }
    } catch (_) { /* noop */ }
})();

class App {
    constructor() {
        this.deleteCallback = null;
    }

    /**
     * Inicializa la aplicación
     */
    async init() {
        // --- ELECTRON BRIDGE FIX ---
        if (window.process && window.process.type === 'renderer') {
            try {
                const { shell } = require('electron');
                const originalOpen = window.open;
                window.open = function (url, target, features) {
                    if (url && (url.includes('whatsapp.com') || url.includes('wa.me'))) {
                        shell.openExternal(url);
                        return null;
                    }
                    return originalOpen(url, target, features);
                };
            } catch (e) { console.error('Electron bridge failed', e); }
        }

        // Inicializar i18n
        if (window.i18n) i18n.init();

        try {
            // Asegurar configuración de Supabase
            supabaseClient.loadConfiguration();

            // Inicializar base de datos
            await db.init();
            try { if (typeof db.migrateUserPins === 'function') await db.migrateUserPins(); } catch (e) { console.warn('migrateUserPins:', e.message); }

            // Cargar Moneda Global y Tasa de Impuestos
            window.app_currency = await db.getConfig('app_currency') || 'EUR';
            window.app_tax_rate = parseFloat(await db.getConfig('tax_iva')) || 21;
            window.app_tax_label = await db.getConfig('intl_tax_label') || 'IVA';
            window.whatsappAppMode = await db.getConfig('whatsapp_app') || 'web';
            window.buildWhatsAppUrl = function(phone, message) {
                const clean = String(phone || '').replace(/[^0-9+]/g, '').replace(/^\+/, '');
                const text = encodeURIComponent(String(message || ''));
                const mode = window.whatsappAppMode || 'web';
                if (mode === 'desktop') return `whatsapp://send?${clean ? 'phone=' + clean + '&' : ''}text=${text}`;
                if (mode === 'business') return `whatsapp-business://send?${clean ? 'phone=' + clean + '&' : ''}text=${text}`;
                return clean ? `https://wa.me/${clean}?text=${text}` : `https://wa.me/?text=${text}`;
            };
            window.openWhatsApp = function(phone, message) { window.open(window.buildWhatsAppUrl(phone, message), '_blank'); };

            // Aplicar Tema (Oscuro/Claro)
            await this.applyTheme();

            // Cargar color de acento guardado
            await this.loadAccentColor();

            // Aplicar tamaño de texto guardado (100%-120%)
            await this.applyTextScale();

            // VERIFICACIÓN DE LICENCIA
            if (window.licenseManager) {
                await licenseManager.init();
                this.setupLicenseHandlers();

                if (!licenseManager.isLicensed) {
                    if (licenseManager.isInTrial) {
                        this.showToast(`MODO PRUEBA: Tienes ${licenseManager.trialRemainingDays} días para activar ReparApp Premium.`, 'info');
                    } else {
                        // Trial agotado y sin licencia -> BLOQUEAR
                        const overlay = document.getElementById('license-overlay');
                        if (overlay) overlay.style.display = 'flex';
                    }
                }
            }

            // Mostrar el asistente cuanto antes si es primera instalación / rescate / forzado
            // (antes de las tareas lentas de sincronización y carga de UIs)
            await this.checkSetupWizard();

            // Inicializar sincronización local
            if (typeof fileSync !== 'undefined') {
                await fileSync.init();

                // Verificar si necesitamos reconectar (carpeta configurada pero sin permisos)
                if (fileSync.needsReconnect) {
                    this.showReconnectBanner();
                }
            }

            // Verificar si IndexedDB está vacía y hay backup disponible
            await this.checkAndRestoreFromBackup();

            // Inicializar sync manager
            await syncManager.init();
            this._startAutoSyncPolling();

            // Inicializar navegación
            await navigation.init();

            // Inicializar UIs con manejo de errores individual
            try { await authUI.init(); } catch (e) { console.error('Error init authUI', e); }
            try { clientsUI.init(); } catch (e) { console.error('Error init clientsUI', e); }
            try { repairsUI.init(); } catch (e) { console.error('Error init repairsUI', e); }
            try { invoicesUI.init(); } catch (e) { console.error('Error init invoicesUI', e); }
            try { inventoryUI.init(); } catch (e) { console.error('Error init inventoryUI', e); }
            try { settingsUI.init(); } catch (e) { console.error('Error init settingsUI', e); }
            try { if (window.sucursalesUI) await window.sucursalesUI.init(); } catch (e) { console.error('Error init sucursalesUI', e); }
            try { if (window.syncCenterUI) await window.syncCenterUI.init(); } catch (e) { console.error('Error init syncCenterUI', e); }
            try { if (window.managerUI) window.managerUI.init(); } catch (e) { console.error('Error init managerUI', e); }
            try { if (window.appointmentsUI) window.appointmentsUI.init(); } catch (e) { console.error('Error init appointmentsUI', e); }
            try { if (window.posUI) { await window.posUI.init(); await window.posUI.loadData(); } } catch (e) { console.error('Error init posUI', e); }
            try { if (window.ventasHistorialUI) window.ventasHistorialUI.init(); } catch (e) { console.error('Error init ventasHistorialUI', e); }
            try { if (window.reparacionesListasUI) window.reparacionesListasUI.init(); } catch (e) { console.error('Error init reparacionesListasUI', e); }
            try { if (window.cajaVivaUI) window.cajaVivaUI.render(); } catch (e) { console.error('Error init cajaVivaUI', e); }
            try { if (window.providersUI) await window.providersUI.init(); } catch (e) { console.error('Error init providersUI', e); }
            try { if (window.statsUI) await window.statsUI.init(); } catch (e) { console.error('Error init statsUI', e); }
            try { if (window.rmaUI) await window.rmaUI.init(); } catch (e) { console.error('Error init rmaUI', e); }
            try { if (window.aiUI) window.aiUI.init(); } catch (e) { console.error('Error init aiUI', e); }
            try { if (window.googleCalendar) await window.googleCalendar.init(); } catch (e) { console.error('Error init googleCalendar', e); }
            try { if (window.googleDriveManager) await window.googleDriveManager.init(); } catch (e) { console.error('Error init googleDriveManager', e); }
            try { if (window.BackgroundWorkers) await window.BackgroundWorkers.init(); } catch (e) { console.error('Error init BackgroundWorkers', e); }
            try { if (window.RealtimeSyncManager) window.RealtimeSyncManager.start(); } catch (e) { console.error('Error init RealtimeSyncManager', e); }

            // Actualizar estado de conexión Google en la UI
            try { if (window.settingsUI) window.settingsUI.updateCalendarUI(); } catch (e) { console.error('Error updateCalendarUI', e); }
            try { if (window.settingsUI) window.settingsUI.updateDriveUI(); } catch (e) { console.error('Error updateDriveUI', e); }

            // Renderizar dashboard inicial
            await this.renderDashboard();

            // Actualizar estado de sync
            syncManager.updateLastSyncDisplay();

            // ── Keep-Alive para evitar suspensión de Supabase (7 días sin actividad) ──
            this._startSupabaseKeepAlive();

            this.showToast('Aplicación lista', 'success');

            // ONE-TIME CLEANUP FOR UNWANTED SUCURSALES (Maracaibo/Principal)
            (async () => {
                const idsToDelete = [
                    '35d2c352-409b-4601-a959-5c9d88f07c05', // MaracaiboRepair
                    '6f66302b-1359-4879-b048-c93e519c9166',  // MaracaiboRepair with space
                    '2ef260d2-a919-48bb-9787-01bcf76ba51b',  // Sucursal Principal
                    '24fe7c9c-4735-453e-9bb8-4a6540920a8b',  // Duplicate REPARAL0
                    '161cfda2-f8d2-45cd-8744-08a88470a2e4',  // Duplicate REPARAL0
                    '3855d9b8-f048-4fdb-8c0d-f660517fa2b6',  // Duplicate REPARAL0
                    'ecf77f38-dcb8-456d-8bda-ce89d803625f'   // Duplicate Reparalo
                ];
                for (const id of idsToDelete) {
                    try {
                        console.log('One-time cleanup: Removing sucursal from Supabase:', id);
                        await supabaseClient.deleteSucursal(id);
                        
                        // Physically delete from IndexedDB
                        await new Promise((resolve, reject) => {
                            const transaction = db.db.transaction(['sucursales'], 'readwrite');
                            const store = transaction.objectStore('sucursales');
                            const request = store.delete(id);
                            request.onsuccess = () => resolve();
                            request.onerror = () => reject(request.error);
                        });
                        console.log('One-time cleanup: Successfully removed locally and remotely:', id);
                    } catch (e) {
                        console.error('One-time cleanup error for id ' + id + ':', e);
                    }
                }
                // ONE-TIME DEDUPLICATION FOR INVOICES IN LOCAL INDEXEDDB
                try {
                    console.log('One-time cleanup: Deduplicating local invoices...');
                    const facturas = await db.getAllFacturas();
                    for (const f of facturas) {
                        let lineas = f.lineas || f.items || [];
                        if (lineas.length > 0) {
                            const uniqueLineas = [];
                            const seen = new Set();
                            let duplicated = false;
                            for (const item of lineas) {
                                const concepto = String(item.concepto || item.description || '').trim();
                                const cantidad = Number(item.cantidad || item.quantity || 1);
                                const precio = Number(item.precio || item.unitPrice || 0);
                                const key = `${concepto}|${cantidad}|${precio}`;
                                if (seen.has(key)) {
                                    duplicated = true;
                                } else {
                                    seen.add(key);
                                    uniqueLineas.push(item);
                                }
                            }
                            if (duplicated) {
                                console.log(`One-time cleanup: Deduplicating local invoice ${f.numeroFactura || f.id}`);
                                f.lineas = uniqueLineas;
                                if (f.itemsJson) {
                                    f.itemsJson = JSON.stringify(uniqueLineas);
                                }
                                // Use a direct update to avoid calling syncManager again during startup
                                await new Promise((resolve, reject) => {
                                    const transaction = db.db.transaction(['facturas'], 'readwrite');
                                    const store = transaction.objectStore('facturas');
                                    const request = store.put(f);
                                    request.onsuccess = () => resolve();
                                    request.onerror = () => reject(request.error);
                                });
                            }
                        }
                    }
                    console.log('One-time cleanup: Local invoices deduplication completed.');
                } catch (e) {
                    console.error('One-time cleanup: Error deduplicating local invoices:', e);
                }

                // Refresh UI
                if (window.sucursalesUI) {
                    await window.sucursalesUI.renderBranchSwitcher();
                    await window.sucursalesUI.renderSucursalesList();
                }
            })();

        } catch (error) {
            console.error('Error initializing app:', error);
            this.showToast('Error al iniciar la aplicación: ' + error.message, 'error');
        } finally {
            // Always initialize listeners so the app is not dead
            try {
                this.progress = new ProgressUI();
                this.initGlobalListeners();
            } catch (e) {
                console.error('Error processing global listeners:', e);
            }
        }
    }

    /**
     * Sincronización periódica automática Windows ↔ Android (cada 15 s + al recuperar foco).
     * Evita solapamientos; SyncManager.sync ya ignora llamadas concurrentes.
     */
    _startAutoSyncPolling() {
        if (this._autoSyncTimer) clearInterval(this._autoSyncTimer);
        const trySync = () => {
            try {
                if (!window.syncManager || !window.supabaseClient) return;
                if (!window.supabaseClient.checkConfiguration()) return;
                if (!window.supabaseClient.isConfigured) return;
                if (!localStorage.getItem('supabase_access_token')) return;
                if (window.syncManager.isSyncing) return;
                window.syncManager.sync(false, { silent: true }).catch(e => console.warn('Auto-sync:', e && e.message ? e.message : e));
            } catch (e) { console.warn('Auto-sync error:', e); }
        };
        this._autoSyncTimer = setInterval(() => {
            if (document.visibilityState === 'hidden') return;
            trySync();
        }, 15000);
        window.addEventListener('focus', trySync, { passive: true });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') trySync();
        });
    }

    /**
     * Aplica el tema guardado (Oscuro o Claro)
     */
    async applyTextScale() {
        try {
            const raw = await db.getConfig('app_text_scale');
            const scale = Math.min(1.2, Math.max(1, parseFloat(raw) || 1));
            this.applyTextScaleValue(scale);
            const sel = document.getElementById('text-scale-select');
            if (sel) sel.value = String(scale);
        } catch (e) {
            console.error('Error applying text scale:', e);
        }
    }

    applyTextScaleValue(scale) {
        const s = Math.min(1.2, Math.max(1, Number(scale) || 1));
        document.documentElement.style.setProperty('--app-text-scale', String(s));
    }

    async setTextScale(value) {
        const scale = Math.min(1.2, Math.max(1, parseFloat(value) || 1));
        this.applyTextScaleValue(scale);
        try { await db.saveConfig('app_text_scale', String(scale)); } catch (e) { console.error(e); }
        const sel = document.getElementById('text-scale-select');
        if (sel) sel.value = String(scale);
    }

    async applyTheme() {
        try {
            const theme = await db.getConfig('app_theme') || 'dark';
            document.documentElement.classList.remove('light-theme', 'midnight-theme');
            if (theme === 'light') {
                document.documentElement.classList.add('light-theme');
            } else if (theme === 'midnight') {
                document.documentElement.classList.add('midnight-theme');
            }
            this.updateThemeUI(theme);
        } catch (e) {
            console.error('Error applying theme:', e);
        }
    }

    /**
     * Cambia el tema de la aplicación
     */
    async setTheme(theme) {
        document.documentElement.classList.remove('light-theme', 'midnight-theme');
        if (theme === 'light') {
            document.documentElement.classList.add('light-theme');
        } else if (theme === 'midnight') {
            document.documentElement.classList.add('midnight-theme');
        }

        await db.saveConfig('app_theme', theme);
        this.updateThemeUI(theme);

        // Actualizar meta theme-color para navegadores móviles
        const metaThemeColor = document.querySelector('meta[name="theme-color"]');
        if (metaThemeColor) {
            metaThemeColor.setAttribute('content', theme === 'light' ? '#f0f2f5' : (theme === 'midnight' ? '#050814' : '#000000'));
        }

        const themeNames = {
            'dark': 'Cyberpunk Neón',
            'midnight': 'Elegante Midnight',
            'light': 'Claro Profesional'
        };
        this.showToast(`Tema ${themeNames[theme] || theme} activado`, 'info');
    }

    /**
     * Actualiza la interfaz de selección de tema
     */
    updateThemeUI(theme) {
        const sel = document.getElementById('theme-select');
        if (sel) sel.value = theme;
    }

    async setAccentColor(color) {
        if (!color) return;

        const hexToRgba = (hex, alpha) => {
            let c = hex.replace('#', '').trim();
            if (c.length === 3) c = c.split('').map(x => x + x).join('');
            const num = parseInt(c, 16);
            if (isNaN(num)) return color;
            return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
        };

        const rgbaGlow = color.startsWith('#') ? hexToRgba(color, 0.4) : color;
        const rgbaBg = color.startsWith('#') ? hexToRgba(color, 0.08) : color;
        const rgbaHover = color.startsWith('#') ? hexToRgba(color, 0.18) : color;

        const root = document.documentElement;
        root.style.setProperty('--cyber-cyan', color);
        root.style.setProperty('--electric-blue', color);
        root.style.setProperty('--accent-color', color);
        root.style.setProperty('--theme-border', color);
        root.style.setProperty('--theme-border-glow', `0 0 12px ${rgbaGlow}`);
        root.style.setProperty('--theme-bg', rgbaBg);
        root.style.setProperty('--theme-hover', rgbaHover);
        root.style.setProperty('--border-glow', `0 0 10px ${rgbaGlow}`);
        root.style.setProperty('--glow-blue', `0 0 12px ${rgbaGlow}, 0 0 24px ${rgbaGlow}`);
        root.style.setProperty('--gradient-accent', `linear-gradient(135deg, ${color}, ${rgbaGlow})`);

        await db.saveConfig('accent_color', color);
        const sel = document.getElementById('theme-color-select');
        if (sel) sel.value = color;
    }

    async loadAccentColor() {
        const color = await db.getConfig('accent_color');
        if (color) await this.setAccentColor(color);
    }

    /**
     * Verifica si IndexedDB está vacía y hay datos de backup disponibles
     * Si es así, intenta restaurar automáticamente
     */
    async checkAndRestoreFromBackup() {
        if (typeof fileSync === 'undefined') return;

        try {
            // Verificar si hay datos en IndexedDB
            const stats = await db.getStats();
            const hasData = stats.totalClientes > 0 || stats.totalReparaciones > 0;

            if (hasData) {
                return;
            }

            // Si no tiene permisos, no podemos hacer nada automáticamente
            if (fileSync.needsReconnect) {
                return;
            }

            // Verificar si hay backup disponible
            if (!fileSync.isLinked) {
                return;
            }

            // Intentar cargar desde archivos
            const result = await fileSync.loadFromFiles();

            if (result.success && result.imported) {
                const total = result.imported.clientes + result.imported.reparaciones + result.imported.facturas;
                if (total > 0) {
                    this.showToast(`✅ Datos restaurados: ${result.imported.clientes} clientes, ${result.imported.reparaciones} reparaciones, ${result.imported.facturas} facturas`, 'success');
                }
            }
        } catch (error) {
            console.error('Error en checkAndRestoreFromBackup:', error);
        }
    }

    /**
     * Muestra un banner para reconectar la carpeta local
     */
    showReconnectBanner() {
        // Crear banner si no existe
        let banner = document.getElementById('reconnect-banner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'reconnect-banner';
            banner.className = 'reconnect-banner';
            banner.innerHTML = `
                <div class="reconnect-content">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                        <line x1="12" y1="9" x2="12" y2="13"></line>
                        <line x1="12" y1="17" x2="12.01" y2="17"></line>
                    </svg>
                    <span>La carpeta local necesita permisos. Haz clic para reconectar y recuperar tus datos.</span>
                    <button id="btn-reconnect-folder" class="btn-reconnect">Reconectar</button>
                    <button id="btn-dismiss-banner" class="btn-dismiss">×</button>
                </div>
            `;
            document.body.insertBefore(banner, document.body.firstChild);

            // Event listeners
            document.getElementById('btn-reconnect-folder').addEventListener('click', () => this.handleReconnect());
            document.getElementById('btn-dismiss-banner').addEventListener('click', () => banner.remove());
        }
    }

    /**
     * Configura los eventos de la pantalla de activación
     */
    setupLicenseHandlers() {
        const overlay = document.getElementById('license-overlay');
        const btn = document.getElementById('btn-activate');
        const inputName = document.getElementById('lic-name');
        const inputKey = document.getElementById('lic-key');
        const errorMsg = document.getElementById('lic-error');
        const fingerprintEl = document.getElementById('lic-fingerprint');
        const subtitleEl = overlay?.querySelector('[data-i18n="lic_subtitle"]');

        if (fingerprintEl && window.licenseManager) {
            fingerprintEl.textContent = licenseManager.fingerprint || 'GENERANDO...';

            // Si la licencia existe pero no es válida, es que ha expirado
            const stored = localStorage.getItem('app_license_data');
            if (stored && !licenseManager.isLicensed && subtitleEl) {
                subtitleEl.textContent = "TU LICENCIA ANUAL HA EXPIRADO. POR FAVOR, RENUÉVALA.";
                subtitleEl.style.color = "#f87171";
                subtitleEl.style.fontWeight = "bold";
            }
        }

        if (!btn) return; // Si no existe el overlay

        btn.addEventListener('click', async () => {
            const name = inputName.value;
            const key = inputKey.value;

            btn.textContent = i18n.t('wiz_verifying');
            btn.disabled = true;

            // Pequeño delay para UX (que parezca que procesa)
            await new Promise(r => setTimeout(r, 800));

            const result = await licenseManager.activate(name, key);
            if (result && result.success) {
                overlay.style.display = 'none';
                this.showInfoModal({
                    type: 'success',
                    title: i18n.t('app_activation_success_title'),
                    message: i18n.t('app_activation_success_msg').replace('{name}', name)
                });
            } else {
                errorMsg.style.display = 'block';
                if (result && result.error) {
                    errorMsg.innerText = result.error;
                }
                inputKey.style.borderColor = '#ef4444';
                inputKey.classList.add('shake');
                btn.textContent = i18n.t('wiz_retry');
                btn.disabled = false;
            }
        });
    }

    /**
     * Maneja la reconexión de la carpeta local
     */
    async handleReconnect() {
        if (typeof fileSync === 'undefined') return;

        try {
            // Solicitar permisos
            const granted = await fileSync.requestPermissionWithUI();

            if (granted) {
                // Ocultar banner
                document.getElementById('reconnect-banner')?.remove();

                // Intentar restaurar datos
                await this.checkAndRestoreFromBackup();

                // Refrescar vista
                await this.renderDashboard();
                navigation.refreshView(navigation.getCurrentView());

                this.showToast(i18n.t('app_reconnect_folder_success'), 'success');
            } else {
                this.showToast(i18n.t('app_reconnect_folder_error'), 'error');
            }
        } catch (error) {
            console.error('Error en handleReconnect:', error);
            this.showToast(i18n.t('toast_error') + ': ' + error.message, 'error');
        }
    }

    /**
     * Inicializa listeners globales
     */
    initGlobalListeners() {
        // Logout button (Global)
        const btnLogout = document.getElementById('btn-logout');
        if (btnLogout) {
            btnLogout.addEventListener('click', () => {
                if (window.authUI) {
                    window.authUI.handleLogout();
                } else if (typeof authUI !== 'undefined') {
                    authUI.handleLogout();
                } else {
                    this.showConfirm(
                        i18n.t('app_logout_confirm_title'),
                        i18n.t('app_logout_confirm_msg'),
                        () => location.reload()
                    );
                }
            });
        }
        // Guardar configuración Supabase
        document.getElementById('btn-save-config')?.addEventListener('click', async () => {
            const url = document.getElementById('supabase-url').value.trim();
            const key = document.getElementById('supabase-key').value.trim();

            if (!url || !key) {
                this.showToast('Introduce URL y Key', 'error');
                return;
            }

            const result = await syncManager.configureAndTest(url, key);
            if (result.success) {
                this.showToast('Conexión exitosa', 'success');
                document.getElementById('modal-config').classList.remove('active');
            } else {
                this.showToast('Error de conexión: ' + result.error, 'error');
            }
        });

        // Botón de sincronización (Desktop)
        document.getElementById('btn-sync')?.addEventListener('click', async () => {
            if (!syncManager.isAvailable()) {
                this.showConfigModal();
                return;
            }

            // AUTO-REPAIR: Asegurar integridad antes de sincronizar
            await this.repairDatabaseTimestamps();

            if (typeof this.progress !== 'undefined') this.progress.show('Sincronizando datos...');
            const result = await syncManager.sync();
            if (typeof this.progress !== 'undefined') this.progress.finish(result.message || result.summary);
            this.showToast(result.message || result.summary, result.success ? 'success' : 'error');

            if (result.success) {
                try {
                    // Always try to show info modal
                    const stats = result.stats || {};
                    const dl = stats.downloaded || { clientes: 0, reparaciones: 0, facturas: 0 };
                    const ul = stats.uploaded || { clientes: 0, reparaciones: 0, facturas: 0, errors: 0, skipped: 0 };
                    const errors = ul.errors || 0;

                    const hasErrors = errors > 0 || (ul.skipped || 0) > 0;

                    this.showInfoModal({
                        type: hasErrors ? 'warning' : 'success',
                        title: 'Sincronización Completada',
                        stats: {
                            '↓ Clientes descargados': dl.clientes || 0,
                            '↓ Reparaciones descargadas': dl.reparaciones || 0,
                            '↓ Facturas descargadas': dl.facturas || 0,
                            '↑ Clientes subidos': ul.clientes || 0,
                            '↑ Reparaciones subidas': ul.reparaciones || 0,
                            '↑ Facturas subidas': ul.facturas || 0,
                            ...(errors > 0 ? { '⚠️ Errores': errors } : {}),
                            ...((ul.skipped || 0) > 0 ? { '⚠️ Omitidos': ul.skipped } : {})
                        }
                    });
                } catch (e) {
                    console.error("Error showing sync modal:", e);
                    alert("Sync completed but error showing details: " + e.message);
                }
            }

            // Refrescar vista actual
            navigation.refreshView(navigation.getCurrentView());
        });

        // Botón de sincronización (Mobile)
        document.getElementById('btn-sync-mobile')?.addEventListener('click', async () => {
            if (!syncManager.isAvailable()) {
                this.showConfigModal();
                return;
            }
            const btn = document.getElementById('btn-sync-mobile');
            btn.classList.add('syncing');

            if (typeof this.progress !== 'undefined') this.progress.show('Sincronizando datos...');
            const result = await syncManager.sync();
            if (typeof this.progress !== 'undefined') this.progress.finish(result.message || result.summary);
            this.showToast(result.message || result.summary, result.success ? 'success' : 'error');

            btn.classList.remove('syncing');

            // Mostrar modal informativo con estadísticas
            if (result.success) {
                const stats = result.stats || {
                    downloaded: { clientes: 0, reparaciones: 0, facturas: 0 },
                    uploaded: { clientes: 0, reparaciones: 0, facturas: 0, errors: 0, skipped: 0 }
                };

                const dl = stats.downloaded;
                const ul = stats.uploaded;
                const errors = ul.errors || 0;

                const hasErrors = errors > 0 || ul.skipped > 0;
                this.showInfoModal({
                    type: hasErrors ? 'warning' : 'success',
                    title: 'Sincronización Completada',
                    stats: {
                        '↓ Clientes descargados': dl.clientes || 0,
                        '↓ Reparaciones descargadas': dl.reparaciones || 0,
                        '↓ Facturas descargadas': dl.facturas || 0,
                        '↑ Clientes subidos': ul.clientes || 0,
                        '↑ Reparaciones subidas': ul.reparaciones || 0,
                        '↑ Facturas subidas': ul.facturas || 0,
                        ...(errors > 0 ? { '⚠️ Errores': errors } : {}),
                        ...(ul.skipped > 0 ? { '⚠️ Omitidos': ul.skipped } : {})
                    }
                });
            }

            // Refrescar vista actual
            navigation.refreshView(navigation.getCurrentView());
        });

        // Botón de sincronización (Dashboard toolbar)
        document.getElementById('btn-sync-dashboard')?.addEventListener('click', async () => {
            if (!syncManager.isAvailable()) {
                this.showConfigModal();
                return;
            }
            const btn = document.getElementById('btn-sync-dashboard');
            btn.classList.add('syncing');
            await this.repairDatabaseTimestamps();
            if (typeof this.progress !== 'undefined') this.progress.show('Sincronizando datos...');
            const result = await syncManager.sync();
            btn.classList.remove('syncing');

            if (result.success) {
                // También sincronizar fotos con Drive
                if (typeof window.settingsUI !== 'undefined' && window.googleDriveManager?.accessToken) {
                    if (typeof this.progress !== 'undefined') this.progress.update(85, 'Sincronizando fotos con Drive...');
                    await window.settingsUI.handleDriveSyncAllRepairs();
                }
            }

            if (typeof this.progress !== 'undefined') this.progress.finish(result.message || result.summary);
            this.showToast(result.message || result.summary, result.success ? 'success' : 'error');

            if (result.success) {
                try {
                    const stats = result.stats || {};
                    const dl = stats.downloaded || { clientes: 0, reparaciones: 0, facturas: 0 };
                    const ul = stats.uploaded || { clientes: 0, reparaciones: 0, facturas: 0, errors: 0, skipped: 0 };
                    const errors = ul.errors || 0;
                    const hasErrors = errors > 0 || (ul.skipped || 0) > 0;
                    this.showInfoModal({
                        type: hasErrors ? 'warning' : 'success',
                        title: 'Sincronización Completada',
                        stats: {
                            '↓ Clientes descargados': dl.clientes || 0,
                            '↓ Reparaciones descargadas': dl.reparaciones || 0,
                            '↓ Facturas descargadas': dl.facturas || 0,
                            '↑ Clientes subidos': ul.clientes || 0,
                            '↑ Reparaciones subidas': ul.reparaciones || 0,
                            '↑ Facturas subidas': ul.facturas || 0,
                            ...(errors > 0 ? { '⚠️ Errores': errors } : {}),
                            ...((ul.skipped || 0) > 0 ? { '⚠️ Omitidos': ul.skipped } : {})
                        }
                    });
                } catch (e) {
                    console.error("Error showing sync modal:", e);
                }
            }
            navigation.refreshView(navigation.getCurrentView());
        });

        // Modal de confirmación de eliminación
        const btnConfirm = document.getElementById('btn-confirm-delete');
        if (btnConfirm) {
            btnConfirm.addEventListener('click', async () => {
                if (this.deleteCallback) {
                    try {
                        await this.deleteCallback();
                    } catch (e) {
                        console.error('Error executing delete callback:', e);
                        this.showToast('Error al eliminar', 'error');
                    } finally {
                        this.deleteCallback = null;
                        this.closeConfirmModal();
                    }
                } else {
                    this.closeConfirmModal();
                }
            });
        }

        // Cerrar modales al hacer clic fuera
        document.querySelectorAll('.modal-overlay').forEach(overlay => {
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) {
                    overlay.classList.remove('active');
                }
            });
        });

        // Cerrar modales con Escape
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                document.querySelectorAll('.modal-overlay.active').forEach(modal => {
                    modal.classList.remove('active');
                });
            }
        });

        // Cerrar modal confirm
        document.querySelectorAll('[data-close-modal="modal-confirm"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeConfirmModal());
        });

        // Dashboard View Mode Toggle
        document.querySelectorAll('#view-dashboard .view-mode-toggle button').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.classList.contains('mode-list') ? 'mode-list' :
                    btn.classList.contains('mode-small') ? 'mode-small' : 'mode-large';
                this.setDashboardViewMode(mode);
            });
        });

        // Restore saved dashboard view mode
        this.setDashboardViewMode(localStorage.getItem('dashboard-view-mode') || 'mode-large');
    }

    /**
     * REPARACIÓN DE EMERGENCIA
     * Recorre todos los datos y les asigna timestamp si no tienen,
     * y marca ultima_modificacion = ahora para forzar subida.
     */


    setDashboardViewMode(mode) {
        // Update grid class
        const grid = document.getElementById('dashboard-repairs');
        if (!grid) return;

        grid.classList.remove('mode-list', 'mode-small', 'mode-large');
        grid.classList.add(mode);

        // Update active button
        document.querySelectorAll('#view-dashboard .view-mode-toggle button').forEach(btn => {
            btn.classList.remove('active');
            if (btn.classList.contains(mode)) {
                btn.classList.add('active');
            }
        });

        // Save preference
        localStorage.setItem('dashboard-view-mode', mode);
    }

    /**
     * Renderiza el dashboard
     */
    async renderDashboard() {
        try {
            const stats = await db.getStats();

            // Actualizar estadísticas
            document.getElementById('stat-clientes').textContent = stats.totalClientes;
            document.getElementById('stat-reparaciones').textContent = stats.totalReparaciones;
            document.getElementById('stat-completadas').textContent = stats.completadas;
            document.getElementById('stat-citas-hoy').textContent = stats.totalCitasHoy;

            // Stats fila 2: Ventas Hoy, Caja, Pendientes
            const currencySymbol = await db.getConfig('currency_symbol') || '€';
            const ventasEl = document.getElementById('stat-ventas-hoy');
            if (ventasEl) ventasEl.textContent = stats.dailyRevenue.toFixed(2) + ' ' + currencySymbol;
            const cajaEl = document.getElementById('stat-caja');
            if (cajaEl) cajaEl.textContent = stats.currentCash.toFixed(2) + ' ' + currencySymbol;
            const pendEl = document.getElementById('stat-pendientes');
            if (pendEl) pendEl.textContent = stats.pendingRepairs;

            // Reparaciones recientes (últimos 7 días)
            try {
                let allReps = await db.getAllReparaciones();
                if (window.sucursalesUI) allReps = window.sucursalesUI.filterByBranch(allReps);
                const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
                const recentCount = allReps.filter(r => r.fecha_creacion >= sevenDaysAgo).length;
                const recentEl = document.getElementById('stat-recientes');
                if (recentEl) recentEl.textContent = recentCount;
            } catch (e) {
                console.warn('Error counting recent repairs:', e);
            }

            // Cargar citas próximas
            try {
                let citas = await db.getAllCitas();
                if (window.sucursalesUI) citas = window.sucursalesUI.filterByBranch(citas);
                const now = new Date();
                const todayStr = now.toISOString().split('T')[0];
                const upcoming = citas
                    .filter(c => c.fecha && c.fecha >= todayStr)
                    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.hora.localeCompare(b.hora))
                    .slice(0, 5);

                const list = document.getElementById('dash-citas-list');
                if (list) {
                    if (upcoming.length === 0) {
                        list.innerHTML = '<li style="text-align: center; color: var(--text-muted); font-size: 0.85rem; padding: 12px;">No hay citas próximas</li>';
                    } else {
                        const estadoMap = { pendiente: '#FFA726', confirmada: '#42A5F5', completada: '#4CAF50', cancelada: '#ef5350' };
                        const estadoLabels = { pendiente: 'Pendiente', confirmada: 'Confirmada', completada: 'Completada', cancelada: 'Cancelada' };
                        const estadoColor = (e) => estadoMap[e] || '#FFA726';
                        list.innerHTML = upcoming.map(c => {
                            const date = new Date(c.fecha + 'T' + (c.hora || '00:00'));
                            const isToday = c.fecha === todayStr;
                            const dayLabel = isToday ? 'Hoy' : date.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' });
                            const ec = estadoColor(c.estado);
                            return `
                                <li style="display: flex; align-items: center; gap: 10px; padding: 8px 4px; border-bottom: 1px solid var(--border-color); cursor: pointer;"
                                    onclick="appointmentsUI.openModal('${c.id}')">
                                    <span style="font-size: 0.75rem; color: var(--text-secondary); min-width: 65px; white-space: nowrap;">${dayLabel} ${c.hora || ''}</span>
                                    <span style="flex: 1; font-size: 0.85rem; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${this.escapeHtml(c.cliente_nombre)}</span>
                                    <span style="font-size: 0.75rem; color: var(--text-muted); flex-shrink:0;">${c.motivo ? this.escapeHtml(c.motivo.substring(0, 20)) : ''}</span>
                                    <span class="dash-cita-estado" style="background:${ec}22;color:${ec}">${estadoLabels[c.estado] || 'Pendiente'}</span>
                                </li>`;
                        }).join('');
                    }
                }
            } catch (e) {
                console.warn('Error loading citas for dashboard:', e);
            }

        } catch (error) {
            console.error('Error rendering dashboard:', error);
        }
    }

    /**
     * Muestra un toast de notificación
     */
    showToast(message, type = 'info') {
        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;

        const icons = {
            success: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>',
            error: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>',
            info: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>'
        };

        toast.innerHTML = `
            <span class="toast-icon">${icons[type] || icons.info}</span>
            <span>${message}</span>
        `;

        container.appendChild(toast);

        // Auto-remove después de 3 segundos
        setTimeout(() => {
            toast.style.animation = 'slideIn 0.3s ease reverse';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    /**
     * Formatea un precio según la moneda y el idioma actual
     */
    formatPrice(precio) {
        const currency = window.app_currency || 'EUR';
        try {
            return new Intl.NumberFormat(i18n.currentLocale || 'es-ES', {
                style: 'currency',
                currency: currency
            }).format(precio || 0);
        } catch (e) {
            // Fallback para códigos no válidos o errores
            return `${parseFloat(precio || 0).toFixed(2)} ${currency}`;
        }
    }

    /**
     * Muestra diálogo de confirmación genérico
     */
    showConfirm(title, message, onConfirm, onCancel = null) {
        const modal = document.getElementById('modal-confirm');
        if (!modal) {
            console.error('Modal confirm not found');
            return;
        }

        document.getElementById('confirm-title').textContent = title;
        document.getElementById('confirm-message').textContent = message;

        // Usar btn-confirm-ok para confirmar (coincide con el HTML)
        const btnConfirm = document.getElementById('btn-confirm-ok') || document.getElementById('btn-confirm-delete');
        if (!btnConfirm) {
            console.error('Confirm button not found');
            return;
        }

        // Limpiar listeners antiguos clonando el botón
        const newBtnConfirm = btnConfirm.cloneNode(true);
        btnConfirm.parentNode.replaceChild(newBtnConfirm, btnConfirm);

        newBtnConfirm.addEventListener('click', async () => {
            try {
                if (onConfirm) await onConfirm();
            } catch (error) {
                console.error('Error in confirm action:', error);
            } finally {
                this.closeConfirmModal();
                window.focus(); // Recuperar foco global
            }
        });

        // Usar btn-confirm-cancel (coincide con el HTML)
        const btnCancel = document.getElementById('btn-confirm-cancel') || modal.querySelector('[data-close-modal="modal-confirm"]');
        if (btnCancel) {
            const newBtnCancel = btnCancel.cloneNode(true);
            btnCancel.parentNode.replaceChild(newBtnCancel, btnCancel);

            newBtnCancel.addEventListener('click', () => {
                if (onCancel) onCancel();
                this.closeConfirmModal();
                window.focus();
            });
        }

        modal.classList.add('active');
    }

    /**
     * Muestra alerta personalizada
     */
    showAlert(title, message) {
        this.showConfirm(title, message, null);
        const btnCancel = document.querySelector('[data-close-modal="modal-confirm"]');
        if (btnCancel) btnCancel.style.display = 'none';

        // El botón de "Eliminar" (que será "Aceptar") debe cerrar normal
        const btnConfirm = document.getElementById('btn-confirm-delete');
        btnConfirm.textContent = 'Aceptar';
        btnConfirm.className = 'btn btn-primary';
    }

    /**
     * Muestra diálogo de confirmación genérico (acción primaria)
     */
    confirmAction(title, message, callback) {
        this.showConfirm(title, message, callback);
        const btnConfirm = document.getElementById('btn-confirm-ok') || document.getElementById('btn-confirm-delete');
        if (btnConfirm) {
            btnConfirm.textContent = 'Confirmar';
            btnConfirm.className = 'btn btn-primary';
        }
        const btnCancel = document.querySelector('[data-close-modal="modal-confirm"]');
        if (btnCancel) btnCancel.style.display = 'inline-flex';
    }

    /**
     * Muestra diálogo de confirmación para eliminar (retrocompatibilidad)
     */
    confirmDelete(title, message, callback) {
        this.showConfirm(title, message, callback);
        const btnConfirm = document.getElementById('btn-confirm-delete');
        btnConfirm.textContent = 'Eliminar';
        btnConfirm.className = 'btn btn-danger';
        const btnCancel = document.querySelector('[data-close-modal="modal-confirm"]');
        if (btnCancel) btnCancel.style.display = 'inline-flex';
    }

    /**
     * Muestra modal informativo visual mejorado
     * @param {Object} options - Opciones del modal
     * @param {string} options.type - 'success', 'error', 'warning', 'info'
     * @param {string} options.title - Título del modal
     * @param {string|string[]} options.message - Mensaje o array de mensajes para lista
     * @param {Object} options.stats - Objeto con estadísticas {label: value}
     */
    showInfoModal({ type = 'info', title = 'Información', message = '', stats = null }) {
        const modal = document.getElementById('modal-info');
        if (!modal) {
            // Fallback a alert si no existe el modal
            const text = Array.isArray(message) ? message.join('\n') : message;
            alert(title + '\n\n' + text);
            return;
        }

        const icons = {
            success: '✅',
            error: '❌',
            warning: '⚠️',
            info: 'ℹ️'
        };

        const colors = {
            success: { bg: 'linear-gradient(135deg, #10b981, #22c55e)', glow: 'rgba(16, 185, 129, 0.3)' },
            error: { bg: 'linear-gradient(135deg, #ef4444, #dc2626)', glow: 'rgba(239, 68, 68, 0.3)' },
            warning: { bg: 'linear-gradient(135deg, #f59e0b, #d97706)', glow: 'rgba(245, 158, 11, 0.3)' },
            info: { bg: 'linear-gradient(135deg, #3b82f6, #2563eb)', glow: 'rgba(59, 130, 246, 0.3)' }
        };

        const iconEl = document.getElementById('info-modal-icon');
        const titleEl = document.getElementById('info-modal-title');
        const contentEl = document.getElementById('info-modal-content');
        const btnOk = document.getElementById('info-modal-ok');

        // Configurar icono
        iconEl.textContent = icons[type] || icons.info;
        iconEl.style.background = colors[type]?.bg || colors.info.bg;
        iconEl.style.boxShadow = `0 8px 32px ${colors[type]?.glow || colors.info.glow}`;

        // Configurar título
        titleEl.textContent = title;

        // Configurar contenido
        let contentHTML = '';

        if (stats) {
            // Formato de estadísticas con iconos
            contentHTML = '<div class="info-stats-grid">';
            for (const [label, value] of Object.entries(stats)) {
                const icon = label.toLowerCase().includes('cliente') ? '👤' :
                    label.toLowerCase().includes('reparac') ? '🔧' :
                        label.toLowerCase().includes('factura') ? '📄' :
                            label.toLowerCase().includes('error') ? '⚠️' :
                                label.toLowerCase().includes('ok') ? '✅' : '📊';
                contentHTML += `
                    <div class="info-stat-item">
                        <span class="info-stat-icon">${icon}</span>
                        <span class="info-stat-label">${label}</span>
                        <span class="info-stat-value">${value}</span>
                    </div>`;
            }
            contentHTML += '</div>';
        } else if (Array.isArray(message)) {
            // Lista de items
            contentHTML = '<ul class="info-list">';
            message.forEach(item => {
                const isHeader = item.startsWith('↓') || item.startsWith('↑') || item.endsWith(':');
                if (isHeader) {
                    contentHTML += `<li class="info-list-header">${item}</li>`;
                } else {
                    contentHTML += `<li>${item}</li>`;
                }
            });
            contentHTML += '</ul>';
        } else {
            // Texto simple con soporte de saltos de línea
            contentHTML = `<p class="info-message">${message.replace(/\n/g, '<br>')}</p>`;
        }

        contentEl.innerHTML = contentHTML;

        // Configurar botón
        btnOk.style.background = colors[type]?.bg || colors.info.bg;
        btnOk.onclick = () => this.closeInfoModal();

        // Mostrar modal con animación
        modal.classList.add('active');

        // Animar icono
        iconEl.classList.remove('bounce');
        void iconEl.offsetWidth; // Trigger reflow
        iconEl.classList.add('bounce');
    }

    closeInfoModal() {
        const modal = document.getElementById('modal-info');
        if (modal) modal.classList.remove('active');
    }

    /**
     * Cierra el modal de confirmación
     */
    closeConfirmModal() {
        const modal = document.getElementById('modal-confirm');
        if (modal) modal.classList.remove('active');
    }

    /**
     * Muestra un prompt moderno con modal visual
     * @param {Object} options - Opciones del prompt
     * @param {string} options.title - Título del prompt
     * @param {string} options.message - Mensaje descriptivo
     * @param {string} options.placeholder - Placeholder del input
     * @param {string} options.defaultValue - Valor por defecto
     * @param {string} options.inputType - Tipo de input (text, password, number)
     * @param {string} options.icon - Emoji de icono
     * @returns {Promise<string|null>} - Valor ingresado o null si canceló
     */
    showPrompt({ title = 'Introduce un valor', message = '', placeholder = '', defaultValue = '', inputType = 'text', icon = '✏️' } = {}) {
        return new Promise((resolve) => {
            const modal = document.getElementById('modal-prompt');
            if (!modal) {
                // Fallback a prompt nativo
                const result = prompt(message || title, defaultValue);
                resolve(result);
                return;
            }

            const iconEl = document.getElementById('prompt-icon');
            const titleEl = document.getElementById('prompt-title');
            const messageEl = document.getElementById('prompt-message');
            const inputEl = document.getElementById('prompt-input');
            const btnOk = document.getElementById('btn-prompt-ok');
            const btnCancel = document.getElementById('btn-prompt-cancel');

            // Configurar contenido
            iconEl.textContent = icon;
            titleEl.textContent = title;
            messageEl.textContent = message;
            messageEl.style.display = message ? 'block' : 'none';
            inputEl.type = inputType;
            inputEl.placeholder = placeholder;
            inputEl.value = defaultValue;

            // Limpiar listeners anteriores clonando los botones
            const newBtnOk = btnOk.cloneNode(true);
            btnOk.parentNode.replaceChild(newBtnOk, btnOk);
            const newBtnCancel = btnCancel.cloneNode(true);
            btnCancel.parentNode.replaceChild(newBtnCancel, btnCancel);

            // Handler para confirmar
            const handleConfirm = () => {
                const value = document.getElementById('prompt-input').value;
                modal.classList.remove('active');
                resolve(value);
            };

            // Handler para cancelar
            const handleCancel = () => {
                modal.classList.remove('active');
                resolve(null);
            };

            newBtnOk.addEventListener('click', handleConfirm);
            newBtnCancel.addEventListener('click', handleCancel);

            // También permitir Enter para confirmar
            inputEl.onkeydown = (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    handleConfirm();
                } else if (e.key === 'Escape') {
                    handleCancel();
                }
            };

            // Mostrar modal y enfocar input
            modal.classList.add('active');
            setTimeout(() => inputEl.focus(), 100);
        });
    }

    /**
     * Muestra modal de configuración de Supabase
     */
    async showConfigModal() {
        const url = await this.showPrompt({
            title: 'Configurar Supabase',
            message: 'Introduce la URL de tu proyecto Supabase',
            placeholder: 'https://xxxxx.supabase.co',
            icon: '🔐'
        });
        if (!url) return;

        const key = await this.showPrompt({
            title: 'API Key',
            message: 'Introduce la API Key anónima (anon key)',
            placeholder: 'eyJhbGciOiJIUzI1NiIs...',
            icon: '🔑',
            inputType: 'password'
        });
        if (!key) return;

        supabaseClient.configure(url.trim(), key.trim());
        this.showToast('Supabase configurado. Prueba a sincronizar.', 'success');
    }

    /**
     * Escapa HTML
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text || '';
        return div.innerHTML;
    }
    /**
     * REPARACIÓN DE EMERGENCIA (Fase 2 - Integridad Completa)
     * 1. Asigna timestamps recientes.
     * 2. Detecta IDs inválidos (no UUID) y los migra a UUID.
     * 3. Actualiza las claves foráneas (cliente_id) para no romper relaciones.
     */
    async repairDatabaseTimestamps() {
        const now = Date.now();

        // Mapa para rastrear cambios de ID: id_viejo -> id_nuevo
        const idMap = {};
        const isUUID = (id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

        if (!db.db) await db.init();
        const tx = db.db.transaction(['clientes', 'reparaciones', 'facturas'], 'readwrite');

        // --- 1. MIGRAR CLIENTES ---
        const clientStore = tx.objectStore('clientes');
        const clients = await new Promise(r => { const req = clientStore.getAll(); req.onsuccess = () => r(req.result); });

        let fixedClients = 0;
        for (const c of clients) {
            // Verificar si el ID es válido
            if (!c.id || !isUUID(c.id)) {
                const oldId = c.id;
                const newId = db.generateUUID();

                // Guardar mapeo para actualizar referencias
                idMap[oldId] = newId;

                // Crear copia con nuevo ID
                c.id = newId;
                c.ultima_modificacion = now;

                // Reemplazar: Borrar viejo, poner nuevo
                if (oldId) clientStore.delete(oldId);
                clientStore.put(c);
                fixedClients++;
            } else if (!c.ultima_modificacion) {
                // Solo actualizar si falta fecha
                c.ultima_modificacion = now;
                clientStore.put(c);
            }
        }

        // --- 2. MIGRAR REPARACIONES ---
        const repStore = tx.objectStore('reparaciones');
        const repairs = await new Promise(r => { const req = repStore.getAll(); req.onsuccess = () => r(req.result); });

        let fixedRepairs = 0;
        for (const r of repairs) {
            let changed = false;

            // Arreglar FK: Si el cliente cambió de ID, actualizar referencia
            if (r.cliente_id && idMap[r.cliente_id]) {
                r.cliente_id = idMap[r.cliente_id];
                changed = true;
            }

            // Arreglar ID propio
            if (!r.id || !isUUID(r.id)) {
                const oldId = r.id;
                const newId = db.generateUUID();

                r.id = newId;
                r.ultima_modificacion = now;

                if (oldId) repStore.delete(oldId);
                repStore.put(r);
                fixedRepairs++;
                continue; // Ya guardado
            }

            // Solo guardar si hubo cambios (FK actualizada)
            if (changed) {
                r.ultima_modificacion = now;
                repStore.put(r);
            }
        }

        // --- 3. MIGRAR FACTURAS ---
        const facStore = tx.objectStore('facturas');
        const facturas = await new Promise(r => { const req = facStore.getAll(); req.onsuccess = () => r(req.result); });

        let fixedInvoices = 0;
        for (const f of facturas) {
            let changed = false;

            // Arreglar FK
            if (f.cliente_id && idMap[f.cliente_id]) {
                f.cliente_id = idMap[f.cliente_id];
                changed = true;
            }

            // Arreglar ID propio
            if (!f.id || !isUUID(f.id)) {
                const oldId = f.id;
                const newId = db.generateUUID();

                f.id = newId;
                f.ultima_modificacion = now;

                if (oldId) facStore.delete(oldId);
                facStore.put(f);
                fixedInvoices++;
                continue;
            }

            if (changed) {
                f.ultima_modificacion = now;
                facStore.put(f);
            }
        }

        await new Promise((resolve) => {
            tx.oncomplete = () => {
                resolve();
            };
            tx.onerror = (e) => {
                console.error('Error crítico en reparación DB:', e);
                resolve(); // Resolver para no bloquear la UI aunque falle
            };
        });
    }

    /**
     * Muestra el wizard de instalación si es el usuario de rescate o si el
     * onboarding aún no se ha completado (primera instalación).
     */
    async checkSetupWizard() {
        if (this._wizardScheduled) return;
        let isRescue = false;
        let onboardingDone = false;
        try {
            onboardingDone = localStorage.getItem('onboarding_completed') === 'true'
                || (await db.getConfig('onboarding_completed').catch(() => 'false')) === 'true';
        } catch (_) { /* noop */ }

        const session = localStorage.getItem('employee_session');
        if (session) {
            try {
                const user = JSON.parse(session);
                // Si el nombre es el de rescate y no hay otros administradores reales
                if (user.nombre === 'Jefe (Rescate)' && user.pin === '1234') {
                    isRescue = true;
                }
            } catch (e) {
                console.error('Error checking wizard session', e);
            }
        }

        let forceWizard = false;
        try {
            const params = new URLSearchParams(window.location.search || '');
            if (params.get('wizard') === '1') {
                forceWizard = true;
                // Quitar ?wizard=1 de la URL para que un reload tras finalizar no reabra el asistente
                try {
                    params.delete('wizard');
                    const qs = params.toString();
                    window.history.replaceState({}, '', window.location.pathname + (qs ? '?' + qs : ''));
                } catch (_) { /* noop */ }
            }
            if (localStorage.getItem('force_setup_wizard') === '1') forceWizard = true;
        } catch (_) { /* noop */ }

        // Como si fuera la primera instalación: sin onboarding completado se muestra el wizard
        if (isRescue || forceWizard || !onboardingDone) {
            if (window.setupWizard) {
                this._wizardScheduled = true;
                setTimeout(() => {
                    this._wizardScheduled = false;
                    setupWizard.show();
                }, 30);
            } else {
                document.documentElement.classList.remove('wizard-pending');
            }
        } else {
            document.documentElement.classList.remove('wizard-pending');
        }
    }

    /**
     * Keep-Alive para evitar suspensión de Supabase (7 días sin actividad)
     */
    _startSupabaseKeepAlive() {
        const PING_INTERVAL = 24 * 60 * 60 * 1000; // cada 24h
        const doPing = async () => {
            if (!window.supabaseClient?.url || !window.supabaseClient?.anonKey) return;
            try {
                const start = Date.now();
                await window.supabaseClient.request('/rest/v1/');
                console.log(`[KeepAlive] Supabase respondió en ${Date.now() - start}ms`);
            } catch (e) {
                console.warn('[KeepAlive] Error contacting Supabase:', e?.message?.slice(0, 80));
            }
        };
        setTimeout(() => { doPing(); }, 30000);
        setInterval(doPing, PING_INTERVAL);
    }
}

// Dashboard UI helper
const dashboardUI = {
    render: async () => {
        await app.renderDashboard();
    }
};

// Instancia global
const app = new App();

// Iniciar cuando el DOM esté listo
document.addEventListener('DOMContentLoaded', () => {
    app.init();

    // NUCLEAR FIX: Move modals to body to prevent nesting issues
    const modals = ['modal-reparacion', 'modal-factura', 'modal-cliente', 'modal-confirm', 'modal-producto', 'modal-cita', 'modal-ingreso', 'modal-gasto', 'setup-wizard-overlay'];
    modals.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            document.body.appendChild(el);
        }
    });

    // Expose references for inline HTML handlers (Critical for Mobile)
    window.app = app;
    // window.repairsUI, window.invoicesUI etc are already set by their respective files.
    // Redundant assignments removed to avoid ReferenceErrors if variables are not in scope.
    window.syncManager = syncManager;
    window.dashboardUI = dashboardUI;

    // Add global touchstart listeners for robustness
    const btnRep = document.getElementById('btn-add-reparacion');
    if (btnRep) {
        btnRep.addEventListener('touchstart', (e) => {
            e.preventDefault(); // Stop ghost clicks
            if (window.repairsUI) window.repairsUI.openModal();
        }, { passive: false });
    }

    const btnInv = document.getElementById('btn-add-factura');
    if (btnInv) {
        btnInv.addEventListener('touchstart', (e) => {
            e.preventDefault();
            if (window.invoicesUI) window.invoicesUI.openModal();
        }, { passive: false });
    }

    const btnSync = document.getElementById('btn-sync-dashboard');
    if (btnSync) {
        btnSync.addEventListener('touchstart', (e) => {
            e.preventDefault();
            if (window.syncManager) {
                window.syncManager.sync();
            }
        }, { passive: false });

        // Also add click just in case
        btnSync.addEventListener('click', (e) => {
            if (window.syncManager) window.syncManager.sync();
        });
    }

    const btnProd = document.getElementById('btn-add-product');
    if (btnProd) {
        btnProd.addEventListener('touchstart', (e) => {
            e.preventDefault();
            if (window.inventoryUI) window.inventoryUI.openModal();
        }, { passive: false });
    }

});

