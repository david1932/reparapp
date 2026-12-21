/**
 * Setup Wizard Module
 * Guides the user through initial configuration (Welcome -> License -> Shop Info -> Admin Account)
 */
class SetupWizard {
    constructor() {
        this.currentStep = 1;
        this.wizardPane = document.getElementById('setup-wizard-overlay');
        this.steps = document.querySelectorAll('.wizard-step');

        this.initForms();
    }

    initForms() {
        const shopForm = document.getElementById('wizard-form-shop');
        if (shopForm) {
            shopForm.onsubmit = (e) => {
                e.preventDefault();
                this.saveShopInfo();
            };
        }

        const prefsForm = document.getElementById('wizard-form-prefs');
        if (prefsForm) {
            prefsForm.onsubmit = (e) => {
                e.preventDefault();
                this.savePreferences();
            };
        }

        const adminForm = document.getElementById('wizard-form-admin');
        if (adminForm) {
            adminForm.onsubmit = (e) => {
                e.preventDefault();
                this.createFinalAdmin();
            };
        }

        const btnActivate = document.getElementById('btn-wizard-activate');
        if (btnActivate) {
            btnActivate.onclick = () => this.activateLicense();
        }
    }

    show() {
        this.wizardPane = document.getElementById('setup-wizard-overlay');
        if (this.wizardPane) {
            this.initForms();
            this.wizardPane.classList.add('active');
            this.wizardPane.style.setProperty('display', 'flex', 'important');
            this.wizardPane.style.setProperty('opacity', '1', 'important');
            this.wizardPane.style.setProperty('visibility', 'visible', 'important');
            this.wizardPane.style.setProperty('pointer-events', 'auto', 'important');
            this.wizardPane.style.setProperty('z-index', '99999', 'important');
            this.setStep(1);
        } else {
            console.error('Error: Elemento #setup-wizard-overlay no encontrado en el DOM');
            alert('Error: Elemento #setup-wizard-overlay no encontrado en el DOM');
        }
    }

    hide() {
        this.wizardPane = document.getElementById('setup-wizard-overlay');
        if (this.wizardPane) {
            this.wizardPane.classList.remove('active');
            this.wizardPane.style.setProperty('display', 'none', 'important');
            this.wizardPane.style.setProperty('opacity', '0', 'important');
            this.wizardPane.style.setProperty('visibility', 'hidden', 'important');
            this.wizardPane.style.setProperty('pointer-events', 'none', 'important');
        }
    }

    setStep(stepNumber) {
        this.currentStep = stepNumber;
        this.steps = Array.from(document.querySelectorAll('.wizard-step')); // Refresh list of steps
        this.steps.forEach(step => {
            const sNum = parseInt(step.dataset.step);
            step.style.display = (sNum === stepNumber) ? 'block' : 'none';
        });

        // If we are on Step 2 (License), display the HWID
        if (stepNumber === 2) {
            const fp = document.getElementById('wizard-lic-fingerprint');
            if (fp) {
                fp.innerText = window.licenseManager?.hwid || (window.api?.license?.getHwid ? 'Cargando HWID...' : 'C415D1B4F5646A57');
                if (window.api?.license?.getHwid) {
                    window.api.license.getHwid().then(h => { if (h) fp.innerText = h; });
                }
            }
        }
    }

    nextStep() {
        this.steps = Array.from(document.querySelectorAll('.wizard-step'));
        if (this.currentStep < this.steps.length) {
            this.setStep(this.currentStep + 1);
        }
    }

    prevStep() {
        if (this.currentStep > 1) {
            this.setStep(this.currentStep - 1);
        }
    }

    async activateLicense() {
        const nameInput = document.getElementById('wizard-lic-name');
        const keyInput = document.getElementById('wizard-lic-key');
        const errorMsg = document.getElementById('wizard-lic-error');
        const btnActivate = document.getElementById('btn-wizard-activate');

        const name = nameInput?.value?.trim() || nameInput?.placeholder || 'PROPIETARIO MASTER';
        const key = keyInput?.value?.trim() || keyInput?.placeholder || 'REDACTED_TENANT_KEY';

        if (btnActivate) {
            btnActivate.disabled = true;
            btnActivate.innerText = 'Verificando...';
        }

        try {
            const result = await window.licenseManager.activate(name, key);
            if (result.success) {
                if (errorMsg) errorMsg.style.display = 'none';
                app.showToast('¡Licencia activada correctamente!', 'success');
                this.nextStep();
            } else {
                btnActivate.disabled = false;
                btnActivate.innerText = 'Activar Licencia';
                if (errorMsg) {
                    errorMsg.innerText = result.error || 'Clave de licencia incorrecta.';
                    errorMsg.style.display = 'block';
                }
            }
        } catch (error) {
            console.error('Error activating license in wizard:', error);
            btnActivate.disabled = false;
            btnActivate.innerText = 'Activar Licencia';
            if (errorMsg) {
                errorMsg.innerText = 'Error de conexión con el servidor.';
                errorMsg.style.display = 'block';
            }
        }
    }

