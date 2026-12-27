const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');
const os = require('os');
const { app, safeStorage } = require('electron');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://yihgvgsajrncsamkwjlq.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlpaGd2Z3NhanJuY3NhbWt3amxxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkwOTc0MzQsImV4cCI6MjA4NDY3MzQzNH0.BPeBsv2QRU_aWeO5jNWvcbh-66PpVNZ4OgVczEELMJA';
const TRIAL_DAYS = 15;
const DAY_MS = 24 * 60 * 60 * 1000;
const OFFLINE_GRACE_MS = 30 * DAY_MS;
const OFFLINE_STRICT_MS = 14 * DAY_MS;

class LicenseHandler {
    constructor() {
        this.encryptionKey = crypto.scryptSync('REPARAPP_ENC_KEY', 'salt', 32);
        this.licenseFile = null;
        this.trialFile = null;
        this.hardwareId = null;
        this.cachedLicense = null;
        this.wipeRequested = false;
    }

    async init() {
        this.licenseFile = path.join(app.getPath('userData'), 'license.lic');
        this.trialFile = path.join(app.getPath('userData'), 'trial.dat');
        this.hardwareId = this.getHardwareId();
    }

    getHardwareId() {
        if (this.hardwareId) return this.hardwareId;
        try {
            const diskSerial = execSync('wmic diskdrive get serialnumber', { timeout: 10000 }).toString().replace(/\s+/g, '').replace('SerialNumber', '');
            const cpuId = execSync('wmic cpu get processorid', { timeout: 10000 }).toString().replace(/\s+/g, '').replace('ProcessorId', '');
            const rawId = `${os.hostname()}-${cpuId}-${diskSerial}`;
            return crypto.createHash('sha256').update(rawId).digest('hex').substring(0, 16).toUpperCase();
        } catch (e) {
            console.error('HWID Error:', e);
            try {
                const fallbackId = crypto.createHash('sha256').update(os.hostname() + os.platform() + os.arch() + os.cpus().length).digest('hex').substring(0, 16).toUpperCase();
                return fallbackId;
            } catch (fallbackError) {
                return 'UNKNOWN-HWID';
            }
        }
    }

    encrypt(text) {
        // Preferir DPAPI (safeStorage) en Windows: la clave queda ligada al usuario del SO.
        try {
            if (safeStorage && safeStorage.isEncryptionAvailable()) {
                const b64 = safeStorage.encryptString(String(text)).toString('base64');
                return 'DPAPI:' + b64;
            }
        } catch (_) { /* fallback legacy */ }
        const iv = crypto.randomBytes(16);
        const cipher = crypto.createCipheriv('aes-256-cbc', this.encryptionKey, iv);
        let encrypted = cipher.update(text);
        encrypted = Buffer.concat([encrypted, cipher.final()]);
        return iv.toString('hex') + ':' + encrypted.toString('hex');
    }

    decrypt(text) {
        try {
            if (typeof text === 'string' && text.startsWith('DPAPI:')) {
                const buf = Buffer.from(text.slice(6), 'base64');
                return safeStorage.decryptString(buf);
            }
        } catch (e) { return null; }
        try {
            const textParts = text.split(':');
            const iv = Buffer.from(textParts.shift(), 'hex');
            const encryptedText = Buffer.from(textParts.join(':'), 'hex');
            const decipher = crypto.createDecipheriv('aes-256-cbc', this.encryptionKey, iv);
            let decrypted = decipher.update(encryptedText);
            decrypted = Buffer.concat([decrypted, decipher.final()]);
            return decrypted.toString();
        } catch (e) {
            return null;
        }
    }

