/**
 * Auth UI Module
 * Gestión de la interfaz de autenticación
 */

// Global function for tab switching
window.authSwitch = function (mode) {
    document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.auth-view').forEach(v => v.classList.remove('active-view'));

    if (mode === 'admin') {
        document.getElementById('tab-admin').classList.add('active');
        document.getElementById('view-admin').classList.add('active-view');
    } else {
        document.getElementById('tab-employee').classList.add('active');
        document.getElementById('view-employee').classList.add('active-view');
        // Reset PIN when switching
        /* Logic handled in UI class if needed */
    }
};

class AuthUI {
    constructor() {
        this.isLoginMode = true;
        this.currentPin = '';
    }

    /**
     * Actualiza el nombre y rol del usuario en el sidebar
     */
    updateCurrentUserDisplay(name, role) {
        const nameEl = document.getElementById('sidebar-user-name');
        const roleEl = document.getElementById('sidebar-user-role');
        const isAdmin = role === 'admin';
        const roleText = isAdmin ? '🛡️ Admin' : '🔧 Técnico';
        const cleanName = String(name || '').trim();
        const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
        const nameNorm = norm(cleanName);
        const roleAliases = isAdmin
            ? ['admin', 'administrador', 'administradora', 'jefe', 'jefa', 'gerente', 'owner']
            : ['tecnico', 'tecnica', 'empleado', 'empleada', 'trabajador', 'trabajadora'];
        const duplicateRole = !!nameNorm && (nameNorm === norm(roleText) || roleAliases.includes(nameNorm));
        if (nameEl) {
            nameEl.textContent = cleanName || '---';
            nameEl.style.display = duplicateRole ? 'none' : '';
        }
        if (roleEl) {
            roleEl.textContent = roleText;
            roleEl.className = 'user-badge-role';
            roleEl.classList.add(isAdmin ? 'role-admin' : 'role-tech');
        }
        // Legacy fallback
        const display = document.getElementById('current-user-display');
        if (display) {
            display.textContent = '';
            if (name) {
                const wrap = document.createElement('div');
                wrap.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;';
                const icon = document.createElement('span');
                icon.className = 'material-icons';
                icon.style.fontSize = '16px';
                icon.textContent = 'person';
                wrap.appendChild(icon);
                wrap.appendChild(document.createTextNode(String(name)));
                display.appendChild(wrap);
            }
        }
    }

    /**
     * Inicializa el módulo
     */
    async init() {
        // Listeners Jefe
        document.getElementById('auth-form-jefe')?.addEventListener('submit', (e) => this.handleAuthJefe(e));
        document.getElementById('btn-toggle-register')?.addEventListener('click', (e) => this.toggleMode(e));

        // Listeners Empleado (Keypad)
        // Listeners Empleado (Keypad) - Use mousedown for instant response
        document.querySelectorAll('.key').forEach(key => {
            const handleKey = (e) => {
                // Remove preventDefault to allow native active state / touch feedback
                // e.preventDefault(); 
                if (key.classList.contains('delete')) {
                    this.currentPin = this.currentPin.slice(0, -1);
                } else if (key.dataset.val) {
                    if (this.currentPin.length < 4) {
                        this.currentPin += key.dataset.val;
                    }
                }
                this.updatePinDisplay();

                // Visual feedback managed by CSS for raw speed
            };

            key.addEventListener('mousedown', handleKey);
            key.addEventListener('touchstart', handleKey, { passive: false });
        });

        // Listener PIN input invisible (para teclado físico)
        const pinInput = document.getElementById('auth-pin');
        if (pinInput) {
            pinInput.addEventListener('input', (e) => {
                this.currentPin = e.target.value.slice(0, 4);
                this.updatePinDisplay();
                e.target.value = ''; // Reset input so it doesn't show
            });
        }

        // Listener PIN Admin Offline
        const pinAdminInput = document.getElementById('auth-pin-admin');
        if (pinAdminInput) {
            pinAdminInput.addEventListener('input', (e) => {
                const val = e.target.value.replace(/\D/g, '').slice(0, 4);
                e.target.value = val;
                if (val.length === 4) {
                    this.currentPin = val;
                    this.handleAuthEmpleado(); // Reutilizamos lógica de PIN
                    e.target.value = ''; // Limpiar tras envío
                }
            });
        }

        document.getElementById('btn-auth-empleado')?.addEventListener('click', () => this.handleAuthEmpleado());

        // Biometric login
        document.getElementById('btn-biometric-login')?.addEventListener('click', () => this.handleBiometricLogin());

        // Verificar sesión al inicio
        await this.checkSession();
    }

