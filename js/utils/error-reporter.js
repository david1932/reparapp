/**
 * ErrorReporter Service
 * Captura automática y manual de errores de ejecución en Windows Electron,
 * almacenándolos en la base de datos local y enviándolos a la nube (Supabase).
 */
class ErrorReporter {
    constructor() {
        this.recentErrors = new Set();
        this.maxStoredLogs = 50;
        this.initialized = false;
    }

    /**
     * Inicializa los escuchadores globales de errores no capturados
     */
    init() {
        if (this.initialized) return;
        this.initialized = true;

        // 1. Captura de errores JS sintácticos y de ejecución
        window.addEventListener('error', (event) => {
            this.handleGlobalError(event.message, event.filename, event.lineno, event.colno, event.error);
        });

        // 2. Captura de promesas asíncronas rechazadas
        window.addEventListener('unhandledrejection', (event) => {
            const reason = event.reason;
            const message = reason instanceof Error ? reason.message : String(reason);
            const stack = reason instanceof Error ? reason.stack : '';
            this.reportError('Unhandled Promise Rejection: ' + message, stack, 'AsyncPromise');
        });

        console.log('[ErrorReporter] Sistema de monitoreo de errores activo');
    }

    /**
     * Handler interno para errores de window.onerror
     */
    handleGlobalError(msg, url, line, col, error) {
        const stack = error && error.stack ? error.stack : `At ${url}:${line}:${col}`;
        this.reportError(msg, stack, 'GlobalError');
    }

    /**
     * Reporta un error (automático o manual)
     * @param {string|Error} err 
     * @param {string} [customStack] 
     * @param {string} [category='Runtime'] 
     */
    async reportError(err, customStack = '', category = 'Runtime') {
        try {
            const message = err instanceof Error ? err.message : String(err);
            const stack = customStack || (err instanceof Error ? err.stack : '');

            // Evitar spam duplicado de errores idénticos en menos de 10 segundos
            const errorFingerprint = `${category}:${message.substring(0, 100)}`;
            if (this.recentErrors.has(errorFingerprint)) return;
            this.recentErrors.add(errorFingerprint);
            setTimeout(() => this.recentErrors.delete(errorFingerprint), 10000);

            // Obtener contexto del sistema
            const hwid = window.licenseManager?.fingerprint || (await window.api?.license?.getHwid?.()) || 'HWID-LOCAL';
            const licKey = localStorage.getItem('lic_key') || localStorage.getItem('license_key') || 'REDACTED_TENANT_KEY';
            const user = localStorage.getItem('current_user_email') || 'system';

            const errorPayload = {
                timestamp: new Date().toISOString(),
                category: category,
                message: message,
                stack: stack ? stack.substring(0, 2000) : '',
                hwid: hwid,
                license_key: licKey,
                app_version: '1.1.2-win',
                user_agent: navigator.userAgent,
                platform: 'Windows (Electron)',
                user: user,
                url: window.location.href
            };

            // 1. Guardar localmente
            await this.saveLocalLog(errorPayload);

            // 2. Intentar enviar a la nube (Supabase)
            this.sendToCloud(errorPayload);

        } catch (e) {
            console.error('[ErrorReporter] Fallo interno al procesar el reporte de error:', e);
        }
    }

    /**
     * Guarda el registro de error en IndexedDB / localStorage
     */
    async saveLocalLog(payload) {
        try {
            if (typeof db !== 'undefined' && db.setConfig) {
                const logs = (await db.getConfig('app_error_logs')) || [];
                logs.unshift(payload);
                if (logs.length > this.maxStoredLogs) logs.length = this.maxStoredLogs;
                await db.setConfig('app_error_logs', logs);
            } else {
                const existing = JSON.parse(localStorage.getItem('app_error_logs') || '[]');
                existing.unshift(payload);
                if (existing.length > this.maxStoredLogs) existing.length = this.maxStoredLogs;
                localStorage.setItem('app_error_logs', JSON.stringify(existing));
            }
        } catch (e) {
            console.error('[ErrorReporter] Error guardando log local:', e);
        }
    }

    /**
     * Envía el reporte a Supabase REST API en segundo plano
     */
    async sendToCloud(payload) {
        try {
            if (typeof SUPABASE_CONFIG === 'undefined' || !SUPABASE_CONFIG.url) return;

            const endpoint = `${SUPABASE_CONFIG.url}/rest/v1/error_logs`;
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'apikey': SUPABASE_CONFIG.anonKey,
                    'Authorization': `Bearer ${SUPABASE_CONFIG.anonKey}`,
                    'Prefer': 'return=minimal'
                },
                body: JSON.stringify(payload)
            });

            if (response.ok) {
                console.log('[ErrorReporter] Reporte de error enviado exitosamente a la nube');
            } else {
                console.warn('[ErrorReporter] Supabase error_logs response status:', response.status);
            }
        } catch (e) {
            console.warn('[ErrorReporter] No se pudo enviar el reporte a la nube (sin conexión o tabla ausente):', e.message);
        }
    }

    /**
     * Permite enviar un reporte manual de diagnóstico desde Ajustes
     */
    async sendManualDiagnostic(comments = '') {
        const payload = {
            timestamp: new Date().toISOString(),
            category: 'ManualDiagnostic',
            message: comments || 'Reporte de diagnóstico manual generado por el usuario',
            stack: 'Manual Trigger',
            hwid: window.licenseManager?.fingerprint || (await window.api?.license?.getHwid?.()) || 'HWID-LOCAL',
            license_key: localStorage.getItem('lic_key') || 'REDACTED_TENANT_KEY',
            app_version: '1.1.2-win',
            user_agent: navigator.userAgent,
            platform: 'Windows (Electron)',
            url: window.location.href
        };

        await this.saveLocalLog(payload);
        await this.sendToCloud(payload);
        return { success: true };
    }

    /**
     * Obtiene el historial de errores locales
     */
    async getLocalLogs() {
        try {
            if (typeof db !== 'undefined' && db.getConfig) {
                return (await db.getConfig('app_error_logs')) || [];
            }
            return JSON.parse(localStorage.getItem('app_error_logs') || '[]');
        } catch (e) {
            return [];
        }
    }
}

// Instancia global
window.errorReporter = new ErrorReporter();
window.errorReporter.init();