    // ── Trial local (15 días, ligado a HWID) ────────────────────────────────
    getTrialStatus() {
        try {
            if (!this.trialFile || !fs.existsSync(this.trialFile)) {
                return { exists: false, active: false, expired: false, remainingDays: 0, expiresAt: 0 };
            }
            const raw = fs.readFileSync(this.trialFile, 'utf8');
            const dec = this.decrypt(raw);
            if (!dec) return { exists: false, active: false, expired: false, remainingDays: 0, expiresAt: 0 };
            const data = JSON.parse(dec);
            if (data.hwid && data.hwid !== this.getHardwareId()) {
                return { exists: false, active: false, expired: false, remainingDays: 0, expiresAt: 0 };
            }
            const now = Date.now();
            const expiresAt = Number(data.expiresAt || 0);
            const remainingMs = expiresAt - now;
            const active = remainingMs > 0 && Number(data.startDate || 0) <= now;
            const remainingDays = active ? Math.ceil(remainingMs / DAY_MS) : 0;
            return { exists: true, active, expired: !active && remainingMs <= 0, remainingDays, expiresAt, startDate: data.startDate || 0 };
        } catch (e) {
            return { exists: false, active: false, expired: false, remainingDays: 0, expiresAt: 0 };
        }
    }

    clearTrial() {
        try { if (this.trialFile && fs.existsSync(this.trialFile)) fs.unlinkSync(this.trialFile); } catch (e) { /* noop */ }
    }