    /**
     * Actualiza visualmente los puntos del PIN
     */
    updatePinDisplay() {
        const dots = document.querySelectorAll('.pin-dot');
        dots.forEach((dot, index) => {
            if (index < this.currentPin.length) {
                dot.classList.add('filled');
            } else {
                dot.classList.remove('filled');
            }
        });

        // Auto-submit if 4 digits
        if (this.currentPin.length === 4) {
            setTimeout(() => this.handleAuthEmpleado(), 50);
        }
    }

    /**
     * Verifica si hay sesión activa
     */
    async checkSession() {
        // 1. Verificar sesión de Empleado (Local) contrastando con la BD (evita manipular role en localStorage)
        const employeeSession = localStorage.getItem('employee_session');
        if (employeeSession) {
            try {
                const saved = JSON.parse(employeeSession);
                const all = await db.getAllUsers().catch(() => []);
                const fresh = all.find(u => (saved.id && u.id === saved.id) || (!saved.id && u.nombre === saved.nombre));
                const inactive = !fresh || fresh.activo === false || fresh.activo === 0 || fresh.activo === 'false';
                if (inactive) {
                    localStorage.removeItem('employee_session');
                    localStorage.removeItem('user_role');
                } else {
                    const safeUser = { id: fresh.id, nombre: fresh.nombre, role: fresh.role || 'employee' };
                    localStorage.setItem('employee_session', JSON.stringify(safeUser));
                    await navigation.setRole(safeUser.role);
                    this.updateCurrentUserDisplay(safeUser.nombre || 'Técnico', safeUser.role);
                    this.hideAuthScreen();
                    return true;
                }
            } catch (e) {
                console.error('Error validando sesión local:', e);
                localStorage.removeItem('employee_session');
            }
        }

        // 2. Verificar sesión de Jefe (Supabase)
        const session = await supabaseClient.getSession();
        if (session) {
            await navigation.setRole('admin');
            this.updateCurrentUserDisplay('Admin', 'admin');
            this.hideAuthScreen();
            await this.loadAndSyncCompanyProfile(session.user);
            return true;
        }

        this.showAuthScreen();
        // Si no existe ningún usuario (instalación nueva y wizard cerrado), reabrir el asistente
        try {
            const existingUsers = await db.getAllUsers();
            if (!existingUsers || existingUsers.length === 0) {
                setTimeout(() => { if (window.setupWizard) window.setupWizard.show(); }, 400);
            }
        } catch (_) { /* noop */ }
        setTimeout(async () => {
            const biometricBtn = document.getElementById('btn-biometric-login');
            if (biometricBtn && window.biometricAuth) {
                const enabled = await biometricAuth.isEnabled();
                biometricBtn.style.display = enabled ? 'block' : 'none';
            }
        }, 500);
        return false;
    }

