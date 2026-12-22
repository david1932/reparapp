/**
 * BackupCrypto (Windows/Electron) — Paridad Android util/BackupCrypto.kt + BackupManager:
 *  - Clave AES-256 derivada con PBKDF2-HMAC-SHA256, 600000 iteraciones,
 *    password = "RpB4ckupS3cur3" + hardwareId, salt = "ReparAppBackupSalt".
 *  - AES-256-GCM con IV aleatorio de 12 bytes, tag 128 bits.
 *  - Formato cifrado Base64: [version=0x01][iv 12][ciphertext+tag].
 *  - checksum SHA-256 hex para detección de manipulación.
 *  - Helpers para wrapper JSON con integrity y para backup_data.json cifrado del ZIP.
 */
(function () {
    'use strict';

    const KEY_SEED = 'RpB4ckupS3cur3';
    const PBKDF2_ITERATIONS = 600000;
    const SALT = 'ReparAppBackupSalt';
    const VERSION = 1;
    const IV_LENGTH = 12;

    const enc = new TextEncoder();
    const dec = new TextDecoder('utf-8');

    let _hwidCache = null;
    let _keyCache = null;
    let _keyCacheHwid = null;

    /**
     * Android cifra los backups con la clave de licencia cuando es de pago
     * (seed = licenseKey), permitiendo restaurar en otro dispositivo.
     * Leemos la licencia activa para poder descifrar backups Android y para
     * generar backups Windows compatibles con Android.
     */
    function normalizeLicenseSeed(key) {
        const k = String(key || '').trim();
        if (!k) return null;
        if (k === 'REDACTED_OWNER_TOKEN') return 'REDACTED_TENANT_KEY';
        return k;
    }

    function getLicenseKeySeed() {
        try {
            if (typeof window !== 'undefined' && window.licenseManager && window.licenseManager.licenseData) {
                const k = normalizeLicenseSeed(window.licenseManager.licenseData.licenseKey || window.licenseManager.licenseData.license_key);
                if (k) return k;
            }
            if (typeof localStorage !== 'undefined') {
                const raw = localStorage.getItem('app_license_data');
                if (raw) {
                    const parsed = JSON.parse(raw);
                    const k = normalizeLicenseSeed(parsed && (parsed.licenseKey || parsed.license_key));
                    if (k) return k;
                }
            }
        } catch (e) { /* noop */ }
        return null;
    }

    function bytesToBase64(bytes) {
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return btoa(binary);
    }

    function base64ToBytes(b64) {
        const binary = atob(String(b64 || '').trim());
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes;
    }

    function hex(bytes) {
        return Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    function getSubtle() {
        const c = (typeof crypto !== 'undefined' && crypto && crypto.subtle)
            ? crypto.subtle
            : (typeof window !== 'undefined' && window.crypto && window.crypto.subtle ? window.crypto.subtle : null);
        if (!c) throw new Error('Web Crypto API no disponible');
        return c;
    }

    async function getHardwareId() {
        if (_hwidCache) return _hwidCache;
        let hwid = '';
        try {
            if (window.api && window.api.license) {
                if (typeof window.api.license.getHwid === 'function') hwid = await window.api.license.getHwid();
                else if (typeof window.api.license.getHardwareId === 'function') hwid = await window.api.license.getHardwareId();
            }
        } catch (e) { console.warn('BackupCrypto: HWID error', e); }
        if (!hwid) {
            try {
                hwid = localStorage.getItem('device_hwid') || '';
                if (!hwid) {
                    const rnd = new Uint8Array(16);
                    (window.crypto || crypto).getRandomValues(rnd);
                    hwid = 'WEB-' + hex(await getSubtle().digest('SHA-256', rnd)).slice(0, 32).toUpperCase();
                    localStorage.setItem('device_hwid', hwid);
                }
            } catch (e) { hwid = 'WEB-UNKNOWN'; }
        }
        _hwidCache = String(hwid);
        return _hwidCache;
    }

    async function deriveKey(hwid = null) {
        const id = hwid || await getHardwareId();
        if (_keyCache && _keyCacheHwid === id) return _keyCache;
        const subtle = getSubtle();
        const baseKey = await subtle.importKey(
            'raw',
            enc.encode(KEY_SEED + id),
            { name: 'PBKDF2' },
            false,
            ['deriveKey']
        );
        const key = await subtle.deriveKey(
            {
                name: 'PBKDF2',
                salt: enc.encode(SALT),
                iterations: PBKDF2_ITERATIONS,
                hash: 'SHA-256'
            },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
        _keyCache = key;
        _keyCacheHwid = id;
        return key;
    }

    /** @param {Uint8Array|string} data @returns {Promise<string>} hex sha256 */
    async function checksum(data) {
        const bytes = typeof data === 'string' ? enc.encode(data) : new Uint8Array(data);
        const digest = await getSubtle().digest('SHA-256', bytes);
        return hex(digest);
    }

    /** @param {Uint8Array|string} data @returns {Promise<string>} base64 [ver][iv][ciphertext+tag] */
    async function encrypt(data, hwid = null) {
        const key = await deriveKey(hwid || await getDefaultEncryptionSeed());
        const iv = new Uint8Array(IV_LENGTH);
        (window.crypto || crypto).getRandomValues(iv);
        const plainBytes = typeof data === 'string' ? enc.encode(data) : new Uint8Array(data);
        const cipher = new Uint8Array(await getSubtle().encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, plainBytes));
        const out = new Uint8Array(1 + IV_LENGTH + cipher.length);
        out[0] = VERSION;
        out.set(iv, 1);
        out.set(cipher, 1 + IV_LENGTH);
        return bytesToBase64(out);
    }

    /** @param {string} encodedBase64 @returns {Promise<Uint8Array>} plain bytes */
    async function decryptBytes(encodedBase64, hwid = null) {
        const key = await deriveKey(hwid);
        const combined = base64ToBytes(encodedBase64);
        if (combined.length < 1 + IV_LENGTH + 16) throw new Error('Datos cifrados corruptos o incompletos');
        if (combined[0] !== VERSION) throw new Error('Versión de cifrado no soportada: ' + combined[0]);
        const iv = combined.slice(1, 1 + IV_LENGTH);
        const ciphertext = combined.slice(1 + IV_LENGTH);
        try {
            const plain = await getSubtle().decrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, ciphertext);
            return new Uint8Array(plain);
        } catch (e) {
            throw new Error('No se pudo descifrar el backup (clave incorrecta o archivo manipulado)');
        }
    }

    async function decryptText(encodedBase64, hwid = null) {
        return dec.decode(await decryptBytes(encodedBase64, hwid));
    }

    /**
     * Extrae la subcadena JSON cruda de una propiedad de primer nivel del objeto.
     * Permite verificar checksums calculados por Gson/Android sobre el texto exacto.
     */
    function extractJsonPropertyRaw(text, key) {
        const needle = `"${key}"`;
        let idx = text.indexOf(needle);
        if (idx < 0) return null;
        idx = text.indexOf(':', idx + needle.length);
        if (idx < 0) return null;
        let i = idx + 1;
        while (i < text.length && /\s/.test(text[i])) i++;
        if (i >= text.length) return null;
        const start = i;
        const open = text[i];
        if (open === '{' || open === '[') {
            const close = open === '{' ? '}' : ']';
            let depth = 0;
            let inStr = false;
            let escNext = false;
            for (; i < text.length; i++) {
                const ch = text[i];
                if (inStr) {
                    if (escNext) { escNext = false; continue; }
                    if (ch === '\\') { escNext = true; continue; }
                    if (ch === '"') inStr = false;
                    continue;
                }
                if (ch === '"') { inStr = true; continue; }
                if (ch === open) depth++;
                else if (ch === close) {
                    depth--;
                    if (depth === 0) return text.slice(start, i + 1);
                }
            }
            return null;
        }
        if (open === '"') {
            i++;
            let escNext = false;
            for (; i < text.length; i++) {
                const ch = text[i];
                if (escNext) { escNext = false; continue; }
                if (ch === '\\') { escNext = true; continue; }
                if (ch === '"') return text.slice(start, i + 1);
            }
            return null;
        }
        while (i < text.length && text[i] !== ',' && text[i] !== '}' && text[i] !== ']') i++;
        return text.slice(start, i).trim();
    }

    /**
     * Verifica wrapper plano {"data":..., "integrity":{"sha256":...}} (Android verifyPlainJsonIntegrity).
     * Acepta también JSON sin wrapper. Lanza si el checksum no coincide.
     * @returns {Promise<{data:any, raw:string}>}
     */
    async function verifyAndParsePlain(text) {
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { throw new Error('JSON inválido: ' + e.message); }
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.data !== undefined && parsed.integrity && parsed.integrity.sha256) {
            const expected = String(parsed.integrity.sha256);
            // Intentar verificar sobre la subcadena cruda (formato Gson) o sobre JSON.stringify
            const rawData = extractJsonPropertyRaw(text, 'data');
            let ok = false;
            if (rawData) {
                try { ok = (await checksum(rawData)) === expected; } catch (e) { /* noop */ }
            }
            if (!ok) {
                try { ok = (await checksum(JSON.stringify(parsed.data))) === expected; } catch (e) { /* noop */ }
            }
            if (!ok) throw new Error('Integridad del JSON comprometida: checksum no coincide (tamper detection).');
            return { data: parsed.data, raw: text };
        }
        return { data: parsed, raw: text };
    }

    /**
     * Descifra contenido de backup si viene cifrado:
     *  - Wrapper outer {"encrypted":true,"ciphertext":"base64",...} (auto-backup Android)
     *  - Base64 plano cifrado (backup_data.json dentro de ZIP híbrido Android)
     *  - JSON plano legacy (se devuelve tal cual).
     * Si expectedSha256 se facilita y el contenido estaba cifrado, exige coincidencia.
     * @returns {Promise<{data:any, plainText:string, wasEncrypted:boolean}>}
     */
    async function getDefaultEncryptionSeed() {
        const licenseSeed = getLicenseKeySeed();
        if (licenseSeed) return licenseSeed;
        return await getHardwareId();
    }

    async function decryptBytesWithCandidates(encodedBase64, candidates) {
        let lastErr = null;
        for (const candidate of candidates) {
            try {
                return await decryptBytes(encodedBase64, candidate);
            } catch (e) {
                lastErr = e;
            }
        }
        throw lastErr || new Error('No se pudo descifrar el backup (clave incorrecta o archivo manipulado)');
    }

    async function decryptAndVerify(content, opts = {}) {
        const text = String(content || '').trim();
        const expectedSha256 = opts.expectedSha256 || null;
        if (!text) throw new Error('Backup vacío');
        const candidates = [];
        if (opts.hwid) {
            candidates.push(opts.hwid);
        } else {
            const licenseSeed = getLicenseKeySeed();
            if (licenseSeed) candidates.push(licenseSeed);
            candidates.push(await getHardwareId());
        }

        if (text.startsWith('{')) {
            let outer;
            try { outer = JSON.parse(text); } catch (e) { throw new Error('JSON de backup inválido: ' + e.message); }
            if (outer && outer.encrypted === true && outer.ciphertext) {
                const plainBytes = await decryptBytesWithCandidates(outer.ciphertext, candidates);
                const plainText = dec.decode(plainBytes);
                const outerSha = outer.integrity && outer.integrity.sha256;
                if (outerSha) {
                    const actual = await checksum(plainBytes);
                    if (actual !== String(outerSha)) {
                        throw new Error('Integridad del backup cifrado comprometida: checksum no coincide.');
                    }
                }
                if (expectedSha256) {
                    const actual = await checksum(plainBytes);
                    if (actual !== String(expectedSha256)) {
                        throw new Error('Integridad del backup comprometida: checksum de integrity.json no coincide.');
                    }
                }
                const verified = await verifyAndParsePlain(plainText);
                return { data: verified.data, plainText, wasEncrypted: true };
            }
            // JSON plano
            if (expectedSha256) {
                const actual = await checksum(text);
                if (actual !== String(expectedSha256)) {
                    throw new Error('Integridad del backup comprometida: checksum no coincide.');
                }
            }
            const verified = await verifyAndParsePlain(text);
            return { data: verified.data, plainText: text, wasEncrypted: false };
        }

        // No empieza por '{': intentar descifrar como base64 de backup_data.json (ZIP híbrido Android)
        let plainBytes;
        try {
            plainBytes = await decryptBytesWithCandidates(text, candidates);
        } catch (e) {
            if (expectedSha256) {
                // Puede ser JSON plano con espacios al inicio; reintentar checksum directo
                try {
                    const actual = await checksum(text);
                    if (actual === String(expectedSha256)) {
                        const verified = await verifyAndParsePlain(text);
                        return { data: verified.data, plainText: text, wasEncrypted: false };
                    }
                } catch (e2) { /* noop */ }
                throw new Error('backup_data.json cifrado ilegible o clave incorrecta (¿otro dispositivo?)');
            }
            throw e;
        }
        const actual = await checksum(plainBytes);
        if (expectedSha256 && actual !== String(expectedSha256)) {
            throw new Error('Integridad del backup comprometida: checksum no coincide (tamper detection).');
        }
        const plainText = dec.decode(plainBytes);
        const verified = await verifyAndParsePlain(plainText);
        return { data: verified.data, plainText, wasEncrypted: true };
    }

    /**
     * Prepara el contenido del ZIP híbrido Android (generateHybridZip):
     * metadata (lo hace backup-manager), integrity.json, backup_data.json cifrado y preferences.json.
     */
    async function buildHybridFiles(backupData, preferencesMap) {
        const backupJson = JSON.stringify(backupData);
        const backupBytes = enc.encode(backupJson);
        const sha256 = await checksum(backupBytes);
        const integrity = {
            sha256,
            timestamp: Date.now(),
            version: 1,
            encrypted: true
        };
        const encrypted = await encrypt(backupBytes);
        const prefs = preferencesMap || backupData.preferences || {};
        return {
            backupJson,
            encryptedBackup: encrypted,
            integrity,
            integrityJson: JSON.stringify(integrity),
            preferencesJson: JSON.stringify(prefs)
        };
    }

    /**
     * Wrapper JSON 1:1 (Android generatePerfectJsonBackupToStream):
     * {"data": ..., "integrity": {"sha256": checksum(dataJson), "timestamp": ..., "version": 1}}
     */
    async function buildPerfectWrapper(backupData) {
        const dataJson = JSON.stringify(backupData);
        const sha256 = await checksum(dataJson);
        const wrapper = {
            data: backupData,
            integrity: { sha256, timestamp: Date.now(), version: 1 }
        };
        // Se construye manualmente para que el texto de data coincida exactamente con dataJson
        return `{"data":${dataJson},"integrity":${JSON.stringify(wrapper.integrity)}}`;
    }

    /**
     * Wrapper JSON portable Windows ↔ Android SIN checksum interno basado en serialización:
     * Android re-serializa con Gson (escapando HTML/XML), por lo que un checksum calculado
     * sobre JSON.stringify de JS no coincidiría al validar en Android. El contenido viaja
     * como {data: BackupData}; la integridad byte a byte se protege con el wrapper cifrado
     * externo (integrity.sha256 sobre los bytes del plaintext).
     */
    function buildPortablePlainWrapper(backupData) {
        const dataJson = JSON.stringify(backupData);
        return '{"data":' + dataJson + '}';
    }

    /**
     * Wrapper JSON cifrado portable Windows ↔ Android:
     * {encrypted:true, ciphertext: AES-GCM("{\"data\":...}"), integrity:{sha256(plaintext), ...}}
     * Android decryptJsonIfEncrypted lo descifra y verifyPlainJsonIntegrity lo acepta (sin
     * integrity interno); Windows decryptAndVerify verifica el sha256 externo byte a byte.
     */
    async function buildEncryptedAutoBackup(backupData) {
        const plainJson = buildPortablePlainWrapper(backupData);
        const ciphertext = await encrypt(enc.encode(plainJson));
        return JSON.stringify({
            encrypted: true,
            ciphertext,
            integrity: {
                sha256: await checksum(plainJson),
                timestamp: Date.now(),
                version: 2,
                encrypted: true
            }
        });
    }

    const api = {
        getHardwareId,
        getLicenseKeySeed,
        getDefaultEncryptionSeed,
        deriveKey,
        encrypt,
        decryptBytes,
        decryptText,
        checksum,
        verifyAndParsePlain,
        decryptAndVerify,
        buildHybridFiles,
        buildPerfectWrapper,
        buildPortablePlainWrapper,
        buildEncryptedAutoBackup,
        extractJsonPropertyRaw
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.BackupCrypto = api;
})();