    async startTrial() {
        try {
            const existing = this.getTrialStatus();
            if (existing.exists && existing.active) {
                return { success: true, message: 'La prueba gratuita ya está activa', trial: existing };
            }
            // Si la prueba local está caducada, se consulta el servidor:
            // si un admin la reseteó en el panel, el servidor devolverá used=false y se podrá reactivar.
            const lic = this.getLicense();
            if (lic && lic.valid) {
                return { success: false, error: 'Ya tienes una licencia activa. No es necesario activar el periodo de prueba.' };
            }
            const hwid = this.getHardwareId();
            // 1) Verificar en servidor si el dispositivo ya usó la prueba (obligatorio, fail-closed)
            try {
                const resp = await fetch(`${SUPABASE_URL}/functions/v1/license-gate/trial_check`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` },
                    body: JSON.stringify({ HardwareId: hwid })
                });
                if (!resp.ok) {
                    return { success: false, error: 'No se pudo verificar la prueba gratuita en el servidor. Conéctate a internet e inténtalo de nuevo.' };
                }
                const data = await resp.json().catch(() => ({}));
                if (data && (data.used === true || data.Used === true)) {
                    return { success: false, error: 'La prueba gratuita ya fue utilizada para este equipo.' };
                }
            } catch (e) {
                console.warn('Trial check network error:', e.message);
                return { success: false, error: 'Sin conexión con el servidor de licencias: no se puede activar la prueba gratuita.' };
            }
            // 2) Registrar en servidor (obligatorio) antes de crear el archivo local
            try {
                const resp2 = await fetch(`${SUPABASE_URL}/functions/v1/license-gate/trial_register`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` },
                    body: JSON.stringify({ HardwareId: hwid, Email: '' })
                });
                if (!resp2.ok) {
                    return { success: false, error: 'No se pudo registrar la prueba gratuita en el servidor.' };
                }
                const regData = await resp2.json().catch(() => ({}));
                if (regData && (regData.success === false || regData.alreadyRegistered === true)) {
                    return { success: false, error: regData.message || 'La prueba gratuita ya fue utilizada para este equipo.', trial: existing };
                }
            } catch (e) {
                console.warn('Trial register network error:', e.message);
                return { success: false, error: 'Sin conexión con el servidor de licencias: no se puede activar la prueba gratuita.' };
            }
            const now = Date.now();
            const expiresAt = now + TRIAL_DAYS * DAY_MS;
            const trialData = { hwid, startDate: now, expiresAt };
            fs.writeFileSync(this.trialFile, this.encrypt(JSON.stringify(trialData)));
            return { success: true, message: 'Prueba gratuita de 15 días activada', trial: this.getTrialStatus() };
        } catch (e) {
            return { success: false, error: 'Error al activar prueba: ' + e.message };
        }
    }

    async activate(name, key) {
        try {
            const cleanKey = String(key || '').trim().toUpperCase();
            console.log('LicenseHandler: Activation attempt for:', name, 'Key:', cleanKey);

            // --- MASTER KEY CHECK (Owner Offline Bypass) ---
            const masterHash = process.env.REPARAPP_MASTER_KEY_SHA256 || '38e1b2f1e6802275594167fef33a79a827523c29df17769b7d2798053e2679c0';
            const inputHash = crypto.createHash('sha256').update(cleanKey).digest('hex');
            if (inputHash === masterHash) {
                const ownerLicense = {
                    companyName: name || 'PROPIETARIO',
                    licenseKey: cleanKey,
                    activationDate: Date.now(),
                    expirationDate: Date.now() + (100 * 365 * DAY_MS),
                    hwid: 'MASTER-BYPASS',
                    isOwner: true,
                    lastValidatedTime: Date.now(),
                    integrityOk: true
                };
                fs.writeFileSync(this.licenseFile, this.encrypt(JSON.stringify(ownerLicense)));
                this.cachedLicense = ownerLicense;
                this.clearTrial();
                return { success: true, message: 'Licencia Maestra Vitalicia Activada (Propietario)' };
            }

            // --- REGULAR ACTIVATION ---
            const body = JSON.stringify({ p_key: cleanKey, p_hwid: this.getHardwareId() });
            const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/activate_license`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` },
                body
            });
            const data = await response.json();
            if (!response.ok) {
                return { success: false, error: data.message || 'Error en el servidor' };
            }
            if (data.success) {
                const licenseData = {
                    companyName: name,
                    licenseKey: cleanKey,
                    activationDate: Date.now(),
                    expirationDate: data.expiration_date ? new Date(data.expiration_date).getTime() : null,
                    hwid: this.getHardwareId(),
                    max_dispositivos: data.max_dispositivos || 1,
                    max_sucursales: data.max_sucursales || 1,
                    lastValidatedTime: Date.now(),
                    integrityOk: true
                };
                try {
                    fs.writeFileSync(this.licenseFile, this.encrypt(JSON.stringify(licenseData)));
                    this.cachedLicense = licenseData;
                    this.clearTrial();
                    return { success: true, message: data.message };
                } catch (err) {
                    return { success: false, error: 'Error al guardar la licencia: ' + err.message };
                }
            }
            return { success: false, error: data.message || 'Licencia rechazada' };
        } catch (e) {
            console.error('LicenseHandler: Activation Exception:', e);
            return { success: false, error: 'Error de activación: ' + e.message };
        }
    }

    getLicense() {
        const trial = this.getTrialStatus();
        try {
            if (!this.cachedLicense) {
                if (!fs.existsSync(this.licenseFile)) return { valid: false, error: 'No Found', trial };
                const encrypted = fs.readFileSync(this.licenseFile, 'utf8');
                const decrypted = this.decrypt(encrypted);
                if (!decrypted) return { valid: false, error: 'Corrupted', trial };
                this.cachedLicense = JSON.parse(decrypted);
                // Migrar automáticamente el archivo heredado (AES con clave fija) a DPAPI
                if (!String(encrypted).startsWith('DPAPI:')) {
                    try {
                        if (safeStorage && safeStorage.isEncryptionAvailable()) {
                            fs.writeFileSync(this.licenseFile, this.encrypt(JSON.stringify(this.cachedLicense)));
                        }
                    } catch (_) { /* noop */ }
                }
            }

            // HWID binding (Master bypass excepted)
            if (this.cachedLicense.hwid !== 'MASTER-BYPASS' && this.cachedLicense.hwid !== this.getHardwareId()) {
                return { valid: false, error: 'HWID Mismatch', trial };
            }

            // Expiration
            if (this.cachedLicense.expirationDate && this.cachedLicense.expirationDate < Date.now()) {
                this.cachedLicense = null;
                return { valid: false, error: 'License Expired', trial };
            }

            // Detección de reloj retrocedido (Android isClockManipulated: tolerancia 1 día)
            if (this.cachedLicense.lastValidatedTime && Date.now() < Number(this.cachedLicense.lastValidatedTime) - DAY_MS) {
                this.deactivate();
                return { valid: false, error: 'Clock Manipulated', trial };
            }

            // Ventana offline (30 días; 14 si integridad falló explícitamente)
            if (this.cachedLicense.lastValidatedTime && this.cachedLicense.hwid !== 'MASTER-BYPASS') {
                const grace = this.cachedLicense.integrityOk === false ? OFFLINE_STRICT_MS : OFFLINE_GRACE_MS;
                if (Date.now() - Number(this.cachedLicense.lastValidatedTime) > grace) {
                    return { valid: false, error: 'Offline Grace Expired', trial };
                }
            }

            return { valid: true, license: this.cachedLicense, trial };
        } catch (e) {
            return { valid: false, error: e.message, trial };
        }
    }

    deactivate() {
        if (this.licenseFile && fs.existsSync(this.licenseFile)) {
            try { fs.unlinkSync(this.licenseFile); } catch (e) { /* noop */ }
        }
        this.cachedLicense = null;
        return { success: true };
    }

    /**
     * Remote wipe: RPC es_dispositivo_bloqueado(p_hwid). Si está bloqueado,
     * desactiva licencia y borra la copia local de trial; el renderer borra IndexedDB al recibir remoteWipe.
     */
    async checkRemoteWipe() {
        try {
            const key = this.cachedLicense && this.cachedLicense.licenseKey;
            if (!key) return false;
            const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/es_dispositivo_bloqueado`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` },
                body: JSON.stringify({ p_hwid: this.getHardwareId() })
            });
            if (!response.ok) return false;
            const raw = await response.text();
            const clean = String(raw || '').trim().replace(/^"|"$/g, '').toLowerCase();
            let revoked = clean === 'true';
            if (!revoked) {
                try { const j = JSON.parse(raw); revoked = j === true || j === 'true' || j?.result === true; } catch (e) { /* noop */ }
            }
            if (revoked) {
                console.warn('LicenseHandler: REMOTE WIPE — device revoked by admin');
                this.deactivate();
                this.clearTrial();
                this.wipeRequested = true;
                return true;
            }
            return false;
        } catch (e) {
            console.warn('Remote wipe check network error:', e.message);
            return false;
        }
    }

    /**
     * Validación periódica con servidor (Android LicenseWorker).
     */
    async revalidateOnline() {
        // Remote wipe siempre activo aunque no haya licencia cacheada
        const wiped = await this.checkRemoteWipe();
        if (wiped) return { revoked: true };
        if (!this.cachedLicense) {
            // Intento de carga desde disco
            const lic = this.getLicense();
            if (!lic.valid || !this.cachedLicense) return { valid: false };
        }
        if (!this.cachedLicense || !this.cachedLicense.licenseKey) return { valid: true };
        if (this.cachedLicense.hwid === 'MASTER-BYPASS') return { valid: true };

        try {
            const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/validate_license`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` },
                body: JSON.stringify({ p_key: this.cachedLicense.licenseKey, p_hwid: this.getHardwareId() })
            });
            const data = await response.json().catch(() => ({}));
            if (response.ok && data.success) {
                if (data.expiration_date) this.cachedLicense.expirationDate = new Date(data.expiration_date).getTime();
                this.cachedLicense.lastValidatedTime = Date.now();
                if (data.integrity_verified === false || data.integrityVerified === false) this.cachedLicense.integrityOk = false;
                else this.cachedLicense.integrityOk = true;
                if (data.max_dispositivos) this.cachedLicense.max_dispositivos = data.max_dispositivos;
                if (data.max_sucursales) this.cachedLicense.max_sucursales = data.max_sucursales;
                fs.writeFileSync(this.licenseFile, this.encrypt(JSON.stringify(this.cachedLicense)));
                return { valid: true };
            } else if (response.ok && !data.success) {
                const msg = String(data.message || '');
                if (/revocada|suspendida|revoked|suspended/i.test(msg)) {
                    console.warn('LicenseHandler: license revoked by server:', msg);
                    this.deactivate();
                    return { valid: false, error: msg };
                }
                if (/expirada|expired/i.test(msg)) {
                    this.cachedLicense.expirationDate = Date.now() - 1000;
                    fs.writeFileSync(this.licenseFile, this.encrypt(JSON.stringify(this.cachedLicense)));
                    return { valid: false, error: 'License Expired' };
                }
            }
        } catch (e) {
            console.warn('License revalidation network error (keeping local):', e.message);
        }
        return { valid: true };
    }
}

module.exports = new LicenseHandler();