    /**
     * Sincroniza y rellena los datos de empresa desde la cuenta de Supabase,
     * sucursal central y licencia.
     */
    async loadAndSyncCompanyProfile(authUser = null) {
        try {
            if (!authUser && window.supabaseClient) {
                authUser = await window.supabaseClient.getUser().catch(() => null);
            }

            // Enlazar licencia de pago con la cuenta (servidor -> usuarios.licencia_key)
            try {
                if (window.licenseManager && window.licenseManager.linkWithServer) {
                    await window.licenseManager.linkWithServer();
                }
            } catch (_) {}

            const meta = authUser?.user_metadata || {};
            const loginEmail = authUser?.email || document.getElementById('auth-email-jefe')?.value || '';

            let companyName = await db.getConfig('company_name');
            let companyLegalName = await db.getConfig('company_legal_name');
            let companyTaxId = await db.getConfig('company_dni');
            let companyAddress = await db.getConfig('company_address');
            let companyPhone = await db.getConfig('company_phone');
            let companyEmail = await db.getConfig('company_email');
            let companyIae = await db.getConfig('company_iae_codes');

            // Consultar sucursales desde Supabase para obtener información de la tienda/central
            let centralBranch = null;
            try {
                let licenseKey = '';
                try {
                    if (window.supabaseClient?.getTenantKey) licenseKey = await window.supabaseClient.getTenantKey();
                } catch (_) {}
                if (!licenseKey && window.licenseManager && window.licenseManager.licenseData) {
                    licenseKey = window.licenseManager.licenseData.licenseKey || '';
                }
                if (window.supabaseClient && window.supabaseClient.checkConfiguration()) {
                    const serverSucursales = await window.supabaseClient.getSucursales(licenseKey).catch(() => []);
                    if (Array.isArray(serverSucursales) && serverSucursales.length > 0) {
                        const validSucursales = serverSucursales.filter(s => s.id !== 'default' && (s.titular || s.cif || s.direccion || s.telefono || (s.nombre && s.nombre !== 'Sucursal Central')));
                        centralBranch = validSucursales.find(s => s.esCentral) 
                                     || validSucursales.find(s => s.id === 'df0e8586-0ee4-4f93-8f06-d3dd3fd1a29e' || s.nombre === 'REPARAL0') 
                                     || validSucursales[0] 
                                     || serverSucursales.find(s => s.esCentral) 
                                     || serverSucursales[0];
                    }
                }
            } catch (e) {
                console.warn('Could not fetch sucursales for profile:', e);
            }

            // 1. Email de Empresa
            const targetEmail = centralBranch?.email || meta.company_email || meta.email || loginEmail;
            if (targetEmail && (!companyEmail || companyEmail.includes('@ejemplo.com') || companyEmail === '')) {
                await db.setConfig('company_email', targetEmail);
            }

            // 2. Nombre comercial / tienda
            const targetName = centralBranch?.nombre || meta.company_name || meta.nombre_empresa || meta.store_name || window.licenseManager?.licenseData?.clientName;
            if (targetName && (!companyName || companyName === 'Mi Tienda' || companyName === 'Sucursal Central' || companyName === '')) {
                await db.setConfig('company_name', targetName);
            }

            // 3. Razón social / Nombre legal (titular)
            const targetLegalName = centralBranch?.titular || centralBranch?.razon_social || meta.company_legal_name || meta.razon_social || meta.full_name || meta.nombre;
            if (targetLegalName && (!companyLegalName || companyLegalName === '')) {
                await db.setConfig('company_legal_name', targetLegalName);
            }

            // 4. NIF / CIF / DNI
            const targetTaxId = centralBranch?.cif || centralBranch?.nif || meta.company_dni || meta.cif || meta.nif || meta.dni;
            if (targetTaxId && (!companyTaxId || companyTaxId === '')) {
                await db.setConfig('company_dni', targetTaxId);
            }

            // 5. Dirección
            const targetAddress = centralBranch?.direccion || meta.company_address || meta.direccion;
            if (targetAddress && (!companyAddress || companyAddress === '')) {
                await db.setConfig('company_address', targetAddress);
            }

            // 6. Teléfono
            const targetPhone = centralBranch?.telefono || meta.company_phone || meta.telefono;
            if (targetPhone && (!companyPhone || companyPhone === '')) {
                await db.setConfig('company_phone', targetPhone);
            }

            // 7. Códigos IAE
            const targetIae = centralBranch?.iae || meta.company_iae_codes || meta.iae;
            if (targetIae && (!companyIae || companyIae === '')) {
                await db.setConfig('company_iae_codes', targetIae);
            }

            // Recargar ajustes si la UI de settings está disponible
            if (window.settingsUI) {
                await window.settingsUI.loadSettings();
            }
        } catch (err) {
            console.error('Error auto-populating company profile:', err);
        }
    }

