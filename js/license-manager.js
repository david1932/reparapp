class LicenseManager {
    constructor() {
        this.licenseData = null;
        this.isValid = false;
        this.trialStatus = null;
        this.trialActive = false;
        this.hwid = null;
        this.checkInterval = null;
        this._initialized = false;
    }

    async getTenantKey() {
        try {
            if (window.supabaseClient && window.supabaseClient.getTenantKey) {
                return await window.supabaseClient.getTenantKey();
            }
        } catch (_) {}
        return '';
    }

    async linkWithServer() {
        try {
            const lic = this.licenseData;
            if (!lic || !lic.licenseKey || lic.isOwner || lic.hwid === 'MASTER-BYPASS') return { success: false };
            if (!window.supabaseClient || !window.supabaseClient.linkLicenseToUser) return { success: false };
            return await window.supabaseClient.linkLicenseToUser(lic.licenseKey, lic.hwid || this.hwid);
        } catch (e) {
            return { success: false, error: e.message || String(e) };
        }
    }

    // Compatibility getters for app.js / settings
    get isLicensed() { return this.isValid; }
    get fingerprint() { return this.hwid; }
    get isInTrial() { return !this.isValid && this.trialActive === true; }
    get trialRemainingDays() { return this.trialStatus && this.trialStatus.active ? (Number(this.trialStatus.remainingDays) || 0) : 0; }

    async init() {
        if (this._initialized) {
            console.log('LicenseManager: Already initialized, skipping.');
            return;
        }
        this._initialized = true;
        try {
            console.log('LicenseManager: Initializing...');
            if (window.api && window.api.license) {
                this.hwid = await window.api.license.getHwid();
                const hwidDisplay = document.getElementById('lic-fingerprint');
                if (hwidDisplay) {
                    hwidDisplay.innerText = this.hwid || 'Desconocido';
                    hwidDisplay.style.color = '#22d3ee';
                }
            } else {
                const hwidDisplay = document.getElementById('lic-fingerprint');
                if (hwidDisplay) {
                    hwidDisplay.innerText = 'API ERROR - RESTART APP';
                    hwidDisplay.style.color = 'red';
                }
            }
            await this.checkLicense();
            // Validación periódica en primer plano cada 5 minutos (paridad Android MainActivity lifecycle)
            this.checkInterval = setInterval(() => this.checkLicense(), 5 * 60 * 1000);
            this.bindEvents();
        } catch (error) {
            console.error('License Init Error:', error);
        }
    }

    async performRemoteWipe(reason) {
        this.isValid = false;
        this.licenseData = null;
        this.trialActive = false;
        this.trialStatus = null;
        try {
            if (typeof db !== 'undefined' && db && typeof db.wipeDatabase === 'function') {
                await db.wipeDatabase();
            }
        } catch (e) { console.error('Remote wipe DB error:', e); }
        try {
            if (window.supabaseClient && window.supabaseClient.signOut) await window.supabaseClient.signOut().catch(() => {});
        } catch (e) { /* noop */ }
        try { localStorage.removeItem('supabase_access_token'); localStorage.removeItem('current_user'); } catch (e) { /* noop */ }
        const errorMsg = document.getElementById('lic-error');
        if (errorMsg) {
            errorMsg.innerText = '🚫 ' + (reason || 'Dispositivo revocado remotamente por el administrador. Datos locales eliminados.');
            errorMsg.style.display = 'block';
        }
        await this.lockApp(true);
        if (window.app && window.app.showInfoModal) {
            try {
                window.app.showInfoModal({
                    type: 'error',
                    title: 'Acceso Revocado',
                    message: 'Este dispositivo fue revocado remotamente por el administrador. La licencia y los datos locales han sido eliminados.'
                });
            } catch (e) { /* noop */ }
        }
    }

    normalizeLicenseData(license) {
        if (!license || typeof license !== 'object') return license;
        const toInt = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
        const isOwner = !!(license.isOwner || license.hwid === 'MASTER-BYPASS');
        const maxDev = toInt(license.maxDevices ?? license.max_dispositivos, isOwner ? 999 : 1);
        const maxBra = toInt(license.maxBranches ?? license.max_sucursales, isOwner ? 999 : 1);
        license.maxDevices = maxDev;
        license.maxBranches = maxBra;
        license.max_dispositivos = maxDev;
        license.max_sucursales = maxBra;
        license.usedDevices = toInt(license.usedDevices ?? license.currentDevices, 1);
        if (!license.plan && !license.planName) {
            let planId = 'CUSTOM';
            if (isOwner) planId = 'OWNER';
            else if (maxDev === 1 && maxBra === 1) planId = 'BASIC_1_1';
            else if (maxDev === 2 && maxBra === 1) planId = 'BASIC_2_1';
            else if (maxDev === 4 && maxBra === 2) planId = 'PREMIUM_4_2';
            else if (maxDev === 8 && maxBra === 4) planId = 'ENTERPRISE_8_4';
            license.plan = planId;
        }
        return license;
    }

    async checkLicense() {
        if (!window.api || !window.api.license) {
            console.warn('LicenseManager: No API available, skipping license check');
            this.isValid = true;
            return;
        }
        try {
            console.log('LicenseManager: Executing main-process license check...');
            const result = await window.api.license.check();
            console.log('LicenseManager: Check result ->', JSON.stringify(result));

            // Remote wipe forzado por el administrador
            if (result && result.remoteWipe) {
                await this.performRemoteWipe('Dispositivo revocado remotamente por el administrador. Datos locales eliminados.');
                return;
            }

            this.trialStatus = result.trial || null;
            this.trialActive = !!(this.trialStatus && this.trialStatus.active);
            this.updateTrialUI();

            // Master License BYPASSES ALL security checks (VM etc)
            const isMaster = result.valid && result.license && (result.license.isOwner || result.license.hwid === 'MASTER-BYPASS');
            if (isMaster) {
                console.log('%c LicenseManager: MASTER LICENSE ACTIVE (OWNER BYPASS) ', 'background: #0ea5e9; color: #fff');
                this.isValid = true;
                this.trialActive = false;
                this.licenseData = this.normalizeLicenseData(result.license);
                this.unlockApp();
                return;
            }

            // --- SECURITY LOCKOUT (VM DETECTION) ---
            if (window.securityManager && window.securityManager.isVM) {
                console.error('LicenseManager: Security Lockdown - Environment Not Trusted (VM Detected)');
                const errorMsg = document.getElementById('lic-error');
                if (errorMsg) {
                    errorMsg.innerText = 'ERROR DE SEGURIDAD: Entorno no confiable detectado. Por favor, ejecute la aplicación en hardware real.';
                    errorMsg.style.display = 'block';
                }
                this.isValid = false;
                this.lockApp();
                return;
            }

            // --- REGULAR LICENSE VALIDATION ---
            if (result.valid) {
                this.isValid = true;
                this.licenseData = this.normalizeLicenseData(result.license);
                this.trialActive = false;
                this.unlockApp();
                return;
            }

            // --- TRIAL ACTIVO (15 días) ---
            if (this.trialActive) {
                this.isValid = false;
                this.licenseData = null;
                const errorMsg = document.getElementById('lic-error');
                if (errorMsg) errorMsg.style.display = 'none';
                this.unlockApp();
                return;
            }

            // --- SIN LICENCIA NI TRIAL ---
            this.isValid = false;
            this.licenseData = null;
            console.warn('LicenseManager: Validation Failed ->', result.error);
            const errorMsg = document.getElementById('lic-error');
            if (errorMsg) {
                let msg = null;
                if (result.error === 'HWID Mismatch') msg = '❌ Esta licencia está vinculada a otro equipo.';
                else if (result.error === 'License Expired') msg = '⚠️ La licencia ha caducado.';
                else if (result.error === 'Clock Manipulated') msg = '⚠️ Se detectó manipulación del reloj del sistema. Activa de nuevo la licencia.';
                else if (result.error === 'Offline Grace Expired') msg = '⚠️ Demasiado tiempo sin validar la licencia online. Conéctate a internet y vuelve a verificar.';
                else if (result.error === 'No Found' || result.error === 'Corrupted') {
                    msg = (this.trialStatus && this.trialStatus.expired)
                        ? '⏳ Tu periodo de prueba de 15 días ha expirado. Activa una licencia para continuar.'
                        : null;
                }
                if (msg) {
                    errorMsg.innerText = msg;
                    errorMsg.style.display = 'block';
                }
            }
            await this.lockApp();
        } catch (e) {
            console.error('LicenseManager: Exception during check:', e);
            // Fail-closed: ante error de verificación no se asume licencia válida
            this.isValid = false;
            this.licenseData = null;
            try { await this.lockApp(true); } catch (_) {}
        }
    }

    updateTrialUI() {
        const overlay = document.getElementById('license-overlay');
        if (!overlay) return;
        const subtitleEl = overlay.querySelector('[data-i18n="lic_subtitle"]');
        const statusEl = document.getElementById('lic-trial-status');
        const btnTrial = document.getElementById('btn-start-trial');
        const trial = this.trialStatus;
        if (statusEl) {
            if (trial && trial.active) {
                statusEl.textContent = `🎁 Periodo de prueba activo: ${trial.remainingDays} días restantes`;
                statusEl.style.color = '#22d3ee';
                statusEl.style.display = 'block';
            } else if (trial && trial.expired) {
                statusEl.textContent = '⏳ PRUEBA EXPIRADA · Activa una licencia para continuar';
                statusEl.style.color = '#f87171';
                statusEl.style.display = 'block';
            } else {
                statusEl.textContent = '🎁 Puedes probar la app gratis durante 15 días';
                statusEl.style.color = '#94a3b8';
                statusEl.style.display = 'block';
            }
        }
        if (btnTrial) {
            btnTrial.style.display = (trial && (trial.exists || this.isValid)) ? 'none' : 'inline-flex';
        }
        if (subtitleEl && !this.isValid) {
            const stored = localStorage.getItem('app_license_data');
            if (stored && !this.isValid && this.trialStatus && this.trialStatus.expired) {
                subtitleEl.textContent = 'TU LICENCIA HA EXPIRADO. POR FAVOR, RENUÉVALA.';
                subtitleEl.style.color = '#f87171';
            }
        }
    }

    async startTrial() {
        if (!window.api || !window.api.license || !window.api.license.trialStart) {
            return { success: false, error: 'API no disponible' };
        }
        try {
            const result = await window.api.license.trialStart();
            if (result && result.success) {
                this.trialStatus = result.trial || { active: true, remainingDays: 15 };
                this.trialActive = true;
                this.updateTrialUI();
                this.unlockApp();
                if (window.app && window.app.showToast) {
                    window.app.showToast(`🎁 Prueba gratuita de 15 días activada (${this.trialRemainingDays} días)`, 'success');
                }
                setTimeout(() => window.location.reload(), 800);
                return { success: true };
            }
            return { success: false, error: (result && result.error) || 'No se pudo activar la prueba' };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    async activate(name, key) {
        if (!window.api) return { success: false, error: 'API no disponible' };
        try {
            const previousKey = this.licenseData && this.licenseData.licenseKey ? String(this.licenseData.licenseKey) : null;
            const result = await window.api.license.activate(name, key);
            if (result.success) {
                // Anti-mezcla de licencias (Android LicenseViewModel): si cambia la clave, limpiar datos locales
                if (previousKey && previousKey !== String(key).trim().toUpperCase() && !previousKey.startsWith('trial')) {
                    try {
                        if (typeof db !== 'undefined' && db && db.wipeDatabase) await db.wipeDatabase();
                    } catch (e) { console.warn('License switch wipe error:', e); }
                }
                await this.checkLicense();
                return { success: true };
            }
            return { success: false, error: result.error || 'Error desconocido' };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    bindEvents() {
        const btnTrial = document.getElementById('btn-start-trial');
        if (btnTrial && !btnTrial.dataset.listenerBound) {
            btnTrial.dataset.listenerBound = 'true';
            btnTrial.addEventListener('click', async () => {
                const errorMsg = document.getElementById('lic-error');
                btnTrial.disabled = true;
                const prev = btnTrial.textContent;
                btnTrial.textContent = 'Activando prueba...';
                const res = await this.startTrial();
                if (!res.success) {
                    btnTrial.disabled = false;
                    btnTrial.textContent = prev;
                    if (errorMsg) {
                        errorMsg.innerText = res.error || 'No se pudo activar la prueba gratuita.';
                        errorMsg.style.display = 'block';
                    }
                }
            });
        }
    }

    async verifyOnline() {
        try {
            if (window.app && window.app.showToast) window.app.showToast('Verificando licencia con el servidor...', 'info');
            try { if (window.api?.license?.revalidate) await window.api.license.revalidate(); } catch (e) { /* noop */ }
            await this.checkLicense();
            if (window.settingsUI) window.settingsUI.updateLicenseCard();
            if (this.isValid) {
                if (window.app && window.app.showToast) window.app.showToast('✅ Licencia válida y activa en Supabase', 'success');
                else alert('✅ Licencia válida y activa en Supabase');
            } else if (this.isInTrial) {
                if (window.app && window.app.showToast) window.app.showToast(`🎁 Periodo de prueba activo (${this.trialRemainingDays} días)`, 'info');
            } else {
                if (window.app && window.app.showToast) window.app.showToast('❌ Licencia no válida o denegada por el servidor', 'error');
                else alert('❌ Licencia no válida o denegada por el servidor');
            }
        } catch (e) {
            if (window.app && window.app.showToast) window.app.showToast('Error al verificar licencia: ' + e.message, 'error');
            else alert('Error al verificar licencia: ' + e.message);
        }
    }

    async activateFromUI() {
        const nameInput = document.getElementById('lic-name');
        const keyInput = document.getElementById('lic-key');
        const errorMsg = document.getElementById('lic-error');
        const btnActivate = document.getElementById('btn-activate');
        const name = nameInput?.value?.trim() || '';
        const key = keyInput?.value?.trim() || '';
        if (!name || !key) {
            if (errorMsg) {
                errorMsg.innerText = 'Por favor, rellena el nombre y la clave de licencia.';
                errorMsg.style.display = 'block';
            }
            return;
        }
        if (btnActivate) {
            btnActivate.disabled = true;
            btnActivate.innerText = 'Verificando...';
        }
        try {
            const result = await this.activate(name, key);
            if (result && result.success) {
                try { await this.linkWithServer(); } catch (_) {}
                if (errorMsg) errorMsg.style.display = 'none';
                if (window.app && window.app.showToast) window.app.showToast('¡Licencia activada correctamente!', 'success');
                setTimeout(() => window.location.reload(), 1000);
            } else {
                if (btnActivate) {
                    btnActivate.disabled = false;
                    btnActivate.innerText = 'ACTIVAR AHORA';
                }
                if (errorMsg) {
                    errorMsg.innerText = (result && result.error) ? result.error : 'Clave incorrecta.';
                    errorMsg.style.display = 'block';
                }
            }
        } catch (e) {
            if (btnActivate) {
                btnActivate.disabled = false;
                btnActivate.innerText = 'ACTIVAR AHORA';
            }
            if (errorMsg) {
                errorMsg.innerText = 'Error de conexión: ' + e.message;
                errorMsg.style.display = 'block';
            }
        }
    }

    async lockApp(force = false) {
        // Bloqueo siempre activo si no hay licencia/prueba válida
        const lockScreen = document.getElementById('license-overlay');
        if (lockScreen) {
            lockScreen.classList.add('active');
            lockScreen.style.display = 'flex';
        }
        const appContainer = document.getElementById('app-container');
        if (appContainer) {
            appContainer.style.filter = 'blur(5px)';
            appContainer.style.pointerEvents = 'none';
        }
    }

    unlockApp() {
        const lockScreen = document.getElementById('license-overlay');
        if (lockScreen) {
            lockScreen.classList.remove('active');
            lockScreen.style.display = 'none';
        }
        const appContainer = document.getElementById('app-container');
        if (appContainer) {
            appContainer.style.filter = 'none';
            appContainer.style.pointerEvents = 'all';
        }
    }
}

// Singleton
window.licenseManager = new LicenseManager();

document.addEventListener('DOMContentLoaded', () => {
    window.licenseManager.init();
});
