/**
 * Settings UI Module
 * Gestión de ajustes, logo y copias de seguridad
 */

class SettingsUI {
    constructor() {
        this.pin = null;
        this.loadedTabs = new Set();
    }

    async _openSnapshotDB() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open('ReparAppSnapshotsDB', 1);
            req.onupgradeneeded = () => {
                const d = req.result;
                if (!d.objectStoreNames.contains('snapshots')) d.createObjectStore('snapshots', { keyPath: 'id' });
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('No se pudo abrir ReparAppSnapshotsDB'));
        });
    }

    async _putSnapshot(id, value) {
        const d = await this._openSnapshotDB();
        try {
            await new Promise((resolve, reject) => {
                const tx = d.transaction(['snapshots'], 'readwrite');
                tx.objectStore('snapshots').put({ id, value });
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } finally { try { d.close(); } catch (e) {} }
    }

    async _getSnapshot(id) {
        const d = await this._openSnapshotDB();
        try {
            return await new Promise((resolve, reject) => {
                const tx = d.transaction(['snapshots'], 'readonly');
                const req = tx.objectStore('snapshots').get(id);
                req.onsuccess = () => resolve(req.result ? req.result.value : null);
                req.onerror = () => reject(req.error);
            });
        } finally { try { d.close(); } catch (e) {} }
    }

    async _deleteSnapshot(id) {
        const d = await this._openSnapshotDB();
        try {
            await new Promise((resolve, reject) => {
                const tx = d.transaction(['snapshots'], 'readwrite');
                tx.objectStore('snapshots').delete(id);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } finally { try { d.close(); } catch (e) {} }
    }

    /**
     * Snapshot de seguridad antes de una restauración destructiva (paridad Android undoRestore).
     * Se guarda en una IndexedDB separada para que sobreviva al wipe de GestionAppDB.
     */
    async saveUndoSnapshot() {
        try {
            if (!window.backupManager || typeof window.backupManager.getBackupData !== 'function') return false;
            const data = await window.backupManager.getBackupData();
            const snapshot = { timestamp: Date.now(), data };
            await this._putSnapshot('undo_restore_snapshot', snapshot);
            this._undoSnapshotMeta = { timestamp: snapshot.timestamp, clientes: (data.clientes || []).length, reparaciones: (data.reparaciones || []).length };
            return true;
        } catch (e) {
            console.warn('saveUndoSnapshot error:', e);
            return false;
        }
    }

    async restoreUndoSnapshot() {
        try {
            const snapshot = await this._getSnapshot('undo_restore_snapshot');
            if (!snapshot || !snapshot.data) throw new Error('No hay copia de deshacer disponible');
            await db.wipeDatabase();
            await window.backupManager.importBackupData(snapshot.data);
            await this._deleteSnapshot('undo_restore_snapshot');
            return true;
        } catch (e) {
            console.warn('restoreUndoSnapshot error:', e);
            throw e;
        }
    }

    escAlert(v) {
        return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    escapeHtml(v) {
        return this.escAlert(v);
    }


    _defaultFiscalAlerts() {
        return [
            { id: 'default-303-130-trimestral', label: 'Modelo 303 / 130 trimestral', day: 20, frequency: 'QUARTERLY', isActive: true },
            { id: 'default-390-anual', label: 'Modelo 390 / resumen anual', day: 30, frequency: 'YEARLY', isActive: true }
        ];
    }

    async _getFiscalAlerts() {
        const saved = await db.getConfig('fiscal_alerts').catch(() => null);
        return Array.isArray(saved) ? saved : this._defaultFiscalAlerts();
    }

    async renderFiscalAlerts() {
        const container = document.getElementById('fiscal-alerts-list');
        if (!container) return;
        const alerts = await this._getFiscalAlerts();
        if (!alerts.length) {
            container.innerHTML = '<div style="font-size:0.8rem;color:var(--text-muted);">Sin alertas configuradas</div>';
            return;
        }
        const freqLabel = { MONTHLY: 'Mensual', QUARTERLY: 'Trimestral', YEARLY: 'Anual' };
        container.innerHTML = alerts.map((a, i) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 8px;background:var(--bg-secondary);border-radius:6px;font-size:0.8rem;">
                <span>${this.escAlert(a.label)} · día ${Number(a.day) || 20} · ${freqLabel[String(a.frequency || 'QUARTERLY').toUpperCase()] || a.frequency}</span>
                <button type="button" class="btn btn-secondary btn-sm btn-del-fiscal-alert" data-index="${i}" style="padding:2px 8px;">🗑️</button>
            </div>`).join('');
        container.querySelectorAll('.btn-del-fiscal-alert').forEach(btn => {
            btn.addEventListener('click', async () => {
                const list = await this._getFiscalAlerts();
                list.splice(parseInt(btn.dataset.index, 10), 1);
                await db.saveConfig('fiscal_alerts', list);
                await this.renderFiscalAlerts();
                if (window.app?.showToast) window.app.showToast('Alerta fiscal eliminada', 'success');
            });
        });
    }

    async addFiscalAlert() {
        const labelEl = document.getElementById('fiscal-alert-label');
        const dayEl = document.getElementById('fiscal-alert-day');
        const freqEl = document.getElementById('fiscal-alert-frequency');
        const label = (labelEl?.value || '').trim();
        const day = parseInt(dayEl?.value, 10);
        const frequency = freqEl?.value || 'QUARTERLY';
        if (!label) { if (window.app?.showToast) window.app.showToast('Escribe el nombre de la alerta', 'warning'); return; }
        if (!Number.isFinite(day) || day < 1 || day > 31) { if (window.app?.showToast) window.app.showToast('Día inválido (1-31)', 'warning'); return; }
        const list = await this._getFiscalAlerts();
        list.push({ id: 'alert-' + Date.now(), label, day, frequency, isActive: true });
        await db.saveConfig('fiscal_alerts', list);
        if (labelEl) labelEl.value = '';
        await this.renderFiscalAlerts();
        if (window.app?.showToast) window.app.showToast('Alerta fiscal añadida', 'success');
    }

    async initAIConfigUI() {
        if (this._aiUIInited) { await this._loadAIConfig(); return; }
        this._aiUIInited = true;
        document.getElementById('btn-save-ai-config')?.addEventListener('click', () => this.saveAIConfig());
        document.getElementById('btn-test-ai')?.addEventListener('click', () => this.testAIConfig());
        document.getElementById('btn-ai-model-ok')?.addEventListener('click', () => this.runAiModelAction());
        document.getElementById('btn-whisper-local-ok')?.addEventListener('click', () => this.runWhisperLocalAction());
        if (window.api?.ai?.onWhisperLocalProgress && !this._whisperProgressBound) {
            this._whisperProgressBound = true;
            window.api.ai.onWhisperLocalProgress((p) => {
                const st = document.getElementById('ai-whisper-local-status');
                if (!st) return;
                st.style.color = 'var(--text-secondary)';
                const pct = p && p.percent ? ' ' + p.percent + '%' : '';
                st.textContent = '⏳ ' + ((p && p.stage) || 'Procesando') + pct;
            });
        }
        document.getElementById('ai-available-models')?.addEventListener('change', (e) => {
            const m = e.target.value;
            if (m) { const inp = document.getElementById('ai-model'); if (inp) inp.value = m; }
        });
        await this._loadAIConfig();
        this.refreshWhisperLocalStatus();
    }

    async _loadAIConfig() {
        try {
            const g = async (k, d = '') => (await db.getConfig(k).catch(() => null)) ?? d;
            const en = await g('ai_enabled', false);
            const enabledEl = document.getElementById('ai-enabled');
            if (enabledEl) enabledEl.checked = en === true || en === 'true';
            const baseEl = document.getElementById('ai-base-url');
            if (baseEl) baseEl.value = await g('ai_base_url', 'http://127.0.0.1:11434/v1');
            const modelEl = document.getElementById('ai-model');
            if (modelEl) modelEl.value = await g('ai_model', '');
            const keyEl = document.getElementById('ai-api-key');
            if (keyEl) {
                let storedKey = '';
                try { if (window.api?.secrets?.get) storedKey = await window.api.secrets.get('ai_api_key') || ''; } catch (_) {}
                if (!storedKey) {
                    const legacy = await g('ai_api_key', '');
                    if (legacy) {
                        storedKey = legacy;
                        try { if (window.api?.secrets?.set) { await window.api.secrets.set('ai_api_key', legacy); await db.saveConfig('ai_api_key', ''); } } catch (_) {}
                    }
                }
                keyEl.value = storedKey || '';
            }
            const wUrlEl = document.getElementById('ai-whisper-url');
            if (wUrlEl) wUrlEl.value = await g('ai_whisper_url', '');
            const wModelEl = document.getElementById('ai-whisper-model');
            if (wModelEl) wModelEl.value = await g('ai_whisper_model', '');
            const voiceModeEl = document.getElementById('ai-voice-mode');
            if (voiceModeEl) voiceModeEl.value = await g('ai_voice_mode', 'auto');
            const wlModel = document.getElementById('ai-whisper-local-model');
            if (wlModel) wlModel.value = await g('ai_whisper_local_model', 'base');
        } catch (e) { /* noop */ }
    }

    async saveAIConfig() {
        try {
            const enabled = !!document.getElementById('ai-enabled')?.checked;
            const baseUrl = (document.getElementById('ai-base-url')?.value || 'http://127.0.0.1:11434/v1').trim();
            const model = (document.getElementById('ai-model')?.value || '').trim();
            const apiKey = (document.getElementById('ai-api-key')?.value || '').trim();
            await db.saveConfig('ai_enabled', enabled);
            await db.saveConfig('ai_base_url', baseUrl);
            await db.saveConfig('ai_model', model);
            try {
                if (window.api?.secrets?.set) { await window.api.secrets.set('ai_api_key', apiKey); await db.saveConfig('ai_api_key', ''); }
                else await db.saveConfig('ai_api_key', apiKey);
            } catch (_) { await db.saveConfig('ai_api_key', apiKey); }
            const whisperUrl = (document.getElementById('ai-whisper-url')?.value || '').trim();
            const whisperModel = (document.getElementById('ai-whisper-model')?.value || '').trim();
            await db.saveConfig('ai_whisper_url', whisperUrl);
            await db.saveConfig('ai_whisper_model', whisperModel);
            const voiceMode = document.getElementById('ai-voice-mode')?.value || 'auto';
            await db.saveConfig('ai_voice_mode', voiceMode);
            const localWhisperModel = document.getElementById('ai-whisper-local-model')?.value || 'base';
            await db.saveConfig('ai_whisper_local_model', localWhisperModel);
            const st = document.getElementById('ai-config-status');
            if (st) { st.style.color = 'var(--status-completed)'; st.textContent = '✅ Configuración IA guardada'; }
            if (window.app?.showToast) window.app.showToast('Configuración IA guardada', 'success');
            return true;
        } catch (e) { if (window.app?.showToast) window.app.showToast('Error guardando IA: ' + e.message, 'error'); return false; }
    }

    async testAIConfig() {
        const st = document.getElementById('ai-config-status');
        const btn = document.getElementById('btn-test-ai');
        if (btn) btn.disabled = true;
        try {
            await this.saveAIConfig();
            if (!window.AiAssistant) throw new Error('Motor IA no cargado');
            if (st) { st.style.color = 'var(--text-secondary)'; st.textContent = 'Probando conexión…'; }
            const res = await window.AiAssistant.testLLM();
            if (res && res.success) {
                if (st) { st.style.color = 'var(--status-completed)'; st.textContent = '✅ Conexión correcta: ' + String(res.text || 'OK').slice(0, 80); }
                if (window.app?.showToast) window.app.showToast('Modelo IA conectado', 'success');
            } else {
                if (st) { st.style.color = 'var(--status-rejected)'; st.textContent = '❌ ' + ((res && res.error) || 'Error de conexión'); }
            }
        } catch (e) {
            if (st) { st.style.color = 'var(--status-rejected)'; st.textContent = '❌ ' + (e.message || e); }
        } finally { if (btn) btn.disabled = false; }
    }

    async initAlertsUI() {
        if (this._alertsUIInited) { await this.renderFiscalAlerts(); return; }
        this._alertsUIInited = true;
        const scopeSel = document.getElementById('notification-scope');
        if (scopeSel) {
            scopeSel.value = (await db.getConfig('notification_scope').catch(() => null)) || 'all';
            scopeSel.addEventListener('change', async () => {
                await db.saveConfig('notification_scope', scopeSel.value);
                if (window.app?.showToast) window.app.showToast('Ámbito de notificaciones guardado', 'success');
            });
        }
        document.getElementById('btn-add-fiscal-alert')?.addEventListener('click', () => this.addFiscalAlert());
        await this.renderFiscalAlerts();
        const undoBtn = document.getElementById('btn-undo-restore');
        if (undoBtn) {
            const snap = await this._getSnapshot('undo_restore_snapshot').catch(() => null);
            undoBtn.style.display = snap ? 'flex' : 'none';
            if (snap && !undoBtn.dataset.bound) {
                undoBtn.dataset.bound = 'true';
                undoBtn.addEventListener('click', () => {
                    window.app?.showConfirm?.('Deshacer última restauración', 'Se restaurarán los datos previos a la última restauración destructiva. ¿Continuar?', async () => {
                        try {
                            undoBtn.disabled = true;
                            await this.restoreUndoSnapshot();
                        } catch (e) {
                            undoBtn.disabled = false;
                            if (window.app?.showToast) window.app.showToast('Error al deshacer: ' + (e.message || e), 'error');
                        }
                    });
                });
            }
        }
    }

    normalizePrinterConnectionType(v) {
        const s = String(v || '').trim().toLowerCase();
        if (s.includes('bluetooth') || s === 'bt' || s === 'com' || s === 'serial') return 'bluetooth';
        if (s.includes('wifi') || s.includes('network') || s === 'red' || s.includes('tcp')) return 'wifi';
        return 'system';
    }

    normalizePrinterPaperType(v) {
        const s = String(v || '').trim().toLowerCase();
        if (s === 'a4') return 'a4';
        if (s === 'label' || s.includes('etiqueta')) return 'label';
        if (s.includes('80')) return '80mm';
        if (s.includes('57')) return '57mm';
        return '58mm';
    }

    normalizePrinterCom(v) {
        const m = String(v || '').trim().toUpperCase().match(/COM\s*\d+/);
        return m ? m[0].replace(/\s+/g, '') : '';
    }

    async detectComPorts() {
        try {
            if (!window.api?.printer?.listComPorts) throw new Error('API de puertos no disponible');
            const res = await window.api.printer.listComPorts();
            const ports = (res && Array.isArray(res.ports)) ? res.ports : [];
            if (!ports.length) {
                app.showToast('No se detectaron puertos COM. Empareja la impresora en Bluetooth de Windows.', 'warning');
                return;
            }
            const bt = ports.find(p => p.bluetooth && p.outgoing) || ports.find(p => p.bluetooth) || ports[0];
            const el = document.getElementById('pos-printer-com');
            if (el && bt?.port) el.value = this.normalizePrinterCom(bt.port);
            const hint = document.getElementById('pos-printer-com-hint');
            if (hint) hint.textContent = ports.map(p => `${p.port}: ${p.name}${p.outgoing ? ' (salida)' : ''}`).join(' | ');
            app.showToast('Puerto detectado: ' + bt.port + ' (' + (bt.name || 'Bluetooth') + ')', 'success');
            await this.refreshPrinterDiagnostics();
        } catch (e) {
            app.showToast('Error detectando puertos COM: ' + (e.message || e), 'error');
        }
    }

    async refreshPrinterDiagnostics() {
        if (window.universalPrinter) return await window.universalPrinter.refreshSettingsUI();
        return null;
    }

    async openBluetoothSettings() {
        try {
            if (window.api?.openExternal) window.api.openExternal('ms-settings:bluetooth');
            else window.open('ms-settings:bluetooth');
        } catch (e) {
            app.showToast('Abre Configuración de Windows → Bluetooth y dispositivos', 'info');
        }
    }

    async detectSystemPrinters() {
        const diag = await this.refreshPrinterDiagnostics();
        if (!diag) return;
        const el = document.getElementById('pos-printer-name');
        if (el && !el.value) {
            const candidate = diag.detected.thermalPrinters[0]?.name || diag.detected.defaultPrinter || diag.detected.realPrinters[0]?.name || '';
            if (candidate) el.value = candidate;
        }
        if (diag.detected.windowsPrinters.length) {
            app.showToast('Impresoras Windows detectadas: ' + diag.detected.windowsPrinters.length, 'success');
        } else {
            app.showToast('No se detectaron impresoras instaladas en Windows', 'warning');
        }
    }

    async applySuggestedCom(port) {
        const normalized = this.normalizePrinterCom(port);
        if (!normalized) return;
        const connEl = document.getElementById('pos-connection-type');
        if (connEl) connEl.value = 'bluetooth';
        const comEl = document.getElementById('pos-printer-com');
        if (comEl) comEl.value = normalized;
        this.togglePrinterConnectionFields();
        await db.saveConfig('pos_connection_type', 'bluetooth');
        await db.saveConfig('pos_printer_com', normalized);
        app.showToast('Puerto Bluetooth configurado: ' + normalized, 'success');
        await this.refreshPrinterDiagnostics();
    }

    async applySuggestedPrinter(name) {
        if (!name) return;
        const connEl = document.getElementById('pos-connection-type');
        if (connEl) connEl.value = 'system';
        const nameEl = document.getElementById('pos-printer-name');
        if (nameEl) nameEl.value = name;
        this.togglePrinterConnectionFields();
        await db.saveConfig('pos_connection_type', 'system');
        await db.saveConfig('pos_printer_name', name);
        app.showToast('Impresora Windows configurada: ' + name, 'success');
        await this.refreshPrinterDiagnostics();
    }

    async autoConfigurePrinter() {
        if (!window.universalPrinter) return;
        try {
            const res = await window.universalPrinter.autoConfigure();
            if (!res.success) {
                app.showToast(res.error || 'No se detectaron impresoras', 'warning');
                await this.refreshPrinterDiagnostics();
                return;
            }
            const cfg = res.config;
            const connEl = document.getElementById('pos-connection-type');
            if (connEl) connEl.value = cfg.connectionType;
            const comEl = document.getElementById('pos-printer-com');
            if (comEl) comEl.value = cfg.comPort || '';
            const nameEl = document.getElementById('pos-printer-name');
            if (nameEl) nameEl.value = cfg.systemPrinter || '';
            const paperEl = document.getElementById('pos-printer-type');
            if (paperEl) paperEl.value = cfg.paperType || '58mm';
            const baudEl = document.getElementById('pos-printer-baud');
            if (baudEl) baudEl.value = String(cfg.baud || 9600);
            this.togglePrinterConnectionFields();
            app.showToast('Configurado: ' + res.routeLabel, 'success');
            await this.refreshPrinterDiagnostics();
        } catch (e) {
            app.showToast('Error al configurar impresora: ' + (e.message || e), 'error');
        }
    }

    /**
     * Guarda datos de empresa y configuración fiscal
     */
    async saveCompanyData() {
        const companyName = document.getElementById('company-name')?.value || '';
        const companyLegalName = document.getElementById('company-legal-name')?.value || '';
        const companyTaxId = document.getElementById('company-tax-id')?.value || '';
        const companyAddress = document.getElementById('company-address')?.value || '';
        const companyPhone = document.getElementById('company-phone')?.value || '';
        const trackingUrl = document.getElementById('company-tracking-url')?.value || '';
        const posPrinterName = document.getElementById('pos-printer-name')?.value || '';
        const posPrinterType = this.normalizePrinterPaperType(document.getElementById('pos-printer-type')?.value || '58mm');
        const labelPrinterName = document.getElementById('label-printer-name')?.value || '';
        const docPrinterName = document.getElementById('doc-printer-name')?.value || '';
        const posConnectionType = this.normalizePrinterConnectionType(document.getElementById('pos-connection-type')?.value || 'system');
        const posPrinterIp = document.getElementById('pos-printer-ip')?.value || '';
        const posPrinterPort = parseInt(document.getElementById('pos-printer-port')?.value || '9100');
        const posPrinterCom = this.normalizePrinterCom(document.getElementById('pos-printer-com')?.value || '');
        const posPrinterBaud = parseInt(document.getElementById('pos-printer-baud')?.value || '9600', 10) || 9600;
        const cashDrawerPin = parseInt(document.getElementById('pos-drawer-pin')?.value || '2', 10) || 2;
        const autoOpenDrawer = document.getElementById('setting-auto-drawer')?.checked !== false;
        const demoDrawer = document.getElementById('setting-demo-drawer')?.checked === true;
        const priceIncludesVat = document.getElementById('company-price-includes-vat')?.checked !== false;
        const verifactuMode = 'VERIFACTU'; // SOLO VERI*FACTU
        const verifactuEnabled = true;
        const verifactuEnvironment = (document.getElementById('verifactu-environment')?.value || 'produccion').toLowerCase() === 'pruebas' ? 'pruebas' : 'produccion';
        const verifactuProducerName = (document.getElementById('verifactu-producer-name')?.value || '').trim();
        const verifactuProducerNif = (document.getElementById('verifactu-producer-nif')?.value || '').trim().toUpperCase();
        const verifactuSystemName = (document.getElementById('verifactu-system-name')?.value || '').trim();
        const verifactuSystemId = (document.getElementById('verifactu-system-id')?.value || '').trim().slice(0,2);
        const verifactuSystemVersion = (document.getElementById('verifactu-system-version')?.value || '').trim();
        const verifactuInstallationId = (document.getElementById('verifactu-installation-id')?.value || '').trim();
        if (verifactuMode === 'VERIFACTU') {
            const certThumb = String(await db.getConfig('verifactu_cert_thumbprint') || '').trim();
            if (!certThumb) {
                app.showToast('Para activar VERI*FACTU debes importar o seleccionar un certificado digital.', 'error');
                return;
            }
        }

        // Tax values
        const taxIva = document.getElementById('company-tax-iva')?.value || '21';
        const taxIrpf = document.getElementById('company-tax-irpf')?.value || '0';

        // Accounting Mode & International config
        const accountingMode = document.getElementById('company-accounting-mode')?.value || 'spain';
        const intlTaxLabel = document.getElementById('intl-tax-label')?.value || '';
        const intlTaxRates = document.getElementById('intl-tax-rates')?.value || '';
        const intlRetLabel = document.getElementById('intl-ret-label')?.value || '';
        const intlRetRates = document.getElementById('intl-ret-rates')?.value || '';

        try {
            await db.saveConfig('company_name', companyName);
            await db.saveConfig('company_dni', companyTaxId);
            await db.saveConfig('company_legal_name', companyLegalName);
            await db.saveConfig('company_address', companyAddress);
            await db.saveConfig('company_phone', companyPhone);
            const companyEmail = document.getElementById('company-email')?.value || '';
            await db.saveConfig('company_email', companyEmail);

            await db.saveConfig('tracking_url', trackingUrl);
            await db.saveConfig('pos_printer_name', posPrinterName);
            await db.saveConfig('pos_printer_type', posPrinterType);
            await db.saveConfig('label_printer_name', labelPrinterName);
            if (document.getElementById('doc-printer-name')?.dataset.loaded === '1') {
                await db.saveConfig('doc_printer_name', docPrinterName);
            }
            await db.saveConfig('pos_connection_type', posConnectionType);
            await db.saveConfig('pos_printer_ip', posPrinterIp);
            await db.saveConfig('pos_printer_port', posPrinterPort);
            await db.saveConfig('pos_printer_com', posPrinterCom);
            await db.saveConfig('pos_printer_baud', posPrinterBaud);
            await db.saveConfig('cash_drawer_pin', cashDrawerPin);
            await db.saveConfig('auto_open_cash_drawer', autoOpenDrawer);
            await db.saveConfig('demo_cash_drawer', demoDrawer);
            await db.saveConfig('price_includes_vat', priceIncludesVat);
            await db.saveConfig('verifactu_enabled', verifactuEnabled);
            await db.saveConfig('verifactu_mode', verifactuMode);
            await db.saveConfig('verifactu_environment', verifactuEnvironment);
            await db.saveConfig('verifactu_productor_nombre', verifactuProducerName);
            await db.saveConfig('verifactu_productor_nif', verifactuProducerNif);
            await db.saveConfig('verifactu_sistema_nombre', verifactuSystemName);
            await db.saveConfig('verifactu_sistema_id', verifactuSystemId);
            await db.saveConfig('verifactu_sistema_version', verifactuSystemVersion);
            await db.saveConfig('verifactu_numero_instalacion', verifactuInstallationId);
            window.app_verifactu_mode = verifactuMode;
            window.app_verifactu_environment = verifactuEnvironment;

            // Save Tax Config
            const taxEntity = document.getElementById('company-tax-entity').value;
            await db.saveConfig('tax_iva', taxIva);
            await db.saveConfig('tax_irpf', taxIrpf);
            await db.saveConfig('tax_entity', taxEntity);

            // Save Accounting Mode & Intl
            await db.saveConfig('accounting_mode', accountingMode);
            await db.saveConfig('intl_tax_label', intlTaxLabel);
            await db.saveConfig('intl_tax_rates', intlTaxRates);
            await db.saveConfig('intl_ret_label', intlRetLabel);
            await db.saveConfig('intl_ret_rates', intlRetRates);

            // Save Currency
            const currency = document.getElementById('company-currency').value;
            await db.saveConfig('app_currency', currency);
            window.app_currency = currency;

            // Save Billing / Numbering Config
            const invoiceDigits = document.getElementById('company-invoice-digits')?.value || '4';
            const numberingModel = document.getElementById('company-numbering-model')?.value || 'prefix-num';
            const invoicePrefix = document.getElementById('company-invoice-prefix')?.value || '';
            const ticketPrefix = document.getElementById('company-ticket-prefix')?.value || '';
            const budgetPrefix = document.getElementById('company-budget-prefix')?.value || '';
            let invoiceVisualModel = document.getElementById('company-invoice-model')?.value || 'MODERN';
            if (!['MODERN','COMPACT','MINIMAL','BAND','TECH'].includes(invoiceVisualModel)) invoiceVisualModel = 'MODERN';
            await db.saveConfig('invoice_digits', invoiceDigits);
            await db.saveConfig('numbering_model', numberingModel);
            await db.saveConfig('invoice_prefix', invoicePrefix);
            await db.saveConfig('ticket_prefix', ticketPrefix);
            await db.saveConfig('budget_prefix', budgetPrefix);
            await db.saveConfig('invoice_visual_model', invoiceVisualModel);

            app.showToast(i18n.t('toast_saved'), 'success');

            // Guardar configuración de ajustes en la nube (app_config), igual que Android
            try {
                if (window.setupWizard && typeof window.setupWizard.pushConfigToCloud === 'function') {
                    window.setupWizard.pushConfigToCloud().catch(() => {});
                }
            } catch (_) { /* noop */ }

            // Refresh UIs that use currency
            if (window.managerUI) window.managerUI.renderDashboard();
            if (window.repairsUI) window.repairsUI.render();
            if (window.invoicesUI) window.invoicesUI.render();
            if (window.inventoryUI) window.inventoryUI.render();
            app.renderDashboard(); // Main dashboard
        } catch (e) {
            console.error(e);
            app.showToast(i18n.t('toast_error'), 'error');
        }
    }

    /**
     * Cambia el modo de entidad (Autónomo / Sociedad) en la UI
     */
    setEntityMode(mode) {
        const btnAuto = document.getElementById('btn-entity-autonomo');
        const btnSoc = document.getElementById('btn-entity-sociedad');
        const labelLegal = document.getElementById('label-legal-name');
        const labelTax = document.getElementById('label-tax-id');
        const inputLegal = document.getElementById('company-legal-name');
        const inputTax = document.getElementById('company-tax-id');
        const entitySelect = document.getElementById('company-tax-entity');

        if (btnAuto) { btnAuto.classList.remove('active'); if (mode === 'autonomo') btnAuto.classList.add('active'); }
        if (btnSoc) { btnSoc.classList.remove('active'); if (mode === 'sociedad') btnSoc.classList.add('active'); }

        if (mode === 'autonomo') {
            if (labelLegal) labelLegal.textContent = 'Nombre y Apellidos';
            if (labelTax) labelTax.textContent = 'NIF / DNI / NIE';
            if (inputLegal) inputLegal.placeholder = 'Nombre y apellidos del titular';
            if (inputTax) inputTax.placeholder = '12345678A';
        } else {
            if (labelLegal) labelLegal.textContent = 'Razón Social (Empresa)';
            if (labelTax) labelTax.textContent = 'CIF / NIF';
            if (inputLegal) inputLegal.placeholder = 'Nombre de la empresa S.L.';
            if (inputTax) inputTax.placeholder = 'B12345678';
        }

        if (entitySelect) {
            entitySelect.value = mode;
            try { this.handleEntityChange(mode); } catch(e) { console.log('entity change error:', e); }
        }
    }

    /**
     * Ajusta los valores por defecto según la entidad
     */
    handleEntityChange(type) {
        const elIrpf = document.getElementById('company-tax-irpf');
        const elLabel = document.getElementById('label-tax-irpf');

        if (type === 'sociedad') {
            if (elLabel) elLabel.textContent = i18n.t('set_tax_irpf_label_sociedad');
            if (elIrpf && elIrpf.value == '0') elIrpf.value = '25'; // Default IS
        } else {
            if (elLabel) elLabel.textContent = i18n.t('set_tax_irpf_label_autonomo');
            if (elIrpf && elIrpf.value == '25') elIrpf.value = '0'; // Reset if it was IS default (usually 0 for retention on invoices, calculation is internal)
        }
    }

    /**
     * Maneja el cambio de modo de contabilidad
     */
    handleAccountingModeChange(mode) {
        // Update hidden input
        const input = document.getElementById('company-accounting-mode');
        if (input) input.value = mode;

        // Update active class on buttons
        document.getElementById('btn-mode-spain')?.classList.toggle('active', mode === 'spain');
        document.getElementById('btn-mode-intl')?.classList.toggle('active', mode === 'international');

        // Toggle configurations
        const spainConfig = document.getElementById('spain-tax-config');
        const intlConfig = document.getElementById('intl-tax-config');

        if (spainConfig) spainConfig.style.display = mode === 'spain' ? 'block' : 'none';
        if (intlConfig) intlConfig.style.display = mode === 'international' ? 'block' : 'none';
    }

    /**
     * Inicializa el módulo
     */
    async init() {
        // Delegación de clicks en pestañas de settings (Mover al inicio para garantizar robustez)
        const tabsBar = document.getElementById('settings-tabs-bar');
        if (tabsBar) {
            tabsBar.addEventListener('click', (e) => {
                const btn = e.target.closest('.settings-tab-btn');
                if (!btn) return;
                const tabId = btn.dataset.tab;
                if (tabId) this.switchTab(tabId);
            });
        }

        // Cargar configuración inicial
        try { await this.loadSettings(); } catch(e) { console.error('Error in loadSettings:', e); }
        try { await this.loadTemplates(); } catch(e) { console.error('Error in loadTemplates:', e); }
        try { await this.loadFolderPaths(); } catch(e) { console.error('Error in loadFolderPaths:', e); }
        try { await this.loadAutoLaunch(); } catch(e) { console.error('Error in loadAutoLaunch:', e); }
        try { await this.initBiometric(); } catch(e) { console.error('Error in initBiometric:', e); }
        try { this.updateDriveUI(); } catch(e) { console.error('Error in updateDriveUI:', e); }
        try { this.updateCalendarUI(); } catch(e) { console.error('Error in updateCalendarUI:', e); }

        // Inicializar selector de idioma
        const langSelector = document.getElementById('app-language-selector');
        if (langSelector && window.i18n) {
            langSelector.value = i18n.currentLocale;
            langSelector.addEventListener('change', (e) => i18n.setLocale(e.target.value));
        }

        // Listeners Logo
        document.getElementById('btn-upload-logo')?.addEventListener('click', () => document.getElementById('logo-input')?.click());
        document.getElementById('logo-input')?.addEventListener('change', (e) => this.handleLogoUpload(e, 'app'));
        document.getElementById('btn-delete-logo')?.addEventListener('click', () => this.deleteLogo('app'));
        document.getElementById('btn-upload-invoice-logo')?.addEventListener('click', () => document.getElementById('invoice-logo-input')?.click());
        document.getElementById('invoice-logo-input')?.addEventListener('change', (e) => this.handleLogoUpload(e, 'invoice'));
        document.getElementById('btn-delete-invoice-logo')?.addEventListener('click', () => this.deleteLogo('invoice'));

        this.initVerifactuCertificateUI();
        try { await this.refreshVerifactuCertificateUI(); } catch(e) { console.error('Error cargando certificados:', e); }
        try { await this.refreshVerifactuQueueStatus(); } catch(e) { console.error('Error consultando cola AEAT:', e); }

        // Listeners Régimen Entidad
        document.getElementById('btn-entity-autonomo')?.addEventListener('click', () => this.setEntityMode('autonomo'));
        document.getElementById('btn-entity-sociedad')?.addEventListener('click', () => this.setEntityMode('sociedad'));

        // Listeners Backup (BackupManager dropdown)
        const exportSelect = document.getElementById('export-select');
        const importSelect = document.getElementById('import-select');
        const exportDesc = document.getElementById('export-desc');
        const importDesc = document.getElementById('import-desc');

        const updateDesc = (select, descEl) => {
            const opt = select.options[select.selectedIndex];
            if (opt && opt.dataset.desc) descEl.textContent = opt.dataset.desc;
        };
        exportSelect?.addEventListener('change', () => updateDesc(exportSelect, exportDesc));
        importSelect?.addEventListener('change', () => updateDesc(importSelect, importDesc));
        document.getElementById('settings-whatsapp-app')?.addEventListener('change', async (e) => {
            try { const v = e.target.value || 'web'; await db.saveConfig('whatsapp_app', v); window.whatsappAppMode = v; app.showToast('App de WhatsApp actualizada', 'success'); } catch (_) {}
        });
        document.getElementById('import-stock-policy')?.addEventListener('change', async (e) => {
            try { await db.saveConfig('stock_restore_policy', e.target.value || 'smart'); app.showToast('Política de stock guardada', 'success'); } catch (_) {}
        });
        // Set initial descriptions
        if (exportSelect && exportDesc) updateDesc(exportSelect, exportDesc);
        if (importSelect && importDesc) updateDesc(importSelect, importDesc);
        try { const waSel = document.getElementById('settings-whatsapp-app'); if (waSel) waSel.value = await db.getConfig('whatsapp_app') || 'web'; } catch (_) {}
        try { const spEl = document.getElementById('import-stock-policy'); if (spEl) spEl.value = await db.getConfig('stock_restore_policy') || 'smart'; } catch (_) {}

        document.getElementById('btn-execute-export')?.addEventListener('click', () => {
            const val = exportSelect?.value;
            if (val === 'hybrid-zip') backupManager.exportHybridZip();
            else if (val === 'perfect-json') backupManager.exportPerfectJson();
            else if (val === 'invoices-zip') backupManager.exportInvoicesZip();
            else if (val === 'gestoria-zip') backupManager.exportGestoriaZip();
            else if (val === 'inventory') backupManager.exportInventoryJson();
            else if (val === 'verifactu-csv') backupManager.exportVerifactuCsv();
            else if (val === 'verifactu-xml') backupManager.exportAeatXml();
            else if (val === 'photos-zip') backupManager.exportPhotosZip();
        });

        const fileInput = document.getElementById('backup-input-file');
        document.getElementById('btn-execute-import')?.addEventListener('click', () => {
            const val = importSelect?.value;
            if (val === 'ai-csv') {
                window.universalImportUI?.openMigrationWizard();
                return;
            }
            if (val === 'csv') {
                document.getElementById('btn-trigger-import-csv')?.click();
                return;
            }
            fileInput?.click();
        });
        fileInput?.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const val = importSelect?.value;
            if (val === 'restore-1to1') {
                backupManager.importPerfectJson(file);
            } else {
                backupManager.importFromFile(file);
            }
            e.target.value = '';
        });

        // Update import description to match selected option (overrides general updateDesc for special options)
        const updateImportDesc = () => {
            const opt = importSelect?.options[importSelect.selectedIndex];
            if (!opt || !importDesc) return;
            if (opt.value === 'inventory') {
                importDesc.textContent = 'Selecciona un archivo .json con stockItems y proveedores. Compatible con exportación "Inventario" de Android.';
            } else if (opt.value === 'legacy') {
                importDesc.textContent = 'Selecciona un archivo .json con clientes, reparaciones y facturas (formato legado o de terceros). Los datos se fusionan con los existentes.';
            } else {
                // Restore standard description from option data attribute
                updateDesc(importSelect, importDesc);
            }
        };
        importSelect?.addEventListener('change', updateImportDesc);

        document.getElementById('btn-deduplicate')?.addEventListener('click', () => this.handleDeduplication());
        const btnAutoBackup = document.getElementById('btn-setup-autobackup');
        if (btnAutoBackup) {
            btnAutoBackup.addEventListener('click', () => {
                this.handleSetupAutoBackup();
            });
        } else {
            console.error('CRITICAL: Auto-backup button NOT found in DOM.');
        }

        // Auto-backup scheduling
        this._initAutoBackupScheduler();

        // Listeners Seguridad
        document.getElementById('btn-save-pin')?.addEventListener('click', () => this.savePin());
        // btn-clear-data tiene onclick inline para mayor seguridad/simpleza



        // Accordion toggle para plantillas WhatsApp
        document.querySelectorAll('.template-collapse-header').forEach(header => {
            header.addEventListener('click', () => {
                const targetId = header.dataset.target;
                if (!targetId) return;
                const body = document.getElementById('body-' + targetId);
                const icon = header.querySelector('.template-collapse-icon');
                if (!body || !icon) return;

                const wasOpen = body.classList.contains('open');
                // Cerrar todos
                document.querySelectorAll('.template-collapse-body').forEach(b => b.classList.remove('open'));
                document.querySelectorAll('.template-collapse-icon').forEach(i => i.textContent = '➕');
                // Abrir solo si estaba cerrado
                if (!wasOpen) {
                    body.classList.add('open');
                    icon.textContent = '➖';
                }
            });
        });

        // Check local sync status AND auto-backup status
        this.updateLocalSyncStatus();
        this.updateAutoBackupStatus();

        // Attempt Auto-Backup on startup (if configured)
        setTimeout(() => this.performAutoBackup(true), 5000); // Wait 5s to not block init

        // Listeners Datos Empresa (evitar recarga formulario)
        document.getElementById('form-company-data')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveCompanyData();
        });

        // Listeners Supabase Cloud (YA NO NECESARIOS, usan onclick global manualSupabaseSave)
        // Se mantienen comentados por si acaso
        // document.getElementById('btn-save-supabase')?.addEventListener('click', () => this.saveSupabaseConfig());

        // Listeners Plantillas WhatsApp
        document.getElementById('form-templates')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveTemplates();
        });
        document.getElementById('btn-reset-templates')?.addEventListener('click', () => this.handleResetTemplates());

        // Listeners Staff Management
        // Listeners Staff Management (Via Inline HTML onclick for reliability)
        // document.getElementById('btn-add-staff')?.addEventListener('click', () => this.handleAddStaff());

        // Listener Bloqueo App
        document.getElementById('check-app-lock')?.addEventListener('change', (e) => this.toggleAppLock(e.target.checked));

        // Lock Screen Input (Enter key)
        document.getElementById('lock-pin')?.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.unlockApp();
        });

        // Verificar bloqueo al inicio
        this.checkLock();

        // Listener Diagnóstico (Emergency)
        document.getElementById('btn-diagnose-data')?.addEventListener('click', () => this.handleDiagnoseData());

        // Listeners Datos Legales
        document.getElementById('btn-save-legal')?.addEventListener('click', () => this.saveLegalData());
        document.getElementById('btn-reset-legal')?.addEventListener('click', () => this.resetLegalData());

        // Staff modal close buttons
        document.querySelectorAll('[data-close-modal="modal-staff"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeStaffModal());
        });
        try { await this.initAlertsUI(); } catch (e) { console.warn("initAlertsUI:", e); }
        try { await this.initAIConfigUI(); } catch (e) { console.warn("initAIConfigUI:", e); }
    }

    /**
     * Cambia entre pestañas de ajustes
     * @param {string} tabId ID del contenedor de la pestaña
     */
    switchTab(tabId) {
        // 1. Quitar 'active' y ocultar contenidos
        document.querySelectorAll('.settings-tab-btn').forEach(btn => btn.classList.remove('active'));
        document.querySelectorAll('.settings-tab-content').forEach(content => {
            content.classList.remove('active');
            content.style.display = 'none';
        });

        // 2. Activar el botón clickado
        const activeBtn = document.querySelector(`.settings-tab-btn[data-tab="${tabId}"]`);
        if (activeBtn) activeBtn.classList.add('active');

        // 3. Mostrar el contenido activo con display grid
        const activeContent = document.getElementById(tabId);
        if (activeContent) {
            activeContent.classList.add('active');
            activeContent.style.display = 'grid';
        }

        // PERF: Carga bajo demanda (Lazy Load)
        if (this.loadedTabs && !this.loadedTabs.has(tabId)) {
            console.log(`🚀 Lazy Loading tab: ${tabId}`);
            if (tabId === 'tab-datos') {
                if (window.helpUI) window.helpUI.init();
            }
            this.loadedTabs.add(tabId);
        }
    }

    /**
     * Carga configuración guardada
     */
    // ============================================
    // VERIFACTU: CERTIFICADO DIGITAL (genérico, sin certificados embebidos)
    // ============================================
    async refreshVerifactuCertificateUI(preferredThumb = null) {
        const statusEl = document.getElementById('verifactu-cert-status');
        const selectEl = document.getElementById('verifactu-cert-select');
        const detailEl = document.getElementById('verifactu-cert-detail');
        if (!selectEl || !statusEl) return;
        const savedThumb = preferredThumb || (await db.getConfig('verifactu_cert_thumbprint')) || '';
        if (!window.api?.verifactu?.listCertificates) {
            statusEl.textContent = 'Gestión de certificados no disponible en este entorno.';
            return;
        }
        const res = await window.api.verifactu.listCertificates().catch(e => ({ success: false, error: e.message }));
        if (!res || !res.success) {
            statusEl.textContent = 'No se pudo leer el almacén de certificados: ' + (res?.error || 'error desconocido');
            return;
        }
        let certs = res.certificates || [];
        if (!Array.isArray(certs)) certs = certs ? [certs] : [];
        certs = certs.filter(c => c && c.thumbprint && c.hasPrivateKey);
        this._verifactuCerts = certs;
        selectEl.innerHTML = '<option value="">— Selecciona un certificado —</option>';
        certs.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.thumbprint;
            const exp = c.expired ? ' · CADUCADO' : ' · hasta ' + String(c.notAfter || '').slice(0,10);
            opt.textContent = (c.subject || 'Certificado') + (c.nif ? ' · NIF ' + c.nif : '') + exp;
            selectEl.appendChild(opt);
        });
        if (savedThumb) {
            const exists = certs.some(c => c.thumbprint === savedThumb);
            if (!exists) {
                const opt = document.createElement('option');
                opt.value = savedThumb;
                opt.textContent = 'Certificado guardado no encontrado en este PC';
                selectEl.appendChild(opt);
            }
            selectEl.value = savedThumb;
        } else {
            selectEl.value = '';
        }
        const sel = certs.find(c => c.thumbprint === (savedThumb || selectEl.value));
        if (sel) {
            statusEl.innerHTML = sel.expired
                ? '⚠️ Certificado seleccionado caducado: ' + this.escapeHtml(sel.subject || '')
                : '✅ Certificado seleccionado: <b>' + this.escapeHtml(sel.subject || '') + '</b>';
            if (detailEl) detailEl.innerHTML =
                'NIF: <b>' + this.escapeHtml(sel.nif || '—') + '</b> · Válido hasta: ' + this.escapeHtml(String(sel.notAfter || '').slice(0,10)) +
                '<br>Huella: <code style="font-size:0.72rem;">' + this.escapeHtml(sel.thumbprint) + '</code>';
        } else {
            statusEl.textContent = savedThumb
                ? '⚠️ Certificado guardado no disponible en este PC. Importa o selecciona otro.'
                : 'Sin certificado seleccionado. Importa un archivo .pfx / .p12 o selecciona uno instalado.';
            if (detailEl) detailEl.textContent = '';
        }
    }

    async handleVerifactuCertSelection(thumbprint) {
        thumbprint = String(thumbprint || '').trim();
        if (!thumbprint) {
            await db.saveConfig('verifactu_cert_thumbprint', '');
            await db.saveConfig('verifactu_cert_subject', '');
            await db.saveConfig('verifactu_cert_nif', '');
            await db.saveConfig('verifactu_cert_not_after', '');
            await this.refreshVerifactuCertificateUI('');
            return;
        }
        const cert = (this._verifactuCerts || []).find(c => c.thumbprint === thumbprint);
        if (!cert) { app.showToast('Certificado no encontrado en el almacén', 'error'); return; }
        if (cert.expired) { app.showToast('Ese certificado está caducado', 'error'); await this.refreshVerifactuCertificateUI(); return; }
        await db.saveConfig('verifactu_cert_thumbprint', cert.thumbprint);
        await db.saveConfig('verifactu_cert_subject', cert.subject || '');
        await db.saveConfig('verifactu_cert_nif', cert.nif || '');
        await db.saveConfig('verifactu_cert_not_after', cert.notAfter || '');
        const companyDni = String(await db.getConfig('company_dni') || '').trim().toUpperCase();
        if (cert.nif && companyDni && cert.nif !== companyDni) {
            app.showToast('Aviso: el NIF del certificado (' + cert.nif + ') no coincide con el NIF de la empresa (' + companyDni + ').', 'warning');
        } else {
            app.showToast('Certificado seleccionado', 'success');
        }
        await this.refreshVerifactuCertificateUI(cert.thumbprint);
        try { if (window.VerifactuRemittance) window.VerifactuRemittance.retryAll().catch(() => {}); } catch (_) {}
    }

    async importVerifactuPfxFile(file) {
        const pwdEl = document.getElementById('verifactu-pfx-password');
        const password = pwdEl?.value || '';
        if (!file) return;
        if (!window.api?.verifactu?.importPfx) { app.showToast('Importación de certificados no disponible en este entorno', 'error'); return; }
        const base64 = await new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result || '').split(',')[1] || '');
            fr.onerror = () => reject(new Error('No se pudo leer el archivo'));
            fr.readAsDataURL(file);
        }).catch(e => { app.showToast(e.message, 'error'); return ''; });
        if (!base64) return;
        this.showVerifactuCertBusy('Importando certificado...');
        const res = await window.api.verifactu.importPfx(base64, password).catch(e => ({ success: false, error: e.message }));
        if (pwdEl) pwdEl.value = '';
        const fileInput = document.getElementById('verifactu-pfx-file');
        if (fileInput) fileInput.value = '';
        if (!res || !res.success) {
            app.showToast('No se pudo importar el certificado: ' + (res?.error || 'archivo o contraseña incorrectos'), 'error');
            await this.refreshVerifactuCertificateUI();
            return;
        }
        const cert = res.certificate || res;
        await db.saveConfig('verifactu_cert_thumbprint', cert.thumbprint || '');
        await db.saveConfig('verifactu_cert_subject', cert.subject || '');
        await db.saveConfig('verifactu_cert_nif', cert.nif || '');
        await db.saveConfig('verifactu_cert_not_after', cert.notAfter || '');
        app.showToast('Certificado importado y seleccionado', 'success');
        await this.refreshVerifactuCertificateUI(cert.thumbprint);
        try { if (window.VerifactuRemittance) window.VerifactuRemittance.retryAll().catch(() => {}); } catch (_) {}
    }

    showVerifactuCertBusy(text) {
        const el = document.getElementById('verifactu-cert-probe-result');
        if (el) el.textContent = text || '';
    }

    async probeVerifactuCertificate() {
        const thumb = await db.getConfig('verifactu_cert_thumbprint') || '';
        const out = document.getElementById('verifactu-cert-probe-result');
        if (!thumb) { app.showToast('Selecciona o importa primero un certificado', 'error'); return; }
        if (!window.api?.verifactu?.probeCertificate) { app.showToast('Prueba no disponible en este entorno', 'error'); return; }
        const entorno = document.getElementById('verifactu-environment')?.value === 'pruebas' ? 'pruebas' : 'produccion';
        if (out) out.textContent = 'Comprobando conexión con AEAT (' + entorno + ')...';
        const res = await window.api.verifactu.probeCertificate(thumb, entorno).catch(e => ({ success: false, error: e.message }));
        if (res && res.success) {
            if (out) out.textContent = '✅ Conexión TLS con AEAT correcta (' + entorno + ') · HTTP ' + res.httpStatus + ' · ' + (res.endpoint || '');
            app.showToast('Conexión con AEAT correcta', 'success');
        } else {
            const err = res?.error || 'Error de conexión';
            if (out) out.textContent = '❌ ' + err;
            app.showToast('Error de conexión AEAT: ' + err, 'error');
        }
    }

    async refreshVerifactuQueueStatus() {
        const el = document.getElementById('verifactu-queue-status');
        if (!el) return;
        try {
            const st = window.VerifactuRemittance ? await window.VerifactuRemittance.getStatus() : null;
            if (!st) { el.textContent = 'Cola AEAT: no disponible'; return; }
            if (st.modo !== 'VERIFACTU') { el.textContent = 'Cola AEAT: inactiva (modalidad NO VERI*FACTU)'; return; }
            if (!st.hasCert) { el.textContent = 'Cola AEAT: falta seleccionar certificado'; return; }
            el.textContent = 'Cola AEAT: ' + st.pending + ' pendiente(s) · ' + st.accepted + ' aceptada(s) · ' + st.networkErrors + ' error(es) red · ' + st.rejected + ' rechazada(s)';
        } catch (e) { el.textContent = 'Cola AEAT: error consultando estado'; }
    }

    initVerifactuCertificateUI() {
        const importBtn = document.getElementById('btn-verifactu-import-pfx');
        const fileInput = document.getElementById('verifactu-pfx-file');
        const selectEl = document.getElementById('verifactu-cert-select');
        if (!importBtn) return;
        importBtn.addEventListener('click', () => {
            const pwd = document.getElementById('verifactu-pfx-password')?.value || '';
            if (!pwd) { app.showToast('Escribe la contraseña del archivo .pfx / .p12 antes de importarlo.', 'error'); return; }
            fileInput?.click();
        });
        fileInput?.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (file) await this.importVerifactuPfxFile(file);
        });
        selectEl?.addEventListener('change', async (e) => {
            await this.handleVerifactuCertSelection(e.target.value);
        });
        document.getElementById('btn-verifactu-refresh-certs')?.addEventListener('click', async () => {
            await this.refreshVerifactuCertificateUI();
        });
        document.getElementById('btn-verifactu-clear-cert')?.addEventListener('click', async () => {
            const sel = document.getElementById('verifactu-cert-select');
            if (sel) sel.value = '';
            await this.handleVerifactuCertSelection('');
            app.showToast('Certificado deseleccionado', 'info');
        });
        document.getElementById('btn-verifactu-probe-cert')?.addEventListener('click', () => this.probeVerifactuCertificate());
        document.getElementById('btn-verifactu-flush')?.addEventListener('click', async () => {
            if (!window.VerifactuRemittance) { app.showToast('Cola de envío no disponible', 'error'); return; }
            app.showToast('Procesando cola AEAT...', 'info');
            await window.VerifactuRemittance.retryAll().catch(e => app.showToast('Error en cola AEAT: ' + e.message, 'error'));
            await this.refreshVerifactuQueueStatus();
        });
        try { window.addEventListener('verifactu:status', () => this.refreshVerifactuQueueStatus()); } catch (e) {}
    }

    async loadSettings() {
        // Cargar PIN
        const pinConfig = await db.getConfig('security_pin');
        if (pinConfig) {
            const pinInput = document.getElementById('settings-pin');
            if (pinInput) pinInput.placeholder = '****';
        }

        // Cargar Logos
        const logoConfig = await db.getConfig('app_logo');
        if (logoConfig) {
            this.showLogo(logoConfig, 'app');
        }
        const invoiceLogoConfig = await db.getConfig('invoice_logo');
        if (invoiceLogoConfig) {
            this.showLogo(invoiceLogoConfig, 'invoice');
        }

        // Cargar Datos Empresa
        const companyName = await db.getConfig('company_name');
        const companyLegalName = await db.getConfig('company_legal_name');
        const companyTaxId = await db.getConfig('company_dni');
        const companyAddress = await db.getConfig('company_address');
        const companyPhone = await db.getConfig('company_phone');
        const companyEmail = await db.getConfig('company_email');
        const taxEntity = await db.getConfig('tax_entity') || 'autonomo';

        const elName = document.getElementById('company-name');
        const elLegalName = document.getElementById('company-legal-name');
        const elTaxId = document.getElementById('company-tax-id');
        const elAddress = document.getElementById('company-address');
        const elPhone = document.getElementById('company-phone');
        const elEmail = document.getElementById('company-email');

        if (elName) elName.value = companyName || '';
        if (elLegalName) elLegalName.value = companyLegalName || '';
        if (elTaxId) elTaxId.value = companyTaxId || '';
        if (elAddress) elAddress.value = companyAddress || '';
        if (elPhone) elPhone.value = companyPhone || '';
        if (elEmail) elEmail.value = companyEmail || '';

        // Aplicar modo entidad
        // Cargar configuración VeriFactu AEAT
        const vfModeCfg = await db.getConfig('verifactu_mode');
        const vfEnabledCfg = await db.getConfig('verifactu_enabled');
        const vfMode = 'VERIFACTU'; // SOLO VERI*FACTU
        window.app_verifactu_mode = vfMode;
        window.app_verifactu_environment = (await db.getConfig('verifactu_environment')) || 'produccion';
        if (document.getElementById('verifactu-mode')) document.getElementById('verifactu-mode').value = vfMode;
        if (document.getElementById('verifactu-environment')) document.getElementById('verifactu-environment').value = window.app_verifactu_environment;
        if (document.getElementById('verifactu-producer-name')) document.getElementById('verifactu-producer-name').value = (await db.getConfig('verifactu_productor_nombre')) || '';
        if (document.getElementById('verifactu-producer-nif')) document.getElementById('verifactu-producer-nif').value = (await db.getConfig('verifactu_productor_nif')) || '';
        if (document.getElementById('verifactu-system-name')) document.getElementById('verifactu-system-name').value = (await db.getConfig('verifactu_sistema_nombre')) || 'ReparApp Premium';
        if (document.getElementById('verifactu-system-id')) document.getElementById('verifactu-system-id').value = (await db.getConfig('verifactu_sistema_id')) || 'RP';
        if (document.getElementById('verifactu-system-version')) document.getElementById('verifactu-system-version').value = (await db.getConfig('verifactu_sistema_version')) || '1.1.0';
        if (document.getElementById('verifactu-installation-id')) document.getElementById('verifactu-installation-id').value = (await db.getConfig('verifactu_numero_instalacion')) || '';

        this.setEntityMode(taxEntity);

        // Cargar Impuestos
        const taxIva = await db.getConfig('tax_iva');
        const taxIrpf = await db.getConfig('tax_irpf');

        // Accounting Mode & Intl
        const accountingMode = await db.getConfig('accounting_mode') || 'spain';
        const intlTaxLabel = await db.getConfig('intl_tax_label') || 'IVA';
        const intlTaxRates = await db.getConfig('intl_tax_rates') || '21, 10, 4, 0';
        const intlRetLabel = await db.getConfig('intl_ret_label') || 'IRPF';
        const intlRetRates = await db.getConfig('intl_ret_rates') || '15, 7, 0';

        if (document.getElementById('company-tax-iva')) document.getElementById('company-tax-iva').value = taxIva || '21';
        if (document.getElementById('company-tax-irpf')) document.getElementById('company-tax-irpf').value = taxIrpf || '0';
        if (document.getElementById('company-tax-entity')) {
            const elEntity = document.getElementById('company-tax-entity');
            elEntity.value = taxEntity || 'autonomo';
            this.handleEntityChange(elEntity.value);
            // Re-add listener for changes
            elEntity.onchange = (e) => this.handleEntityChange(e.target.value);
        }

        // Apply Accounting Mode UI
        this.handleAccountingModeChange(accountingMode);

        // Load Intl values into fields
        const elIntlTaxLabel = document.getElementById('intl-tax-label');
        const elIntlTaxRates = document.getElementById('intl-tax-rates');
        const elIntlRetLabel = document.getElementById('intl-ret-label');
        const elIntlRetRates = document.getElementById('intl-ret-rates');

        if (elIntlTaxLabel) elIntlTaxLabel.value = intlTaxLabel;
        if (elIntlTaxRates) elIntlTaxRates.value = intlTaxRates;
        if (elIntlRetLabel) elIntlRetLabel.value = intlRetLabel;
        if (elIntlRetRates) elIntlRetRates.value = intlRetRates;

        // Cargar Moneda
        const appCurrency = await db.getConfig('app_currency');
        const elCurrency = document.getElementById('company-currency');
        if (elCurrency) {
            elCurrency.value = appCurrency || 'EUR';
            window.app_currency = elCurrency.value;
        }



        // Cargar Config Supabase
        if (window.supabaseClient) {
            // Preferir localStorage, sino usar defaults del cliente (hardcoded)
            const url = window.supabaseClient.url || (typeof SUPABASE_CONFIG !== 'undefined' ? SUPABASE_CONFIG.url : '');
            const key = window.supabaseClient.anonKey || (typeof SUPABASE_CONFIG !== 'undefined' ? SUPABASE_CONFIG.anonKey : '');

            const elUrl = document.getElementById('supabase-url');
            if (elUrl) elUrl.value = url;
            const elKey = document.getElementById('supabase-key');
            if (elKey) elKey.value = key;
        }

        // Cargar Tracking URL (mismo enlace canónico que Android)
        const storedTrackingUrl = await db.getConfig('tracking_url');
        const trackingUrl = window.TrackingLink.resolve(storedTrackingUrl);
        if (trackingUrl !== (storedTrackingUrl || '')) {
            await db.saveConfig('tracking_url', trackingUrl);
        }
        if (document.getElementById('company-tracking-url')) {
            document.getElementById('company-tracking-url').value = trackingUrl || '';
        }

        // Cargar Nombre Impresora TPV
        const posPrinterName = await db.getConfig('pos_printer_name');
        const elPosPrinter = document.getElementById('pos-printer-name');
        if (elPosPrinter) elPosPrinter.value = posPrinterName || '';

        const rawPosPrinterType = await db.getConfig('pos_printer_type') || '58mm';
        const posPrinterType = this.normalizePrinterPaperType(rawPosPrinterType);
        if (posPrinterType !== rawPosPrinterType) await db.saveConfig('pos_printer_type', posPrinterType);
        const elPosPrinterType = document.getElementById('pos-printer-type');
        if (elPosPrinterType) elPosPrinterType.value = posPrinterType;

        const labelPrinterName = await db.getConfig('label_printer_name');
        const elLabelPrinterName = document.getElementById('label-printer-name');
        if (elLabelPrinterName) elLabelPrinterName.value = labelPrinterName || '';

        await this.loadDocumentPrinterOptions();
        const savedPdfFolder = await db.getConfig('pdf_save_folder') || '';
        const elPdfFolder = document.getElementById('pdf-save-folder');
        if (elPdfFolder) elPdfFolder.value = savedPdfFolder;

        const rawPosConnectionType = await db.getConfig('pos_connection_type') || 'system';
        const posConnectionType = this.normalizePrinterConnectionType(rawPosConnectionType);
        if (posConnectionType !== rawPosConnectionType) await db.saveConfig('pos_connection_type', posConnectionType);
        const elPosConnectionType = document.getElementById('pos-connection-type');
        if (elPosConnectionType) elPosConnectionType.value = posConnectionType;

        const posPrinterIp = await db.getConfig('pos_printer_ip') || '';
        const elPosPrinterIp = document.getElementById('pos-printer-ip');
        if (elPosPrinterIp) elPosPrinterIp.value = posPrinterIp;

        const posPrinterPort = await db.getConfig('pos_printer_port') || 9100;
        const elPosPrinterPort = document.getElementById('pos-printer-port');
        if (elPosPrinterPort) elPosPrinterPort.value = posPrinterPort;

        const rawPosPrinterCom = await db.getConfig('pos_printer_com') || '';
        const posPrinterCom = this.normalizePrinterCom(rawPosPrinterCom);
        if (posPrinterCom !== rawPosPrinterCom) await db.saveConfig('pos_printer_com', posPrinterCom);
        const elPosPrinterCom = document.getElementById('pos-printer-com');
        if (elPosPrinterCom) elPosPrinterCom.value = posPrinterCom;
        const elPosPrinterBaud = document.getElementById('pos-printer-baud');
        if (elPosPrinterBaud) elPosPrinterBaud.value = String(await db.getConfig('pos_printer_baud') || 9600);
        const elDrawerPin = document.getElementById('pos-drawer-pin');
        if (elDrawerPin) elDrawerPin.value = String(await db.getConfig('cash_drawer_pin') || 2);
        const autoDrawerSetting = (await db.getConfig('auto_open_cash_drawer')) !== false;
        const demoDrawerSetting = (await db.getConfig('demo_cash_drawer')) === true;
        const elAutoDrawer = document.getElementById('setting-auto-drawer');
        if (elAutoDrawer) elAutoDrawer.checked = autoDrawerSetting;
        const elDemoDrawer = document.getElementById('setting-demo-drawer');
        if (elDemoDrawer) elDemoDrawer.checked = demoDrawerSetting;

        this.togglePrinterConnectionFields();
        setTimeout(() => this.refreshPrinterDiagnostics(), 100);

        // Cargar estado Bloqueo App
        const appLockEnabled = localStorage.getItem('app_locked_enabled') === 'true';
        const lockCheck = document.getElementById('check-app-lock');
        if (lockCheck) lockCheck.checked = appLockEnabled;

        // Cargar Sonidos del Sistema
        const soundsEnabled = await db.getConfig('system_sounds_enabled');
        window.systemSoundsEnabled = soundsEnabled === true || soundsEnabled === 'true';
        const soundsToggle = document.getElementById('system-sounds-toggle');
        if (soundsToggle) soundsToggle.checked = window.systemSoundsEnabled;
        await SoundManager.init();
        await this.loadSoundPaths();
        const soundContainer = document.getElementById('sound-pickers-container');
        if (soundContainer) soundContainer.style.display = window.systemSoundsEnabled ? 'block' : 'none';

        // Cargar Datos Legales (usar textos de Android como defecto)
        const DEFAULT_GDPR = 'Conforme al RGPD, sus datos serán tratados para gestionar su reparación. Tiene derecho a acceso, rectificación y supresión. Al firmar, acepta las condiciones.';
        const DEFAULT_WARRANTY = 'Garantía de 3 meses para software y 6 meses para hardware (excepto daños accidentales o líquidos). La garantía se anula si se manipula el dispositivo.';
        let gdprText = await db.getConfig('legal_gdpr_text');
        let warrantyText = await db.getConfig('legal_warranty_text');
        if (!gdprText) {
            gdprText = DEFAULT_GDPR;
            await db.setConfig('legal_gdpr_text', DEFAULT_GDPR);
        }
        if (!warrantyText) {
            warrantyText = DEFAULT_WARRANTY;
            await db.setConfig('legal_warranty_text', DEFAULT_WARRANTY);
        }
        const elGdpr = document.getElementById('legal-gdpr-text');
        const elWarranty = document.getElementById('legal-warranty-text');
        if (elGdpr) elGdpr.value = gdprText;
        if (elWarranty) elWarranty.value = warrantyText;

        // Cargar Config Numeración
        const invoiceDigits = await db.getConfig('invoice_digits') || '4';
        const numberingModel = await db.getConfig('numbering_model') || 'prefix-num';
        const invoicePrefix = await db.getConfig('invoice_prefix') || '';
        const ticketPrefix = await db.getConfig('ticket_prefix') || '';
        const budgetPrefix = await db.getConfig('budget_prefix') || '';
        let invoiceVisualModel = await db.getConfig('invoice_visual_model') || 'MODERN';
        if (!['MODERN','COMPACT','MINIMAL','BAND','TECH'].includes(invoiceVisualModel)) {
            invoiceVisualModel = 'MODERN';
            await db.saveConfig('invoice_visual_model', invoiceVisualModel);
        }
        if (document.getElementById('company-invoice-digits')) document.getElementById('company-invoice-digits').value = invoiceDigits;
        if (document.getElementById('company-numbering-model')) document.getElementById('company-numbering-model').value = numberingModel;
        if (document.getElementById('company-invoice-prefix')) document.getElementById('company-invoice-prefix').value = invoicePrefix;
        if (document.getElementById('company-ticket-prefix')) document.getElementById('company-ticket-prefix').value = ticketPrefix;
        if (document.getElementById('company-budget-prefix')) document.getElementById('company-budget-prefix').value = budgetPrefix;
        if (document.getElementById('company-invoice-model')) document.getElementById('company-invoice-model').value = invoiceVisualModel;
    }



    /**
     * Comprueba si la app debe bloquearse
     */
    async checkLock() {
        // Solo bloquear si no estamos ya desbloqueados en esta sesión
        if (sessionStorage.getItem('app_unlocked') === 'true') {
            return;
        }

        // Solo bloquear si hay una sesión activa
        const hasSession = localStorage.getItem('user_role') || localStorage.getItem('employee_session');
        const isEnabled = localStorage.getItem('app_locked_enabled') === 'true';
        if (hasSession && isEnabled) {
            this.lockApp();
        }

        // Actualizar tarjeta de Licencia, Equipos y Sucursales
        await this.updateLicenseCard();
    }

    async updateLicenseCard() {
        try {
            const statusIcon = document.getElementById('lic-status-icon');
            const statusText = document.getElementById('lic-status-text');
            const hwidEl = document.getElementById('lic-hwid');
            const keyEl = document.getElementById('lic-key-display');
            const devicesEl = document.getElementById('lic-devices-count');
            const sucursalesEl = document.getElementById('lic-sucursales-count');
            const planEl = document.getElementById('lic-plan-name');
            const expiryLine = document.getElementById('lic-expiry-line');
            const expiryEl = document.getElementById('lic-expiry');

            if (window.licenseManager) {
                await window.licenseManager.checkLicense();
            }

            const lic = window.licenseManager?.licenseData;
            const isLic = window.licenseManager?.isLicensed;

            const inTrial = !isLic && window.licenseManager?.isInTrial;
            if (statusIcon) statusIcon.textContent = isLic ? '✅' : (inTrial ? '🎁' : '🔒');
            if (statusText) {
                if (isLic) {
                    statusText.textContent = 'Licencia Activa (PRO)';
                    statusText.style.color = 'var(--cyber-green)';
                } else if (inTrial) {
                    statusText.textContent = `Prueba gratuita activa (${window.licenseManager?.trialRemainingDays || 0} días restantes)`;
                    statusText.style.color = 'var(--cyber-cyan)';
                } else {
                    statusText.textContent = 'Licencia Pendiente de Activación';
                    statusText.style.color = 'var(--cyber-pink)';
                }
            }

            if (hwidEl) hwidEl.textContent = window.licenseManager?.hwid || 'No disponible';
            if (keyEl) {
                keyEl.textContent = lic?.licenseKey || 'N/A';
            }

            const sucursales = await db.getAllSucursales();
            const planInfo = (window.plansUI && typeof window.plansUI.planInfo === 'function')
                ? window.plansUI.planInfo(lic || null)
                : null;
            if (planEl) {
                if (planInfo) {
                    planEl.textContent = (planInfo.planId && planInfo.planId !== 'TRIAL')
                        ? `${planInfo.planLabel} (${planInfo.planId})`
                        : planInfo.planLabel;
                    planEl.style.color = planInfo.isOwner ? 'var(--electric-purple, #9b4dff)' : 'var(--cyber-cyan)';
                } else {
                    planEl.textContent = lic?.plan || (inTrial ? 'Prueba 15 días' : (isLic ? 'PRO' : 'Standard'));
                }
            }

            const usedDev = lic?.usedDevices ?? lic?.currentDevices ?? 1;
            const maxDev = (planInfo && planInfo.maxDevices) || lic?.maxDevices || lic?.max_dispositivos || (lic?.isOwner ? 'Ilimitados' : '1');
            const maxBra = (planInfo && planInfo.maxBranches) || lic?.maxBranches || lic?.max_sucursales || (lic?.isOwner ? 'Ilimitadas' : '1');
            if (devicesEl) devicesEl.textContent = `${usedDev} / ${maxDev}`;
            if (sucursalesEl) {
                sucursalesEl.textContent = `${sucursales.length} / ${maxBra}`;
                const atLimit = Number.isFinite(Number(maxBra)) && sucursales.length >= Number(maxBra);
                sucursalesEl.style.color = atLimit ? 'var(--status-rejected, #f87171)' : 'var(--cyber-cyan)';
            }

            if (expiryLine && expiryEl && lic?.expirationDate) {
                expiryLine.style.display = 'block';
                expiryEl.textContent = new Date(lic.expirationDate).toLocaleDateString();
            }
        } catch (e) {
            console.error('Error updating license card:', e);
        }
    }

    /**
     * Alterna el bloqueo de la aplicación
     */
    async loadAutoLaunch() {
        const el = document.getElementById('auto-launch-toggle');
        if (el && window.api?.app?.getAutoLaunch) {
            try { el.checked = !!(await window.api.app.getAutoLaunch()); } catch (_) {}
        }
        const ct = document.getElementById('close-to-tray-toggle');
        if (ct && window.api?.app?.getCloseToTray) {
            try { ct.checked = await window.api.app.getCloseToTray(); } catch (_) {}
        }
    }
    async toggleCloseToTray(enabled) {
        try {
            const res = await window.api?.app?.setCloseToTray?.(!!enabled);
            if (!res || !res.success) throw new Error((res && res.error) || 'No se pudo guardar');
            app.showToast(enabled ? 'Cerrar ventana seguirá en segundo plano (bandeja)' : 'Cerrar ventana saldrá de la app', 'success');
        } catch (e) { app.showToast('Error: ' + (e.message || e), 'error'); }
    }

    async toggleAutoLaunch(enabled) {
        try {
            const res = await window.api?.app?.setAutoLaunch?.(!!enabled);
            if (res && res.success === false) throw new Error(res.error || 'No se pudo cambiar');
            app.showToast(enabled ? 'Inicio automático con Windows activado' : 'Inicio automático desactivado', 'success');
        } catch (e) { app.showToast('Error: ' + e.message, 'error'); }
    }

    async toggleAppLock(enabled) {
        localStorage.setItem('app_locked_enabled', enabled);
        app.showToast(enabled ? 'Bloqueo de app activado' : 'Bloqueo de app desactivado', 'info');
    }

    async toggleSystemSounds(enabled) {
        await SoundManager.setEnabled(enabled);
        window.systemSoundsEnabled = enabled;
        const container = document.getElementById('sound-pickers-container');
        if (container) container.style.display = enabled ? 'block' : 'none';
        app.showToast(enabled ? 'Sonidos activados' : 'Sonidos desactivados', 'info');
    }

    async openPlansModal() {
        if (window.plansUI && typeof window.plansUI.open === 'function') {
            return window.plansUI.open();
        }
    }

    async choosePdfFolder() {
        try {
            if (!window.api?.pdf?.chooseFolder) throw new Error('Selector de carpeta no disponible');
            const current = await db.getConfig('pdf_save_folder') || '';
            const res = await window.api.pdf.chooseFolder(current);
            if (!res || res.canceled) return;
            if (!res.success) throw new Error(res.error || 'No se pudo elegir la carpeta');
            await db.saveConfig('pdf_save_folder', res.path);
            const el = document.getElementById('pdf-save-folder');
            if (el) el.value = res.path;
            app.showToast('Carpeta PDF guardada: ' + res.path, 'success');
        } catch (e) {
            app.showToast('Error al elegir carpeta PDF: ' + (e.message || e), 'error');
        }
    }

    async clearPdfFolder() {
        await db.saveConfig('pdf_save_folder', '');
        const el = document.getElementById('pdf-save-folder');
        if (el) el.value = '';
        app.showToast('Carpeta PDF restablecida a Descargas\\ReparApp', 'info');
    }

    async loadDocumentPrinterOptions() {
        const sel = document.getElementById('doc-printer-name');
        if (!sel) return;
        const saved = String(await db.getConfig('doc_printer_name') ?? '').trim();
        let printers = [];
        try {
            const res = await window.api?.printer?.listWindowsPrinters?.();
            if (res && res.success) printers = res.printers || [];
        } catch (e) { console.warn('No se pudieron listar impresoras Windows:', e); }
        const escAttr = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        sel.innerHTML = '<option value="">Predeterminada de Windows</option>' +
            printers.map(p => `<option value="${escAttr(p.name)}">${escAttr(p.name)}${p.isDefault ? ' (predeterminada)' : ''}</option>`).join('') +
            '<option value="__pdf__">Guardar como PDF</option>';
        const hasSaved = Array.from(sel.options).some(o => o.value === saved);
        sel.value = (saved === '__pdf__' || hasSaved) ? saved : '';
        sel.dataset.loaded = '1';
    }

    async saveDocumentPrinterConfig() {
        const sel = document.getElementById('doc-printer-name');
        if (!sel) return;
        const value = String(sel.value || '').trim();
        await db.saveConfig('doc_printer_name', value);
        app.showToast(value === '__pdf__' ? 'Facturas y documentos se guardarán en PDF' : 'Impresora de facturas guardada', 'success');
    }

    async refreshDocumentPrinters() {
        await this.loadDocumentPrinterOptions();
        const sel = document.getElementById('doc-printer-name');
        const count = sel ? sel.options.length - 2 : 0;
        app.showToast(count > 0 ? `Impresoras disponibles: ${count}` : 'No se detectaron impresoras en Windows', count > 0 ? 'success' : 'warning');
    }

    async testDocumentPrinter() {
        try {
            if (!window.AndroidPrintTemplates?.printDocument) throw new Error('Módulo de impresión no disponible');
            const html = `<div class="ap-doc" style="width:210mm;min-height:297mm;box-sizing:border-box;padding:18mm;background:#fff;color:#111;font-family:Arial,sans-serif;">
                <h1 style="margin:0 0 8mm;font-size:20pt;">TEST IMPRESORA DE FACTURAS / DOCUMENTOS</h1>
                <p style="font-size:12pt;">Si lee esto, la impresora de facturas y documentos A4 funciona correctamente.</p>
                <p style="font-size:11pt;color:#555;">ReparApp Premium · Prueba de impresión directa</p>
            </div>`;
            await window.AndroidPrintTemplates.printDocument(html, { widthMm: 210, heightMm: 297, filename: 'Test_impresora_facturas.pdf' });
        } catch (e) {
            app.showToast('Error al probar impresora de facturas: ' + (e.message || e), 'error');
        }
    }

    async testPrinter() {
        try {
            if (window.universalPrinter) {
                await window.universalPrinter.testPrint();
                await this.refreshPrinterDiagnostics();
                return;
            }
            if (!window.printer) throw new Error('Módulo de impresión no disponible');
            if (window.AndroidPrintTemplates) {
                const html = await window.AndroidPrintTemplates.testPage();
                const res = await window.AndroidPrintTemplates.directPrintViaConfig(html);
                if (res && res.handled) {
                    if (res.success) app.showToast('Test de impresión enviado', 'success');
                    return;
                }
                await window.AndroidPrintTemplates.printDirect(html);
                return;
            }
            await window.printer.print('<div style="text-align:center;font-family:monospace;"><h3>*** TEST DE IMPRESIÓN ***</h3><p>ReparApp Premium</p><p>Si lee esto, la impresora funciona.</p></div>');
            app.showToast('Test de impresión enviado', 'success');
        } catch (e) { app.showToast('Error de impresión: ' + e.message, 'error'); }
    }

    async testDrawer() {
        try {
            if (!window.printer || !window.printer.openDrawer) throw new Error('Impresora no disponible');
            await window.printer.openDrawer();
            app.showToast('Comando de apertura de cajón enviado', 'info');
        } catch (e) { app.showToast('Error de cajón: ' + e.message, 'error'); }
    }

    async loadSoundPaths() {
        const types = ['cash', 'scan', 'repair', 'error', 'click', 'declined'];
        for (const type of types) {
            const path = SoundManager._paths[type];
            const el = document.getElementById('sound-' + type + '-filename');
            if (el) el.textContent = path || 'No configurado';
        }
    }

    async selectSoundFile(type) {
        const input = document.getElementById('sound-file-input');
        if (!input) return;
        input.setAttribute('data-sound-type', type);
        input.value = '';
        input.click();
    }

    handleSoundFileSelected(event) {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        const type = event.target.getAttribute('data-sound-type') || 'cash';
        const reader = new FileReader();
        reader.onload = async (e) => {
            const dataUrl = e.target.result;
            const path = file.name;
            await SoundManager.setSound(type, path, dataUrl);
            const el = document.getElementById('sound-' + type + '-filename');
            if (el) el.textContent = file.name;
            app.showToast('Sonido actualizado', 'success');
        };
        reader.readAsDataURL(file);
    }

    async deleteSoundFile(type) {
        await SoundManager.clearSound(type);
        const el = document.getElementById('sound-' + type + '-filename');
        if (el) el.textContent = 'No configurado';
        app.showToast('Sonido eliminado', 'info');
    }

    /**
     * Bloquea la aplicación
     */
    lockApp() {
        const lockScreen = document.getElementById('lock-screen');
        const lockInput = document.getElementById('lock-pin');

        lockScreen.style.display = 'flex';
        lockInput.value = '';
        lockInput.focus();
    }

    /**
     * Desbloquea la aplicación
     */
    async unlockApp() {
        const input = document.getElementById('lock-pin');
        const error = document.getElementById('lock-error');

        try {
            const user = await db.verifyPin(input.value);
            if (user) {
                document.getElementById('lock-screen').style.display = 'none';
                sessionStorage.setItem('app_unlocked', 'true');
                error.style.display = 'none';
                input.value = '';
                app.showToast(`Hola de nuevo, ${user.nombre}`, 'success');
            } else {
                error.style.display = 'block';
                input.value = '';
                input.focus();

                // Animación de error
                input.style.borderColor = 'var(--status-pending)';
                setTimeout(() => input.style.borderColor = 'var(--border-color)', 500);
            }
        } catch (err) {
            console.error('Error unlocking app:', err);
            app.showToast(i18n.t('set_sec_pin_verify_error'), 'error');
        }
    }

    /**
     * Conectar con Google Drive
     */
    async handleConnectDrive() {
        if (!window.googleDriveManager) return;

        try {
            await window.googleDriveManager.authenticate(() => {
                app.showToast(i18n.t('set_drive_connected'), 'success');
                this.updateDriveUI();
            });
        } catch (e) {
            console.error('handleConnectDrive error:', e);
        }
    }

    async handleDisconnectDrive() {
        if (!window.googleDriveManager) return;
        app.showConfirm('Desconectar Google Drive', '¿Eliminar la conexión con Google Drive?', async () => {
            window.googleDriveManager.clearToken();
            this.updateDriveUI();
            app.showToast('Drive desconectado', 'info');
        });
    }

    /**
     * Subir copia a Drive con selector de tipo (JSON rápido / ZIP completo)
     */
    async handleDriveUpload() {
        if (!window.googleDriveManager) return;
        if (!window.googleDriveManager.accessToken && !window.googleDriveManager.refreshToken) {
            app.showInfoModal({ type: 'warning', title: i18n.t('set_drive_no_token_title', 'Drive no Conectado'), message: i18n.t('set_drive_no_token') });
            return;
        }
        if (!await window.googleDriveManager.ensureToken()) return;

        const html = `
            <p style="margin-bottom:12px;font-size:0.9rem;color:var(--text-secondary);">Selecciona el tipo de copia a subir a Google Drive:</p>
            <button class="btn btn-primary btn-sm" id="btn-drive-upload-json" style="width:100%;margin-bottom:8px;justify-content:center;">
                Backup JSON (rápido, solo datos)
            </button>
            <button class="btn btn-secondary btn-sm" id="btn-drive-upload-zip" style="width:100%;justify-content:center;">
                Backup ZIP Completo (datos + PDFs + fotos)
            </button>
            <p style="margin-top:10px;font-size:0.75rem;color:var(--text-secondary);">ZIP incluye CSVs, PDFs de facturas y fotos comprimidas (como Android).</p>
        `;

        const modal = this._createDriveModal('Subir Copia a Google Drive', html);
        modal.querySelector('#btn-drive-upload-json').addEventListener('click', () => { this._doDriveUploadJson(); modal.remove(); });
        modal.querySelector('#btn-drive-upload-zip').addEventListener('click', () => { this._doDriveUploadZip(); modal.remove(); });
    }

    async _doDriveUploadJson() {
        try {
            app.showToast('Generando copia JSON...', 'info');
            if (!window.backupManager || typeof window.backupManager.getBackupData !== 'function') {
                throw new Error('BackupManager no disponible');
            }
            const backupData = await window.backupManager.getBackupData({ embedPhotos: true });
            let jsonString;
            if (window.BackupCrypto && typeof window.BackupCrypto.buildEncryptedAutoBackup === 'function') {
                jsonString = await window.BackupCrypto.buildEncryptedAutoBackup(backupData);
            } else if (window.BackupCrypto && typeof window.BackupCrypto.buildPortablePlainWrapper === 'function') {
                jsonString = window.BackupCrypto.buildPortablePlainWrapper(backupData);
            } else {
                jsonString = JSON.stringify({ data: backupData });
            }
            const fileName = `reparapp_backup_${new Date().toISOString().slice(0, 10)}.json`;
            app.showToast('Subiendo a Google Drive...', 'info');
            await window.googleDriveManager.uploadFile(jsonString, fileName);
            app.showInfoModal({ type: 'success', title: 'Copia Subida', message: `Backup JSON subido correctamente como "${fileName}".` });
        } catch (error) {
            console.error('Error Drive Upload JSON:', error);
            app.showInfoModal({ type: 'error', title: 'Error al Subir', message: error.message });
        }
    }

    async _doDriveUploadZip() {
        try {
            if (!window.backupManager) {
                app.showToast('BackupManager no disponible', 'error');
                return;
            }
            app.showToast('Generando ZIP completo...', 'info');
            const blob = await window.backupManager.exportHybridZipAsBlob();
            const fileName = `reparapp_backup_${new Date().toISOString().slice(0, 10)}.zip`;
            app.showToast('Subiendo ZIP a Google Drive...', 'info');
            await window.googleDriveManager.uploadZip(blob, fileName);
            app.showInfoModal({ type: 'success', title: 'Copia Subida', message: `ZIP completo subido correctamente como "${fileName}".` });
        } catch (error) {
            console.error('Error Drive Upload ZIP:', error);
            app.showInfoModal({ type: 'error', title: 'Error al Subir ZIP', message: error.message });
        }
    }

    /**
     * Muestra modal con la lista de copias en Google Drive (como Android)
     */
    async handleDriveShowBackups() {
        if (!window.googleDriveManager) return;
        if (!window.googleDriveManager.accessToken && !window.googleDriveManager.refreshToken) {
            app.showInfoModal({ type: 'warning', title: 'Drive no Conectado', message: 'Conecta Google Drive primero.' });
            return;
        }
        if (!await window.googleDriveManager.ensureToken()) return;

        const refreshList = async (modalBody) => {
            modalBody.innerHTML = '<p style="text-align:center;color:var(--text-secondary);">Buscando copias...</p>';
            try {
                const files = await window.googleDriveManager.listBackups();
                if (!files || files.length === 0) {
                    modalBody.innerHTML = '<p style="text-align:center;color:var(--text-secondary);padding:20px 0;">No hay copias en Google Drive. Usa "Subir Copia" para crear la primera.</p>';
                    return;
                }
                let rows = '';
                files.forEach((f, i) => {
                    const sizeStr = f.size ? (f.size / 1024).toFixed(0) + ' KB' : '—';
                    const dateStr = f.createdTime ? new Date(f.createdTime).toLocaleString() : '—';
                    rows += `
                        <tr>
                            <td style="padding:6px 8px;font-size:0.85rem;">${f.name || '—'}</td>
                            <td style="padding:6px 8px;font-size:0.8rem;color:var(--text-secondary);white-space:nowrap;">${dateStr}</td>
                            <td style="padding:6px 8px;font-size:0.8rem;color:var(--text-secondary);white-space:nowrap;">${sizeStr}</td>
                            <td style="padding:6px 8px;white-space:nowrap;">
                                <button class="btn-restore-drive" data-id="${f.id}" data-name="${f.name}" style="background:rgba(16,185,129,0.2);border:1px solid rgba(16,185,129,0.4);color:#10b981;padding:4px 10px;border-radius:6px;cursor:pointer;font-size:0.75rem;margin-right:4px;">Restaurar</button>
                                <button class="btn-delete-drive" data-id="${f.id}" style="background:rgba(239,68,68,0.2);border:1px solid rgba(239,68,68,0.4);color:#ef4444;padding:4px 10px;border-radius:6px;cursor:pointer;font-size:0.75rem;">Eliminar</button>
                            </td>
                        </tr>
                    `;
                });
                modalBody.innerHTML = `
                    <table style="width:100%;border-collapse:collapse;">
                        <thead>
                            <tr style="border-bottom:1px solid var(--border-color);">
                                <th style="text-align:left;padding:6px 8px;font-size:0.8rem;color:var(--text-secondary);">Nombre</th>
                                <th style="text-align:left;padding:6px 8px;font-size:0.8rem;color:var(--text-secondary);">Fecha</th>
                                <th style="text-align:left;padding:6px 8px;font-size:0.8rem;color:var(--text-secondary);">Tamaño</th>
                                <th style="text-align:left;padding:6px 8px;font-size:0.8rem;color:var(--text-secondary);">Acción</th>
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                `;
                modalBody.querySelectorAll('.btn-restore-drive').forEach(btn => {
                    btn.addEventListener('click', () => {
                        this._doDriveRestoreSelected(btn.dataset.id, btn.dataset.name);
                    });
                });
                modalBody.querySelectorAll('.btn-delete-drive').forEach(btn => {
                    btn.addEventListener('click', () => {
                        this._doDriveDeleteBackup(btn.dataset.id);
                    });
                });
            } catch (error) {
                console.error('Error listing Drive backups:', error);
                modalBody.innerHTML = `<p style="color:#ef4444;">Error al listar copias: ${error.message}</p>`;
            }
        };

        const html = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <span style="font-size:0.85rem;color:var(--text-secondary);" id="drive-backup-count"></span>
                <button id="btn-drive-refresh-list" style="background:none;border:1px solid var(--border-color);color:var(--text-secondary);padding:4px 12px;border-radius:6px;cursor:pointer;font-size:0.8rem;">⟳ Refrescar</button>
            </div>
            <div id="drive-backup-list-body" style="max-height:400px;overflow-y:auto;min-height:60px;"></div>
        `;

        const modal = this._createDriveModal('Copias en Google Drive', html);
        const modalBody = modal.querySelector('#drive-backup-list-body');

        modal.querySelector('#btn-drive-refresh-list').addEventListener('click', () => refreshList(modalBody));

        await refreshList(modalBody);
    }

    async _doDriveRestoreSelected(fileId, fileName) {
        this._closeDriveModal();
        if (!confirm(`¿Restaurar copia "${fileName}"?\n\n⚠️ Se BORRARÁN todos los datos actuales y se reemplazarán con los de la copia.\n\n¿Continuar?`)) return;

        try {
            app.showToast('Descargando copia de Drive...', 'info');
            console.log('[DRIVE RESTORE] Step 1: Downloading file:', fileId, fileName);
            const blob = await window.googleDriveManager.downloadFileAsBlob(fileId);
            console.log('[DRIVE RESTORE] Step 2: Downloaded blob size:', blob.size, 'type:', blob.type);

            // Comprobar sucursal del backup ANTES de borrar nada
            try {
                const backupData = await window.backupManager.inspectBackupBlob(blob, fileName);
                if (backupData) {
                    const mismatch = await window.backupManager.getBackupBranchMismatch(backupData);
                    if (mismatch) {
                        app.showInfoModal({ type: 'warning', title: 'Copia de otra sucursal', message: mismatch });
                        return;
                    }
                }
            } catch (inspectErr) {
                console.warn('[DRIVE RESTORE] No se pudo inspeccionar la copia:', inspectErr);
                app.showInfoModal({ type: 'error', title: 'Copia no válida', message: 'No se pudo leer la copia de seguridad: ' + inspectErr.message });
                return;
            }

            app.showToast('Borrando datos actuales...', 'info');
            console.log('[DRIVE RESTORE] Step 3: Wiping database...');
            await db.wipeDatabase();
            console.log('[DRIVE RESTORE] Step 4: Database wiped');

            app.showToast('Importando datos...', 'info');

            const isZip = fileName.endsWith('.zip');
            console.log('[DRIVE RESTORE] Step 5: isZip =', isZip);
            if (isZip) {
                if (typeof JSZip === 'undefined') {
                    throw new Error('JSZip library not loaded. Check internet connection for CDN.');
                }
                console.log('[DRIVE RESTORE] Step 6: Calling importZipFile...');
                await window.backupManager.importZipFile(blob);
                console.log('[DRIVE RESTORE] Step 7: importZipFile completed');
            } else {
                console.log('[DRIVE RESTORE] Step 6: Calling importFromBlob...');
                await window.backupManager.importFromBlob(blob, fileName);
                console.log('[DRIVE RESTORE] Step 7: importFromBlob completed');
            }
        } catch (err) {
            console.error('[DRIVE RESTORE] ERROR:', err);
            app.showInfoModal({ type: 'error', title: 'Error de Restauración', message: err.message });
        }
    }

    async _doDriveDeleteBackup(fileId) {
        this._closeDriveModal();
        app.showConfirm('Eliminar Copia', '¿Eliminar esta copia de seguridad de Google Drive?\n\nEsta acción no se puede deshacer.', async () => {
            try {
                await window.googleDriveManager.deleteFile(fileId);
                app.showToast('Copia eliminada de Google Drive', 'success');
                this.handleDriveShowBackups();
            } catch (err) {
                console.error('Error deleting from Drive:', err);
                app.showInfoModal({ type: 'error', title: 'Error al Eliminar', message: err.message });
            }
        });
    }

    _closeDriveModal() {
        const m = document.getElementById('drive-custom-modal');
        if (m) m.remove();
        const o = document.getElementById('drive-custom-overlay');
        if (o) o.remove();
    }

    _createDriveModal(title, bodyHtml) {
        const existing = document.getElementById('drive-custom-modal');
        if (existing) existing.remove();
        const existingOverlay = document.getElementById('drive-custom-overlay');
        if (existingOverlay) existingOverlay.remove();

        const modal = document.createElement('div');
        modal.id = 'drive-custom-modal';
        modal.style = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:var(--glass-bg);backdrop-filter:blur(10px);padding:25px;border-radius:15px;border:1px solid rgba(255,255,255,0.1);z-index:10000;box-shadow:0 10px 40px rgba(0,0,0,0.5);width:600px;max-width:92vw;max-height:85vh;display:flex;flex-direction:column;';
        modal.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px;flex-shrink:0;">
                <h3 style="margin:0;font-size:1.1rem;">${title}</h3>
                <button class="drive-modal-close" style="background:none;border:none;color:var(--text-secondary);font-size:22px;cursor:pointer;line-height:1;">&times;</button>
            </div>
            <div style="flex:1;overflow-y:auto;">${bodyHtml}</div>
        `;

        const overlay = document.createElement('div');
        overlay.id = 'drive-custom-overlay';
        overlay.style = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:9999;';

        const close = () => { modal.remove(); overlay.remove(); };
        modal.querySelector('.drive-modal-close').addEventListener('click', close);
        overlay.addEventListener('click', close);

        document.body.appendChild(overlay);
        document.body.appendChild(modal);
        return modal;
    }

    /* GESTIÓN DE PLANTILLAS WHATSAPP */

    /**
     * Carga las plantillas guardadas o establece las por defecto
     */
    async loadTemplates() {
        try {
            const defaults = this.getDefaultTemplates();

            const tplPendiente = await db.getConfig('tpl_pendiente') || defaults.pendiente;
            const tplEntregado = await db.getConfig('tpl_entregado') || defaults.entregado;
            const tplEntregadoDomicilio = await db.getConfig('tpl_entregado_domicilio') || defaults.entregado_domicilio;
            const tplCitaReminder = await db.getConfig('tpl_cita_reminder') || defaults.cita_reminder;
            const tplReviewRequest = await db.getConfig('tpl_review_request') || defaults.review_request;
            const tplEmailSubject = await db.getConfig('tpl_email_subject') || defaults.email_subject;
            const tplEmailBody = await db.getConfig('tpl_email_body') || defaults.email_body;

            const elPendiente = document.getElementById('tpl-pendiente');
            const elEntregado = document.getElementById('tpl-entregado');
            const elEntregadoDomicilio = document.getElementById('tpl-entregado-domicilio');

            if (elPendiente) elPendiente.value = tplPendiente;
            if (elEntregado) elEntregado.value = tplEntregado;
            if (elEntregadoDomicilio) elEntregadoDomicilio.value = tplEntregadoDomicilio;
            const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
            setV('tpl-cita-reminder', tplCitaReminder);
            setV('tpl-review-request', tplReviewRequest);
            setV('tpl-email-subject', tplEmailSubject);
            setV('tpl-email-body', tplEmailBody);

        } catch (error) {
            console.error('Error loading templates:', error);
        }
    }

    /**
     * Guarda las plantillas
     */
    async saveTemplates() {
        try {
            const tplPendiente = document.getElementById('tpl-pendiente').value.trim();
            const tplEntregado = document.getElementById('tpl-entregado').value.trim();
            const tplEntregadoDomicilio = document.getElementById('tpl-entregado-domicilio').value.trim();

            await db.setConfig('tpl_pendiente', tplPendiente);
            await db.setConfig('tpl_entregado', tplEntregado);
            await db.setConfig('tpl_entregado_domicilio', tplEntregadoDomicilio);
            const saveV = async (id, key) => { const el = document.getElementById(id); if (el) await db.setConfig(key, el.value.trim()); };
            await saveV('tpl-cita-reminder', 'tpl_cita_reminder');
            await saveV('tpl-review-request', 'tpl_review_request');
            await saveV('tpl-email-subject', 'tpl_email_subject');
            await saveV('tpl-email-body', 'tpl_email_body');

            app.showToast(i18n.t('tpl_save_success'), 'success');
        } catch (error) {
            console.error('Error saving templates:', error);
            app.showToast(i18n.t('tpl_save_error'), 'error');
        }
    }

    /**
     * Restaura las plantillas por defecto
     */
    async handleResetTemplates() {
        app.showConfirm(
            i18n.t('tpl_reset_confirm_title'),
            i18n.t('tpl_reset_confirm_msg'),
            () => {
                const defaults = this.getDefaultTemplates();
                document.getElementById('tpl-pendiente').value = defaults.pendiente;
                document.getElementById('tpl-entregado').value = defaults.entregado;
                document.getElementById('tpl-entregado-domicilio').value = defaults.entregado_domicilio;
                const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
                setV('tpl-cita-reminder', defaults.cita_reminder);
                setV('tpl-review-request', defaults.review_request);
                setV('tpl-email-subject', defaults.email_subject);
                setV('tpl-email-body', defaults.email_body);
                app.showToast(i18n.t('tpl_restore_info'), 'info');
            }
        );
    }

    /**
     * Retorna los mensajes por defecto
     */
    getDefaultTemplates() {
        const reception = i18n.t('tpl_default_reception');
        const delivery = i18n.t('tpl_default_delivery');
        const deliveryDomicilio = i18n.t('tpl_default_delivery_domicilio');
        return {
            pendiente: reception !== 'tpl_default_reception' ? reception : '🎉Hola {CLIENTE}, bienvenido a nuestro servicio técnico.\n📱 {MODELO} - {PROBLEMA}\n📅 Fecha: {FECHA_ADMISION}\n✅Hemos recibido su dispositivo.\n🔍 Siga su reparación aquí:\n{TRACKING_LINK}\n🔧 Le informaremos cuando esté listo.',
            entregado: delivery !== 'tpl_default_delivery' ? delivery : '📱Hola {CLIENTE}, su {MODELO} ya está listo.\n✅Reparación: {SOLUCION}\n💰 Total: {PRECIO}\n📅 Recójalo en nuestro taller.\n¡Gracias por su confianza!',
            entregado_domicilio: deliveryDomicilio !== 'tpl_default_delivery_domicilio' ? deliveryDomicilio : '📱Hola {CLIENTE}, su {MODELO} ya está listo.\n✅Reparación: {SOLUCION}\n💰 Total: {PRECIO}\n📅 En breve lo recibirá en su domicilio.\n¡Gracias por su confianza!',
            cita_reminder: '🔧 Recordatorio: Tienes una cita en {EMPRESA} el {FECHA} a las {HORA}.\n📍 Dirección: {DIRECCION}\n\n👤 Cliente: {CLIENTE}\n📞 Teléfono: {TELEFONO}\n📋 Motivo: {MOTIVO}\n📝 Notas: {NOTAS}',
            review_request: '¡Hola {CLIENTE}! 👋\n\nGracias por confiar en {EMPRESA} para reparar tu {MODELO}. Nos encantaría saber tu opinión.\n\nPor favor, deja una reseña aquí: {ENLACE_RESENA}\n\n¡Gracias por ayudarnos a mejorar! ⭐',
            email_subject: 'Consulta de {CLIENTE} - {EMPRESA}',
            email_body: 'Hola {CLIENTE},\n\nLe contactamos desde {EMPRESA}.\n\nSaludos.'
        };
    }

    /**
     * Helper para generar datos de backup (extraído de exportBackup para reutilizar)
     */
    async generateBackupData() {
        if (window.backupManager && typeof window.backupManager.getBackupData === 'function') {
            return await window.backupManager.getBackupData({ embedPhotos: true });
        }
        throw new Error('BackupManager no disponible');
    }

    async initBiometric() {
        const statusEl = document.getElementById('biometric-status');
        const enrollBtn = document.getElementById('btn-biometric-enroll');
        const disableBtn = document.getElementById('btn-biometric-disable');
        if (!statusEl || !window.biometricAuth) return;

        try {
            const available = await biometricAuth.isAvailable();
            const enabled = await biometricAuth.isEnabled();
            if (available) {
                statusEl.innerHTML = '✅ Windows Hello disponible';
                if (enabled) {
                    enrollBtn.style.display = 'none';
                    disableBtn.style.display = 'inline-block';
                    statusEl.innerHTML = '✅ Biometría activada — usa tu huella para acceder';
                } else {
                    enrollBtn.style.display = 'inline-block';
                    disableBtn.style.display = 'none';
                }
            } else {
                statusEl.innerHTML = '❌ No disponible en este dispositivo';
                enrollBtn.style.display = 'none';
                disableBtn.style.display = 'none';
            }

            enrollBtn.onclick = async () => {
                enrollBtn.disabled = true;
                enrollBtn.textContent = 'Configurando...';
                try {
                    await biometricAuth.enroll('employee', 'Técnico');
                    statusEl.innerHTML = '✅ Biometría activada correctamente';
                    enrollBtn.style.display = 'none';
                    disableBtn.style.display = 'inline-block';
                    app.showToast('Huella registrada correctamente', 'success');
                } catch (e) {
                    app.showToast('Error: ' + e.message, 'error');
                }
                enrollBtn.disabled = false;
                enrollBtn.innerHTML = '🔐 Activar huella digital';
            };

            disableBtn.onclick = async () => {
                await biometricAuth.disable();
                statusEl.innerHTML = '✅ Biometría desactivada';
                enrollBtn.style.display = 'inline-block';
                disableBtn.style.display = 'none';
                app.showToast('Biometría desactivada', 'info');
            };
        } catch (e) {
            statusEl.innerHTML = '❌ Error: ' + e.message;
        }
    }

    /**
     * Guarda el PIN de seguridad
     */
    async savePin() {
        const input = document.getElementById('settings-pin');
        const pin = input.value.trim();

        if (pin && !/^\d{4}$/.test(pin)) {
            app.showToast(i18n.t('set_sec_pin_format_error'), 'error');
            return;
        }

        try {
            if (pin) {
                const hashed = await window.api.crypto.hashPin(pin);
                await db.setConfig('security_pin', hashed);
                this.pin = hashed;
                app.showToast(i18n.t('set_sec_pin_activated'), 'success');
            } else {
                await db.setConfig('security_pin', null);
                this.pin = null;
                app.showToast(i18n.t('set_sec_pin_deactivated'), 'info');
            }
            input.value = '';
        } catch (error) {
            console.error('Error saving PIN:', error);
            app.showToast(i18n.t('set_sec_pin_save_error'), 'error');
        }
    }

    /**
     * Gestiona subida de logo
     */
    handleLogoUpload(event, type = 'app') {
        const configKey = type === 'invoice' ? 'invoice_logo' : 'app_logo';
        const previewImgId = type === 'invoice' ? 'invoice-logo-preview' : 'logo-preview';
        const previewCtnId = type === 'invoice' ? 'invoice-logo-preview-container' : 'logo-preview-container';
        const deleteBtnId = type === 'invoice' ? 'btn-delete-invoice-logo' : 'btn-delete-logo';
        const file = event.target.files[0];
        if (!file) return;

        // 5MB limit (increased from 500KB)
        const maxSize = 5 * 1024 * 1024;
        if (file.size > maxSize) {
            app.showToast(i18n.t('set_logo_too_large'), 'error');
            return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
            const base64 = e.target.result;

            // Validar dimensiones
            const img = new Image();
            img.onload = async () => {
                if (img.width < 50 || img.height < 50) {
                    app.showToast(i18n.t('set_logo_too_small'), 'error');
                    return;
                }
                if (img.width > 4096 || img.height > 4096) {
                    app.showToast(i18n.t('set_logo_too_big_dim'), 'error');
                    return;
                }

                try {
                    await db.setConfig(configKey, base64);
                    this.showLogo(base64, type);
                    app.showToast(i18n.t('set_logo_updated'), 'success');
                } catch (error) {
                    console.error('Error saving logo:', error);
                    app.showToast(i18n.t('set_logo_save_error'), 'error');
                }
            };
            img.onerror = () => {
                app.showToast(i18n.t('toast_error'), 'error');
            };
            img.src = base64;
        };
        reader.readAsDataURL(file);
    }

    /**
     * Muestra el logo en la UI
     */
    showLogo(base64, type = 'app') {
        const imgId = type === 'invoice' ? 'invoice-logo-preview' : 'logo-preview';
        const ctnId = type === 'invoice' ? 'invoice-logo-preview-container' : 'logo-preview-container';
        const btnId = type === 'invoice' ? 'btn-delete-invoice-logo' : 'btn-delete-logo';
        const img = document.getElementById(imgId);
        const container = document.getElementById(ctnId);
        const icon = container ? container.querySelector('span') : null;
        const removeBtn = document.getElementById(btnId);

        if (img) {
            img.src = base64;
            img.style.display = 'block';
        }
        if (icon) icon.style.display = 'none';
        if (removeBtn) removeBtn.style.display = 'inline-block';
    }

    /**
     * Elimina el logo
     */
    async deleteLogo(type = 'app') {
        const configKey = type === 'invoice' ? 'invoice_logo' : 'app_logo';
        const imgId = type === 'invoice' ? 'invoice-logo-preview' : 'logo-preview';
        const ctnId = type === 'invoice' ? 'invoice-logo-preview-container' : 'logo-preview-container';
        const btnId = type === 'invoice' ? 'btn-delete-invoice-logo' : 'btn-delete-logo';
        const inputId = type === 'invoice' ? 'invoice-logo-input' : 'logo-input';
        app.showConfirm(
            i18n.t('set_confirm_delete_logo'),
            i18n.t('set_confirm_delete_logo_msg'),
            async () => {
                try {
                    await db.setConfig(configKey, null);

                    const img = document.getElementById(imgId);
                    const container = document.getElementById(ctnId);
                    const icon = container ? container.querySelector('span') : null;
                    const removeBtn = document.getElementById(btnId);

                    if (img) {
                        img.src = '';
                        img.style.display = 'none';
                    }
                    if (icon) icon.style.display = 'block';
                    if (removeBtn) removeBtn.style.display = 'none';

                    const input = document.getElementById(inputId);
                    if (input) input.value = '';

                    app.showToast(i18n.t('toast_deleted'), 'success');
                } catch (error) {
                    console.error('Error removing logo:', error);
                    app.showToast(i18n.t('toast_error'), 'error');
                }
            }
        );
    }

    /**
     * Borrado total de datos - Redirigido a la versión nuclear al final del archivo
     */
    async handlePhotoCleanup() {
        try {
            const marginDays = Math.max(0, parseInt(document.getElementById('photo-cleanup-margin')?.value || '0', 10) || 0);
            const scope = document.getElementById('photo-cleanup-scope')?.value || 'both';
            if (!confirm(`¿Eliminar fotos de reparaciones con garantía vencida hace más de ${marginDays} día(s)?`)) return;
            if (!confirm('Confirmación final: esta acción no se puede deshacer. ¿Continuar?')) return;
            const cutoff = Date.now() - marginDays * 24 * 60 * 60 * 1000;
            const reps = await db.getAllReparaciones().catch(() => []);
            let affected = 0, photosDeleted = 0;
            for (const r of reps || []) {
                const fin = Number(r.fecha_fin_garantia || r.fechaFinGarantia || 0);
                if (!fin || fin >= cutoff) continue;
                const photos = Array.isArray(r.photos) ? r.photos : [];
                const driveIds = Array.isArray(r.fotosDriveIds) ? r.fotosDriveIds : [];
                let changed = false;
                if ((scope === 'local' || scope === 'both') && photos.length) {
                    r.photos = []; photosDeleted += photos.length; changed = true;
                }
                if ((scope === 'drive' || scope === 'both') && driveIds.length) {
                    for (const id of driveIds) {
                        try { if (window.googleDriveManager?.deleteFile) await window.googleDriveManager.deleteFile(id); } catch (_) {}
                    }
                    const removedCount = driveIds.length;
                    r.fotosDriveIds = []; r.fotos_drive_ids = '[]'; photosDeleted += removedCount; changed = true;
                }
                if (changed) { await db.saveReparacion(r); affected++; }
            }
            app.showToast(`Limpieza completada: ${photosDeleted} foto(s) en ${affected} reparación(es)`, 'success');
        } catch (e) {
            app.showToast('Error en limpieza de fotos: ' + (e.message || e), 'error');
        }
    }

    async handleClearData() {
        this.handleNuclearWipe();
    }

    /**
     * Wrapper para deduplicación
     */
    async handleDeduplication() {
        return this.cleanDuplicateClients();
    }

    /**
     * Wrapper para deduplicación
     */
    async updateLocalSyncStatus() {
        // Implementation for Sync status (existing or placeholder)
    }

    togglePrinterConnectionFields() {
        const type = document.getElementById('pos-connection-type')?.value || 'system';
        document.querySelectorAll('.printer-conn-field').forEach(el => {
            el.style.display = 'none';
        });
        
        const target = document.getElementById(`printer-field-${type}`);
        if (target) {
            if (type === 'wifi') {
                target.style.display = 'grid';
            } else {
                target.style.display = 'block';
            }
        }
    }

    /* AUTOMATED BACKUP (File System Access API) */

    async updateAutoBackupStatus() {
        const container = document.getElementById('auto-backup-status');
        if (!container) return;

        try {
            const handle = await db.getDirectoryHandle();
            if (handle) {
                container.style.color = 'var(--status-completed)';
                container.innerHTML = `
                    <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: currentColor;"></span>
                    ${i18n.t('set_backup_connected')}: <strong>${handle.name}</strong>
                `;
                document.getElementById('btn-setup-autobackup').textContent = i18n.t('set_backup_change_folder');
                const elBk = document.getElementById('backup-folder-path');
                if (elBk) elBk.textContent = handle.name;
            } else {
                container.style.color = 'var(--status-rejected)';
                container.innerHTML = `
                    <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: currentColor;"></span>
                    ${i18n.t('set_backup_status_none')}
                `;
                const elBk = document.getElementById('backup-folder-path');
                if (elBk) elBk.textContent = 'No configurado';
                const btn = document.getElementById('btn-setup-autobackup');
                btn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color: black !important;">
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                </svg>
                ${i18n.t('set_backup_btn_save')}
            `;
                // Forzar estilos
                btn.style.setProperty('background-color', '#00ffcc', 'important');
                btn.style.setProperty('color', 'black', 'important');
                btn.style.setProperty('font-weight', 'bold', 'important');
                btn.style.setProperty('border', 'none', 'important');
            }
        } catch (e) {
            console.error('Error checking backup trigger:', e);
        }
    }

    async handleSetupAutoBackup() {
        if (!('showDirectoryPicker' in window)) {
            app.showToast('Tu navegador no soporta esta función (usa Chrome/Edge)', 'error');
            return;
        }

        try {
            const handle = await window.showDirectoryPicker({
                mode: 'readwrite',
                startIn: 'documents'
            });

            if (handle) {
                await db.saveDirectoryHandle(handle);
                await this.updateAutoBackupStatus();
                app.showToast('Carpeta configurada. Se hará un backup de prueba.', 'success');
                await this.performAutoBackup(false); // Force creating a first backup
            }
        } catch (error) {
            if (error.name !== 'AbortError') {
                console.error('Error picking directory:', error);
                app.showToast('Error al seleccionar carpeta: ' + error.message, 'error');
            }
        }
    }

    async pickInvoiceFolder() {
        await this._pickFolder('invoice_folder_handle', 'invoice-folder-path', 'Carpeta de facturas configurada');
    }

    async pickTicketFolder() {
        await this._pickFolder('ticket_folder_handle', 'ticket-folder-path', 'Carpeta de tickets configurada');
    }

    async pickPhotosFolder() {
        await this._pickFolder('photos_folder_handle', 'photos-folder-path', 'Carpeta de fotos de reparaciones configurada');
    }

    async pickBackupFolder() {
        await this._pickFolder('backup_dir', 'backup-folder-path', 'Carpeta de backups configurada');
        await this.updateAutoBackupStatus();
    }

    async _pickFolder(handleKey, pathElId, successMsg) {
        if (!('showDirectoryPicker' in window)) {
            app.showToast('Tu navegador no soporta esta función (usa Chrome/Edge)', 'error');
            return;
        }
        try {
            const handle = await window.showDirectoryPicker({ mode: 'readwrite', startIn: 'documents' });
            if (handle) {
                await db.saveDirectoryHandle(handle, handleKey);
                const el = document.getElementById(pathElId);
                if (el) el.textContent = handle.name;
                app.showToast(successMsg, 'success');
            }
        } catch (error) {
            if (error.name !== 'AbortError') {
                console.error('Error picking folder:', error);
                app.showToast('Error al seleccionar carpeta', 'error');
            }
        }
    }

    async loadFolderPaths() {
        try {
            const invHandle = await db.getDirectoryHandle('invoice_folder_handle');
            const elInv = document.getElementById('invoice-folder-path');
            if (elInv) elInv.textContent = invHandle ? invHandle.name : 'No configurado';

            const tktHandle = await db.getDirectoryHandle('ticket_folder_handle');
            const elTkt = document.getElementById('ticket-folder-path');
            if (elTkt) elTkt.textContent = tktHandle ? tktHandle.name : 'No configurado';

            const photoHandle = await db.getDirectoryHandle('photos_folder_handle');
            const elPhoto = document.getElementById('photos-folder-path');
            if (elPhoto) elPhoto.textContent = photoHandle ? photoHandle.name : 'No configurado';

            const bkHandle = await db.getDirectoryHandle('backup_dir');
            const elBk = document.getElementById('backup-folder-path');
            if (elBk) elBk.textContent = bkHandle ? bkHandle.name : 'No configurado';
        } catch (e) { /* ignore */ }
    }

    async sendErrorReport() {
        try {
            if (window.errorReporter) {
                await window.errorReporter.sendManualDiagnostic('Reporte de diagnóstico manual solicitado desde Ajustes');
                app.showToast('Reporte de diagnóstico enviado correctamente', 'success');
            } else {
                app.showToast('Servicio de reportes no disponible', 'warning');
            }
        } catch (e) {
            console.error('Error enviando reporte:', e);
            app.showToast('Error al enviar reporte: ' + e.message, 'error');
        }
    }

    /**
     * Executes the auto-backup
     * @param {boolean} silent - If true, suppressed success toasts (only errors)
     */
    async performAutoBackup(silent = true) {
        const dateStr = new Date().toISOString().replace(/[:.]/g, '-');

        // 1) LOCAL: guardar en carpeta local si configurada
        try {
            const handle = await db.getDirectoryHandle();
            if (handle) {
                const permission = await handle.queryPermission({ mode: 'readwrite' });
                if (permission === 'granted') {
                    const backupData = await window.backupManager.getBackupData({ embedPhotos: true });
                    if (!window.BackupCrypto || typeof window.BackupCrypto.buildEncryptedAutoBackup !== 'function') {
                        throw new Error('Cifrado de backups no disponible; no se guarda copia en claro');
                    }
                    const jsonString = await window.BackupCrypto.buildEncryptedAutoBackup(backupData);
                    const fileName = `reparapp_autobackup_${dateStr}.json`;
                    const fileHandle = await handle.getFileHandle(fileName, { create: true });
                    const writable = await fileHandle.createWritable();
                    await writable.write(jsonString);
                    await writable.close();
                    if (!silent) app.showToast('Copia local completada', 'success');
                }
            }
        } catch (error) {
            console.error('AutoBackup local failed:', error);
            if (!silent) app.showToast('Error en copia local: ' + error.message, 'error');
        }

        // 2) DRIVE: si Drive conectado y toggle activo, subir copia
        try {
            const driveConfig = await db.getConfig('auto_backup_drive').catch(() => null);
            if (driveConfig && driveConfig.enabled && window.googleDriveManager && window.googleDriveManager.isConnected()) {
                let jsonString;
                let fileName;
                try {
                    const backupData = await window.backupManager.getBackupData({ embedPhotos: true });
                    if (!window.BackupCrypto || typeof window.BackupCrypto.buildEncryptedAutoBackup !== 'function') {
                        throw new Error('Cifrado de backups no disponible');
                    }
                    jsonString = await window.BackupCrypto.buildEncryptedAutoBackup(backupData);
                    const sucInfo = await window.googleDriveManager._getCurrentBranchInfo ? await window.googleDriveManager._getCurrentBranchInfo() : { sucursalId: 'default' };
                    const sucursales = await db.getAllSucursales().catch(() => []);
                    const sucNum = Math.max(1, sucursales.findIndex(s => String(s.id) === String(sucInfo.sucursalId)) + 1);
                    const d = new Date();
                    const pad = n => String(n).padStart(2, '0');
                    const nice = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
                    fileName = `RP_${nice}_S${sucNum}_auto.json`;
                } catch (encErr) {
                    console.warn('AutoBackup Drive omitido: no se pudo cifrar el backup:', encErr.message);
                    jsonString = null;
                    fileName = null;
                }
                if (jsonString) await window.googleDriveManager.uploadFile(jsonString, fileName);
                if (!silent) app.showToast('Copia subida a Drive', 'success');
            }
        } catch (error) {
            console.error('AutoBackup Drive failed:', error);
        }
    }

    /**
     * Activa/desactiva toggle de autobackup a Drive
     */
    async _onDriveAutoBackupToggle() {
        const el = document.getElementById('drive-autobackup-enabled');
        if (!el || typeof db === 'undefined') return;
        const config = { enabled: el.checked };
        await db.saveConfig('auto_backup_drive', config).catch(() => {});
    }

    // ===== AUTO-BACKUP SCHEDULER =====
    _initAutoBackupScheduler() {
        const hourSel = document.getElementById('autobackup-hour');
        const minSel = document.getElementById('autobackup-minute');
        const enabledChk = document.getElementById('autobackup-enabled');

        if (!hourSel || !minSel || !enabledChk) return;

        // Load saved config
        this._loadAutoBackupSchedule().then(() => {});

        // Save config on change
        const saveConfig = () => this._saveAutoBackupSchedule();
        hourSel.addEventListener('change', saveConfig);
        minSel.addEventListener('change', saveConfig);
        enabledChk.addEventListener('change', saveConfig);

        // Load Drive auto-backup config
        this._loadDriveAutoBackupConfig();

        // Start scheduler loop (check every 60 seconds)
        this._autoBackupInterval = setInterval(() => this._checkAutoBackupTrigger(), 60000);
        // Also check immediately after a short delay
        setTimeout(() => this._checkAutoBackupTrigger(), 10000);
    }

    async _loadDriveAutoBackupConfig() {
        try {
            const config = await db.getConfig('auto_backup_drive').catch(() => null);
            const el = document.getElementById('drive-autobackup-enabled');
            if (el && config) {
                el.checked = config.enabled === true;
            }
        } catch (e) { /* ignore */ }
    }

    async _loadAutoBackupSchedule() {
        try {
            const config = await db.getConfig('auto_backup_schedule').catch(() => null);
            if (!config) return;
            const hourSel = document.getElementById('autobackup-hour');
            const minSel = document.getElementById('autobackup-minute');
            const enabledChk = document.getElementById('autobackup-enabled');
            if (hourSel && config.hour !== undefined) hourSel.value = config.hour;
            if (minSel && config.minute !== undefined) minSel.value = config.minute;
            if (enabledChk) enabledChk.checked = config.enabled === true;
            this._lastAutoBackupDate = config.lastDate || '';
        } catch (e) { /* ignore */ }
    }

    async _saveAutoBackupSchedule() {
        try {
            const hourSel = document.getElementById('autobackup-hour');
            const minSel = document.getElementById('autobackup-minute');
            const enabledChk = document.getElementById('autobackup-enabled');
            if (!hourSel || !minSel || !enabledChk) return;
            const config = {
                hour: parseInt(hourSel.value),
                minute: parseInt(minSel.value),
                enabled: enabledChk.checked,
                lastDate: this._lastAutoBackupDate || ''
            };
            await db.saveConfig('auto_backup_schedule', config);
        } catch (e) { console.warn('Failed to save auto-backup schedule:', e); }
    }

    async _checkAutoBackupTrigger() {
        try {
            const configRaw = await db.getConfig('auto_backup_schedule').catch(() => null);
            if (!configRaw) return;
            const config = typeof configRaw === 'object' ? configRaw : {};
            if (!config.enabled) return;

            const now = new Date();
            const todayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
            if (this._lastAutoBackupDate === todayKey) return; // Already ran today

            const targetHour = config.hour ?? 23;
            const targetMin = config.minute ?? 0;

            if (now.getHours() === targetHour && now.getMinutes() >= targetMin && now.getMinutes() < targetMin + 5) {
                this._lastAutoBackupDate = todayKey;
                await this._saveAutoBackupSchedule();
                await this.performAutoBackup(true);
            }
        } catch (e) { /* silent */ }
    }

    /**
     * Exporta copia de seguridad simple (JSON)
     */
    async handleExportBackup() {
        try {
            app.showToast('Generando copia de seguridad...', 'info');

            // Fetch data explicitly first
            const clientes = await db.getAllClientes();
            const reparaciones = await db.getAllReparaciones();
            const facturas = await db.getAllFacturas();
            const productos = await db.getAllProducts();

            // Fetch config explicitly
            const configData = {
                company_name: await db.getConfig('company_name'),
                company_dni: await db.getConfig('company_dni'),
                company_address: await db.getConfig('company_address'),
                company_email: await db.getConfig('company_email'),
                company_phone: await db.getConfig('company_phone'),
                app_logo: await db.getConfig('app_logo')
            };

            // ESTRUCTURA JERÁRQUICA
            const clientMap = new Map();
            const orphansRepairs = [];
            const orphansInvoices = [];

            // 1. Prepare Clients
            clientes.forEach(c => {
                c.reparaciones = [];
                c.facturas = [];
                clientMap.set(c.id, c);
            });

            // 2. Nest Repairs
            reparaciones.forEach(r => {
                if (r.cliente_id && clientMap.has(r.cliente_id)) {
                    clientMap.get(r.cliente_id).reparaciones.push(r);
                } else {
                    orphansRepairs.push(r);
                }
            });

            // 3. Nest Invoices
            facturas.forEach(f => {
                if (f.cliente_id && clientMap.has(f.cliente_id)) {
                    clientMap.get(f.cliente_id).facturas.push(f);
                } else {
                    orphansInvoices.push(f);
                }
            });

            const backup = {
                version: 3, // Version bump for hierarchical structure
                timestamp: Date.now(),
                data: {
                    clientes: Array.from(clientMap.values()),
                    reparaciones_huerfanas: orphansRepairs,
                    facturas_huerfanas: orphansInvoices,
                    inventario: productos
                },
                config: configData
            };

            const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);

            const a = document.createElement('a');
            a.href = url;
            a.download = `backup_gestion_simple_${new Date().toISOString().split('T')[0]}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            app.showToast('Copia descargada correctamente', 'success');
            // Modal informativo con estadísticas
            app.showInfoModal({
                type: 'success',
                title: '✅ Copia de Seguridad Creada',
                message: 'La copia de seguridad se ha generado y descargado correctamente.',
                stats: {
                    '👥 Clientes exportados': clientes.length,
                    '🔧 Reparaciones exportadas': reparaciones.length,
                    '📄 Facturas exportadas': facturas.length,
                    '📦 Productos exportados': productos.length
                }
            });
        } catch (error) {
            console.error('Error exporting backup:', error);
            app.showToast('Error al exportar copia', 'error');
            app.showInfoModal({ type: 'error', title: 'Error al Exportar', message: error.message });
        }
    }

    /**
     * Exporta copia de seguridad Avanzada (CSV + PDF + ZIP)
     */
    async handleExportAdvanced() {
        try {
            app.showToast('Generando copia de seguridad avanzada...', 'info');

            const zip = new JSZip();
            const dataFolder = zip.folder("data");
            const pdfFolder = zip.folder("facturas_pdf");

            // 1. Exportar Datos a CSV
            const clients = await db.getAllClientes();
            const repairs = await db.getAllReparaciones();
            const invoices = await db.getAllFacturas();

            dataFolder.file("clientes.csv", CSVService.toCSV(clients));
            dataFolder.file("reparaciones.csv", CSVService.toCSV(repairs));
            dataFolder.file("facturas.csv", CSVService.toCSV(invoices));

            // 2. Generar PDFs de Facturas
            // Necesitamos un contenedor oculto para renderizar
            const hiddenContainer = document.createElement('div');
            hiddenContainer.style.position = 'absolute';
            hiddenContainer.style.left = '-9999px';
            hiddenContainer.style.top = '-9999px';
            document.body.appendChild(hiddenContainer);
            hiddenContainer.style.cssText = 'display:block;width:794px;background:#ffffff;';

            // Importamos la lógica de generación de HTML de invoices.js (simplificada aquí o reusada)
            // Para no duplicar código complejo, vamos a hacer una instancia temporal de InvoicesUI si es posible,
            // pero InvoicesUI usa window.open.
            // MEJOR: Copiamos la lógica de renderizado HTML seguro aquí.

            // Instanciamos InvoicesUI para acceder a sus métodos de formateo si es necesario, 
            // pero para evitar dependencias circulares, mejor reimplementamos lo mínimo necesario o hacemos público el generador.
            // Vamos a usar una función helper interna.

            if (invoices.length > 0) {
                app.showToast(`Generando ${invoices.length} PDFs...`, 'info');
            }

            for (const factura of invoices) {
                try {
                    const htmlContent = await this.getInvoiceHTML(factura);
                    hiddenContainer.innerHTML = htmlContent;

                    // Configuración de html2pdf
                    const opt = {
                        margin: 0, // El CSS ya tiene márgenes para body
                        filename: `Factura_${factura.numero}.pdf`,
                        image: { type: 'jpeg', quality: 0.98 },
                        html2canvas: { scale: 2 },
                        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
                    };

                    // Generar PDF como Blob
                    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 80)));
                    const pdfBlob = await html2pdf().set(opt).from(hiddenContainer).output('blob');
                    pdfFolder.file(`Factura_${factura.numero}.pdf`, pdfBlob);
                } catch (err) {
                    console.error(`Error generando PDF para factura ${factura.numero}:`, err);
                }
            }

            document.body.removeChild(hiddenContainer);

            // 3. Generar ZIP
            const content = await zip.generateAsync({ type: "blob" });

            // Descargar
            const url = URL.createObjectURL(content);
            const a = document.createElement('a');
            a.href = url;
            a.download = `backup_gestion_avanzado_${new Date().toISOString().split('T')[0]}.zip`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            app.showToast('Copia avanzada descargada', 'success');
            app.showInfoModal({
                type: 'success',
                title: '✅ Copia Avanzada Creada',
                message: 'Archivo ZIP descargado con CSVs y PDFs de facturas.',
                stats: {
                    '👥 Clientes exportados': clients.length,
                    '🔧 Reparaciones exportadas': repairs.length,
                    '📄 Facturas en PDF': invoices.length
                }
            });

        } catch (error) {
            console.error('Error in advanced backup:', error);
            app.showToast('Error al generar copia avanzada', 'error');
            app.showInfoModal({ type: 'error', title: 'Error en Copia Avanzada', message: error.message });
        }
    }

    /**
     * Gestiona la importación de archivos (JSON or ZIP)
     */
    async handleImportBackup(event, type) {
        const file = event.target.files[0];
        if (!file) return;

        const input = event.target;
        const self = this;

        // Usar modal moderno para preguntar modo de importación
        app.showConfirm(
            '📦 Modo de Importación',
            '¿Quieres BORRAR los datos actuales antes de importar?\n\n✅ Confirmar = Restauración limpia (borrar todo)\n❌ Cancelar = Fusionar con datos existentes',
            async () => {
                // Usuario eligió REEMPLAZAR - mostrar advertencia final
                app.showConfirm(
                    '⚠️ ADVERTENCIA FINAL',
                    'Se eliminarán TODOS los clientes, reparaciones y facturas actuales.\n\nEsta acción es irreversible. ¿Estás completamente seguro?',
                    async () => {
                        // Confirmado: Proceder con reemplazo
                        await self.executeImport(file, type, 'replace', input);
                    },
                    () => {
                        // Canceló advertencia final
                        input.value = '';
                    }
                );
            },
            async () => {
                // Usuario eligió FUSIONAR - proceder directamente
                await self.executeImport(file, type, 'merge', input);
            }
        );
    }

    /**
     * Ejecuta la importación con el modo especificado
     */
    async executeImport(file, type, mode, input) {
        app.showToast(`Iniciando importación (${mode === 'replace' ? 'Reemplazo' : 'Fusión'})...`, 'info');

        try {
            if (mode === 'replace') {
                await db.wipeDatabase();
                app.showToast('Base de datos limpiada.', 'success');
            }

            if (type === 'json') {
                await this.handleImportJson(file);
            } else if (type === 'zip') {
                await this.handleImportZip(file);
            }
        } catch (error) {
            console.error('Import failed:', error);
            app.showToast('Error en la importación: ' + error.message, 'error');
            app.showInfoModal({ type: 'error', title: 'Error Crítico', message: error.message });
        } finally {
            input.value = '';
        }
    }

    /**
     * Helper para generar HTML de factura para PDF
     */
    async getInvoiceHTML(factura) {
        const cliente = await db.getCliente(factura.cliente_id);

        // Datos de Empresa
        const companyName = (await db.getConfig('company_name')) || 'Mi Empresa';
        const companyLegalName = (await db.getConfig('company_legal_name')) || '';
        const taxEntity = (await db.getConfig('tax_entity')) || 'autonomo';
        const issuerName = taxEntity === 'autonomo' && companyLegalName ? companyLegalName : companyName;
        const companyAddress = (await db.getConfig('company_address')) || '';
        const companyDni = (await db.getConfig('company_dni')) || '';
        const companyPhone = (await db.getConfig('company_phone')) || '';
        const companyEmail = (await db.getConfig('company_email')) || '';
        const legalGdpr = (await db.getConfig('legal_gdpr_text')) || '';
        const legalWarranty = (await db.getConfig('legal_warranty_text')) || '';
        const logo = await db.getConfig('app_logo');

        // Formatos
        const formatDate = (ts) => new Date(ts).toLocaleDateString();
        const formatPrice = (p) => parseFloat(p).toFixed(2) + ' €';
        const escapeHtml = (text) => {
            if (!text) return '';
            return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
        };

        let lineasHtml = '';
        if (factura.items && Array.isArray(factura.items)) {
            factura.items.forEach(l => {
                lineasHtml += `
                    <tr>
                        <td>${escapeHtml(l.descripcion)}</td>
                        <td class="text-center">${l.cantidad}</td>
                        <td class="text-right">${formatPrice(l.precio)}</td>
                        <td class="text-right">${formatPrice(l.total)}</td>
                    </tr>
                `;
            });
        }

        // Reutilizamos el CSS definido en invoices.js (simplificado para html2pdf)
        return `
            <div style="font-family: Arial, sans-serif; padding: 40px; color: #333; width: 800px; background: white;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 30px; border-bottom: 2px solid #ccc; padding-bottom: 20px;">
                    <div style="flex: 0 0 200px;">
                        ${logo ? `<img src="${logo}" style="max-width: 150px; max-height: 80px;">` : '<h2>LOGO</h2>'}
                    </div>
                    <div style="text-align: right;">
                        <h1 style="margin: 0; color: #333;">FACTURA</h1>
                        <p style="margin: 5px 0;"><strong>Nº:</strong> ${factura.numero}</p>
                        <p style="margin: 5px 0;"><strong>Fecha:</strong> ${formatDate(factura.fecha)}</p>
                    </div>
                </div>

                <div style="display: flex; justify-content: space-between; margin-bottom: 40px;">
                    <div style="width: 45%;">
                        <h3 style="border-bottom: 1px solid #eee;">Emisor</h3>
                        <p><strong>${escapeHtml(issuerName)}</strong><br>
                        ${escapeHtml(companyAddress)}<br>
                        ${companyDni}<br>
                        ${escapeHtml(companyPhone)}<br>
                        ${escapeHtml(companyEmail)}</p>
                    </div>
                    <div style="width: 45%;">
                        <h3 style="border-bottom: 1px solid #eee;">Cliente</h3>
                        <p><strong>${escapeHtml(cliente ? cliente.nombre : 'Cliente Desconocido')}</strong><br>
                        ${escapeHtml(cliente ? cliente.direccion : '')}<br>
                        ${escapeHtml(cliente ? cliente.dni : '')}<br>
                        ${escapeHtml(cliente ? cliente.telefono : '')}</p>
                    </div>
                </div>

                <table style="width: 100%; border-collapse: collapse; margin-bottom: 30px;">
                    <thead style="background: #f5f5f5;">
                        <tr>
                            <th style="padding: 10px; text-align: left;">Descripción</th>
                            <th style="padding: 10px; text-align: center;">Cant.</th>
                            <th style="padding: 10px; text-align: right;">Precio</th>
                            <th style="padding: 10px; text-align: right;">Total</th>
                        </tr>
                    </thead>
                    <tbody>${lineasHtml}</tbody>
                </table>

                <div style="text-align: right;">
                    <p><strong>Subtotal:</strong> ${formatPrice(factura.subtotal)}</p>
                    <p><strong>IVA:</strong> ${formatPrice(factura.iva)}</p>
                    <h3 style="border-top: 2px solid #333; padding-top: 10px; display: inline-block;">Total: ${formatPrice(factura.total)}</h3>
                </div>

                <div style="margin-top: 30px; padding-top: 15px; border-top: 1px solid #ddd; font-size: 12px; color: #666;">
                    ${legalWarranty ? `<p style="margin-bottom: 6px;">${escapeHtml(legalWarranty)}</p>` : ''}
                    ${legalGdpr ? `<p style="font-style: italic; color: #999;">${escapeHtml(legalGdpr)}</p>` : ''}
                </div>
            </div>
        `;
    }

    /**
     * Importar JSON Estricto
     */
    /**
     * Importar JSON Estricto
     * @param {File} file 
     */
    async handleImportBackup(event, type) {
        const fileInput = event.target;
        const file = fileInput.files[0];

        if (!file) return;

        try {
            if (type === 'json') {
                await this.handleImportJson(file);
            } else if (type === 'zip') {
                await this.handleImportZip(file);
            }
        } catch (error) {
            console.error('Error importing backup:', error);
            app.showToast('Error al importar: ' + error.message, 'error');
        }

        // Reset input to allow selecting same file again
        fileInput.value = '';
    }

    async handleImportJson(file) {
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const json = JSON.parse(e.target.result);

                // DIAGNÓSTICO PROFUNDO: Mostrar qué hay en el archivo
                const keys = Object.keys(json);
                const sampleKey = keys[0] || 'VACÍO';
                const hasData = !!json.data;
                const dataKeys = hasData ? Object.keys(json.data) : 'N/A';


                // Validar estructura básica
                if (!json.data && !Array.isArray(json.data)) {
                    // Intento de recuperación si es un array directo de claves (el error raro del usuario)
                    if (Array.isArray(json)) {
                        app.showToast('Archivo JSON inválido: Parece una lista de claves, no datos.', 'error');
                        return;
                    }
                    // Intento de recuperación si es formato antiguo o diferente
                    if (json.clientes || json.reparaciones) {
                        const self = this;
                        app.showConfirm(
                            'Formato Legacy Detectado',
                            'Parece una copia de seguridad antigua (Android/Legacy). ¿Intentar importar con conversión automática?',
                            async () => {
                                await self.importLegacyData(json);
                                app.showToast('Datos legacy importados.', 'success');
                                setTimeout(() => window.location.reload(), 2000);
                            }
                        );
                        return;
                    }

                    throw new Error("El archivo no tiene la estructura 'data' esperada.");
                }

                await this.processImportData(json);
                app.showToast('Restauración completada con éxito', 'success');
                setTimeout(() => window.location.reload(), 1500);

            } catch (err) {
                console.error("Error parsing/importing JSON:", err);
                app.showInfoModal({ type: 'error', title: 'Error al Restaurar', message: err.message });
                app.showToast('Error crítico al restaurar.', 'error');
            }
        };
        reader.readAsText(file);
    }

    /**
     * Importar ZIP Estricto
     */
    /**
     * Importar ZIP Estricto
     * @param {File} file
     */
    async handleImportZip(file) {
        if (!file) return;

        try {
            const zip = new JSZip();
            await zip.loadAsync(file);

            // Lógica de detección de tipo de ZIP
            const metadataFile = zip.file("metadata.json");
            const backupDataFile = zip.file("backup_data.json");
            const rootClientesCsv = zip.file("clientes.csv");

            if (backupDataFile) {
                await this.importJsonZipBackup(zip);
            } else if (metadataFile && rootClientesCsv) {
                await this.importHybridBackup(zip);
            } else {
                await this.importAdvancedBackup(zip);
            }
        } catch (err) {
            console.error("Error reading ZIP:", err);
            app.showInfoModal({ type: 'error', title: 'Error de Archivo ZIP', message: err.message });
            app.showToast('Error crítico al leer el archivo ZIP.', 'error');
        }
        // Input reset handled by caller handleImportBackup
    }

    /**
     * Importa Backup ZIP que contiene un JSON principal (backup_data.json)
     */
    async importJsonZipBackup(zip) {
        try {
            const jsonFile = zip.file("backup_data.json");
            if (!jsonFile) throw new Error("No se encontró backup_data.json");

            const jsonStr = await jsonFile.async("string");
            const json = JSON.parse(jsonStr);


            // Intentar extraer PDFs de facturas si existen en el ZIP
            if (json.data && Array.isArray(json.data.facturas)) {
                app.showToast(`Analizando ${json.data.facturas.length} facturas y adjuntos...`, 'info');
                let pdfCount = 0;
                for (const f of json.data.facturas) {
                    if (f.filePath && !f.pdf_data) {
                        try {
                            const pdfFile = zip.file(f.filePath);
                            if (pdfFile) {
                                const base64 = await pdfFile.async("base64");
                                f.pdf_data = "data:application/pdf;base64," + base64;
                                pdfCount++;
                            }
                        } catch (e) {
                            console.warn("Could not extract PDF:", f.filePath);
                        }
                    }
                }
                if (pdfCount > 0) console.log(`Extracted ${pdfCount} PDFs from ZIP`);
            }

            // Validar y procesar con la lógica robusta existente
            if (json.data && (json.data.clientes || json.data.reparaciones)) {
                await db.importData(json);
            } else {
                // Si no tiene 'data', puede ser estructura plana
                await this.processImportData(json);
            }

            // TODO: Intentar extraer facturas/imágenes si es posible en el entorno
            // Por ahora priorizamos los datos

            app.showToast('Restauración completada (Formato ZIP+JSON)', 'success');

            // Stats check for alert
            const stats = await db.getStats();
            app.showInfoModal({ type: 'success', title: 'Restauración Completada', stats: { 'Clientes': stats.totalClientes, 'Reparaciones': stats.totalReparaciones, 'Facturas': stats.totalFacturas } });

            setTimeout(() => window.location.reload(), 1500);

        } catch (error) {
            console.error("Error en importJsonZipBackup:", error);
            app.showInfoModal({ type: 'error', title: 'Error al Importar ZIP', message: error.message });
        }
    }

    /**
     * Importa Backup Avanzado desde CSVs
     */
    async importAdvancedBackup(zip) {
        try {
            // Usar rutas completas para acceder a los archivos
            const clientesCsvFile = zip.file("data/clientes.csv");
            const reparaCsvFile = zip.file("data/reparaciones.csv");
            const facturasCsvFile = zip.file("data/facturas.csv");

            if (!clientesCsvFile || !reparaCsvFile || !facturasCsvFile) {
                app.showToast('Faltan archivos CSV en el backup', 'error');
                return;
            }

            const clientesCsv = await clientesCsvFile.async("string");
            const reparaCsv = await reparaCsvFile.async("string");
            const facturasCsv = await facturasCsvFile.async("string");

            const clientes = CSVService.parse(clientesCsv);
            const reparaciones = CSVService.parse(reparaCsv);
            const facturas = CSVService.parse(facturasCsv);

            app.showToast(`Leídos: ${clientes.length} clientes, ${reparaciones.length} reparaciones`, 'info');

            // 1. Clientes
            if (clientes.length > 0) app.showToast('Importando clientes...', 'info');
            for (const c of clientes) {
                await db.saveCliente(c);
            }

            // 2. Reparaciones
            if (reparaciones.length > 0) app.showToast('Importando reparaciones...', 'info');
            for (const r of reparaciones) {
                await db.saveReparacion(r);
            }

            // 3. Facturas
            if (facturas.length > 0) app.showToast('Importando facturas...', 'info');
            for (const f of facturas) {
                // Parsear items si vienen como string JSON
                if (typeof f.items === 'string') {
                    try { f.items = JSON.parse(f.items); } catch (e) { f.items = []; }
                }
                await db.saveFactura(f);
            }

            app.showToast('Datos CSV importados correctamente', 'success');

            const stats = await db.getStats();
            app.showInfoModal({ type: 'success', title: 'Restauración CSV Completada', stats: { 'Clientes importados': stats.totalClientes, 'Reparaciones importadas': stats.totalReparaciones } });

            setTimeout(() => window.location.reload(), 1500);

        } catch (error) {
            console.error("Error importing CSV backup:", error);
            app.showToast('Error al importar CSVs: ' + error.message, 'error');
            app.showInfoModal({ type: 'error', title: 'Error de Importación CSV', message: error.message });
        }
    }

    /**
     * Importa Backup Hybrid (formato Android) - CSVs en raíz del ZIP
     * Realiza mapeo de campos de Android a formato Web
     */
    async importHybridBackup(zip) {
        // ... (existing code)
    }

    /**
     * Busca y elimina clientes duplicados
     * Criterio: Mismo Nombre+Apellido O Mismo DNI
     * Mantiene: El modificado más recientemente
     */
    async cleanDuplicateClients(silent = false) {
        const self = this;

        if (silent) {
            // Modo silencioso - ejecutar directamente
            await self._executeCleanDuplicates();
        } else {
            // Mostrar confirmación con modal moderno
            app.showConfirm(
                i18n.t('set_dedup_title'),
                i18n.t('set_dedup_msg'),
                async () => await self._executeCleanDuplicates()
            );
        }
    }

    /**
     * Ejecuta la limpieza de duplicados (lógica interna)
     */
    async _executeCleanDuplicates() {
        try {
            app.showToast(i18n.t('set_dedup_analyzing_clients'), 'info');
            const clientes = await db.getAllClientes();

            app.showToast(i18n.t('set_dedup_analyzing_repairs'), 'info');
            const allReparaciones = await db.getAllReparaciones();

            app.showToast(i18n.t('set_dedup_analyzing_invoices'), 'info');
            const allFacturas = await db.getAllFacturas();

            const clientDuplicates = [];
            const repairDuplicates = [];
            const invoiceDuplicates = [];

            // 1. ANALIZAR CLIENTES
            try {
                const clientGroups = {};
                for (const c of clientes) {
                    if (!c) continue;
                    const key = String(c.nombre || '').trim().toLowerCase() + " " + String(c.apellido || '').trim().toLowerCase();
                    if (key.trim() === "") continue;
                    if (!clientGroups[key]) clientGroups[key] = [];
                    clientGroups[key].push(c);
                }

                for (const key in clientGroups) {
                    const group = clientGroups[key];
                    if (group.length > 1) {
                        group.sort((a, b) => (b.ultima_modificacion || 0) - (a.ultima_modificacion || 0));
                        const master = group[0];
                        for (let i = 1; i < group.length; i++) {
                            clientDuplicates.push({ toDelete: group[i], keep: master });
                        }
                    }
                }
            } catch (e) { console.error("Error analizando clientes:", e); }

            // 2. ANALIZAR REPARACIONES
            try {
                const repairGroups = {};
                for (const r of allReparaciones) {
                    if (!r) continue;
                    // Key: Cliente + Dispositivo + Problema + Fecha (Aproximada a minutos)
                    const dateKey = r.fecha_creacion ? Math.floor(r.fecha_creacion / 60000) : 'unknown';
                    const disp = String(r.dispositivo || '').toLowerCase().trim();
                    const prob = String(r.problema || r.descripcion || '').toLowerCase().trim().substring(0, 50); // Solo los primeros 50 para evitar keys gigantes
                    const key = `${r.cliente_id}_${disp}_${prob}_${dateKey}`;

                    if (!repairGroups[key]) repairGroups[key] = [];
                    repairGroups[key].push(r);
                }

                for (const key in repairGroups) {
                    const group = repairGroups[key];
                    if (group.length > 1) {
                        group.sort((a, b) => (b.ultima_modificacion || 0) - (a.ultima_modificacion || 0));
                        for (let i = 1; i < group.length; i++) {
                            repairDuplicates.push(group[i]);
                        }
                    }
                }
            } catch (e) { console.error("Error analizando reparaciones:", e); }

            // 3. ANALIZAR FACTURAS
            try {
                const invoiceGroups = {};
                for (const f of allFacturas) {
                    if (!f || !f.numero) continue;
                    const key = String(f.numero).trim().toUpperCase();
                    if (!invoiceGroups[key]) invoiceGroups[key] = [];
                    invoiceGroups[key].push(f);
                }

                for (const key in invoiceGroups) {
                    const group = invoiceGroups[key];
                    if (group.length > 1) {
                        group.sort((a, b) => (b.ultima_modificacion || 0) - (a.ultima_modificacion || 0));
                        for (let i = 1; i < group.length; i++) {
                            invoiceDuplicates.push(group[i]);
                        }
                    }
                }
            } catch (e) { console.error("Error analizando facturas:", e); }

            const total = clientDuplicates.length + repairDuplicates.length + invoiceDuplicates.length;

            if (total === 0) {
                app.showToast('✅ No se encontraron duplicados', 'success');
                return;
            }

            // Mostrar resumen y confirmar
            let msg = `Se han encontrado:\n`;
            if (clientDuplicates.length > 0) msg += `- ${clientDuplicates.length} clientes duplicados\n`;
            if (repairDuplicates.length > 0) msg += `- ${repairDuplicates.length} reparaciones duplicadas\n`;
            if (invoiceDuplicates.length > 0) msg += `- ${invoiceDuplicates.length} facturas duplicadas\n`;
            msg += `\n¿Deseas eliminarlos de forma segura?`;

            // Forzar cierre de toast anterior antes de mostrar confirmación
            setTimeout(() => {
                app.showConfirm(
                    '🗑️ Limpieza de Duplicados',
                    msg,
                    async () => {
                        await this._deleteDuplicatesConsolidated(clientDuplicates, repairDuplicates, invoiceDuplicates);
                    }
                );
            }, 500);

        } catch (error) {
            console.error('Error general analizando duplicados:', error);
            app.showToast('❌ Error crítico analizando duplicados', 'error');
        }
    }

    /**
     * Elimina los duplicados de forma consolidada
     */
    async _deleteDuplicatesConsolidated(clientDups, repairDups, invoiceDups) {
        try {
            app.showToast('Ejecutando limpieza...', 'info');

            // Pre-fetch for reassigning children of clients
            const allFacturas = await db.getAllFacturas();

            // 1. Clientes (requiere reasignar hijos)
            for (const dup of clientDups) {
                const oldId = dup.toDelete.id;
                const newId = dup.keep.id;

                // Reasignar Reparaciones del cliente borrado (usando index es eficiente)
                const reparaciones = await db.getReparacionesByCliente(oldId);
                for (const r of reparaciones) {
                    r.cliente_id = newId;
                    r.ultima_modificacion = Date.now();
                    await db.saveReparacion(r);
                }

                // Reasignar Facturas (usando pre-fetched array)
                const facturasCliente = allFacturas.filter(f => f.cliente_id === oldId);
                for (const f of facturasCliente) {
                    f.cliente_id = newId;
                    f.ultima_modificacion = Date.now();
                    await db.saveFactura(f);
                }

                await db.deleteCliente(oldId);
            }

            // 2. Reparaciones (simples)
            for (const r of repairDups) {
                await db.deleteReparacion(r.id);
            }

            // 3. Facturas (simples)
            for (const f of invoiceDups) {
                await db.deleteFactura(f.id);
            }

            app.showToast('Limpieza completada correctamente', 'success');

            // Sync y Reload
            if (window.syncManager) {
                try { await window.syncManager.sync(); } catch (e) { }
            }

            setTimeout(() => window.location.reload(), 1500);

        } catch (error) {
            console.error('Error executing cleaning:', error);
            app.showToast('Error en la eliminación', 'error');
        }
    }

    /**
     * Parsea fechas de Android (timestamp o string de fecha)
     */

    /**
     * Parsea fechas de Android (timestamp o string de fecha)
     */
    parseAndroidDate(dateValue) {
        if (!dateValue) return null;

        // Si es número (timestamp)
        if (typeof dateValue === 'number') return dateValue;

        // Si es string numérico (timestamp como string)
        if (typeof dateValue === 'string' && /^\d+$/.test(dateValue)) {
            return parseInt(dateValue, 10);
        }

        // Si es string de fecha (ej: "15/01/2026 18:40")
        if (typeof dateValue === 'string') {
            // Intentar parsear formato DD/MM/YYYY HH:MM
            const match = dateValue.match(/(\d{2})\/(\d{2})\/(\d{4})\s*(\d{2})?:?(\d{2})?/);
            if (match) {
                const [, day, month, year, hour = '0', min = '0'] = match;
                return new Date(year, month - 1, day, hour, min).getTime();
            }

            // Fallback a Date.parse
            const parsed = Date.parse(dateValue);
            if (!isNaN(parsed)) return parsed;
        }

        return null;
    }



    /**
     * Importa datos (JSON object) directamente al sistema
     */
    async importData(data) {
        if (!data) throw new Error('No data provided');

        // Normalizar estructura
        let json = data;
        if (typeof json === 'string') {
            try { json = JSON.parse(json); } catch (e) { throw new Error('Invalid JSON string'); }
        }

        // Detectar si es legacy o nuevo
        // Caso 1: Backup nativo de esta App (tiene version y data.clientes)
        if (json.version && json.data && (json.data.clientes || json.data.reparaciones)) {
            const cCount = json.data.clientes?.length || 0;
            const rCount = json.data.reparaciones?.length || 0;
            const fCount = json.data.facturas?.length || 0;

            console.log(`[Import] Detected Native Backup v${json.version}`);
            app.progress.show('Restaurando Copia de Seguridad');
            app.progress.update(0, 'Preparando datos...');

            try {
                await db.importData(json, (pct, msg) => {
                    app.progress.update(pct, msg);
                });
                app.progress.update(100, 'Restauración completada');
                setTimeout(() => app.progress.hide(), 1000);
            } catch (e) {
                app.progress.hide();
                throw e;
            }
        }
        // Caso 2: Estructura corregida en handleImportJson (sin version explicita pero con data)
        else if (json.data && (json.data.clientes || json.data.reparaciones)) {
            console.log('[Import] Detected Nested Data Structure (No Version)');
            const cCount = json.data.clientes?.length || 0;
            const rCount = json.data.reparaciones?.length || 0;
            app.showToast(`Restaurando: ${cCount} Clientes, ${rCount} Reparaciones...`, 'info');
            await db.importData({ data: json.data });
        }
        // Caso 3: Legacy (Importar desde JSON antiguo directamente)
        // La estructura es { clientes: [...], reparaciones: [...], facturas: [...] }
        else if (Array.isArray(json.clientes) || Array.isArray(json.reparaciones) || Array.isArray(json.facturas)) {
            console.log('[Import] Detected Legacy Flat Structure');
            const cCount = json.clientes?.length || 0;
            const rCount = json.reparaciones?.length || 0;
            const fCount = json.facturas?.length || 0;

            app.showToast(`Restaurando Legacy: ${cCount} Clientes, ${rCount} Reparaciones...`, 'info');

            // Force await to ensure UI updates
            await new Promise(r => setTimeout(r, 100));
            await this.importLegacyData(json);
        }
        else {
            console.error("Formato NO reconocido. Keys found:", Object.keys(json));
            // Intentar detectar si es un array directo (algunos backups viejos)
            if (Array.isArray(json)) {
                console.log('[Import] Detected Array Root - Trying to wrap');
                // Si es un array, asumimos que son clientes? No, mejor error.
            }

            app.showInfoModal({ type: 'error', title: 'Formato No Válido', message: 'El archivo no tiene un formato válido (JSON structure unknown).' });
            throw new Error("Formato de archivo no reconocido.");
        }

        // Verificación post-importación y limpieza
        await this.cleanDuplicateClients(true);
        const stats = await db.getStats();

        // Confirmación final con Modal visual
        app.showInfoModal({ type: 'success', title: 'Restauración Completada', stats: { 'Clientes': stats.totalClientes, 'Reparaciones': stats.totalReparaciones, 'Facturas': stats.totalFacturas, 'Items Inventario': stats.totalProductos || 0 } });

        // Recargar para ver cambios
        window.location.reload();
    }

    async processImportData(json) {
        return this.importData(json);
    }


    // --- MATRIX CHIVATO LOGGING ---
    createMatrixLog() {
        let logDiv = document.getElementById('matrix-log');
        if (!logDiv) {
            logDiv = document.createElement('div');
            logDiv.id = 'matrix-log';
            logDiv.style.cssText = `
                position: fixed; top: 0; left: 0; width: 100%; height: 100%;
                background: rgba(0,0,0,0.9); color: #0f0; font-family: monospace;
                z-index: 9999; padding: 20px; overflow-y: auto; white-space: pre-wrap;
                font-size: 14px; pointer-events: none;
            `;
            document.body.appendChild(logDiv);

            // Close button (enable pointer events for this)
            const closeBtn = document.createElement('button');
            closeBtn.textContent = 'CERRAR LOG';
            closeBtn.style.cssText = `
                position: fixed; top: 20px; right: 20px; pointer-events: auto;
                background: #f00; color: white; border: none; padding: 10px 20px;
                font-weight: bold; cursor: pointer; z-index: 10000;
            `;
            closeBtn.onclick = () => { document.body.removeChild(logDiv); document.body.removeChild(closeBtn); };
            document.body.appendChild(closeBtn);
        }
        return logDiv;
    }

    logMatrix(msg) {
        const logDiv = document.getElementById('matrix-log');
        if (logDiv) {
            const line = document.createElement('div');
            line.textContent = `> ${msg}`;
            logDiv.appendChild(line);
            logDiv.scrollTop = logDiv.scrollHeight;
        }
        console.log(msg); // Also log to console
    }
    // ------------------------------

    async importLegacyData(json) {
        this.createMatrixLog();
        this.logMatrix('[INIT] Iniciando Modo Matrix Chivato...');
        this.logMatrix('[INIT] Analizando estructura JSON...');

        // Mapa para convertir IDs numéricos antiguos a UUIDs nuevos
        // Usamos String() para asegurar que coincidan tipos (ej: "12" vs 12)
        const clientMap = new Map(); // Old ID (String) -> New UUID

        this.logMatrix(`[INFO] Clientes encontrados en archivo: ${json.clientes ? json.clientes.length : 0}`);
        this.logMatrix(`[INFO] Reparaciones encontradas en archivo: ${json.reparaciones ? json.reparaciones.length : 0}`);
        this.logMatrix(`[INFO] Facturas encontradas en archivo: ${json.facturas ? json.facturas.length : 0}`);


        // 1. Importar Clientes
        if (json.clientes) {
            let processed = 0;
            for (const c of json.clientes) {
                const newId = db.generateUUID();
                const oldId = String(c.id); // Normalizar a string
                clientMap.set(oldId, newId);

                const newClient = {
                    id: newId,
                    legacy_id: oldId, // Preserve Legacy ID
                    nombre: `${c.nombre || ''} ${c.apellido || ''}`.trim(),
                    telefono: c.telefono || c.phone || c.movil || '',
                    email: c.email || '',
                    dni: c.dni || '',
                    direccion: c.direccion || '',
                    fecha_creacion: this.parseAndroidDate(c.fechaRegistro) || Date.now(),
                    ultima_modificacion: Date.now()
                };
                await db.saveCliente(newClient);
                processed++;
            }
            this.logMatrix(`[OK] Clientes procesados: ${processed}`);
        }

        // 2. Importar Reparaciones
        if (json.reparaciones) {
            let processed = 0;
            let skipped = 0;
            for (const r of json.reparaciones) {
                const clientId = clientMap.get(String(r.clienteId));

                // Si no encontramos el cliente por ID, saltamos
                if (!clientId) {
                    this.logMatrix(`[WARN] Reparación saltada. ID Cliente no encontrado: ${r.clienteId}`);
                    skipped++;
                    continue;
                }

                // Mapeo de estados
                let estado = 'pendiente';
                const oldState = (r.estado || '').toUpperCase();
                if (oldState === 'LISTO' || oldState === 'ENTREGADO' || oldState === 'TERMINADO') estado = 'completada';
                else if (oldState === 'EN PROCESO' || oldState === 'REPARANDO') estado = 'en_proceso';

                // Construir observaciones con datos extra que no tienen campo directo
                let obs = [];
                if (r.descripcionSolucion) obs.push(`Solución: ${r.descripcionSolucion}`);
                if (r.notas) obs.push(`Notas: ${r.notas}`);
                if (r.costoFinal) obs.push(`Costo Final: ${r.costoFinal}€`);
                if (r.fechaEntrega) obs.push(`Entregado: ${new Date(r.fechaEntrega).toLocaleDateString()}`);

                // Mapeo robusto de dispositivos
                const deviceMap = {
                    'MOVIL': 'movil',
                    'SMARTPHONE': 'movil',
                    'TELEFONO': 'movil',
                    'TABLET': 'tablet',
                    'IPAD': 'tablet',
                    'ORDENADOR': 'ordenador',
                    'PC': 'ordenador',
                    'PORTATIL': 'ordenador',
                    'LAPTOP': 'ordenador',
                    'CONSOLA': 'videoconsola',
                    'VIDEOCONSOLA': 'videoconsola',
                    'PS4': 'videoconsola',
                    'PS5': 'videoconsola',
                    'XBOX': 'videoconsola',
                    'NINTENDO': 'videoconsola'
                };

                const rawDevice = (r.tipoDispositivo || r.dispositivo || r.device || '').toUpperCase().trim();
                const dispositivo = deviceMap[rawDevice] || rawDevice.toLowerCase() || 'otro';

                // Debug device mapping
                if (rawDevice && !deviceMap[rawDevice] && dispositivo === 'otro') {
                    this.logMatrix(`[WARN] Dispositivo desconocido: "${rawDevice}" -> "otro"`);
                }

                const solucion = (r.descripcionSolucion || r.solucion || '').trim();
                if (!solucion && (r.descripcionSolucion || r.solucion)) {
                    this.logMatrix(`[WARN] Solución vacía tras trim. Original: "${r.descripcionSolucion || r.solucion}"`);
                }

                const newRepair = {
                    id: db.generateUUID(),
                    legacy_id: String(r.id), // Preserve Legacy ID
                    cliente_id: clientId,
                    dispositivo: dispositivo,
                    marca: r.marca || '',
                    modelo: r.modelo || '',
                    problema: r.descripcionProblema || r.problema || r.problem || '',
                    solucion: solucion,
                    estado: estado,
                    fecha_entrada: this.parseAndroidDate(r.fechaAdmision) || Date.now(),
                    // Preferimos costoFinal si existe, si no estimado. UI uses 'precio'/'precio_final'
                    precio: r.costoEstimado || 0,
                    precio_final: r.costoFinal || r.costoEstimado || 0,
                    observaciones: obs.join('\n'),
                    patron: r.codigoPin || '',
                    fecha_creacion: this.parseAndroidDate(r.fechaAdmision) || Date.now(),
                    ultima_modificacion: Date.now()
                };
                await db.saveReparacion(newRepair);
                processed++;
            }
            this.logMatrix(`[OK] Reparaciones procesadas: ${processed}. Saltadas: ${skipped}`);
        }

        // 3. Importar Facturas
        if (json.facturas) {
            let processed = 0;
            let skipped = 0;
            for (const f of json.facturas) {
                const clientId = clientMap.get(String(f.clienteId));
                if (!clientId) {
                    this.logMatrix(`[WARN] Factura saltada. ID Cliente no encontrado: ${f.clienteId}`);
                    skipped++;
                    continue;
                }

                // Parse items
                let items = [];
                try {
                    let sourceItems = f.itemsJson;
                    if (typeof sourceItems === 'string') {
                        sourceItems = JSON.parse(sourceItems);
                    }

                    if (Array.isArray(sourceItems)) {
                        items = sourceItems.map(item => ({
                            concepto: item.description || 'Item',
                            cantidad: item.quantity || 1,
                            precio: item.unitPrice || 0,
                            total: (item.quantity || 1) * (item.unitPrice || 0)
                        }));
                    }
                } catch (e) {
                    console.warn("Error parsing invoice items", e);
                }

                // Calcular desglose
                let total = f.total || 0;

                // Si no hay total pero hay items, calcular
                if (total === 0 && items.length > 0) {
                    total = items.reduce((acc, i) => acc + i.total, 0);
                }

                // Calcular desglose usando el IVA configurado
                const taxRate = window.app_tax_rate || 21;
                const finalTotal = Number(total) || 0;
                const subtotal = finalTotal / (1 + taxRate / 100);
                const iva = finalTotal - subtotal;

                const newInvoice = {
                    id: db.generateUUID(),
                    legacy_id: String(f.id), // Preserve Legacy ID
                    cliente_id: clientId,
                    numero: f.numero || `FAC-${Date.now()}`,
                    fecha: this.parseAndroidDate(f.fecha) || Date.now(),
                    lineas: items, // Internal DB uses 'lineas', export uses 'itemsJson'
                    base: subtotal,
                    iva: iva,
                    total: finalTotal,
                    notas: f.notes || '',
                    fecha_creacion: this.parseAndroidDate(f.fecha) || Date.now(),
                    ultima_modificacion: Date.now()
                };
                await db.saveFactura(newInvoice);
                processed++;
            }
            this.logMatrix(`[OK] Facturas procesadas: ${processed}. Saltadas: ${skipped}`);
        }

        this.logMatrix('[FIN] Importación Legacy Finalizada.');
        this.logMatrix('Recargando aplicación en 5 segundos...');

        // Esperar un poco para que el usuario lea antes de recargar
        await new Promise(resolve => setTimeout(resolve, 5000));
    }

    downloadFile(content, fileName, contentType) {
        const a = document.createElement("a");
        const file = new Blob([content], { type: contentType });
        a.href = URL.createObjectURL(file);
        a.download = fileName;
        a.click();
    }

    async handleExportBackup() {
        app.progress.show('Exportando Datos (Nativo)');
        try {
            app.progress.update(10, 'Leyendo base de datos...');
            // Fake delay for visual feedback
            await new Promise(r => setTimeout(r, 500));

            const data = await db.exportData();
            app.progress.update(50, 'Generando JSON...');
            await new Promise(r => setTimeout(r, 500));

            const json = JSON.stringify(data, null, 2);
            app.progress.update(80, 'Preparando descarga...');
            await new Promise(r => setTimeout(r, 300));

            this.downloadFile(json, `backup_reparapp_pc_${Date.now()}.json`, 'application/json');

            app.progress.update(100, 'Completado');
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({ type: 'success', title: 'Copia PC Lista', message: 'Copia de seguridad descargada correctamente.\n\nSe ha guardado en tu carpeta de descargas.' });
            }, 500);
        } catch (e) {
            app.progress.hide();
            console.error(e);
            app.showInfoModal({ type: 'error', title: 'Error al Exportar', message: e.message });
        }
    }

    async handleExportUniversal() {
        app.progress.show('Exportando Universal (Android/PC)');
        try {
            app.progress.update(10, 'Adaptando formato para Android...');
            await new Promise(r => setTimeout(r, 800)); // More delay as it implies work

            const data = await db.exportUniversalData();
            app.progress.update(60, 'Generando archivo compatible...');
            await new Promise(r => setTimeout(r, 500));

            const json = JSON.stringify(data, null, 2);
            app.progress.update(90, 'Iniciando descarga...');
            await new Promise(r => setTimeout(r, 300));

            this.downloadFile(json, `backup_reparalo_${Date.now()}.json`, 'application/json');

            app.progress.update(100, 'Completado');
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({ type: 'success', title: 'Copia Universal Lista', message: 'Compatible con Android y PC.\n\nPuedes usar este archivo en ReparApp móvil o PC.' });
            }, 500);
        } catch (e) {
            app.progress.hide();
            console.error(e);
            app.showInfoModal({ type: 'error', title: 'Error al Exportar Universal', message: e.message });
        }
    }

    showDataInspector(json) {
        // Create a temporary modal to show the data structure
        const modalHtml = `
            <div class="modal-overlay active" id="inspector-modal" style="z-index: 9999;">
                <div class="modal" style="max-width: 800px; height: 80vh;">
                    <div class="modal-header">
                        <h2 class="modal-title">Formato Desconocido Detectado</h2>
                        <button class="modal-close" onclick="document.getElementById('inspector-modal').remove()">x</button>
                    </div>
                    <div class="modal-body" style="overflow-y: auto; height: calc(100% - 120px);">
                        <p style="margin-bottom: 20px; color: var(--text-secondary);">
                            El archivo no coincide con el formato de copia de seguridad estándar. 
                            <br><strong>Por favor, copia el siguiente contenido y envíalo al soporte técnico para que adapten el importador.</strong>
                        </p>
                        <textarea style="width: 100%; height: 400px; background: #111; color: #0f0; font-family: monospace; padding: 10px; border-radius: 5px;" readonly>${this.getInspectorPreview(json)}</textarea>
                    </div>
                    <div class="modal-footer">
                        <button class="btn btn-secondary" onclick="document.querySelector('#inspector-modal textarea').select(); document.execCommand('copy'); app.showToast('Copiado al portapapeles', 'success');">Copiar Contenido</button>
                        <button class="btn btn-primary" onclick="document.getElementById('inspector-modal').remove()">Cerrar</button>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', modalHtml);
    }

    getInspectorPreview(json) {
        // Extract a safe snippet of the data structure (keys and 1 example item)
        const snippet = {};
        for (const key in json) {
            if (Array.isArray(json[key])) {
                snippet[key] = `Array(${json[key].length} items)`;
                if (json[key].length > 0) {
                    snippet[key + '_EXAMPLE'] = json[key][0];
                }
            } else if (typeof json[key] === 'object' && json[key] !== null) {
                snippet[key] = Object.keys(json[key]);
            } else {
                snippet[key] = json[key];
            }
            return JSON.stringify(snippet, null, 4);
        }
    }

    async handleDiagnoseData() {
        app.showConfirm(
            '🔧 Diagnóstico de Datos',
            'Esta herramienta analizará y reparará vínculos rotos entre clientes, reparaciones y facturas. ¿Continuar?',
            async () => await this._executeDiagnoseData()
        );
    }

    async _executeDiagnoseData() {
        app.progress.show('Diagnóstico de Datos');
        app.progress.update(0, 'Analizando inconsistencias...');

        try {
            const clientes = await db.getAllClientes();
            const reparaciones = await db.getAllReparaciones();
            const facturas = await db.getAllFacturas();

            let orphansRep = 0;
            let orphansFac = 0;
            let fixed = 0;
            let firstOrphanRep = null;

            const clientIds = new Set(clientes.map(c => String(c.id)));

            // 1. Check Reparaciones
            const totalR = reparaciones.length;
            for (let i = 0; i < totalR; i++) {
                const r = reparaciones[i];
                if (!r.cliente_id) {
                    orphansRep++;
                    if (!firstOrphanRep) firstOrphanRep = r;
                    continue;
                }

                const cid = String(r.cliente_id);
                if (!clientIds.has(cid)) {
                    // Orphan found
                    orphansRep++;
                    if (!firstOrphanRep) firstOrphanRep = r;
                    console.warn(`Reparación huérfana: ${r.id} (Cliente ID: ${r.cliente_id})`);
                } else if (r.cliente_id !== cid) {
                    // Type mismatch fix
                    r.cliente_id = cid; // Force string
                    await db.saveReparacion(r);
                    fixed++;
                }

                if (i % 50 === 0) app.progress.update((i / totalR) * 50, 'Analizando reparaciones...');
            }

            // Show Debug Info for First Orphan (if any)
            if (firstOrphanRep) {
                const sampleStr = JSON.stringify(firstOrphanRep, null, 2);

                // Construct Debug Modal
                const debugHtml = `
                    <div id="orphan-debug-modal" style="position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.8);z-index:9999;display:flex;align-items:center;justify-content:center;">
                        <div style="background:#222;padding:20px;border-radius:10px;width:90%;max-width:600px;max-height:80vh;display:flex;flex-direction:column;box-shadow: 0 4px 6px rgba(0,0,0,0.3);">
                            <h3 style="color:#fff;margin-bottom:10px;">🔍 Muestra de Reparación Huérfana</h3>
                            <p style="color:#ccc;margin-bottom:10px;">Envíame una captura de esto para saber cómo recuperar el cliente:</p>
                            <textarea style="flex:1;background:#000;color:#0f0;font-family:monospace;padding:10px;margin:10px 0;border:1px solid #444;border-radius:4px;" readonly>${sampleStr}</textarea>
                            <button onclick="document.getElementById('orphan-debug-modal').remove()" style="padding:10px;background:#666;color:#fff;border:none;border-radius:4px;cursor:pointer;font-weight:bold;">Cerrar</button>
                        </div>
                    </div>
                `;
                document.body.insertAdjacentHTML('beforeend', debugHtml);
            }

            // 2. Check Facturas
            const totalF = facturas.length;
            for (let i = 0; i < totalF; i++) {
                const f = facturas[i];
                if (!f.cliente_id) {
                    orphansFac++;
                    continue;
                }
                const cid = String(f.cliente_id);
                if (!clientIds.has(cid)) {
                    orphansFac++;
                    console.warn(`Factura huérfana: ${f.id} (Cliente ID: ${f.cliente_id})`);
                } else if (f.cliente_id !== cid) {
                    f.cliente_id = cid;
                    await db.saveFactura(f);
                    fixed++;
                }
                if (i % 50 === 0) app.progress.update(50 + (i / totalF) * 50, 'Analizando facturas...');
            }

            app.progress.update(100, 'Diagnóstico finalizado');
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({
                    type: orphansRep === 0 && orphansFac === 0 ? 'success' : 'warning',
                    title: 'Diagnóstico Completado',
                    stats: {
                        'Reparaciones Huérfanas': orphansRep,
                        'Facturas Huérfanas': orphansFac,
                        'Vínculos Reparados': fixed
                    },
                    message: orphansRep > 0 || orphansFac > 0 ? 'Los registros huérfanos no tienen cliente asociado en la base de datos local.' : 'Todos los registros están correctamente vinculados.'
                });
            }, 1000);

        } catch (e) {
            app.progress.hide();
            console.error(e);
            app.showToast('Error en diagnóstico: ' + e.message, 'error');
        }
    }

    /**
     * Gestión del borrado total (Nuclear Wipe)
     */
    async handleNuclearWipe() {
        app.showConfirm(
            i18n.t('set_nuclear_wipe_title'),
            i18n.t('set_nuclear_wipe_msg'),
            async () => {
                const pin = await db.getConfig('app_pin');
                if (pin) {
                    const input = await app.showPrompt({
                        title: i18n.t('set_security_verify_title'),
                        message: i18n.t('set_security_verify_msg'),
                        placeholder: '****',
                        inputType: 'password',
                        icon: '🔒'
                    });
                    if (input !== pin) {
                        app.showToast(i18n.t('toast_pin_error'), 'error');
                        return;
                    }
                }

                app.progress.show(i18n.t('set_nuclear_wipe_progress'));

                try {
                    // Borrado en Nube
                    if (window.supabaseClient && window.supabaseClient.isConfigured) {
                        try {
                            app.progress.update(10, i18n.t('set_nuclear_wipe_cloud_analyzing'));

                            const deleteInBatches = async (items, deleteFn, label) => {
                                const total = items.length;
                                const batchSize = 10;
                                for (let i = 0; i < total; i += batchSize) {
                                    const batch = items.slice(i, i + batchSize);
                                    await Promise.all(batch.map(item => deleteFn(item.id).catch(e => console.warn(`Failed to delete individual cloud ${label}:`, e))));
                                    app.progress.update(
                                        currentProgress + ((i + batch.length) / total) * 20,
                                        i18n.t('set_nuclear_wipe_cloud_deleting')
                                            .replace('{label}', label)
                                            .replace('{current}', Math.min(i + batch.length, total))
                                            .replace('{total}', total)
                                    );
                                }
                            };

                            let currentProgress = 10;
                            // Facturas
                            const f = await supabaseClient.getFacturas();
                            if (f && f.length > 0) {
                                await deleteInBatches(f, (id) => supabaseClient.deleteFactura(id), 'facturas');
                            }

                            currentProgress = 30;
                            // Reparaciones
                            const r = await supabaseClient.getReparaciones();
                            if (r && r.length > 0) {
                                await deleteInBatches(r, (id) => supabaseClient.deleteReparacion(id), 'reparaciones');
                            }

                            currentProgress = 50;
                            // Clientes
                            const c = await supabaseClient.getClientes();
                            if (c && c.length > 0) {
                                await deleteInBatches(c, (id) => supabaseClient.deleteCliente(id), 'clientes');
                            }
                        } catch (cloudErr) {
                            console.error('Error deleting data from Cloud, proceeding with local wipe:', cloudErr);
                            app.showToast('Error borrando en nube, procediendo con local...', 'warning');
                        }
                    } else {
                        app.progress.update(50, i18n.t('set_nuclear_wipe_cloud_skipping', 'Saltando nube (no configurada)...'));
                    }

                    app.progress.update(80, i18n.t('set_nuclear_wipe_local_cleaning'));

                    // FIX: Use correct method name
                    await db.wipeDatabase();

                    app.progress.update(100, i18n.t('set_nuclear_wipe_done'));
                    app.showToast(i18n.t('set_nuclear_wipe_done'), 'success');

                    setTimeout(() => {
                        app.progress.hide();
                        window.location.reload();
                    }, 1000);

                } catch (error) {
                    app.progress.hide();
                    console.error('Nuclear wipe error:', error);
                    app.showAlert('Error Crítico', 'No se pudieron borrar todos los datos: ' + error.message);
                }
            }
        );
    }

    openStaffModal() {
        const modal = document.getElementById('modal-staff');
        if (!modal) return;
        document.getElementById('staff-name').value = '';
        document.getElementById('staff-pin').value = '';
        document.getElementById('staff-role').value = 'employee';
        const btn = document.getElementById('btn-add-staff');
        if (btn) { btn.textContent = 'CREAR'; btn.className = 'btn btn-primary'; }
        this.editingUserId = null;
        this.renderStaffList();
        modal.classList.add('active');
    }

    closeStaffModal() {
        const modal = document.getElementById('modal-staff');
        if (modal) modal.classList.remove('active');
        this.editingUserId = null;
        const btn = document.getElementById('btn-add-staff');
        if (btn) { btn.textContent = 'CREAR'; btn.className = 'btn btn-primary'; }
    }

    /**
     * Maneja la creación de un nuevo usuario de staff
     */
    async handleAddStaff() {
        const nameInput = document.getElementById('staff-name');
        const roleSelect = document.getElementById('staff-role');
        const pinInput = document.getElementById('staff-pin');
        const btnFn = document.getElementById('btn-add-staff');

        if (!nameInput || !roleSelect || !pinInput) return;

        const nombre = nameInput.value.trim();
        const role = roleSelect.value;
        const pin = pinInput.value.trim();

        if (!nombre || (!this.editingUserId && !pin)) {
            app.showToast('Nombre y PIN son obligatorios', 'error');
            return;
        }

        if (pin && (!/^\d{4,6}$/.test(pin))) {
            app.showToast('El PIN debe tener 4-6 números', 'error');
            return;
        }

        try {
            if (this.editingUserId) {
                // UPDATE: si el PIN se deja vacío se conserva el actual
                const patchUser = { id: this.editingUserId, nombre, role, ultima_modificacion: Date.now() };
                if (pin) patchUser.pin = pin;
                else {
                    const all = await db.getAllUsers();
                    const cur = all.find(u => u.id === this.editingUserId);
                    if (cur) patchUser.pin = cur.pin;
                }
                await db.saveUser(patchUser);
                app.showToast('Usuario actualizado', 'success');
                this.editingUserId = null;
                if (btnFn) {
                    btnFn.textContent = 'CREAR';
                    btnFn.classList.remove('btn-warning');
                    btnFn.classList.add('btn-primary');
                }
            } else {
                // CREATE
                await db.saveUser({ nombre, role, pin, activo: true });
                const roleLabel = role === 'admin' ? 'Administrador' : (role === 'global_technician' ? 'Técnico Global' : 'Técnico');
                app.showToast(`${roleLabel} creado con éxito`, 'success');
            }

            nameInput.value = '';
            pinInput.value = '';
            await this.renderStaffList();
        } catch (error) {
            console.error('Error saving staff:', error);
            app.showToast('Error: El PIN ya está en uso', 'error');
        }
    }

    /**
     * Renderiza la lista de usuarios de staff
     */

    async renderStaffList() {
        const container = document.getElementById('staff-list-container');
        if (!container) {
            console.error('CRITICAL: #staff-list-container not found in DOM');
            return;
        }

        try {
            const users = await db.getAllUsers();

            // DEBUG TOAST
            if (users.length > 0) {
                // Solo mostrar toast si hay usuarios, para confirmar que la query funciona
                // app.showToast(`Cargados ${users.length} usuarios`, 'info'); 
            }

            if (users.length === 0) {
                container.innerHTML = '<p style="text-align: center; color: var(--text-secondary); padding: 10px;">No hay usuarios creados</p>';
                return;
            }

            // CSS Grid Layout for compact display
            container.style.display = 'grid';
            container.style.gridTemplateColumns = 'repeat(auto-fill, minmax(140px, 1fr))';
            container.style.gap = '8px';

            container.innerHTML = users.map(user => `
                <div style="padding: 10px; background: rgba(255,255,255,0.05); border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); display: flex; flex-direction: column; gap: 4px; position: relative;">
                    <div style="font-weight: bold; font-size: 0.9rem; color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                        ${this.escapeHtml(user.nombre || 'Sin nombre')}
                    </div>
                    <div style="font-size: 0.75rem; color: #aaaaaa; display: flex; align-items: center; gap: 4px;">
                        <span>${user.role === 'admin' ? '👑' : (user.role === 'global_technician' ? '🌍' : '🛠️')}</span>
                        <span>${user.role === 'admin' ? 'Administrador' : (user.role === 'global_technician' ? 'Técnico Global' : 'Técnico')}</span>
                    </div>
                    <div style="font-size: 0.75rem; color: #666;">PIN: **** · ${user.activo === false || user.activo === 0 || user.activo === 'false' ? '⛔ Inactivo' : '✅ Activo'}</div>
                    
                    <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.05);">
                        <button onclick="window.settingsUI.toggleStaffActive('${user.id}')" style="background: transparent; border: none; color: ${user.activo === false ? '#10b981' : '#f59e0b'}; cursor: pointer; padding: 4px; opacity: 0.9;" title="Activar / Desactivar">
                            <span class="material-icons" style="font-size: 18px;">${user.activo === false ? 'toggle_off' : 'toggle_on'}</span>
                        </button>
                        <button onclick='window.settingsUI.editStaff(${JSON.stringify(user)})' style="background: transparent; border: none; color: var(--accent-color); cursor: pointer; padding: 4px; opacity: 0.8; transition: opacity 0.2s;" title="${i18n.t('btn_edit')}">
                            <span class="material-icons" style="font-size: 18px;">edit</span>
                        </button>
                        <button onclick="window.settingsUI.deleteStaff('${user.id}')" style="background: transparent; border: none; color: #ff4757; cursor: pointer; padding: 4px; opacity: 0.8; transition: opacity 0.2s;" title="${i18n.t('btn_delete')}">
                            <span class="material-icons" style="font-size: 18px;">delete</span>
                        </button>
                    </div>
                    <style>button:hover { opacity: 1 !important; transform: scale(1.1); }</style>
                </div>
            `).join('');

        } catch (error) {
            console.error('Error rendering staff list:', error);
            container.innerHTML = `<p style="color: red;">${i18n.t('toast_error_loading')}: ${error.message}</p>`;
        }
    }

    /**
     * Elimina un usuario de staff
     */


    /**
     * Carga el usuario en el formulario para editar
     */
    editStaff(user) {
        if (!user) return;
        this.editingUserId = user.id;

        const nameInput = document.getElementById('staff-name');
        const roleSelect = document.getElementById('staff-role');
        const pinInput = document.getElementById('staff-pin');
        const btnFn = document.getElementById('btn-add-staff');

        if (nameInput) nameInput.value = user.nombre;
        if (roleSelect) roleSelect.value = user.role;
        if (pinInput) { pinInput.value = ''; pinInput.placeholder = 'Dejar vacío para mantener el PIN actual'; }

        if (btnFn) {
            btnFn.textContent = i18n.t('btn_save').toUpperCase();
            btnFn.classList.remove('btn-primary');
            btnFn.classList.add('btn-warning'); // Color distinto para indicar edición
        }

        // Focus al nombre
        nameInput?.focus();
    }

    /**
     * Elimina un usuario de staff
     */
    async deleteStaff(id) {
        // Cerrar modal de staff para que el confirm sea visible
        this.closeStaffModal();

        app.showConfirm(
            i18n.t('dlg_delete_confirm'),
            i18n.t('dlg_delete_warning'),
            async () => {
                try {
                    await db.deleteUser(id);
                    app.showToast(i18n.t('toast_deleted'), 'success');
                    await this.renderStaffList();
                    // Reabrir modal de staff
                    document.getElementById('modal-staff')?.classList.add('active');
                } catch (error) {
                    console.error('Error deleting staff:', error);
                    app.showToast(i18n.t('toast_error'), 'error');
                }
            }
        );
    }

    async toggleStaffActive(id) {
        try {
            const users = await db.getAllUsers();
            const u = (users || []).find(x => String(x.id) === String(id));
            if (!u) return;
            const currentlyActive = !(u.activo === false || u.activo === 0 || u.activo === 'false');
            await db.saveUser({ ...u, activo: !currentlyActive });
            app.showToast(!currentlyActive ? 'Usuario activado' : 'Usuario desactivado', 'success');
            await this.renderStaffList();
        } catch (e) {
            app.showToast('Error: ' + e.message, 'error');
        }
    }

    async saveLegalData() {
        try {
            const gdpr = document.getElementById('legal-gdpr-text')?.value || '';
            const warranty = document.getElementById('legal-warranty-text')?.value || '';
            await db.setConfig('legal_gdpr_text', gdpr);
            await db.setConfig('legal_warranty_text', warranty);
            app.showToast('Datos legales guardados', 'success');
        } catch (e) {
            console.error('Error saving legal data:', e);
            app.showToast('Error al guardar', 'error');
        }
    }

    async resetLegalData() {
        const defaultGdpr = 'Conforme al RGPD, sus datos serán tratados para gestionar su reparación. Tiene derecho a acceso, rectificación y supresión. Al firmar, acepta las condiciones.';
        const defaultWarranty = 'Garantía de 3 meses para software y 6 meses para hardware (excepto daños accidentales o líquidos). La garantía se anula si se manipula el dispositivo.';
        try {
            document.getElementById('legal-gdpr-text').value = defaultGdpr;
            document.getElementById('legal-warranty-text').value = defaultWarranty;
            await db.setConfig('legal_gdpr_text', defaultGdpr);
            await db.setConfig('legal_warranty_text', defaultWarranty);
            app.showToast('Valores restaurados', 'success');
        } catch (e) {
            console.error('Error resetting legal data:', e);
        }
    }

    async renumberInvoices() {
        const confirmRenumber = confirm(
            "Esta acción renumerará secuencialmente todas las facturas de la base de datos basándose en el prefijo, modelo y cantidad de dígitos actualmente configurados en la pantalla. ¿Deseas continuar?"
        );
        if (!confirmRenumber) return;

        try {
            const rawPrefix = document.getElementById('company-invoice-prefix')?.value || '';
            const prefix = rawPrefix.replace(/-+$/, ''); // Strip trailing dashes
            const rawModel = document.getElementById('company-numbering-model')?.value || 'PREFIX-YEAR-SEQUENCE';
            const digitsVal = document.getElementById('company-invoice-digits')?.value || '4';
            let digits = parseInt(digitsVal, 10);
            if (isNaN(digits) || digits <= 0) {
                digits = (digitsVal.length > 0) ? digitsVal.length : 4;
            }

            // Normalization
            let model = rawModel;
            if (rawModel === 'prefix-num') model = 'PREFIX-SEQUENCE';
            else if (rawModel === 'prefix-year-num') model = 'PREFIX-YEAR-SEQUENCE';
            else if (rawModel === 'prefix-year-month-num') model = 'PREFIX-YEAR-MONTH-SEQUENCE';

            const facturas = await db.getAllFacturas();
            if (facturas.length === 0) {
                app.showToast("No hay facturas registradas para renumerar.", "info");
                return;
            }

            facturas.sort((a, b) => {
                const dateA = a.fecha || 0;
                const dateB = b.fecha || 0;
                if (dateA !== dateB) return dateA - dateB;
                const timeA = a.fecha_creacion || a.ultima_modificacion || 0;
                const timeB = b.fecha_creacion || b.ultima_modificacion || 0;
                return timeA - timeB;
            });

            const periodSequences = {};

            for (const f of facturas) {
                const invoiceDate = new Date(f.fecha || f.fecha_creacion || Date.now());
                const year = String(invoiceDate.getFullYear());
                const month = String(invoiceDate.getMonth() + 1).padStart(2, '0');

                let periodKey = '';
                if (model.includes('YEAR') && model.includes('MONTH')) {
                    periodKey = `${year}-${month}`;
                } else if (model.includes('YEAR')) {
                    periodKey = `${year}`;
                } else {
                    periodKey = 'global';
                }

                if (!periodSequences[periodKey]) {
                    periodSequences[periodKey] = 0;
                }
                periodSequences[periodKey]++;

                const seqNum = periodSequences[periodKey];
                const seqStr = seqNum.toString().padStart(digits, '0');

                let newNumber = '';
                switch (model) {
                    case 'YEAR-SEQUENCE':
                        newNumber = `${year}-${seqStr}`;
                        break;
                    case 'YEAR-MONTH-SEQUENCE':
                        newNumber = `${year}-${month}-${seqStr}`;
                        break;
                    case 'PREFIX-SEQUENCE':
                        newNumber = `${prefix}-${seqStr}`;
                        break;
                    case 'PREFIX-YEAR-MONTH-SEQUENCE':
                        newNumber = `${prefix}-${year}-${month}-${seqStr}`;
                        break;
                    default: // PREFIX-YEAR-SEQUENCE
                        newNumber = `${prefix}-${year}-${seqStr}`;
                        break;
                }

                f.numero = newNumber;
                f.ultima_modificacion = Date.now();
                await db.saveFactura(f);
            }

            app.showToast("Facturas renumeradas correctamente.", "success");
            
            if (window.invoicesUI) {
                await window.invoicesUI.render();
            }
        } catch (error) {
            console.error("Error renumerando facturas:", error);
            app.showToast("Error al renumerar las facturas.", "error");
        }
    }

    previewInvoiceModel() {
        if (window.AndroidPrintTemplates) { this._previewInvoiceModelNew(); return; }
        const visualModel = document.getElementById('company-invoice-model')?.value || 'MODERN';
        
        let primaryColor = '#192a56'; // Modern: Midnight Blue
        let accentColor = '#c29d41';  // Modern: Gold
        let issuerBg = '#f5f6fa';     // Modern: Light grey-blue
        let clientBg = '#f0f5ff';     // Modern: Light blue
        let baseFontSize = '14px';
        let titleFontSize = '32px';
        let paddingSize = '10px';
        let cardPadding = '15px';
        let cardRadius = '10px';
        let tableHeaderBg = '#192a56';
        let tableHeaderColor = '#ffffff';

        if (visualModel === 'CLASSIC') {
            primaryColor = '#000000';
            accentColor = '#000000';
            issuerBg = '#ffffff';
            clientBg = '#ffffff';
            tableHeaderBg = '#e0e0e0';
            tableHeaderColor = '#333333';
        } else if (visualModel === 'COMPACT') {
            primaryColor = '#2d3436';
            accentColor = '#636e72';
            issuerBg = '#f5f6fa';
            clientBg = '#f5f6fa';
            baseFontSize = '11px';
            titleFontSize = '24px';
            paddingSize = '6px';
            cardPadding = '8px';
            cardRadius = '4px';
            tableHeaderBg = '#2d3436';
            tableHeaderColor = '#ffffff';
        }

        const previewHtml = `
            <!DOCTYPE html>
            <html lang="es">
            <head>
                <meta charset="UTF-8">
                <title>Previsualización de Factura - ${visualModel}</title>
                <style>
                    body { font-family: 'Segoe UI', Arial, sans-serif; padding: 20px; color: #333; line-height: 1.4; font-size: ${baseFontSize}; background-color: #fafafa; }
                    .invoice-box { max-width: 800px; margin: auto; padding: 30px; border: 1px solid #eee; box-shadow: 0 0 10px rgba(0, 0, 0, .15); background: #fff; border-radius: 8px; }
                    
                    /* Bar */
                    .bar { height: 5px; background: ${primaryColor}; margin: -30px -30px 30px -30px; border-radius: 8px 8px 0 0; }

                    /* Header Container: Logo | Title | Meta */
                    .header-container { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; border-bottom: 2px solid ${primaryColor}; padding-bottom: 20px; }
                    
                    .header-title { flex: 1; }
                    .header-title h1 { margin: 0; font-size: ${titleFontSize}; font-weight: bold; letter-spacing: 2px; text-transform: uppercase; color: ${primaryColor}; }
                    .header-subtitle { color: ${accentColor}; font-size: 10px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; margin-top: 5px; }
                    
                    .header-meta { text-align: right; background: ${issuerBg}; padding: ${cardPadding}; border-radius: ${cardRadius}; border: 1px solid #ddd; }
                    .header-meta p { margin: 4px 0; font-size: 13px; font-weight: bold; }

                    /* Info Columns */
                    .info-container { display: flex; justify-content: space-between; margin-bottom: 30px; gap: 40px; }
                    .info-col { flex: 1; }
                    .info-col.emisor { background: ${issuerBg}; padding: ${cardPadding}; border-radius: ${cardRadius}; }
                    .info-col.cliente { background: ${clientBg}; padding: ${cardPadding}; border-radius: ${cardRadius}; }
                    .info-col h3 { margin: 0 0 10px 0; font-size: 13px; text-transform: uppercase; border-bottom: 1px solid #ddd; padding-bottom: 5px; color: ${accentColor}; }
                    .info-col .name { font-size: 16px; font-weight: bold; margin-bottom: 8px; color: #000; }
                    .info-col p { margin: 3px 0; }

                    /* Table */
                    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
                    th { background-color: ${tableHeaderBg}; color: ${tableHeaderColor}; font-weight: bold; padding: ${paddingSize}; text-align: left; border-top: 2px solid ${primaryColor}; border-bottom: 2px solid ${primaryColor}; }
                    td { padding: ${paddingSize}; border-bottom: 1px solid #eee; }
                    tr:nth-child(even) { background-color: rgba(0, 0, 0, 0.02); }
                    
                    /* Utility */
                    .text-right { text-align: right; }
                    .text-center { text-align: center; }
                    
                    /* Totals */
                    .totals-container { display: flex; justify-content: flex-end; }
                    .totals-box { width: 300px; }
                    .total-row { display: flex; justify-content: space-between; padding: 6px 0; }
                    .total-row.final { font-weight: bold; font-size: 20px; border-top: 2px solid ${primaryColor}; margin-top: 10px; padding-top: 10px; color: ${primaryColor}; }
                </style>
            </head>
            <body>
                <div class="invoice-box">
                    <div class="bar"></div>
                    <div class="header-container">
                        <div class="header-title">
                            <h1>Mi Negocio</h1>
                            <div class="header-subtitle">Servicios Tecnológicos</div>
                        </div>
                        <div class="header-meta">
                            <p>FACTURA DE MUESTRA</p>
                            <p style="font-weight: normal; color: #666; font-size: 12px;">Num: F-2026-06-0001</p>
                            <p style="font-weight: normal; color: #666; font-size: 12px;">Fecha: 25/06/2026</p>
                        </div>
                    </div>
                    
                    <div class="info-container">
                        <div class="info-col emisor">
                            <h3>Emisor</h3>
                            <div class="name">Mi Empresa SL</div>
                            <p>NIF: B12345678</p>
                            <p>Calle Principal 123, Madrid</p>
                            <p>Tel: 911234567</p>
                        </div>
                        <div class="info-col cliente">
                            <h3>Cliente</h3>
                            <div class="name">Juan Pérez López</div>
                            <p>DNI/NIF: 12345678A</p>
                            <p>Avenida de la Constitución 45, Sevilla</p>
                            <p>Tel: 600123456</p>
                        </div>
                    </div>
                    
                    <table>
                        <thead>
                            <tr>
                                <th>Concepto</th>
                                <th class="text-center" style="width: 80px;">Cant.</th>
                                <th class="text-right" style="width: 120px;">Precio Unit.</th>
                                <th class="text-right" style="width: 120px;">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <td>Cambio de pantalla compatible premium - iPhone 13</td>
                                <td class="text-center">1</td>
                                <td class="text-right">73,55 €</td>
                                <td class="text-right">73,55 €</td>
                            </tr>
                            <tr>
                                <td>Mano de obra técnica y calibración</td>
                                <td class="text-center">1</td>
                                <td class="text-right">25,00 €</td>
                                <td class="text-right">25,00 €</td>
                            </tr>
                        </tbody>
                    </table>
                    
                    <div class="totals-container">
                        <div class="totals-box">
                            <div class="total-row">
                                <span>Base Imponible:</span>
                                <span>98,55 €</span>
                            </div>
                            <div class="total-row">
                                <span>IVA (21%):</span>
                                <span>20,70 €</span>
                            </div>
                            <div class="total-row final">
                                <span>Total Factura:</span>
                                <span>119,25 €</span>
                            </div>
                        </div>
                    </div>
                </div>
            </body>
            </html>
        `;

        const win = window.open('', '_blank', 'width=900,height=800');
        if (win) {
            win.document.write(previewHtml);
            win.document.close();
        } else {
            alert('Por favor, permite las ventanas emergentes (pop-ups) para ver la previsualización.');
        }
    }

    async _previewInvoiceModelNew() {
        try {
            const visualModel = document.getElementById('company-invoice-model')?.value || 'MODERN';
            const company = await window.AndroidPrintTemplates.loadCompanyData();
            const today = Date.now();
            const sampleFactura = {
                id: 'PREVIEW-' + visualModel,
                numero: 'F-2026-0001',
                fecha: today,
                baseImponible: 98.55,
                iva: 20.70,
                porcentajeIVA: 21,
                total: 119.25,
                monedaSimbolo: company.currencySymbol || '€',
                notas: 'Pago: Tarjeta',
                lineas: [
                    { concepto: 'Cambio de pantalla compatible premium - iPhone 13', cantidad: 1, precio: 73.55, total: 73.55 },
                    { concepto: 'Mano de obra técnica y calibración', cantidad: 1, precio: 25.00, total: 25.00 }
                ]
            };
            const sampleCliente = {
                nombre: 'Juan Pérez', apellidos: 'López', dni: '12345678A',
                direccion: 'Avenida de la Constitución 45', cp: '41001', telefono: '600123456', email: 'cliente@ejemplo.com'
            };
            const html = await window.AndroidPrintTemplates.invoiceA4(sampleFactura, sampleCliente, company, { visualModel });
            await window.AndroidPrintTemplates.showPreview(html, 'Vista previa Modelo ' + visualModel, {
                filename: `Previsualizacion_${visualModel}.pdf`, widthMm: 210, heightMm: 297, formatName: 'a4'
            });
        } catch (e) {
            console.error('previewInvoiceModel error:', e);
            app.showToast('Error en vista previa: ' + (e.message || e), 'error');
        }
    }

    // ── Google Calendar ──

    async toggleCalendarConnect() {
        if (!window.googleCalendar) return;
        try {
            if (window.googleCalendar.isConnected()) {
                window.googleCalendar.clearToken();
                app.showToast('Desconectado de Google Calendar', 'info');
                this.updateCalendarUI();
            } else {
                const ok = await window.googleCalendar.authenticate();
                if (ok) {
                    app.showToast('Conectado a Google Calendar', 'success');
                    this.updateCalendarUI();
                } else {
                    app.showToast('Error al conectar Google Calendar', 'error');
                }
            }
        } catch (e) {
            console.error('toggleCalendarConnect error:', e);
        }
    }

    async handleSyncAllCalendar() {
        if (window.googleCalendar) {
            await window.googleCalendar.syncAllExisting();
        }
    }

    updateCalendarUI() {
        const statusText = document.getElementById('calendar-status-text');
        const btn = document.getElementById('btn-calendar-connect');
        const btnText = document.getElementById('calendar-btn-text');
        const connected = window.googleCalendar && window.googleCalendar.isConnected();
        if (statusText) {
            const email = window.googleCalendar ? window.googleCalendar.userEmail : null;
            statusText.textContent = connected
                ? (email ? `Conectado como ${email}` : 'Conectado')
                : 'Desconectado';
        }
        if (btn) {
            btn.className = connected ? 'btn btn-disconnect' : 'btn btn-warning';
            if (connected) {
                btn.style.borderColor = '';
                btn.style.color = '';
            } else {
                btn.style.borderColor = '';
                btn.style.color = '';
            }
        }
        if (btnText) btnText.textContent = connected ? 'DESCONECTAR CALENDAR' : 'CONECTAR CALENDAR';
    }

    updateDriveUI() {
        const statusText = document.getElementById('drive-status-text');
        const btnConnect = document.getElementById('btn-drive-connect');
        const btnDisconnect = document.getElementById('btn-drive-disconnect');
        const btnUpload = document.getElementById('btn-drive-upload');
        const btnList = document.getElementById('btn-drive-list');
        const autoRow = document.getElementById('drive-autobackup-row');
        const photoSyncRow = document.getElementById('drive-photo-sync-row');
        const connected = window.googleDriveManager && window.googleDriveManager.isConnected();
        if (statusText) {
            const email = window.googleDriveManager ? window.googleDriveManager.userEmail : null;
            statusText.textContent = connected
                ? (email ? `Conectado como ${email}` : 'Conectado')
                : 'Desconectado';
        }
        if (btnConnect) btnConnect.style.display = connected ? 'none' : '';
        if (btnDisconnect) btnDisconnect.style.display = connected ? 'flex' : 'none';
        if (btnUpload) btnUpload.disabled = !connected;
        if (btnList) btnList.disabled = !connected;
        if (autoRow) autoRow.style.display = connected ? 'flex' : 'none';
        if (photoSyncRow) {
            photoSyncRow.style.display = connected ? 'block' : 'none';
            if (connected) this._updatePhotoSyncStatus();
        }
    }

    async _updatePhotoSyncStatus() {
        const statusEl = document.getElementById('drive-photo-sync-status');
        if (!statusEl || !db) return;
        try {
            const all = await db.getAllReparaciones();
            const withPhotos = all.filter(r => (r.photos?.length || r.firmaEntrada || r.firmaRecogida));
            const synced = all.filter(r => r.driveSyncStatus === 'synced');
            if (withPhotos.length === 0) {
                statusEl.textContent = 'Sin reparaciones con fotos';
            } else if (synced.length >= withPhotos.length) {
                statusEl.textContent = `✅ ${synced.length}/${withPhotos.length} sincronizadas`;
            } else if (synced.length > 0) {
                statusEl.textContent = `⚠️ ${synced.length}/${withPhotos.length} sincronizadas (${withPhotos.length - synced.length} pendientes)`;
            } else {
                statusEl.textContent = `🔄 0/${withPhotos.length} sincronizadas`;
            }
        } catch (e) {
            statusEl.textContent = 'Error al obtener estado';
        }
    }

    async handleDriveSyncAllRepairs() {
        if (!window.googleDriveManager || !db) return;
        if (!window.googleDriveManager.accessToken && !window.googleDriveManager.refreshToken) {
            app.showToast('Drive no conectado', 'error');
            return;
        }
        if (!await window.googleDriveManager.ensureToken()) return;
        const statusEl = document.getElementById('drive-photo-sync-status');
        if (statusEl) statusEl.textContent = 'Sincronizando...';
        try {
            // Obtener reparaciones del servidor para tener los Drive IDs aunque no estén localmente
            let serverMap = new Map();
            try {
                if (window.supabaseClient) {
                    const serverReps = await window.supabaseClient.getReparaciones();
                    if (Array.isArray(serverReps)) {
                        for (const sr of serverReps) {
                            let rawPhotos = sr.fotos_drive_ids ?? sr.fotosDriveIds ?? null;
                            if (typeof rawPhotos === 'string') try { rawPhotos = JSON.parse(rawPhotos); } catch (e) { rawPhotos = []; }
                            if (!Array.isArray(rawPhotos)) rawPhotos = [];
                            const drivePhotos = rawPhotos;
                            const firmaEntId = sr.firma_entrada_drive_id || sr.firmaEntradaDriveId;
                            const firmaRecId = sr.firma_recogida_drive_id || sr.firmaRecogidaDriveId;
                            if (drivePhotos.length > 0 || firmaEntId || firmaRecId) {
                                serverMap.set(sr.id, {
                                    fotosDriveIds: Array.isArray(drivePhotos) ? drivePhotos : [],
                                    firmaEntradaDriveId: firmaEntId || null,
                                    firmaRecogidaDriveId: firmaRecId || null
                                });
                            }
                        }
                    }
                }
            } catch (e) {
                console.warn('No se pudieron obtener reparaciones del servidor:', e);
            }

            const all = await db.getAllReparaciones();

            // Normalizar fotosDriveIds: puede venir como string JSON desde IndexedDB/Supabase
            for (const r of all) {
                let ids = r.fotosDriveIds ?? r.fotos_drive_ids ?? null;
                if (typeof ids === 'string') try { ids = JSON.parse(ids); } catch (e) { ids = null; }
                if (Array.isArray(ids) && ids.length) {
                    r.fotosDriveIds = ids;
                } else {
                    delete r.fotosDriveIds;
                }
            }

            // Resetear driveSyncStatus para reparaciones con contenido local sin su correspondiente Drive ID
            // (útil cuando una ejecución anterior marcó synced pero faltó subir fotos/firmas)
            for (const r of all) {
                const sd = serverMap.get(r.id);
                const needsUpload = (r.photos?.length && !r.fotosDriveIds?.length) ||
                                    (r.firmaEntrada && !r.firmaEntradaDriveId) ||
                                    (r.firmaRecogida && !r.firmaRecogidaDriveId);
                const needsDownload = (sd?.fotosDriveIds?.length && !r.photos?.length) ||
                                      (sd?.firmaEntradaDriveId && !r.firmaEntrada) ||
                                      (sd?.firmaRecogidaDriveId && !r.firmaRecogida);
                if ((needsUpload || needsDownload) && r.driveSyncStatus === 'synced') {
                    r.driveSyncStatus = null;
                    console.log(`Drive: reseteado driveSyncStatus para ${r.id?.slice(0,8)}`);
                }
            }

            // Reparaciones que necesitan SUBIR fotos/firmas locales a Drive
            const uploadPending = all.filter(r =>
                (r.photos?.length || r.firmaEntrada || r.firmaRecogida) &&
                r.driveSyncStatus !== 'synced'
            );
            // Reparaciones que necesitan DESCARGAR fotos/firmas desde Drive
            const downloadPending = all.filter(r => {
                const sd = serverMap.get(r.id);
                const drivePhotos = r.fotosDriveIds ?? r.fotos_drive_ids ?? sd?.fotosDriveIds ?? [];
                const hasRemotePhotos = drivePhotos.length > 0 && !r.photos?.length;
                const firmaEntId = r.firmaEntradaDriveId || sd?.firmaEntradaDriveId;
                const firmaRecId = r.firmaRecogidaDriveId || sd?.firmaRecogidaDriveId;
                const hasRemoteFirmaEnt = firmaEntId && !r.firmaEntrada;
                const hasRemoteFirmaRec = firmaRecId && !r.firmaRecogida;
                return hasRemotePhotos || hasRemoteFirmaEnt || hasRemoteFirmaRec;
            });
            // Unir ambos conjuntos sin duplicados
            const pendingMap = new Map();
            for (const r of uploadPending) pendingMap.set(r.id, r);
            for (const r of downloadPending) pendingMap.set(r.id, r);

            // Suplementar Drive IDs del servidor para reparaciones que no los tienen localmente
            for (const [id, rep] of pendingMap) {
                const sd = serverMap.get(id);
                if (!sd) continue;
                if (!rep.fotosDriveIds?.length && sd.fotosDriveIds?.length) {
                    rep.fotosDriveIds = sd.fotosDriveIds;
                }
                if (!rep.firmaEntradaDriveId && sd.firmaEntradaDriveId) {
                    rep.firmaEntradaDriveId = sd.firmaEntradaDriveId;
                }
                if (!rep.firmaRecogidaDriveId && sd.firmaRecogidaDriveId) {
                    rep.firmaRecogidaDriveId = sd.firmaRecogidaDriveId;
                }
            }

            const pending = Array.from(pendingMap.values());
            if (pending.length === 0) {
                app.showToast('Todas las reparaciones ya están sincronizadas', 'success');
                if (statusEl) statusEl.textContent = '✅ Completado';
                return;
            }
            if (typeof app !== 'undefined' && app.progress) app.progress.show('Sincronizando fotos con Drive...');
            let done = 0;
            for (const rep of pending) {
                const pct = Math.round((done / pending.length) * 100);
                const dispName = [rep.marca, rep.modelo].filter(Boolean).join(' ') || rep.dispositivo || rep.id?.slice(0,8) || '';
                const statusText = `[${done + 1}/${pending.length}] ${dispName}`;
                if (typeof app !== 'undefined' && app.progress) app.progress.update(pct, statusText);
                let changed = false;
                try {
                    // ── SUBIR fotos/firmas locales a Drive ──
                    if ((rep.photos?.length || rep.firmaEntrada || rep.firmaRecogida) &&
                        rep.driveSyncStatus !== 'synced') {
                        if (rep.photos?.length) {
                            if (typeof app !== 'undefined' && app.progress) app.progress.update(pct, `${statusText} — subiendo ${rep.photos.length} foto(s)...`);
                            if (typeof app !== 'undefined' && app.progress) app.progress.log(`⬆️ 📷 ${rep.photos.length} foto(s) — ${dispName.slice(0, 40)}`, 'drive');
                            const photoResult = await window.googleDriveManager.uploadRepairPhotosToDrive(
                                rep.sucursal_id || 'default', rep.id, rep.photos
                            );
                            if (photoResult?.driveIds?.length) {
                                rep.fotosDriveIds = photoResult.driveIds;
                                rep.driveFolderId = photoResult.folderId;
                                changed = true;
                            }
                        }
                        if (rep.firmaEntrada || rep.firmaRecogida) {
                            if (typeof app !== 'undefined' && app.progress) app.progress.update(pct, `${statusText} — subiendo firmas...`);
                            if (typeof app !== 'undefined' && app.progress) app.progress.log(`⬆️ ✍️ Firmas — ${dispName.slice(0, 40)}`, 'drive');
                            const sigResult = await window.googleDriveManager.uploadSignaturesToDrive(
                                rep.sucursal_id || 'default', rep.id, rep.firmaEntrada, rep.firmaRecogida
                            );
                            if (sigResult) {
                                if (sigResult.firmaEntradaDriveId) rep.firmaEntradaDriveId = sigResult.firmaEntradaDriveId;
                                if (sigResult.firmaRecogidaDriveId) rep.firmaRecogidaDriveId = sigResult.firmaRecogidaDriveId;
                                if (sigResult.folderId && !rep.driveFolderId) rep.driveFolderId = sigResult.folderId;
                                changed = true;
                            }
                        }
                    }

                    // ── DESCARGAR fotos/firmas desde Drive ──
                    const drivePhotos = rep.fotosDriveIds ?? rep.fotos_drive_ids ?? [];
                    if (drivePhotos.length > 0 && !rep.photos?.length) {
                        if (typeof app !== 'undefined' && app.progress) app.progress.update(pct, `${statusText} — descargando ${drivePhotos.length} foto(s) desde Drive...`);
                        if (typeof app !== 'undefined' && app.progress) app.progress.log(`⬇️ 📷 ${drivePhotos.length} foto(s) — ${dispName.slice(0, 40)}`, 'drive');
                        const downloaded = await window.googleDriveManager.downloadRepairPhotosFromDrive(drivePhotos);
                        if (downloaded && downloaded.length) {
                            rep.photos = downloaded.filter(Boolean);
                            changed = true;
                        }
                    }
                    if (rep.firmaEntradaDriveId && !rep.firmaEntrada) {
                        if (typeof app !== 'undefined' && app.progress) app.progress.update(pct, `${statusText} — descargando firma de entrada...`);
                        try {
                            rep.firmaEntrada = await window.googleDriveManager.downloadSignatureAsBase64(rep.firmaEntradaDriveId);
                            changed = true;
                        } catch (e) {
                            console.error(`Error downloading entrada signature for ${rep.id}:`, e);
                        }
                    }
                    if (rep.firmaRecogidaDriveId && !rep.firmaRecogida) {
                        if (typeof app !== 'undefined' && app.progress) app.progress.update(pct, `${statusText} — descargando firma de recogida...`);
                        try {
                            rep.firmaRecogida = await window.googleDriveManager.downloadSignatureAsBase64(rep.firmaRecogidaDriveId);
                            changed = true;
                        } catch (e) {
                            console.error(`Error downloading recogida signature for ${rep.id}:`, e);
                        }
                    }

                    if (changed) rep.driveSyncStatus = 'synced';
                    await db.saveReparacion(rep);
                    if (changed) done++;
                    if (typeof app !== 'undefined' && app.progress) app.progress.log(`✅ ${dispName.slice(0, 40)}`, 'success');
                } catch (e) {
                    console.error(`Error syncing repair ${rep.id}:`, e);
                }
            }
            if (typeof app !== 'undefined' && app.progress) app.progress.finish(`${done} reparaciones sincronizadas con Drive`);
            app.showToast(`${done} reparaciones sincronizadas con Drive`, 'success');
            this._updatePhotoSyncStatus();
        } catch (e) {
            console.error('Error in bulk Drive sync:', e);
            app.showToast('Error en sincronización masiva: ' + e.message, 'error');
        } finally {
            if (typeof app !== 'undefined' && app.progress) app.progress.hide();
        }
    }

    _setAiModelStatus(text, color) {
        const st = document.getElementById('ai-model-status');
        if (st) {
            st.style.color = color || 'var(--text-secondary)';
            st.textContent = text;
        }
    }

    _setWhisperLocalStatus(text, color) {
        const st = document.getElementById('ai-whisper-local-status');
        if (st) {
            st.style.color = color || 'var(--text-secondary)';
            st.textContent = text;
        }
    }

    _getAiModelName() {
        let model = (document.getElementById('ai-model')?.value || '').trim();
        if (!model) {
            const sel = document.getElementById('ai-available-models');
            if (sel && sel.value) model = sel.value;
        }
        return model;
    }

    async refreshOllamaModels(silent = false) {
        const baseUrl = (document.getElementById('ai-base-url')?.value || 'http://127.0.0.1:11434/v1').trim();
        const sel = document.getElementById('ai-available-models');
        if (!silent) this._setAiModelStatus('Listando modelos…');
        try {
            if (!window.api?.ai?.listModels) throw new Error('API de IA no disponible');
            const res = await window.api.ai.listModels({ baseUrl });
            if (!res || !res.success) throw new Error((res && res.error) || 'No se pudo conectar con Ollama');
            const models = Array.isArray(res.models) ? res.models : [];
            if (sel) {
                const current = sel.value;
                const blank = new Option('— Modelos detectados —', '');
                const opts = models.map(m => {
                    const size = m.size ? ' (' + (m.size / 1073741824).toFixed(1) + ' GB)' : '';
                    return new Option(String(m.name || '') + size, String(m.name || ''));
                });
                sel.replaceChildren(blank, ...opts);
                if (current && models.some(m => m.name === current)) sel.value = current;
            }
            if (models.length) this._setAiModelStatus('✅ ' + models.length + ' modelo(s) detectado(s)', 'var(--status-completed)');
            else if (!silent) this._setAiModelStatus('⚠️ No hay modelos instalados en Ollama', 'var(--text-secondary)');
            return { success: true, models };
        } catch (e) {
            this._setAiModelStatus('❌ ' + (e.message || e), 'var(--status-rejected)');
            if (!silent && window.app?.showToast) window.app.showToast('Error listando modelos: ' + (e.message || e), 'error');
            return { success: false, error: e.message || String(e) };
        }
    }

    async pullOllamaModel() {
        const baseUrl = (document.getElementById('ai-base-url')?.value || 'http://127.0.0.1:11434/v1').trim();
        const model = this._getAiModelName();
        if (!model) {
            this._setAiModelStatus('❌ Indica el modelo en el campo «Modelo»', 'var(--status-rejected)');
            if (window.app?.showToast) window.app.showToast('Indica el modelo a descargar', 'warning');
            return { success: false };
        }
        try {
            if (!window.api?.ai?.pullModel) throw new Error('API de IA no disponible');
            this._setAiModelStatus('⏳ Descargando modelo ' + model + '… (puede tardar)');
            const res = await window.api.ai.pullModel({ baseUrl, model });
            if (!res || !res.success) throw new Error((res && res.error) || 'Error descargando modelo');
            await this.refreshOllamaModels(true);
            this._setAiModelStatus('✅ Modelo descargado: ' + model, 'var(--status-completed)');
            if (window.app?.showToast) window.app.showToast('Modelo descargado: ' + model, 'success');
            return res;
        } catch (e) {
            this._setAiModelStatus('❌ ' + (e.message || e), 'var(--status-rejected)');
            if (window.app?.showToast) window.app.showToast('Error descargando modelo: ' + (e.message || e), 'error');
            return { success: false, error: e.message || String(e) };
        }
    }

    async importOllamaModel() {
        try {
            if (!window.api?.ai?.importModel) throw new Error('API de IA no disponible');
            this._setAiModelStatus('⏳ Importando modelo GGUF…');
            const res = await window.api.ai.importModel({ model: this._getAiModelName() });
            if (!res || res.canceled) { this._setAiModelStatus('Importación cancelada'); return res || { success: false, canceled: true }; }
            if (!res.success) throw new Error(res.error || 'Error importando modelo');
            if (res.model) { const inp = document.getElementById('ai-model'); if (inp) inp.value = res.model; }
            await this.refreshOllamaModels(true);
            this._setAiModelStatus('✅ Modelo importado: ' + (res.model || ''), 'var(--status-completed)');
            if (window.app?.showToast) window.app.showToast('Modelo GGUF importado', 'success');
            return res;
        } catch (e) {
            this._setAiModelStatus('❌ ' + (e.message || e), 'var(--status-rejected)');
            if (window.app?.showToast) window.app.showToast('Error importando modelo: ' + (e.message || e), 'error');
            return { success: false, error: e.message || String(e) };
        }
    }

    async loadOllamaModel() {
        const baseUrl = (document.getElementById('ai-base-url')?.value || 'http://127.0.0.1:11434/v1').trim();
        const model = this._getAiModelName();
        if (!model) {
            this._setAiModelStatus('❌ Indica el modelo en el campo «Modelo»', 'var(--status-rejected)');
            if (window.app?.showToast) window.app.showToast('Indica el modelo a cargar', 'warning');
            return { success: false };
        }
        try {
            if (!window.api?.ai?.loadModel) throw new Error('API de IA no disponible');
            this._setAiModelStatus('⏳ Cargando modelo ' + model + '…');
            const res = await window.api.ai.loadModel({ baseUrl, model });
            if (!res || !res.success) throw new Error((res && res.error) || 'Error cargando modelo');
            this._setAiModelStatus('✅ Modelo cargado: ' + model, 'var(--status-completed)');
            if (window.app?.showToast) window.app.showToast('Modelo cargado: ' + model, 'success');
            return res;
        } catch (e) {
            this._setAiModelStatus('❌ ' + (e.message || e), 'var(--status-rejected)');
            if (window.app?.showToast) window.app.showToast('Error cargando modelo: ' + (e.message || e), 'error');
            return { success: false, error: e.message || String(e) };
        }
    }

    async deleteOllamaModel() {
        const baseUrl = (document.getElementById('ai-base-url')?.value || 'http://127.0.0.1:11434/v1').trim();
        const model = this._getAiModelName();
        if (!model) {
            this._setAiModelStatus('❌ Indica el modelo en el campo «Modelo»', 'var(--status-rejected)');
            if (window.app?.showToast) window.app.showToast('Indica el modelo a borrar', 'warning');
            return { success: false };
        }
        const exec = async () => {
            try {
                if (!window.api?.ai?.deleteModel) throw new Error('API de IA no disponible');
                this._setAiModelStatus('⏳ Borrando modelo ' + model + '…');
                const res = await window.api.ai.deleteModel({ baseUrl, model });
                if (!res || !res.success) throw new Error((res && res.error) || 'Error borrando modelo');
                await this.refreshOllamaModels(true);
                this._setAiModelStatus('✅ Modelo borrado: ' + model, 'var(--status-completed)');
                if (window.app?.showToast) window.app.showToast('Modelo borrado: ' + model, 'success');
                return res;
            } catch (e) {
                this._setAiModelStatus('❌ ' + (e.message || e), 'var(--status-rejected)');
                if (window.app?.showToast) window.app.showToast('Error borrando modelo: ' + (e.message || e), 'error');
                return { success: false, error: e.message || String(e) };
            }
        };
        if (window.app?.showConfirm) {
            window.app.showConfirm('Borrar modelo', '¿Borrar el modelo «' + model + '» de Ollama?', exec);
            return { success: true, pendingConfirm: true };
        }
        return exec();
    }

    async runAiModelAction() {
        const action = document.getElementById('ai-model-action')?.value || 'list';
        const btn = document.getElementById('btn-ai-model-ok');
        if (btn) btn.disabled = true;
        try {
            if (action === 'pull') await this.pullOllamaModel();
            else if (action === 'import') await this.importOllamaModel();
            else if (action === 'load') await this.loadOllamaModel();
            else if (action === 'delete') await this.deleteOllamaModel();
            else await this.refreshOllamaModels();
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    async refreshWhisperLocalStatus() {
        try {
            if (!window.api?.ai?.whisperLocalStatus) {
                this._setWhisperLocalStatus('Whisper local no disponible en esta versión');
                return { success: false };
            }
            const res = await window.api.ai.whisperLocalStatus();
            if (!res || !res.success) throw new Error((res && res.error) || 'No se pudo consultar Whisper local');
            const models = Array.isArray(res.models) ? res.models : [];
            const names = models.length ? models.map(m => m.name).join(', ') : 'ninguno';
            this._setWhisperLocalStatus((res.binary ? '✅ Motor whisper.cpp instalado' : '⚠️ Motor whisper.cpp no instalado') + ' · Modelos: ' + names, res.binary && models.length ? 'var(--status-completed)' : 'var(--text-secondary)');
            return res;
        } catch (e) {
            this._setWhisperLocalStatus('❌ ' + (e.message || e), 'var(--status-rejected)');
            return { success: false, error: e.message || String(e) };
        }
    }

    async downloadWhisperLocal() {
        const model = document.getElementById('ai-whisper-local-model')?.value || 'base';
        try {
            if (!window.api?.ai?.whisperLocalDownload) throw new Error('API de Whisper local no disponible');
            try { await db.saveConfig('ai_whisper_local_model', model); } catch (_) {}
            this._setWhisperLocalStatus('⏳ Preparando Whisper local (' + model + ')…');
            const res = await window.api.ai.whisperLocalDownload({ kind: 'all', model });
            if (!res || !res.success) throw new Error((res && res.error) || 'Error descargando Whisper local');
            await this.refreshWhisperLocalStatus();
            if (window.app?.showToast) window.app.showToast('Whisper local preparado', 'success');
            return res;
        } catch (e) {
            this._setWhisperLocalStatus('❌ ' + (e.message || e), 'var(--status-rejected)');
            if (window.app?.showToast) window.app.showToast('Error Whisper local: ' + (e.message || e), 'error');
            return { success: false, error: e.message || String(e) };
        }
    }

    async importWhisperLocal() {
        try {
            if (!window.api?.ai?.whisperLocalImport) throw new Error('API de Whisper local no disponible');
            this._setWhisperLocalStatus('⏳ Importando modelo Whisper…');
            const res = await window.api.ai.whisperLocalImport();
            if (!res || res.canceled) { this._setWhisperLocalStatus('Importación cancelada'); return res || { success: false, canceled: true }; }
            if (!res.success) throw new Error(res.error || 'Error importando modelo Whisper');
            await this.refreshWhisperLocalStatus();
            if (window.app?.showToast) window.app.showToast('Modelo Whisper importado', 'success');
            return res;
        } catch (e) {
            this._setWhisperLocalStatus('❌ ' + (e.message || e), 'var(--status-rejected)');
            if (window.app?.showToast) window.app.showToast('Error importando Whisper: ' + (e.message || e), 'error');
            return { success: false, error: e.message || String(e) };
        }
    }

    async deleteWhisperLocal() {
        const exec = async () => {
            try {
                if (!window.api?.ai?.whisperLocalDelete) throw new Error('API de Whisper local no disponible');
                this._setWhisperLocalStatus('⏳ Borrando Whisper local…');
                const res = await window.api.ai.whisperLocalDelete({});
                if (!res || !res.success) throw new Error((res && res.error) || 'Error borrando Whisper local');
                await this.refreshWhisperLocalStatus();
                if (window.app?.showToast) window.app.showToast('Whisper local eliminado', 'success');
                return res;
            } catch (e) {
                this._setWhisperLocalStatus('❌ ' + (e.message || e), 'var(--status-rejected)');
                if (window.app?.showToast) window.app.showToast('Error borrando Whisper local: ' + (e.message || e), 'error');
                return { success: false, error: e.message || String(e) };
            }
        };
        if (window.app?.showConfirm) {
            window.app.showConfirm('Borrar Whisper local', '¿Eliminar el motor y todos los modelos de Whisper local descargados?', exec);
            return { success: true, pendingConfirm: true };
        }
        return exec();
    }

    async runWhisperLocalAction() {
        const action = document.getElementById('ai-whisper-local-action')?.value || 'download';
        const btn = document.getElementById('btn-whisper-local-ok');
        if (btn) btn.disabled = true;
        try {
            if (action === 'import') await this.importWhisperLocal();
            else if (action === 'delete') await this.deleteWhisperLocal();
            else await this.downloadWhisperLocal();
        } finally {
            if (btn) btn.disabled = false;
        }
    }
}

// Funciones globales de emergencia (Moved from HTML)
window.manualSupabaseSave = async function () {
    try {
        const url = document.getElementById('supabase-url')?.value;
        const key = document.getElementById('supabase-key')?.value;
        if (window.supabaseClient && url && key) {
            window.supabaseClient.configure(url, key);
            if (window.app?.showToast) window.app.showToast(i18n.t('toast_saved'), "success");
        }
    } catch (e) {
        console.error(e);
    }
};

window.manualSupabaseTest = async function () {
    try {
        if (window.supabaseClient) {
            const res = await window.supabaseClient.testConnection();
            if (res.success) {
                if (window.app?.showToast) window.app.showToast(i18n.t('toast_ready'), "success");
            } else {
                if (window.app?.showAlert) window.app.showAlert("Error de conexión", res.error);
            }
        }
    } catch (e) {
        console.error(e);
    }
};

// Instancia global
// Instancia global
window.settingsUI = new SettingsUI();
