/**
 * Setup Wizard Module — paridad con el onboarding Android de ReparApp Premium
 * Mismo orden de pantallas:
 *   1 Licencia · 2 PIN administrador · 3 Idioma · 4 Datos del negocio
 *   5 Fiscal (España / Global) · 6 VeriFactu · 7 Google · 8 Carpetas · 9 Final
 */
class SetupWizard {
    constructor() {
        this.currentStep = 1;
        this.totalSteps = 9;
        this.bound = false;
        this.fiscalEntity = 'autonomo'; // autonomo | sociedad
        this.fiscalTab = 'spain';       // spain | global
        this.iaeCodes = [];
        this.language = (window.i18n && i18n.currentLocale) || 'es';
        this.hasUsers = false;
        this.pinSaved = false;
        this.verifactuCertThumb = '';
        this.verifactuEnv = 'produccion';
        this._verifactuCerts = [];
        this._folderKeys = {
            invoice: 'invoice_folder_handle',
            ticket: 'ticket_folder_handle',
            photos: 'photos_folder_handle',
            backups: 'backup_dir'
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => this.bindEvents());
        } else {
            this.bindEvents();
        }
    }

    $id(id) { return document.getElementById(id); }

    bindEvents() {
        if (this.bound) return;
        this.bound = true;
        const on = (id, ev, fn) => { const el = this.$id(id); if (el) el.addEventListener(ev, fn); };

        // Navegación
        on('btn-wiz-prev', 'click', () => this.prevStep());
        on('btn-wiz-next', 'click', () => this.nextStep());

        // Paso 1: licencia
        on('btn-wiz-activate', 'click', () => this.activateLicense());
        on('btn-wiz-trial', 'click', () => this.startTrial());
        on('btn-wiz-skip-license', 'click', () => this.skipLicense());

        // Paso 2: PIN de administrador
        const pinInput = this.$id('wiz-admin-pin');
        if (pinInput) {
            pinInput.addEventListener('input', () => {
                pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 6);
            });
        }
        on('btn-wiz-save-pin', 'click', () => this.saveAdminPin());

        // Paso 3: idioma
        document.querySelectorAll('.wiz-lang').forEach(btn => {
            btn.addEventListener('click', () => this.setLanguage(btn.dataset.lang));
        });

        // Pasos 4 y 5: perfil fiscal (los botones están duplicados y sincronizados)
        document.querySelectorAll('.wiz-entity-btn').forEach(btn => {
            btn.addEventListener('click', () => this.setFiscalEntity(btn.dataset.entity));
        });

        // Paso 5: pestañas España/Global, IAE y alertas
        on('wiz-tab-spain', 'click', () => this.setFiscalTab('spain'));
        on('wiz-tab-global', 'click', () => this.setFiscalTab('global'));
        on('btn-wiz-add-iae', 'click', () => this.startAddIae());
        on('btn-wiz-iae-confirm', 'click', () => this.confirmAddIae());
        on('btn-wiz-iae-cancel', 'click', () => this.cancelAddIae());
        const iaeInput = this.$id('wiz-iae-input');
        if (iaeInput) {
            iaeInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); this.confirmAddIae(); }
            });
        }

        // Paso 6: VeriFactu
        on('btn-wiz-import-pfx', 'click', () => {
            const row = this.$id('wiz-verifactu-pfx-row');
            if (row) row.style.display = row.style.display === 'none' ? 'flex' : 'none';
        });
        on('btn-wiz-pfx-confirm', 'click', () => this.importPfx());
        on('btn-wiz-refresh-certs', 'click', () => this.refreshVerifactuCerts());
        on('btn-wiz-verifactu-env', 'click', () => this.toggleVerifactuEnv());
        on('btn-wiz-verifactu-clear', 'click', () => this.clearVerifactuCert());
        const certSel = this.$id('wiz-verifactu-cert-select');
        if (certSel) certSel.addEventListener('change', () => this.selectVerifactuCert(certSel.value));
        const pfxFile = this.$id('wiz-verifactu-pfx-file');
        if (pfxFile) {
            pfxFile.addEventListener('change', () => {
                const row = this.$id('wiz-verifactu-pfx-row');
                if (row && pfxFile.files && pfxFile.files[0]) row.style.display = 'flex';
            });
        }

        // Paso 7: Google
        on('btn-wiz-google-connect', 'click', () => this.connectGoogle());
        on('btn-wiz-google-disconnect', 'click', () => this.disconnectGoogle());

        // Paso 8: carpetas
        document.querySelectorAll('[data-wiz-folder]').forEach(btn => {
            btn.addEventListener('click', () => this.pickFolder(btn.dataset.wizFolder));
        });

        // Paso 9: final y restauración
        on('btn-wiz-final-start', 'click', () => this.finish());
        on('btn-wiz-restore-drive', 'click', () => this.restoreFromDrive());
        on('btn-wiz-restore-local', 'click', () => {
            const input = this.$id('wizard-backup-file-input');
            if (input) input.click();
        });
        const backupInput = this.$id('wizard-backup-file-input');
        if (backupInput) backupInput.addEventListener('change', (e) => this.handleLocalFileSelected(e));
        on('btn-wiz-restore-skip', 'click', () => this.skipCloudRestore());
        on('btn-wiz-restore-confirm', 'click', () => this.confirmCloudRestore());
    }

    async show() {
        this.wizardPane = this.$id('setup-wizard-overlay');
        if (!this.wizardPane) {
            console.error('Error: Elemento #setup-wizard-overlay no encontrado en el DOM');
            document.documentElement.classList.remove('wizard-pending');
            return;
        }
        // Mover al body: evita quedar anidado dentro de un modal oculto por HTML mal cerrado
        if (this.wizardPane.parentElement !== document.body) {
            document.body.appendChild(this.wizardPane);
        }
        this.bindEvents();
        console.log('[SetupWizard] Mostrando asistente de configuración inicial');
        document.documentElement.classList.add('wizard-pending');
        this.wizardPane.classList.add('active');
        this.wizardPane.style.setProperty('display', 'flex', 'important');
        this.wizardPane.style.setProperty('opacity', '1', 'important');
        this.wizardPane.style.setProperty('visibility', 'visible', 'important');
        this.wizardPane.style.setProperty('pointer-events', 'auto', 'important');
        this.wizardPane.style.setProperty('z-index', '200000', 'important');
        // Mostrar el paso 1 de inmediato sin esperar red/IndexedDB
        try { await this.setStep(1); } catch (_) { /* noop */ }
        // Cargar el resto de configuración en segundo plano y rellenar campos
        this._loadPromise = this.loadState().catch(e => console.warn('[SetupWizard] loadState:', e));
    }

    hide() {
        this.wizardPane = this.$id('setup-wizard-overlay');
        if (this.wizardPane) {
            this.wizardPane.classList.remove('active');
            this.wizardPane.style.setProperty('display', 'none', 'important');
            this.wizardPane.style.setProperty('opacity', '0', 'important');
            this.wizardPane.style.setProperty('visibility', 'hidden', 'important');
            this.wizardPane.style.setProperty('pointer-events', 'none', 'important');
        }
        document.documentElement.classList.remove('wizard-pending');
    }

    renderDots() {
        const dots = this.$id('wiz-dots');
        if (!dots) return;
        dots.innerHTML = '';
        for (let i = 1; i <= this.totalSteps; i++) {
            const d = document.createElement('div');
            d.className = 'wiz-dot' + (i === this.currentStep ? ' active' : (i < this.currentStep ? ' done' : ''));
            dots.appendChild(d);
        }
    }

    async setStep(stepNumber) {
        this.currentStep = Math.min(Math.max(1, stepNumber), this.totalSteps);
        this.steps = Array.from(document.querySelectorAll('.wizard-step'));
        this.steps.forEach(step => {
            const sNum = parseInt(step.dataset.step, 10);
            step.style.display = (sNum === this.currentStep) ? 'block' : 'none';
        });
        this.renderDots();

        const nav = this.$id('wiz-nav');
        const prevBtn = this.$id('btn-wiz-prev');
        const nextBtn = this.$id('btn-wiz-next');
        if (nav) nav.style.display = this.currentStep === this.totalSteps ? 'none' : 'flex';
        if (prevBtn) prevBtn.style.display = this.currentStep > 1 ? '' : 'none';
        if (nextBtn) nextBtn.style.display = '';

        if (this.currentStep === 1) await this.refreshLicenseUI();
        else if (this.currentStep === 2) await this.refreshAdminPinUI();
        else if (this.currentStep === 4 || this.currentStep === 5) this.updateEntityUI();
        else if (this.currentStep === 6) await this.refreshVerifactuCerts();
        else if (this.currentStep === 7) this.updateGoogleUI();
        else if (this.currentStep === 8) await this.refreshFolderPaths();
        else if (this.currentStep === 9) await this.updateFinalTitle();
    }

    async nextStep() {
        if (this._loadPromise) {
            try { await this._loadPromise; } catch (_) { /* noop */ }
            this._loadPromise = null;
        }
        const ok = await this.validateAndSaveStep(this.currentStep);
        if (!ok) return;
        if (this.currentStep < this.totalSteps) {
            await this.setStep(this.currentStep + 1);
        }
    }

    prevStep() {
        if (this.currentStep > 1) {
            this.setStep(this.currentStep - 1);
        }
    }

    async validateAndSaveStep(step) {
        // Paso 1 (Licencia): no se avanza sin licencia o periodo de prueba activo
        if (step === 1) {
            const licensed = !!(window.licenseManager && (licenseManager.isValid || licenseManager.isLicensed || licenseManager.isInTrial));
            if (!licensed) {
                const errorEl = this.$id('wiz-lic-error');
                if (errorEl) {
                    errorEl.innerText = 'Debes activar una licencia o iniciar el periodo de prueba para continuar.';
                    errorEl.style.display = 'block';
                }
                return false;
            }
            return true;
        }

        // Paso 2 (PIN): solo se exige cuando no hay usuarios reales todavía
        if (step === 2) {
            if (this.hasUsers) return true;
            if (this.pinSaved) return true;
            const pin = (this.$id('wiz-admin-pin')?.value || '').replace(/\D/g, '');
            const errorEl = this.$id('wiz-pin-error');
            if (pin.length < 4) {
                if (errorEl) {
                    errorEl.innerText = 'Introduce y guarda un PIN de al menos 4 dígitos.';
                    errorEl.style.display = 'block';
                }
                return false;
            }
            // Guardar automáticamente y avisar
            await this.saveAdminPin();
            if (this.pinSaved) {
                if (errorEl) {
                    errorEl.innerText = 'PIN guardado. Pulsa Siguiente para continuar.';
                    errorEl.style.display = 'block';
                }
                return false;
            }
            return false;
        }

        // Paso 3 (Idioma): ya se guarda al seleccionar
        if (step === 3) return true;

        // Paso 4 (Datos de empresa): todos obligatorios menos email
        if (step === 4) {
            const c = await this.collectBusinessConfig();
            const errEl = this.$id('wiz-company-error');
            const required = {
                name: 'Nombre de la tienda',
                titular: 'Titular / Razón social',
                cif: 'NIF / CIF',
                tipoVia: 'Tipo de vía',
                cp: 'Código postal',
                address: 'Dirección',
                phone: 'Teléfono'
            };
            const missing = Object.entries(required).filter(([k]) => !c[k]);
            if (missing.length) {
                if (errEl) {
                    errEl.innerText = 'Los datos de empresa son obligatorios menos email.';
                    errEl.style.display = 'block';
                }
                return false;
            }
            if (errEl) errEl.style.display = 'none';
            await this.saveCompanyInfo();
            await this.updateFinalTitle();
            return true;
        }

        // Paso 5 (Fiscal España/Global): valida campos obligatorios
        if (step === 5) {
            const errEl = this.$id('wiz-fiscal-error');
            const iaeErr = this.$id('wiz-iae-error');

            if (this.fiscalTab === 'spain') {
                const iva = (this.$id('wiz-tax-iva')?.value || '').trim();
                const irpf = (this.$id('wiz-tax-irpf')?.value || '').trim();
                if (!iva || !irpf) {
                    if (errEl) {
                        errEl.innerText = 'Debes indicar los porcentajes de IVA e IRPF.';
                        errEl.style.display = 'block';
                    }
                    return false;
                }
                if (this.iaeCodes.some(code => !/^\d{3,4}(\.\d{1,2})?$/.test(code))) {
                    if (iaeErr) {
                        iaeErr.innerText = 'Código IAE inválido: usa 3 o 4 dígitos, con punto decimal opcional (ej. 4611, 691.1, 845)';
                        iaeErr.style.display = 'block';
                    }
                    return false;
                }
                if (errEl) errEl.style.display = 'none';

                await db.saveConfig('tax_iva', iva);
                await db.saveConfig('tax_irpf', irpf);
                await db.saveConfig('tax_entity', this.fiscalEntity);
                await db.saveConfig('company_iae_codes', this.iaeCodes.join(','));
                await db.saveConfig('accounting_mode', 'spain');
                await db.saveConfig('app_currency', 'EUR');
                window.app_currency = 'EUR';
                window.app_tax_rate = parseFloat(iva) || 21;
                window.app_tax_label = 'IVA';
                await this.saveTaxAlertsConfig();
                return true;
            }

            const taxName = (this.$id('wiz-intl-tax-label')?.value || '').trim();
            const taxRate = (this.$id('wiz-intl-tax-rates')?.value || '').trim();
            const currency = (this.$id('wiz-currency')?.value || '').trim();
            if (!taxName || !taxRate || !currency) {
                if (errEl) {
                    errEl.innerText = 'Debes indicar el nombre del impuesto, su porcentaje y el símbolo de moneda.';
                    errEl.style.display = 'block';
                }
                return false;
            }
            if (errEl) errEl.style.display = 'none';

            const retLabel = (this.$id('wiz-intl-ret-label')?.value || '').trim();
            const retRate = (this.$id('wiz-intl-ret-rates')?.value || '').trim();
            await db.saveConfig('accounting_mode', 'international');
            await db.saveConfig('app_currency', currency);
            await db.saveConfig('intl_tax_label', taxName);
            await db.saveConfig('intl_tax_rates', taxRate);
            await db.saveConfig('intl_ret_label', retLabel);
            await db.saveConfig('intl_ret_rates', retRate);
            await db.saveConfig('fiscal_alerts_enabled', 'false');
            await db.saveConfig('fiscal_alerts', []);
            window.app_currency = currency;
            window.app_tax_rate = parseFloat(taxRate) || 0;
            window.app_tax_label = taxName;
            return true;
        }

        // Pasos 6, 7 y 8: configuración opcional que se guarda al interactuar
        return true;
    }

    async loadState() {
        const licensed = !!(window.licenseManager && (licenseManager.isValid || licenseManager.isLicensed || licenseManager.isInTrial));
        if (licensed) await this.applySavedConfigFromCloud();

        await this.populateFields(false);

        // ── Paso 6: VeriFactu ──
        this.verifactuCertThumb = String(await this._g('verifactu_cert_thumbprint', ''));
        this.verifactuEnv = String(await this._g('verifactu_environment', 'produccion')) === 'pruebas' ? 'pruebas' : 'produccion';
        this.updateVerifactuEnvUI();

        // ── Paso 7: Google ──
        this.updateGoogleUI();

        // ── Paso 8: Carpetas ──
        await this.refreshFolderPaths();

        // ── Paso 9: Final ──
        await this.updateFinalTitle();
    }

    async _g(key, fallback = '') {
        try {
            const v = await db.getConfig(key);
            return (v === null || v === undefined || v === '') ? fallback : v;
        } catch (_) { return fallback; }
    }

    async populateFields(overwrite = false) {
        // ── Paso 1: Licencia ──
        const hwidEl = this.$id('wizard-lic-fingerprint');
        if (hwidEl) {
            let hwid = (window.licenseManager && licenseManager.hwid) || '';
            if (!hwid && window.api?.license?.getHwid) {
                hwid = await window.api.license.getHwid().catch(() => '');
            }
            hwidEl.innerText = hwid || 'No disponible';
        }
        const licName = this.$id('wiz-lic-name');
        if (licName && (overwrite || !licName.value)) licName.value = await this._g('company_name', '');

        // ── Paso 3: Idioma ──
        this.language = localStorage.getItem('app_language') || (window.i18n && i18n.currentLocale) || 'es';
        this.updateLanguageUI();

        // ── Paso 4: Datos del negocio ──
        this.fiscalEntity = (await this._g('tax_entity', 'autonomo')) === 'sociedad' ? 'sociedad' : 'autonomo';
        this.updateEntityUI();
        const setVal = (id, val) => {
            const el = this.$id(id);
            if (el && (overwrite || !el.value)) el.value = val || '';
        };
        setVal('wiz-company-name', await this._g('company_name'));
        setVal('wiz-company-titular', await this._g('company_legal_name'));
        setVal('wiz-company-cif', await this._g('company_dni'));
        setVal('wiz-company-tipo-via', await this._g('company_tipo_via'));
        setVal('wiz-company-cp', await this._g('company_cp'));
        setVal('wiz-company-address', await this._g('company_address'));
        setVal('wiz-company-phone', await this._g('company_phone'));
        setVal('wiz-company-email', await this._g('company_email'));

        // ── Paso 5: Fiscal ──
        this.fiscalTab = (await this._g('accounting_mode', 'spain')) === 'international' ? 'global' : 'spain';
        this.setFiscalTab(this.fiscalTab);
        const ivaEl = this.$id('wiz-tax-iva');
        if (ivaEl) ivaEl.value = await this._g('tax_iva', '21');
        const irpfEl = this.$id('wiz-tax-irpf');
        if (irpfEl) irpfEl.value = await this._g('tax_irpf', this.fiscalEntity === 'sociedad' ? '25' : '15');
        const iaeRaw = await this._g('company_iae_codes', await this._g('company_iae', ''));
        this.iaeCodes = String(iaeRaw || '').split(',').map(s => s.trim()).filter(Boolean);
        this.renderIaeChips();
        const alertsCb = this.$id('wiz-tax-alerts');
        if (alertsCb) {
            const enabledCfg = await this._g('fiscal_alerts_enabled', 'true');
            alertsCb.checked = enabledCfg !== 'false';
        }
        const curSel = this.$id('wiz-currency');
        if (curSel) curSel.value = await this._g('app_currency', 'EUR');
        const tLabel = this.$id('wiz-intl-tax-label');
        if (tLabel) tLabel.value = await this._g('intl_tax_label', 'IVA');
        const tRates = this.$id('wiz-intl-tax-rates');
        if (tRates) tRates.value = await this._g('intl_tax_rates', '21');
        const rLabel = this.$id('wiz-intl-ret-label');
        if (rLabel) rLabel.value = await this._g('intl_ret_label', 'IRPF');
        const rRates = this.$id('wiz-intl-ret-rates');
        if (rRates) rRates.value = await this._g('intl_ret_rates', '0');
    }

    // ── Configuración en la nube (app_config) y restauración de sucursales ──

    getLicenseKey() {
        let key = '';
        try { key = window.licenseManager?.licenseData?.licenseKey || ''; } catch (_) {}
        if (!key) {
            try {
                const stored = JSON.parse(localStorage.getItem('app_license_data') || 'null');
                key = (stored && (stored.licenseKey || stored.key)) || '';
            } catch (_) {}
        }
        return String(key || '').trim();
    }

    _isTrialKey(key) {
        return !key || /trial/i.test(String(key));
    }

    parseCloudPref(raw) {
        if (typeof raw !== 'string') return raw;
        const m = raw.match(/^([SBIFLD])\|([\s\S]*)$/);
        if (!m) return raw;
        const type = m[1];
        const value = m[2];
        if (type === 'B') return value === 'true';
        if (type === 'I' || type === 'L') {
            const n = parseInt(value, 10);
            return Number.isFinite(n) ? n : value;
        }
        if (type === 'F' || type === 'D') {
            const n = parseFloat(value);
            return Number.isFinite(n) ? n : value;
        }
        return value;
    }

    async applySavedConfigFromCloud(force = false) {
        if (this._cloudConfigApplied && !force) return false;
        if (!window.supabaseClient?.getAppConfig) return false;
        const key = this.getLicenseKey();
        if (this._isTrialKey(key)) return false;
        try {
            const row = await Promise.race([
                window.supabaseClient.getAppConfig(key),
                new Promise(resolve => setTimeout(() => resolve(null), 3000))
            ]);
            const rawPrefs = row && row.prefs && typeof row.prefs === 'object' ? row.prefs : null;
            if (!rawPrefs) return false;
            this._cloudConfigApplied = true;
            const p = {};
            for (const [k, v] of Object.entries(rawPrefs)) p[k] = this.parseCloudPref(v);
            const S = (v) => (v === undefined || v === null) ? '' : String(v);
            const cfg = {};
            if (S(p.company_name)) cfg.company_name = S(p.company_name);
            if (S(p.company_titular)) cfg.company_legal_name = S(p.company_titular);
            if (S(p.company_address)) cfg.company_address = S(p.company_address);
            if (S(p.company_cif)) cfg.company_dni = S(p.company_cif).toUpperCase();
            if (S(p.company_phone)) cfg.company_phone = S(p.company_phone);
            if (S(p.company_email)) cfg.company_email = S(p.company_email);

            const fm = S(p.fiscal_mode).toUpperCase();
            if (fm === 'INTERNATIONAL') {
                cfg.accounting_mode = 'international';
            } else if (fm === 'SPAIN_AUTONOMO' || fm === 'SPAIN_COMPANY') {
                cfg.accounting_mode = 'spain';
                cfg.tax_entity = fm === 'SPAIN_COMPANY' ? 'sociedad' : 'autonomo';
            }
            if (p.iva_rate_v2 !== undefined && S(p.iva_rate_v2) !== '') cfg.tax_iva = S(p.iva_rate_v2);
            if (p.default_irpf_rate !== undefined && S(p.default_irpf_rate) !== '') cfg.tax_irpf = S(p.default_irpf_rate);
            if (p.iae_code !== undefined) cfg.company_iae_codes = S(p.iae_code);
            if (p.are_tax_alerts_enabled !== undefined) cfg.fiscal_alerts_enabled = String(!!p.are_tax_alerts_enabled);
            if (S(p.currency_code)) cfg.app_currency = S(p.currency_code);
            if (S(p.tax_name_1)) cfg.intl_tax_label = S(p.tax_name_1);
            if (p.tax1_rate_global !== undefined && S(p.tax1_rate_global) !== '') cfg.intl_tax_rates = S(p.tax1_rate_global);
            if (S(p.tax_name_2)) cfg.intl_ret_label = S(p.tax_name_2);
            if (p.tax2_rate_global !== undefined && S(p.tax2_rate_global) !== '') cfg.intl_ret_rates = S(p.tax2_rate_global);
            if (S(p.verifactu_environment)) cfg.verifactu_environment = S(p.verifactu_environment);
            if (S(p.tracking_url_base)) cfg.tracking_url = S(p.tracking_url_base);
            if (S(p.invoice_prefix)) cfg.invoice_prefix = S(p.invoice_prefix);
            if (S(p.ticket_prefix)) cfg.ticket_prefix = S(p.ticket_prefix);
            if (S(p.budget_prefix)) cfg.budget_prefix = S(p.budget_prefix);
            if (S(p.invoice_digits)) cfg.invoice_digits = S(p.invoice_digits);
            if (S(p.invoice_visual_model)) cfg.invoice_visual_model = S(p.invoice_visual_model);
            if (p.price_includes_vat !== undefined) cfg.price_includes_vat = (p.price_includes_vat !== false && p.price_includes_vat !== 'false');
            if (p.auto_open_cash_drawer !== undefined) cfg.auto_open_cash_drawer = (p.auto_open_cash_drawer !== false && p.auto_open_cash_drawer !== 'false');
            if (p.printer_drawer_pin !== undefined) cfg.cash_drawer_pin = p.printer_drawer_pin;
            if (S(p.printer_type)) cfg.pos_printer_type = S(p.printer_type);
            if (S(p.printer_name)) cfg.pos_printer_name = S(p.printer_name);
            if (S(p.printer_connection_type)) {
                const ct = S(p.printer_connection_type).toLowerCase();
                if (['system', 'wifi', 'com'].includes(ct)) cfg.pos_connection_type = ct;
            }
            if (S(p.printer_address)) cfg.pos_printer_ip = S(p.printer_address);
            if (p.printer_port !== undefined) cfg.pos_printer_port = p.printer_port;

            for (const [k, v] of Object.entries(cfg)) {
                try { await db.saveConfig(k, v); } catch (_) {}
            }
            if (S(p.app_language)) {
                this.language = S(p.app_language);
                try { localStorage.setItem('app_language', this.language); } catch (_) {}
                try { if (window.i18n && i18n.setLocale) i18n.setLocale(this.language); } catch (_) {}
            }
            if (window.app?.showToast) app.showToast('Configuración recuperada de la nube', 'success');
            return true;
        } catch (e) {
            console.warn('applySavedConfigFromCloud error:', e);
            return false;
        }
    }

    async buildCloudPrefs() {
        const g = (k, d = '') => this._g(k, d);
        const prefs = {};
        const S = (k, v) => { if (v !== undefined && v !== null && String(v) !== '') prefs[k] = 'S|' + String(v); };
        const B = (k, v) => { prefs[k] = 'B|' + (v ? 'true' : 'false'); };
        const I = (k, v) => { const n = parseInt(v, 10); if (Number.isFinite(n)) prefs[k] = 'I|' + n; };
        const F = (k, v) => { const n = parseFloat(String(v).replace(',', '.')); if (Number.isFinite(n)) prefs[k] = 'F|' + n; };

        S('company_name', await g('company_name'));
        S('company_titular', await g('company_legal_name'));
        S('company_address', await g('company_address'));
        S('company_cif', await g('company_dni'));
        S('company_phone', await g('company_phone'));
        S('company_email', await g('company_email'));

        const mode = await g('accounting_mode', 'spain');
        const entity = await g('tax_entity', 'autonomo');
        S('fiscal_mode', mode === 'international' ? 'INTERNATIONAL' : (entity === 'sociedad' ? 'SPAIN_COMPANY' : 'SPAIN_AUTONOMO'));
        F('iva_rate_v2', await g('tax_iva', '21'));
        F('default_irpf_rate', await g('tax_irpf', entity === 'sociedad' ? '25' : '15'));
        S('iae_code', await g('company_iae_codes', ''));
        B('are_tax_alerts_enabled', (await g('fiscal_alerts_enabled', 'true')) !== 'false');
        const cur = await g('app_currency', 'EUR');
        const curSymbols = { EUR: '€', USD: '$', GBP: '£', MXN: 'MX$', BRL: 'R$', CLP: 'CLP$', COP: 'COL$', ARS: 'AR$', PEN: 'S/', UYU: '$U' };
        S('currency_symbol', curSymbols[cur] || '€');
        S('currency_code', cur);
        S('tax_name_1', await g('intl_tax_label', 'IVA'));
        F('tax1_rate_global', await g('intl_tax_rates', '21'));
        S('tax_name_2', await g('intl_ret_label', 'IRPF'));
        F('tax2_rate_global', await g('intl_ret_rates', '0'));
        S('verifactu_environment', await g('verifactu_environment', 'produccion'));
        S('tracking_url_base', await g('tracking_url', ''));
        S('invoice_prefix', await g('invoice_prefix', ''));
        S('ticket_prefix', await g('ticket_prefix', ''));
        S('budget_prefix', await g('budget_prefix', ''));
        S('invoice_digits', await g('invoice_digits', '4'));
        S('invoice_visual_model', await g('invoice_visual_model', 'MODERN'));
        B('price_includes_vat', (await g('price_includes_vat', true)) !== false);
        B('auto_open_cash_drawer', (await g('auto_open_cash_drawer', true)) !== false);
        I('printer_drawer_pin', await g('cash_drawer_pin', 2));
        S('printer_type', await g('pos_printer_type', '58mm'));
        S('printer_name', await g('pos_printer_name', ''));
        S('printer_connection_type', await g('pos_connection_type', 'system'));
        S('printer_address', await g('pos_printer_ip', ''));
        I('printer_port', await g('pos_printer_port', 9100));
        let lang = 'es';
        try { lang = localStorage.getItem('app_language') || (window.i18n && i18n.currentLocale) || 'es'; } catch (_) {}
        S('app_language', lang);
        return prefs;
    }

    async pushConfigToCloud() {
        if (!window.supabaseClient?.saveAppConfig) return false;
        const key = this.getLicenseKey();
        if (this._isTrialKey(key)) return false;
        try {
            const ours = await this.buildCloudPrefs();
            let merged = { ...ours };
            try {
                const existing = await window.supabaseClient.getAppConfig(key);
                if (existing && existing.prefs && typeof existing.prefs === 'object') {
                    merged = { ...existing.prefs, ...ours };
                }
            } catch (_) {}
            const res = await window.supabaseClient.saveAppConfig(key, merged);
            return !!res;
        } catch (e) {
            console.warn('pushConfigToCloud error:', e);
            return false;
        }
    }

    // ── Paso 1: Licencia ──

    async refreshLicenseUI() {
        const licensed = !!(window.licenseManager && (licenseManager.isValid || licenseManager.isLicensed || licenseManager.isInTrial));
        const isTrial = !!(window.licenseManager && licenseManager.isInTrial);
        const licBox = this.$id('wiz-lic-licensed');
        const licForm = this.$id('wiz-lic-form');
        const licText = this.$id('wiz-lic-licensed-text');
        if (licBox) licBox.style.display = licensed ? 'block' : 'none';
        if (licForm) licForm.style.display = licensed ? 'none' : 'block';
        if (licensed && licText) {
            if (isTrial) {
                const days = licenseManager.trialRemainingDays || 0;
                licText.textContent = `🎁 Periodo de prueba activo (${days} días restantes)`;
            } else {
                licText.textContent = '✅ Licencia Válida';
            }
        }
        const trialBtn = this.$id('btn-wiz-trial');
        if (trialBtn && window.licenseManager) {
            const trial = licenseManager.trialStatus;
            const trialUsed = (trial && (trial.exists || trial.expired)) || licensed;
            trialBtn.style.display = trialUsed ? 'none' : '';
        }
    }

    async activateLicense() {
        const nameInput = this.$id('wiz-lic-name');
        const keyInput = this.$id('wiz-lic-key');
        const errorEl = this.$id('wiz-lic-error');
        const successEl = this.$id('wiz-lic-success');
        const btn = this.$id('btn-wiz-activate');
        const name = nameInput?.value?.trim() || '';
        const key = keyInput?.value?.trim() || '';
        const showErr = (msg) => {
            if (errorEl) { errorEl.innerText = msg; errorEl.style.display = 'block'; }
            if (successEl) successEl.style.display = 'none';
        };

        if (!key) { showErr('Introduce una clave de licencia válida.'); return; }
        if (!window.licenseManager) { showErr('Gestor de licencias no disponible.'); return; }

        if (btn) { btn.disabled = true; btn.innerText = 'Verificando...'; }
        try {
            const result = await licenseManager.activate(name || 'PROPIETARIO', key);
            if (result && result.success) {
                try { await licenseManager.linkWithServer(); } catch (_) {}
                if (errorEl) errorEl.style.display = 'none';
                if (successEl) {
                    successEl.innerText = '✅ Licencia activada correctamente.';
                    successEl.style.display = 'block';
                }
                const companyName = this.$id('wiz-company-name');
                if (companyName && !companyName.value && name) companyName.value = name;
                await this.refreshLicenseUI();
                // Recuperar configuración de ajustes guardada en la nube para esta licencia
                await this.applySavedConfigFromCloud(true);
                await this.populateFields(true);
                await this.updateFinalTitle();
            } else {
                showErr((result && result.error) || 'Clave de licencia incorrecta.');
            }
        } catch (error) {
            console.error('Error activating license in wizard:', error);
            showErr('Error de conexión con el servidor.');
        } finally {
            if (btn) { btn.disabled = false; btn.innerText = 'ACTIVAR AHORA'; }
        }
    }

    async startTrial() {
        if (!window.licenseManager) return;
        const errorEl = this.$id('wiz-lic-error');
        try {
            const res = await licenseManager.startTrial();
            if (res && res.success === false) {
                if (errorEl) {
                    errorEl.innerText = res.error || 'No se pudo activar el periodo de prueba.';
                    errorEl.style.display = 'block';
                }
            }
            // startTrial recarga la app automáticamente si tiene éxito
        } catch (e) {
            if (errorEl) {
                errorEl.innerText = 'Error al activar la prueba: ' + (e.message || e);
                errorEl.style.display = 'block';
            }
        }
    }

    skipLicense() {
        const errorEl = this.$id('wiz-lic-error');
        if (errorEl) {
            errorEl.innerText = 'Debes activar una licencia o iniciar el periodo de prueba para continuar.';
            errorEl.style.display = 'block';
        }
    }

    // ── Paso 2: PIN de administrador ──

    async refreshAdminPinUI() {
        let users = [];
        try { users = await db.getAllUsers(); } catch (_) { users = []; }
        const realUsers = (users || []).filter(u => u.nombre !== 'Jefe (Rescate)');
        this.hasUsers = this.pinSaved || realUsers.length > 0;
        const configured = this.$id('wiz-pin-configured');
        const form = this.$id('wiz-pin-form');
        if (configured) configured.style.display = this.hasUsers ? 'block' : 'none';
        if (form) form.style.display = this.hasUsers ? 'none' : 'block';
    }

    async saveAdminPin() {
        const input = this.$id('wiz-admin-pin');
        const errorEl = this.$id('wiz-pin-error');
        const helpEl = this.$id('wiz-pin-saved-help');
        const btn = this.$id('btn-wiz-save-pin');
        const pin = (input?.value || '').replace(/\D/g, '');

        if (this.hasUsers || this.pinSaved) {
            if (helpEl) helpEl.style.display = 'block';
            return;
        }
        if (pin.length < 4) {
            if (errorEl) {
                errorEl.innerText = 'El PIN debe tener al menos 4 dígitos.';
                errorEl.style.display = 'block';
            }
            return;
        }

        try {
            const newAdmin = {
                id: db.generateUUID(),
                nombre: 'Admin',
                role: 'admin',
                pin: pin,
                fecha_creacion: db.getTimestamp(),
                ultima_modificacion: db.getTimestamp()
            };
            await db.saveUser(newAdmin);

            // Eliminar el usuario de rescate para que el PIN 1234 deje de tener acceso
            try {
                const allUsers = await db.getAllUsers();
                const rescueUser = allUsers.find(u => u.nombre === 'Jefe (Rescate)');
                if (rescueUser) await db.deleteUser(rescueUser.id);
            } catch (_) { /* noop */ }

            this.pinSaved = true;
            if (errorEl) errorEl.style.display = 'none';
            if (helpEl) helpEl.style.display = 'block';
            if (btn) { btn.innerText = 'PIN guardado'; btn.disabled = true; }
            if (input) input.disabled = true;
            if (window.app?.showToast) app.showToast('PIN de administrador guardado', 'success');
        } catch (error) {
            console.error('Error saving admin pin:', error);
            if (errorEl) {
                errorEl.innerText = 'No se pudo guardar el PIN: ' + (error.message || error);
                errorEl.style.display = 'block';
            }
        }
    }

    // ── Paso 3: Idioma ──

    setLanguage(lang) {
        this.language = lang;
        try {
            if (window.i18n) i18n.setLocale(lang);
        } catch (_) {
            try { localStorage.setItem('app_language', lang); } catch (__) { /* noop */ }
        }
        this.updateLanguageUI();
    }

    updateLanguageUI() {
        document.querySelectorAll('.wiz-lang').forEach(btn => {
            const selected = btn.dataset.lang === this.language;
            btn.classList.toggle('selected', selected);
            const icon = btn.querySelector('.wiz-lang-icon');
            if (icon) icon.textContent = selected ? '✅' : '🌐';
        });
    }

    // ── Pasos 4 y 5: Datos de negocio y perfil fiscal ──

    setFiscalEntity(entity) {
        this.fiscalEntity = entity === 'sociedad' ? 'sociedad' : 'autonomo';
        this.updateEntityUI();
    }

    updateEntityUI() {
        document.querySelectorAll('.wiz-entity-btn').forEach(btn => {
            const active = btn.dataset.entity === this.fiscalEntity;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        const isSoc = this.fiscalEntity === 'sociedad';
        const titularLabel = this.$id('wiz-label-titular');
        const cifLabel = this.$id('wiz-label-cif');
        const titularInput = this.$id('wiz-company-titular');
        const cifInput = this.$id('wiz-company-cif');
        const irpfLabel = this.$id('wiz-label-irpf');
        if (titularLabel) titularLabel.textContent = isSoc ? 'Razón Social (Empresa)' : 'Nombre y Apellidos';
        if (cifLabel) cifLabel.textContent = isSoc ? 'CIF / NIF' : 'NIF / DNI / NIE';
        if (titularInput) titularInput.placeholder = isSoc ? 'Nombre de la empresa S.L.' : 'Nombre y Apellidos';
        if (cifInput) cifInput.placeholder = isSoc ? 'B12345678' : '12345678A';
        if (irpfLabel) irpfLabel.textContent = isSoc ? '% Sociedades' : '% IRPF';
        const irpf = this.$id('wiz-tax-irpf');
        if (irpf) {
            if (isSoc && irpf.value === '15') irpf.value = '25';
            else if (!isSoc && irpf.value === '25') irpf.value = '15';
        }
    }

    async collectBusinessConfig() {
        const val = (id) => (this.$id(id)?.value || '').trim();
        return {
            name: val('wiz-company-name'),
            titular: val('wiz-company-titular'),
            cif: val('wiz-company-cif').toUpperCase(),
            tipoVia: val('wiz-company-tipo-via'),
            cp: val('wiz-company-cp'),
            address: val('wiz-company-address'),
            phone: val('wiz-company-phone'),
            email: val('wiz-company-email')
        };
    }

    async saveCompanyInfo() {
        const c = await this.collectBusinessConfig();
        await db.saveConfig('company_name', c.name);
        await db.saveConfig('company_legal_name', c.titular);
        await db.saveConfig('company_dni', c.cif);
        await db.saveConfig('company_tipo_via', c.tipoVia);
        await db.saveConfig('company_cp', c.cp);
        await db.saveConfig('company_address', c.address);
        await db.saveConfig('company_phone', c.phone);
        await db.saveConfig('company_email', c.email);
        await db.saveConfig('tax_entity', this.fiscalEntity);
    }

    async saveTaxAlertsConfig() {
        const cb = this.$id('wiz-tax-alerts');
        const enabled = cb ? cb.checked : true;
        await db.saveConfig('fiscal_alerts_enabled', enabled ? 'true' : 'false');
        if (!enabled) {
            const existing = await db.getConfig('fiscal_alerts').catch(() => null);
            if (Array.isArray(existing) && existing.length) {
                await db.saveConfig('fiscal_alerts_backup', existing);
                await db.saveConfig('fiscal_alerts', []);
            }
            return;
        }
        const existing = await db.getConfig('fiscal_alerts').catch(() => null);
        if (!Array.isArray(existing) || existing.length === 0) {
            const backup = await db.getConfig('fiscal_alerts_backup').catch(() => null);
            const defaults = Array.isArray(backup) && backup.length ? backup : [
                { id: 'default-303-130-trimestral', label: 'Modelo 303 / 130 trimestral', day: 20, frequency: 'QUARTERLY', isActive: true },
                { id: 'default-390-anual', label: 'Modelo 390 / resumen anual', day: 30, frequency: 'YEARLY', isActive: true }
            ];
            await db.saveConfig('fiscal_alerts', defaults);
        }
    }

    setFiscalTab(tab) {
        this.fiscalTab = tab === 'global' ? 'global' : 'spain';
        const tabSpain = this.$id('wiz-tab-spain');
        const tabGlobal = this.$id('wiz-tab-global');
        const paneSpain = this.$id('wiz-pane-spain');
        const paneGlobal = this.$id('wiz-pane-global');
        if (tabSpain) tabSpain.classList.toggle('active', this.fiscalTab === 'spain');
        if (tabGlobal) tabGlobal.classList.toggle('active', this.fiscalTab === 'global');
        if (paneSpain) paneSpain.style.display = this.fiscalTab === 'spain' ? 'block' : 'none';
        if (paneGlobal) paneGlobal.style.display = this.fiscalTab === 'global' ? 'block' : 'none';
    }

    renderIaeChips() {
        const cont = this.$id('wiz-iae-chips');
        if (!cont) return;
        cont.innerHTML = '';
        this.iaeCodes.forEach(code => {
            const chip = document.createElement('span');
            chip.className = 'wiz-chip';
            chip.textContent = code + ' ';
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = '✕';
            btn.title = 'Quitar';
            btn.addEventListener('click', () => this.removeIae(code));
            chip.appendChild(btn);
            cont.appendChild(chip);
        });
    }

    startAddIae() {
        const row = this.$id('wiz-iae-add-row');
        const input = this.$id('wiz-iae-input');
        const err = this.$id('wiz-iae-error');
        if (err) err.style.display = 'none';
        if (row) row.style.display = 'flex';
        if (input) { input.value = ''; input.focus(); }
    }

    cancelAddIae() {
        const row = this.$id('wiz-iae-add-row');
        const input = this.$id('wiz-iae-input');
        const err = this.$id('wiz-iae-error');
        if (row) row.style.display = 'none';
        if (input) input.value = '';
        if (err) err.style.display = 'none';
    }

    confirmAddIae() {
        const input = this.$id('wiz-iae-input');
        const err = this.$id('wiz-iae-error');
        const row = this.$id('wiz-iae-add-row');
        const value = (input?.value || '').trim();
        if (!value) { this.cancelAddIae(); return; }
        if (!/^\d{3,4}(\.\d{1,2})?$/.test(value)) {
            if (err) {
                err.innerText = 'Código IAE inválido: usa 3 o 4 dígitos, con punto decimal opcional (ej. 4611, 691.1, 845)';
                err.style.display = 'block';
            }
            return;
        }
        if (!this.iaeCodes.includes(value)) this.iaeCodes.push(value);
        this.renderIaeChips();
        if (input) input.value = '';
        if (err) err.style.display = 'none';
        if (row) row.style.display = 'none';
    }

    removeIae(code) {
        this.iaeCodes = this.iaeCodes.filter(c => c !== code);
        this.renderIaeChips();
        const err = this.$id('wiz-iae-error');
        if (err) err.style.display = 'none';
    }

    // ── Paso 6: VeriFactu ──

    updateVerifactuEnvUI() {
        const btn = this.$id('btn-wiz-verifactu-env');
        if (btn) btn.textContent = 'Entorno: ' + (this.verifactuEnv === 'pruebas' ? 'Pruebas' : 'Producción');
    }

    async toggleVerifactuEnv() {
        this.verifactuEnv = this.verifactuEnv === 'pruebas' ? 'produccion' : 'pruebas';
        await db.saveConfig('verifactu_environment', this.verifactuEnv);
        window.app_verifactu_environment = this.verifactuEnv;
        this.updateVerifactuEnvUI();
    }

    escapeHtml(value) {
        return String(value || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    async refreshVerifactuCerts() {
        const selectEl = this.$id('wiz-verifactu-cert-select');
        const statusEl = this.$id('wiz-verifactu-cert-status');
        const detailEl = this.$id('wiz-verifactu-cert-detail');
        const clearBtn = this.$id('btn-wiz-verifactu-clear');
        const banner = this.$id('wiz-verifactu-banner');
        if (!selectEl || !statusEl) return;

        let savedThumb = this.verifactuCertThumb;
        if (!savedThumb) {
            try { savedThumb = String(await db.getConfig('verifactu_cert_thumbprint') || ''); } catch (_) { savedThumb = ''; }
        }
        this.verifactuCertThumb = savedThumb;

        if (!window.api?.verifactu?.listCertificates) {
            statusEl.textContent = 'Gestión de certificados no disponible en este entorno.';
            if (banner) banner.textContent = 'Si lo dejas para después, podrás activarlo cuando quieras en Ajustes > Facturación > VeriFactu.';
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
            const exp = c.expired ? ' · CADUCADO' : ' · hasta ' + String(c.notAfter || '').slice(0, 10);
            opt.textContent = (c.subject || 'Certificado') + (c.nif ? ' · NIF ' + c.nif : '') + exp;
            selectEl.appendChild(opt);
        });
        if (savedThumb && !certs.some(c => c.thumbprint === savedThumb)) {
            const opt = document.createElement('option');
            opt.value = savedThumb;
            opt.textContent = 'Certificado guardado no encontrado en este PC';
            selectEl.appendChild(opt);
        }
        selectEl.value = savedThumb || '';

        const sel = certs.find(c => c.thumbprint === savedThumb);
        if (sel) {
            statusEl.innerHTML = sel.expired
                ? '⚠️ Certificado seleccionado caducado: ' + this.escapeHtml(sel.subject || '')
                : '✅ Certificado seleccionado: <b>' + this.escapeHtml(sel.subject || '') + '</b>';
            if (detailEl) {
                detailEl.innerHTML = 'NIF: <b>' + this.escapeHtml(sel.nif || '—') + '</b> · Válido hasta: ' +
                    this.escapeHtml(String(sel.notAfter || '').slice(0, 10)) +
                    '<br>Huella: <code style="font-size:0.7rem;">' + this.escapeHtml(sel.thumbprint) + '</code>';
            }
        } else {
            statusEl.textContent = savedThumb
                ? '⚠️ Certificado guardado no disponible en este PC. Importa o selecciona otro.'
                : 'Sin certificado seleccionado.';
            if (detailEl) detailEl.textContent = '';
        }
        if (clearBtn) clearBtn.style.display = savedThumb ? '' : 'none';
        if (banner) {
            banner.textContent = savedThumb
                ? 'Certificado preparado. VeriFactu se activará al finalizar la configuración.'
                : 'Si lo dejas para después, podrás activarlo cuando quieras en Ajustes > Facturación > VeriFactu.';
        }
    }

    async selectVerifactuCert(thumbprint) {
        thumbprint = String(thumbprint || '').trim();
        if (!thumbprint) return this.clearVerifactuCert();
        const cert = (this._verifactuCerts || []).find(c => c.thumbprint === thumbprint);
        if (!cert) {
            if (window.app?.showToast) app.showToast('Certificado no encontrado en el almacén', 'error');
            return;
        }
        if (cert.expired) {
            if (window.app?.showToast) app.showToast('Ese certificado está caducado', 'error');
            await this.refreshVerifactuCerts();
            return;
        }
        await db.saveConfig('verifactu_cert_thumbprint', cert.thumbprint);
        await db.saveConfig('verifactu_cert_subject', cert.subject || '');
        await db.saveConfig('verifactu_cert_nif', cert.nif || '');
        await db.saveConfig('verifactu_cert_not_after', cert.notAfter || '');
        this.verifactuCertThumb = cert.thumbprint;
        await this.refreshVerifactuCerts();
        if (window.app?.showToast) app.showToast('Certificado seleccionado', 'success');
    }

    async clearVerifactuCert() {
        await db.saveConfig('verifactu_cert_thumbprint', '');
        await db.saveConfig('verifactu_cert_subject', '');
        await db.saveConfig('verifactu_cert_nif', '');
        await db.saveConfig('verifactu_cert_not_after', '');
        this.verifactuCertThumb = '';
        await this.refreshVerifactuCerts();
    }

    async importPfx() {
        const fileInput = this.$id('wiz-verifactu-pfx-file');
        const pwdInput = this.$id('wiz-verifactu-pfx-password');
        const row = this.$id('wiz-verifactu-pfx-row');
        const file = fileInput?.files?.[0];
        if (!file) {
            if (window.app?.showToast) app.showToast('Selecciona un archivo .pfx o .p12', 'warning');
            return;
        }
        if (!window.api?.verifactu?.importPfx) {
            if (window.app?.showToast) app.showToast('Importación de certificados no disponible en este entorno', 'error');
            return;
        }
        const password = pwdInput?.value || '';
        const base64 = await new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result || '').split(',')[1] || '');
            fr.onerror = () => reject(new Error('No se pudo leer el archivo'));
            fr.readAsDataURL(file);
        }).catch(e => {
            if (window.app?.showToast) app.showToast(e.message, 'error');
            return '';
        });
        if (!base64) return;

        const res = await window.api.verifactu.importPfx(base64, password).catch(e => ({ success: false, error: e.message }));
        if (pwdInput) pwdInput.value = '';
        if (fileInput) fileInput.value = '';
        if (row) row.style.display = 'none';

        if (!res || !res.success) {
            if (window.app?.showToast) {
                app.showToast('No se pudo importar el certificado: ' + (res?.error || 'archivo o contraseña incorrectos'), 'error');
            }
            await this.refreshVerifactuCerts();
            return;
        }
        const cert = res.certificate || res;
        await db.saveConfig('verifactu_cert_thumbprint', cert.thumbprint || '');
        await db.saveConfig('verifactu_cert_subject', cert.subject || '');
        await db.saveConfig('verifactu_cert_nif', cert.nif || '');
        await db.saveConfig('verifactu_cert_not_after', cert.notAfter || '');
        this.verifactuCertThumb = cert.thumbprint || '';
        if (window.app?.showToast) app.showToast('Certificado importado y seleccionado', 'success');
        await this.refreshVerifactuCerts();
    }

    // ── Paso 7: Google ──

    updateGoogleUI() {
        const statusIcon = this.$id('wiz-google-status-icon');
        const statusText = this.$id('wiz-google-status-text');
        const connectBtn = this.$id('btn-wiz-google-connect');
        const disconnectBtn = this.$id('btn-wiz-google-disconnect');
        const drive = window.googleDriveManager;
        const cal = window.googleCalendar;
        let driveConnected = false;
        let calConnected = false;
        try { driveConnected = !!(drive && typeof drive.isConnected === 'function' && drive.isConnected()); } catch (_) {}
        try { calConnected = !!(cal && typeof cal.isConnected === 'function' && cal.isConnected()); } catch (_) {}
        const connected = driveConnected || calConnected;
        const email = (drive && drive.userEmail) || (cal && cal.userEmail) || '';
        if (statusIcon) statusIcon.textContent = connected ? '✅' : '○';
        if (statusText) {
            statusText.textContent = connected ? ('Conectado como ' + (email || 'cuenta de Google')) : 'No conectado';
            statusText.style.color = connected ? '#4CAF50' : 'var(--text-secondary)';
        }
        if (connectBtn) connectBtn.style.display = connected ? 'none' : '';
        if (disconnectBtn) disconnectBtn.style.display = connected ? '' : 'none';
    }

    async connectGoogle() {
        const errEl = this.$id('wiz-google-error');
        if (errEl) errEl.style.display = 'none';
        try {
            if (window.googleDriveManager) {
                if (typeof googleDriveManager.init === 'function') await googleDriveManager.init();
                if (!googleDriveManager.isConnected()) await googleDriveManager.authenticate();
            }
            if (window.googleCalendar) {
                if (!googleCalendar.isInitialized && typeof googleCalendar.init === 'function') await googleCalendar.init();
                if (!googleCalendar.isConnected()) await googleCalendar.authenticate();
            }
            this.updateGoogleUI();
        } catch (e) {
            console.error('Error connecting Google in wizard:', e);
            if (errEl) {
                errEl.innerText = 'Error conectando con Google: ' + (e.message || e);
                errEl.style.display = 'block';
            }
        }
    }

    disconnectGoogle() {
        try { if (window.googleDriveManager?.clearToken) window.googleDriveManager.clearToken(); } catch (_) { /* noop */ }
        try { if (window.googleCalendar?.clearToken) window.googleCalendar.clearToken(); } catch (_) { /* noop */ }
        this.updateGoogleUI();
    }

    // ── Paso 8: Carpetas ──

    defaultFolderText(name) {
        return {
            invoice: 'Por defecto: Descargas/ReparApp/Facturas',
            ticket: 'Por defecto: Descargas/ReparApp/Tickets',
            photos: 'Por defecto: carpeta de datos de la app',
            backups: 'Por defecto: sin carpeta de copias asignada'
        }[name] || 'Por defecto';
    }

    async refreshFolderPaths() {
        for (const [name, key] of Object.entries(this._folderKeys)) {
            const el = this.$id(`wiz-folder-${name}-path`);
            if (!el) continue;
            let handle = null;
            try { handle = await db.getDirectoryHandle(key); } catch (_) { handle = null; }
            el.textContent = handle ? handle.name : this.defaultFolderText(name);
        }
    }

    async pickFolder(name) {
        const key = this._folderKeys[name];
        if (!key) return;
        if (!('showDirectoryPicker' in window)) {
            if (window.app?.showToast) app.showToast('Tu navegador no soporta esta función (usa Chrome/Edge)', 'error');
            return;
        }
        try {
            const handle = await window.showDirectoryPicker({ mode: 'readwrite', startIn: 'documents' });
            if (handle) {
                await db.saveDirectoryHandle(handle, key);
                const el = this.$id(`wiz-folder-${name}-path`);
                if (el) el.textContent = handle.name;
                if (window.app?.showToast) app.showToast('Carpeta configurada', 'success');
            }
        } catch (error) {
            if (error.name !== 'AbortError') {
                console.error('Error picking folder in wizard:', error);
                if (window.app?.showToast) app.showToast('Error al seleccionar carpeta', 'error');
            }
        }
    }

    // ── Paso 9: Final ──

    async updateFinalTitle() {
        const el = this.$id('wiz-final-title');
        if (!el) return;
        let name = '';
        try { name = await db.getConfig('company_name') || ''; } catch (_) { name = ''; }
        if (!name) name = this.$id('wiz-company-name')?.value?.trim() || '';
        el.textContent = name ? `¡Listo, ${name} !` : '¡Listo!';
    }

    async finish() {
        const btn = this.$id('btn-wiz-final-start');
        if (btn) btn.disabled = true;
        try {
            const c = await this.collectBusinessConfig();
            if (c.name) await this.saveCompanyInfo();
            await db.saveConfig('onboarding_completed', 'true');
            try { localStorage.setItem('onboarding_completed', 'true'); } catch (_) { /* noop */ }
        } catch (e) {
            console.error('Error saving config before finish:', e);
        }

        // Buscar sucursales con datos en la nube para esta licencia (igual que Android)
        const discovered = await this.discoverCloudRestore();
        if (discovered && discovered.list.length > 0) {
            this.renderRestoreDialog(discovered.list, discovered.bestMatchId);
            return; // Esperar decisión del usuario en el diálogo
        }
        await this.finishLocalOnly();
    }

    async discoverCloudRestore() {
        const key = this.getLicenseKey();
        if (this._isTrialKey(key)) return null;
        if (!window.supabaseClient?.getSucursales) return null;
        const dialog = this.$id('wiz-restore-dialog');
        const title = this.$id('wiz-restore-dialog-title');
        const progress = this.$id('wiz-restore-progress');
        const listEl = this.$id('wiz-restore-list');
        const actions = this.$id('wiz-restore-actions');
        const errEl = this.$id('wiz-restore-error');
        if (dialog) {
            dialog.style.display = 'flex';
            if (title) title.textContent = 'Buscando datos en la nube';
            if (progress) progress.innerHTML = '<span class="wiz-spinner"></span> Consultando sucursales de tu licencia...';
            if (listEl) listEl.innerHTML = '';
            if (actions) actions.style.display = 'none';
            if (errEl) errEl.style.display = 'none';
        }
        try {
            const cloudSucursales = await window.supabaseClient.getSucursales(key);
            const list = [];
            let bestMatchId = null;
            let bestCount = -1;
            let companyName = '';
            try { companyName = String(await db.getConfig('company_name') || '').trim().toLowerCase(); } catch (_) {}
            for (const suc of (cloudSucursales || [])) {
                if (!suc || !suc.id) continue;
                const counts = await window.supabaseClient.getCloudStatus(key, suc.id).catch(() => ({}));
                const total = Object.values(counts || {}).reduce((a, b) => a + (Number(b) || 0), 0);
                if (total <= 0) continue;
                const info = {
                    id: suc.id,
                    nombre: suc.nombre || 'Sucursal',
                    direccion: suc.direccion || '',
                    telefono: suc.telefono || '',
                    titular: suc.titular || '',
                    cif: suc.cif || '',
                    iae: suc.iae || '',
                    email: suc.email || '',
                    tipo_via: suc.tipo_via || suc.tipoVia || '',
                    cp: suc.cp || '',
                    counts: counts || {},
                    total
                };
                list.push(info);
                if (companyName && String(info.nombre).trim().toLowerCase() === companyName && total > bestCount) {
                    bestMatchId = suc.id;
                    bestCount = total;
                }
            }
            if (list.length === 0) {
                if (dialog) dialog.style.display = 'none';
                return null;
            }
            if (!bestMatchId) bestMatchId = list[0].id;
            return { list, bestMatchId };
        } catch (e) {
            console.warn('discoverCloudRestore error:', e);
            if (dialog) dialog.style.display = 'none';
            return null;
        }
    }

    renderRestoreDialog(list, bestMatchId) {
        const dialog = this.$id('wiz-restore-dialog');
        const title = this.$id('wiz-restore-dialog-title');
        const progress = this.$id('wiz-restore-progress');
        const listEl = this.$id('wiz-restore-list');
        const actions = this.$id('wiz-restore-actions');
        const errEl = this.$id('wiz-restore-error');
        this._restoreList = list;
        this._restoreSelection = list.some(s => s.id === bestMatchId) ? bestMatchId : (list[0] && list[0].id);
        if (title) title.textContent = 'Restaurar datos';
        if (progress) progress.textContent = 'Elige la sucursal central:';
        if (errEl) errEl.style.display = 'none';
        if (dialog) dialog.style.display = 'flex';
        if (actions) actions.style.display = 'flex';

        const labels = {
            clientes: 'Clientes', reparaciones: 'Reparaciones', facturas: 'Facturas',
            reminders: 'Recordatorios', citas: 'Citas', gastos: 'Gastos',
            ingresos: 'Ingresos', stock_items: 'Stock', stock_movements: 'Mov. stock',
            proveedores: 'Proveedores', caja_sessions: 'Caja', caja_movimientos: 'Mov. caja',
            users: 'Usuarios', fiscal_periods: 'Fiscal', stock_reservations: 'Reservas'
        };
        const render = () => {
            if (!listEl) return;
            listEl.innerHTML = '';
            list.forEach(suc => {
                const card = document.createElement('div');
                card.className = 'wiz-restore-card' + (suc.id === this._restoreSelection ? ' selected' : '');
                const radio = suc.id === this._restoreSelection ? '🔘' : '⚪';
                const meta = [suc.direccion, suc.telefono].filter(Boolean).join(' · ');
                const countsHtml = Object.entries(suc.counts || {})
                    .filter(([, n]) => Number(n) > 0)
                    .map(([k, n]) => `<span>${this.escapeHtml(labels[k] || k)}: ${Number(n)}</span>`)
                    .join('');
                card.innerHTML = `
                    <h4>${radio} <span>${this.escapeHtml(suc.nombre)}</span></h4>
                    ${meta ? `<div class="wiz-restore-meta">${this.escapeHtml(meta)}</div>` : ''}
                    <div class="wiz-restore-counts">${countsHtml || '<span>Sin datos</span>'}</div>
                `;
                card.addEventListener('click', () => {
                    this._restoreSelection = suc.id;
                    render();
                });
                listEl.appendChild(card);
            });
        };
        render();
    }

    async skipCloudRestore() {
        const dialog = this.$id('wiz-restore-dialog');
        if (dialog) dialog.style.display = 'none';
        await this.finishLocalOnly();
    }

    async _putSucursalDirectly(sucursal) {
        return new Promise((resolve, reject) => {
            try {
                const tx = db.db.transaction(['sucursales'], 'readwrite');
                const store = tx.objectStore('sucursales');
                const req = store.put(sucursal);
                req.onsuccess = () => resolve(sucursal);
                req.onerror = () => reject(req.error);
            } catch (e) { reject(e); }
        });
    }

    async confirmCloudRestore() {
        const key = this.getLicenseKey();
        const centralId = this._restoreSelection || (this._restoreList && this._restoreList[0] && this._restoreList[0].id);
        const title = this.$id('wiz-restore-dialog-title');
        const progress = this.$id('wiz-restore-progress');
        const listEl = this.$id('wiz-restore-list');
        const actions = this.$id('wiz-restore-actions');
        const errEl = this.$id('wiz-restore-error');
        if (!centralId) return;
        if (title) title.textContent = 'Restaurando datos';
        if (progress) progress.innerHTML = '<span class="wiz-spinner"></span> Preparando sucursales...';
        if (listEl) listEl.innerHTML = '';
        if (actions) actions.style.display = 'none';
        if (errEl) errEl.style.display = 'none';

        try {
            const cloudSucursales = await window.supabaseClient.getSucursales(key) || [];
            // Guardar el catálogo completo de sucursales de la licencia
            for (const suc of cloudSucursales) {
                if (!suc || !suc.id) continue;
                await this._putSucursalDirectly({
                    id: suc.id,
                    nombre: suc.nombre || 'Sucursal',
                    direccion: suc.direccion || '',
                    telefono: suc.telefono || '',
                    tipo_via: suc.tipo_via || suc.tipoVia || '',
                    cp: suc.cp || '',
                    titular: suc.titular || '',
                    cif: suc.cif || '',
                    iae: suc.iae || '',
                    email: suc.email || '',
                    esCentral: suc.id === centralId,
                    deleted: 0,
                    ultima_modificacion: Date.now()
                });
            }

            // Aplicar datos de empresa de la sucursal central
            const central = cloudSucursales.find(s => s.id === centralId);
            if (central) {
                const map = {
                    nombre: 'company_name',
                    titular: 'company_legal_name',
                    cif: 'company_dni',
                    direccion: 'company_address',
                    telefono: 'company_phone',
                    email: 'company_email',
                    iae: 'company_iae_codes'
                };
                for (const [src, dst] of Object.entries(map)) {
                    if (central[src]) {
                        const val = src === 'cif' ? String(central[src]).toUpperCase() : central[src];
                        await db.saveConfig(dst, val);
                    }
                }
                const tipoVia = central.tipo_via || central.tipoVia;
                if (tipoVia) await db.saveConfig('company_tipo_via', tipoVia);
                if (central.cp) await db.saveConfig('company_cp', central.cp);
            }

            // Seleccionar la sucursal central
            await db.saveConfig('selected_sucursal_id', centralId);
            await db.saveConfig('sucursal_id', centralId);

            // Forzar sincronización completa (descarga todas las tablas de la licencia)
            if (progress) progress.innerHTML = '<span class="wiz-spinner"></span> Descargando datos de todas las sucursales...';
            if (window.syncManager && typeof window.syncManager.sync === 'function') {
                try {
                    const res = await window.syncManager.sync(true, { silent: true });
                    if (res && res.success === false && res.message && res.message !== 'Sincronización en progreso') {
                        if (errEl) { errEl.innerText = 'Aviso: ' + res.message; errEl.style.display = 'block'; }
                    }
                } catch (syncErr) {
                    console.warn('Wizard sync restore error:', syncErr);
                    if (errEl) {
                        errEl.innerText = 'No se pudieron descargar todos los datos: ' + (syncErr.message || syncErr);
                        errEl.style.display = 'block';
                    }
                }
            }

            // Refrescar UI de sucursales si existe
            try {
                if (window.sucursalesUI) {
                    if (typeof window.sucursalesUI.renderBranchSwitcher === 'function') await window.sucursalesUI.renderBranchSwitcher();
                    if (typeof window.sucursalesUI.renderSucursalesList === 'function') await window.sucursalesUI.renderSucursalesList();
                }
            } catch (_) {}

            await this.pushConfigToCloud();
            if (window.app?.showToast) app.showToast('Datos restaurados desde la nube', 'success');
            const dialog = this.$id('wiz-restore-dialog');
            if (dialog) dialog.style.display = 'none';
            await this.completeAndReload();
        } catch (e) {
            console.error('confirmCloudRestore error:', e);
            if (title) title.textContent = 'Restaurar datos';
            if (progress) progress.textContent = 'No se pudo completar la restauración.';
            if (errEl) { errEl.innerText = 'Error al restaurar: ' + (e.message || e); errEl.style.display = 'block'; }
            if (actions) actions.style.display = 'flex';
        }
    }

    async finishLocalOnly() {
        try {
            await this.ensureLocalSucursal();
            await this.pushConfigToCloud();
        } catch (e) {
            console.warn('finishLocalOnly error:', e);
        }
        await this.completeAndReload();
    }

    async ensureLocalSucursal() {
        try {
            const c = await this.collectBusinessConfig();
            const name = c.name || (await db.getConfig('company_name')) || 'Mi Taller';
            let sucursales = [];
            try { sucursales = await db.getAllActive('sucursales'); } catch (_) { sucursales = []; }
            const real = (sucursales || []).filter(s => s && s.id !== 'default' && !s.deleted);
            if (real.length === 0) {
                const existingDefault = (sucursales || []).find(s => s && s.id === 'default');
                const id = existingDefault ? 'default' : db.generateUUID();
                await this._putSucursalDirectly({
                    id,
                    nombre: name,
                    direccion: c.address || (existingDefault && existingDefault.direccion) || '',
                    telefono: c.phone || (existingDefault && existingDefault.telefono) || '',
                    tipo_via: c.tipoVia || '',
                    cp: c.cp || '',
                    titular: c.titular || '',
                    cif: c.cif || '',
                    iae: this.iaeCodes.join(',') || '',
                    email: c.email || '',
                    esCentral: true,
                    deleted: 0,
                    ultima_modificacion: Date.now()
                });
                await db.saveConfig('selected_sucursal_id', id);
                await db.saveConfig('sucursal_id', id);
            }
            // Subir sucursales a la nube (con datos de empresa en la central)
            const key = this.getLicenseKey();
            if (!this._isTrialKey(key) && window.supabaseClient?.upsertSucursal) {
                const all = await db.getAllSucursales().catch(() => []);
                for (const s of all) {
                    if (!s || s.deleted) continue;
                    const payload = {
                        id: s.id,
                        nombre: s.nombre || name,
                        direccion: s.direccion || '',
                        telefono: s.telefono || '',
                        licencia_key: key
                    };
                    if (s.esCentral) {
                        const compMap = {
                            titular: c.titular,
                            cif: c.cif,
                            iae: this.iaeCodes.join(','),
                            email: c.email,
                            tipo_via: c.tipoVia,
                            cp: c.cp
                        };
                        for (const [k, v] of Object.entries(compMap)) {
                            if (v) payload[k] = v;
                        }
                    }
                    try { await window.supabaseClient.upsertSucursal(payload); } catch (_) {}
                }
            }
        } catch (e) {
            console.warn('ensureLocalSucursal error:', e);
        }
    }

    async completeAndReload() {
        setTimeout(() => {
            localStorage.removeItem('employee_session');
            localStorage.removeItem('user_role');
            localStorage.removeItem('user_session');
            localStorage.removeItem('admin_session');
            window.location.reload();
        }, 900);
    }

    async restoreFromDrive() {
        if (!window.settingsUI) {
            if (window.app?.showToast) app.showToast('Módulo de ajustes no listo', 'warning');
            return;
        }
        try {
            if (!window.googleDriveManager || (!window.googleDriveManager.accessToken && !window.googleDriveManager.refreshToken)) {
                await window.settingsUI.handleConnectDrive();
            }
            if (window.googleDriveManager && (window.googleDriveManager.accessToken || window.googleDriveManager.refreshToken)) {
                await window.settingsUI.handleDriveShowBackups();
            }
        } catch (e) {
            console.error('Error connecting Drive in wizard:', e);
            if (window.app?.showToast) app.showToast('Error conectando con Google Drive: ' + e.message, 'error');
        }
    }

    async handleLocalFileSelected(event) {
        const file = event.target.files && event.target.files[0];
        if (!file) return;

        const statusEl = this.$id('wizard-restore-status');
        if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.style.background = 'rgba(0, 240, 255, 0.15)';
            statusEl.style.border = '1px solid var(--cyber-cyan)';
            statusEl.style.color = 'var(--cyber-cyan)';
            statusEl.innerHTML = `⏳ Importando <strong>${this.escapeHtml(file.name)}</strong>...`;
        }

        try {
            if (window.backupManager && window.backupManager.importBackupFile) {
                await window.backupManager.importBackupFile(file);
            } else {
                const text = await file.text();
                const json = JSON.parse(text);
                if (window.backupManager && window.backupManager.importBackupData) {
                    await window.backupManager.importBackupData(json);
                } else if (typeof db.importData === 'function') {
                    await db.importData(json);
                }
            }

            if (statusEl) {
                statusEl.style.background = 'rgba(57, 255, 20, 0.15)';
                statusEl.style.border = '1px solid var(--status-completed)';
                statusEl.style.color = 'var(--status-completed)';
                statusEl.innerHTML = `✅ Backup <strong>${this.escapeHtml(file.name)}</strong> restaurado correctamente.`;
            }
            if (window.app?.showToast) app.showToast('Copia de seguridad restaurada exitosamente', 'success');

            // Autocompletar datos del negocio si están disponibles
            try {
                const name = await db.getConfig('company_name');
                const el = this.$id('wiz-company-name');
                if (name && el) el.value = name;
                await this.updateFinalTitle();
            } catch (_) { /* noop */ }
        } catch (error) {
            console.error('Error al restaurar backup local:', error);
            if (statusEl) {
                statusEl.style.background = 'rgba(255, 0, 85, 0.15)';
                statusEl.style.border = '1px solid var(--status-rejected)';
                statusEl.style.color = 'var(--status-rejected)';
                statusEl.innerHTML = `❌ Error: ${this.escapeHtml(error.message)}`;
            }
            if (window.app?.showToast) app.showToast('Error al importar backup: ' + error.message, 'error');
        } finally {
            event.target.value = '';
        }
    }
}

// Global instance
var setupWizard = new SetupWizard();
window.setupWizard = setupWizard;