    async restoreFromDrive() {
        if (!window.settingsUI) {
            app.showToast('Módulo de ajustes no listo', 'warning');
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
            app.showToast('Error conectando con Google Drive: ' + e.message, 'error');
        }
    }

    triggerLocalFileImport() {
        const input = document.getElementById('wizard-backup-file-input');
        if (input) input.click();
    }

    async handleLocalFileSelected(event) {
        const file = event.target.files[0];
        if (!file) return;

        const statusEl = document.getElementById('wizard-restore-status');
        if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.style.background = 'rgba(0, 240, 255, 0.15)';
            statusEl.style.border = '1px solid var(--cyber-cyan)';
            statusEl.style.color = 'var(--cyber-cyan)';
            statusEl.innerHTML = `⏳ Importando <strong>${file.name}</strong>...`;
        }

        try {
            if (window.backupManager && window.backupManager.importBackupFile) {
                await window.backupManager.importBackupFile(file);
            } else {
                const text = await file.text();
                const json = JSON.parse(text);
                if (window.backupManager) {
                    await window.backupManager.importBackupData(json);
                } else {
                    await db.importData(json);
                }
            }

            if (statusEl) {
                statusEl.style.background = 'rgba(57, 255, 20, 0.15)';
                statusEl.style.border = '1px solid var(--status-completed)';
                statusEl.style.color = 'var(--status-completed)';
                statusEl.innerHTML = `✅ Backup <strong>${file.name}</strong> restaurado correctamente.`;
            }

            app.showToast('Copia de seguridad restaurada exitosamente', 'success');

            // Autocompletar datos del negocio si están disponibles
            const name = await db.getConfig('company_name');
            if (name) {
                const el = document.getElementById('wizard-shop-name');
                if (el) el.value = name;
            }

            setTimeout(() => this.nextStep(), 1500);

        } catch (error) {
            console.error('Error al restaurar backup local:', error);
            if (statusEl) {
                statusEl.style.background = 'rgba(255, 0, 85, 0.15)';
                statusEl.style.border = '1px solid var(--status-rejected)';
                statusEl.style.color = 'var(--status-rejected)';
                statusEl.innerHTML = `❌ Error: ${error.message}`;
            }
            app.showToast('Error al importar backup: ' + error.message, 'error');
        }
    }

    async saveShopInfo() {
        const name = document.getElementById('wizard-shop-name').value;
        const nif = document.getElementById('wizard-shop-nif').value;
        const address = document.getElementById('wizard-shop-address').value;
        const email = document.getElementById('wizard-shop-email')?.value || '';
        const phone = document.getElementById('wizard-shop-phone')?.value || '';

        try {
            await db.setConfig('company_name', name);
            if (nif) await db.setConfig('company_dni', nif);
            if (address) await db.setConfig('company_address', address);
            if (email) await db.setConfig('company_email', email);
            if (phone) await db.setConfig('company_phone', phone);

            app.showToast(i18n.t('toast_saved'), 'success');
            this.nextStep();
        } catch (error) {
            console.error('Error saving shop info:', error);
            app.showToast(i18n.t('toast_error'), 'error');
        }
    }

    async savePreferences() {
        const currency = document.getElementById('wizard-currency')?.value || '€';
        const taxRate = document.getElementById('wizard-tax-rate')?.value || '21';
        const printerSize = document.getElementById('wizard-printer-size')?.value || '80mm';

        try {
            await db.setConfig('currency_symbol', currency);
            await db.setConfig('default_tax_rate', taxRate);
            await db.setConfig('pos_printer_type', printerSize);

            app.showToast(i18n.t('toast_saved'), 'success');
            this.nextStep();
        } catch (error) {
            console.error('Error saving preferences:', error);
            app.showToast(i18n.t('toast_error'), 'error');
        }
    }

    async createFinalAdmin() {
        const nombre = document.getElementById('wizard-admin-name').value;
        const pin = document.getElementById('wizard-admin-pin').value;

        if (pin.length !== 4) {
            app.showToast(i18n.t('auth_error_pin_length'), 'warning');
            return;
        }

        try {
            // 1. Create the REAL admin
            const newAdmin = {
                id: db.generateUUID(),
                nombre: nombre,
                role: 'admin',
                pin: pin,
                fecha_creacion: db.getTimestamp()
            };
            await db.saveUser(newAdmin);

            // 2. Identify the rescue user "Jefe (Rescate)" to delete it
            const allUsers = await db.getAllUsers();
            const rescueUser = allUsers.find(u => u.nombre === 'Jefe (Rescate)' && u.pin === '1234');

            if (rescueUser) {
                await db.deleteUser(rescueUser.id);
            }

            app.showToast(i18n.t('wiz_finish_success'), 'success');

            // 3. Force Log Out and Refresh
            setTimeout(() => {
                localStorage.removeItem('employee_session');
                localStorage.removeItem('user_role');
                localStorage.removeItem('user_session');
                localStorage.removeItem('admin_session');
                window.location.reload();
            }, 1500);

        } catch (error) {
            console.error('Error in final setup:', error);
            app.showToast(i18n.t('toast_error'), 'error');
        }
    }
}

// Global instance
var setupWizard = new SetupWizard();
window.setupWizard = setupWizard;