    async handleBiometricLogin() {
        if (!window.biometricAuth) return;
        const btn = document.getElementById('btn-biometric-login');
        if (btn) { btn.disabled = true; btn.textContent = 'Verificando...'; }

        try {
            const verified = await biometricAuth.verify();
            if (verified) {
                app.showToast('Acceso biométrico exitoso', 'success');
                localStorage.setItem('employee_session', JSON.stringify({ nombre: 'Técnico', role: 'employee' }));
                await navigation.setRole('employee');
                this.updateCurrentUserDisplay('Técnico', 'employee');
                this.hideAuthScreen();
            } else {
                app.showToast('Verificación biométrica fallida', 'error');
            }
        } catch (e) {
            app.showToast('Error biométrico: ' + e.message, 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<span class="material-icons" style="font-size:20px; vertical-align:middle;">fingerprint</span> Acceder con huella'; }
        }
    }

    /**
     * Muestra la pantalla de autenticación
     */
    showAuthScreen() {
        const screen = document.getElementById('auth-screen');
        if (screen) {
            screen.classList.add('active');
            // Forzar el foco en el email del Jefe tras un pequeño delay
            setTimeout(() => {
                const emailInput = document.getElementById('auth-email-jefe');
                if (emailInput) {
                    emailInput.focus();
                    emailInput.select();
                }
            }, 800);
        }
    }

    /**
     * Oculta la pantalla de autenticación
     */
    hideAuthScreen() {
        const screen = document.getElementById('auth-screen');
        if (screen) screen.classList.remove('active');
    }

    /**
     * Alterna entre Login y Registro (Jefe)
     */
    toggleMode(e) {
        if (e && e.preventDefault) e.preventDefault();
        this.isLoginMode = !this.isLoginMode;

        // Selectors updated for Single Card Layout
        const title = document.querySelector('#view-admin .auth-brand');
        const subtitle = document.querySelector('#view-admin .auth-subtitle');
        const btnSubmit = document.querySelector('#auth-form-jefe .btn-auth-primary');
        const toggleBtn = document.getElementById('btn-toggle-register');

        if (this.isLoginMode) {
            if (title) title.textContent = i18n.t('auth_admin_title') || 'BIENVENIDO';
            if (subtitle) subtitle.textContent = i18n.t('auth_admin_subtitle') || 'Inicia sesión para gestionar';
            if (btnSubmit) btnSubmit.textContent = i18n.t('auth_login_admin') || 'ENTRAR';
            if (toggleBtn) toggleBtn.textContent = i18n.t('auth_register_link') || 'Crear cuenta';
        } else {
            if (title) title.textContent = i18n.t('auth_create_account') || 'REGISTRO';
            if (subtitle) subtitle.textContent = i18n.t('auth_register_subtitle') || 'Crea tu cuenta de administrador';
            if (btnSubmit) btnSubmit.textContent = i18n.t('auth_create_account') || 'REGISTRARME';
            if (toggleBtn) toggleBtn.textContent = i18n.t('auth_login_link') || 'Ya tengo cuenta';
        }

        // Foco al cambiar de modo
        setTimeout(() => document.getElementById('auth-email-jefe')?.focus(), 100);
    }

    /**
     * Maneja el login del Jefe
     */
    async handleAuthJefe(e) {
        if (e && e.preventDefault) e.preventDefault();
        const email = document.getElementById('auth-email-jefe').value;
        const password = document.getElementById('auth-password-jefe').value;
        const errorDiv = document.getElementById('auth-error-jefe');
        const btn = document.querySelector('#auth-form-jefe button[type="submit"]');

        errorDiv.style.display = 'none';
        if (btn) btn.disabled = true;

        try {
            if (this.isLoginMode) {
                const authData = await supabaseClient.signIn(email, password);
                await navigation.setRole('admin');
                this.updateCurrentUserDisplay('Admin', 'admin');
                
                // Rellenar datos de empresa automáticamente desde la sesión, metadata y sucursal
                await this.loadAndSyncCompanyProfile(authData?.user || authData);

                app.showToast(i18n.t('auth_welcome_admin'), 'success');
                this.hideAuthScreen();

                // Ejecutar sincronización en segundo plano y recargar la UI de ajustes
                if (window.syncManager && window.syncManager.isAvailable()) {
                    window.syncManager.sync().then(async () => {
                        await this.loadAndSyncCompanyProfile(authData?.user || authData);
                        if (window.settingsUI) await window.settingsUI.loadSettings();
                        if (window.sucursalesUI) await window.sucursalesUI.init();
                    }).catch(err => console.error('Post-login sync error:', err));
                }
            } else {
                await supabaseClient.signUp(email, password);
                try { if (window.licenseManager && window.licenseManager.linkWithServer) await window.licenseManager.linkWithServer(); } catch (_) {}
                app.showToast(i18n.t('auth_account_created'), 'success');
                this.toggleMode();
            }
        } catch (error) {
            errorDiv.style.display = 'block';
            errorDiv.textContent = error.message;
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    /**
     * Maneja el login del Empleado (PIN)
     */
    async handleAuthEmpleado() {
        if (this.currentPin.length < 4) return;

        const errorDiv = document.getElementById('auth-error-empleado');
        errorDiv.style.display = 'none';

        try {
            const user = await db.verifyPin(this.currentPin);
            if (user) {
                app.showToast(i18n.t('auth_welcome_user', { name: user.nombre }), 'success');
                const { pin: _pin, ...safeUser } = user;
                localStorage.setItem('employee_session', JSON.stringify(safeUser));
                await navigation.setRole(user.role || 'employee');
                this.updateCurrentUserDisplay(user.nombre);
                this.hideAuthScreen();
                this.currentPin = '';
                this.updatePinDisplay();
                // Abrir el wizard de configuración inicial con el usuario de rescate
                if (user.nombre === 'Jefe (Rescate)' && window.app?.checkSetupWizard) {
                    window.app.checkSetupWizard();
                }
            } else {
                errorDiv.style.display = 'block';
                errorDiv.textContent = i18n.t('auth_error_pin');
                this.currentPin = '';
                this.updatePinDisplay();
            }
        } catch (error) {
            console.error('Verify PIN error:', error);
            errorDiv.style.display = 'block';
            errorDiv.textContent = i18n.t('err_verify_pin');
        }
    }

    /**
     * Cierra la sesión
     */
    handleLogout() {
        app.showConfirm(
            i18n.t('auth_logout_confirm_title'),
            i18n.t('auth_logout_confirm_msg'),
            async () => {
                try {
                    // Limpiar sesión Cloud si existe para que puedan cambiar de cuenta/correo
                    if (window.supabaseClient) {
                        try { await window.supabaseClient.signOut(); } catch (e) {}
                    }

                    // Limpiar storage local
                    localStorage.removeItem('employee_session');
                    localStorage.removeItem('user_role');
                    sessionStorage.removeItem('app_unlocked');

                    app.showToast('Sesión cerrada correctamente', 'success');

                    // Pequeña pausa para que se vea el toast antes de recargar
                    setTimeout(() => window.location.reload(), 1000);
                } catch (error) {
                    console.error('Logout error:', error);
                    app.showToast('Error al cerrar sesión', 'error');
                }
            }
        );
    }
}

// Inicializar
// Inicializar
// Inicializar
const authUI = new AuthUI();
window.authUI = authUI;
