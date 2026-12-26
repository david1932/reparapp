/**
 * Navigation Module
 * Control de navegación entre vistas
 */

class Navigation {
    constructor() {
        this.currentView = 'dashboard';
        this.views = ['dashboard', 'clientes', 'reparaciones', 'facturas', 'inventory', 'settings', 'gestor', 'citas', 'pos', 'caja', 'reparaciones-listas', 'proveedores', 'caja-historico', 'ventas-historial', 'stats', 'cliente-detalle', 'recordatorios', 'presupuestos', 'reclamaciones', 'ia', 'insights', 'sync-center'];
        this.userRole = 'employee'; // Por defecto restringido
    }

    /**
     * Inicializa la navegación
     */
    async init() {
        // Cargar rol de la sesión actual
        const savedRole = localStorage.getItem('user_role');
        if (savedRole) {
            this.userRole = savedRole;
        }

        // Aplicar permisos iniciales
        this.applyPermissions();

        // Info icon click handlers
        this.initInfoIcons();

        // Event listeners para nav items
        document.querySelectorAll('.nav-item').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const view = item.dataset.view;

                // Verificar si tiene permiso para esta vista
                if (!this.hasPermission(view)) {
                    app.showToast(i18n.t('toast_no_permission'), 'error');
                    return;
                }

                if (view) {
                    this.navigateTo(view);
                }
            });
        });
    }

    /**
     * Inicializa los iconos de información en la navegación
     */
    initInfoIcons() {
        document.querySelectorAll('.nav-info-icon').forEach(icon => {
            icon.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                const view = icon.dataset.view;
                const count = await this._getViewCount(view);
                this._showCountPopup(icon, view, count);
            });
        });
        // Cerrar popup al hacer clic fuera
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.nav-info-popup') && !e.target.closest('.nav-info-icon')) {
                document.querySelectorAll('.nav-info-popup').forEach(p => p.remove());
            }
        });
    }

    async _getViewCount(viewName) {
        try {
            switch (viewName) {
                case 'clientes': {
                    const data = await db.getAllClientes();
                    return data.length;
                }
                case 'reparaciones': {
                    const data = await db.getAllReparaciones();
                    return data.length;
                }
                case 'facturas': {
                    const data = await db.getAllFacturas();
                    return data.length;
                }
                case 'inventory': {
                    const data = await db.getAllProducts();
                    return data.length;
                }
                default:
                    return 0;
            }
        } catch (err) {
            console.error('Error getting count for', viewName, err);
            return '?';
        }
    }

    _showCountPopup(icon, viewName, count) {
        // Remove any existing popups
        document.querySelectorAll('.nav-info-popup').forEach(p => p.remove());

        const labels = {
            clientes: 'Clientes',
            reparaciones: 'Reparaciones',
            facturas: 'Facturas',
            inventory: 'Productos'
        };

        const popup = document.createElement('div');
        popup.className = 'nav-info-popup';
        popup.innerHTML = `<strong>${labels[viewName] || viewName}:</strong> ${count}`;
        document.body.appendChild(popup);

        // Position near the icon
        const rect = icon.getBoundingClientRect();
        popup.style.position = 'fixed';
        popup.style.left = (rect.left - 10) + 'px';
        popup.style.top = (rect.bottom + 4) + 'px';
        popup.style.background = 'var(--card-bg, #1e1e2e)';
        popup.style.color = 'var(--text-primary, #e0e0e0)';
        popup.style.padding = '6px 12px';
        popup.style.borderRadius = '6px';
        popup.style.fontSize = '0.85rem';
        popup.style.boxShadow = '0 4px 12px rgba(0,0,0,0.3)';
        popup.style.border = '1px solid var(--border-color, rgba(255,255,255,0.1))';
        popup.style.zIndex = '9999';
        popup.style.whiteSpace = 'nowrap';
        popup.style.pointerEvents = 'none';
    }

    /**
     * Verifica si el usuario tiene permiso para una vista
     */
    hasPermission(viewName) {
        // Soporte para Administradores Reales y Usuario de Rescate
        const savedRole = localStorage.getItem('user_role');
        const role = String(this.userRole || savedRole || 'admin').toLowerCase();
        if (role === 'admin' || role === 'jefe' || role === 'owner' || role === 'administrador') return true;

        // Bypass especial para el usuario de rescate inicial o sesión activa
        const employeeSession = localStorage.getItem('employee_session');
        if (employeeSession) {
            try {
                const user = JSON.parse(employeeSession);
                if (user.nombre === 'Jefe (Rescate)' || user.role === 'admin' || user.role === 'jefe') return true;
            } catch (e) { }
        }

        // Vistas restringidas para empleados estándar sin permisos elevados
        const restricted = ['settings', 'gestor'];
        return !restricted.includes(viewName);
    }

    /**
     * Aplica restricciones visuales según el rol
     */
    applyPermissions() {

        // Ocultar nav items prohibidos
        document.querySelectorAll('.nav-item').forEach(item => {
            const view = item.dataset.view;
            if (!this.hasPermission(view)) {
                item.style.display = 'none';
            } else {
                item.style.display = 'flex';
            }
        });

        // Si estamos en una vista prohibida, volver al dashboard
        if (!this.hasPermission(this.currentView)) {
            this.navigateTo('dashboard');
        }
    }

    /**
     * Cambia el rol del usuario (tras login)
     */
    async setRole(role) {
        this.userRole = role;
        localStorage.setItem('user_role', role);
        this.applyPermissions();
    }

    /**
     * Navega a una vista específica
     */
    navigateTo(viewName, params = null) {
        if (viewName === 'insights') {
            this.navigateTo('stats');
            setTimeout(() => { if (window.statsUI) window.statsUI.switchStatsTab('insights'); }, 120);
            return;
        }
        if (!this.views.includes(viewName)) {
            console.error(`View '${viewName}' not found`);
            return;
        }

        // Actualizar nav items
        document.querySelectorAll('.nav-item').forEach(item => {
            if (item.dataset.view === viewName) {
                item.classList.add('active');
            } else {
                item.classList.remove('active');
            }
        });

        // Mostrar vista correspondiente
        document.querySelectorAll('.view').forEach(view => {
            view.classList.remove('active');
        });

        const targetView = document.getElementById(`view-${viewName}`);
        if (targetView) {
            targetView.classList.add('active');
        }

        this.currentView = viewName;

        // Refrescar datos de la vista
        try {
            this.refreshView(viewName, params);
        } catch (err) {
            console.error(`Error refreshing view '${viewName}':`, err);
        }

        // Resetear settings tabs al entrar
        if (viewName === 'settings' && window.settingsUI) {
            window.settingsUI.switchTab('tab-empresa');
        }
    }

    /**
     * Refresca los datos de una vista
     */
    refreshView(viewName, params = null) {
        switch (viewName) {
            case 'dashboard':
                if (typeof dashboardUI !== 'undefined') {
                    dashboardUI.render();
                }
                break;
            case 'clientes':
                if (typeof clientsUI !== 'undefined') {
                    clientsUI.render();
                }
                break;
            case 'reparaciones':
                if (typeof repairsUI !== 'undefined') {
                    repairsUI.render(params);
                }
                break;
            case 'facturas':
                if (typeof invoicesUI !== 'undefined') {
                    invoicesUI.render(params);
                }
                break;
            case 'inventory':
                if (typeof inventoryUI !== 'undefined') {
                    inventoryUI.render();
                }
                break;
            case 'citas':
                if (typeof appointmentsUI !== 'undefined') {
                    appointmentsUI.render();
                }
                break;
            case 'settings':
                // No necesita render explícito, pero podríamos recargar configs
                if (window.settingsUI) {
                    window.settingsUI.loadSettings();
                }
                break;
            case 'proveedores':
                if (typeof providersUI !== 'undefined') {
                    providersUI.render();
                }
                break;
            case 'pos':
                if (typeof posUI !== 'undefined') {
                    posUI.renderProducts();
                }
                break;
            case 'gestor':
                if (typeof managerUI !== 'undefined') {
                    managerUI.init();
                }
                break;
            case 'reparaciones-listas':
                if (window.reparacionesListasUI) window.reparacionesListasUI.render();
                break;
            case 'caja':
                if (window.cajaVivaUI) window.cajaVivaUI.render();
                break;
            case 'sync-center':
                if (window.syncCenterUI) window.syncCenterUI.render();
                break;
            case 'caja-historico':
                if (typeof cajaHistoricoUI !== 'undefined') {
                    cajaHistoricoUI.render();
                }
                break;
            case 'ventas-historial':
                if (window.ventasHistorialUI) window.ventasHistorialUI.render();
                break;
            case 'reclamaciones':
                if (window.rmaUI) {
                    window.rmaUI.render();
                } else if (typeof reclamacionesUI !== 'undefined') {
                    reclamacionesUI.render();
                }
                break;
            case 'ia':
                if (window.aiUI && typeof window.aiUI.render === 'function') window.aiUI.render();
                break;
            case 'insights':
                if (typeof statsUI !== 'undefined') {
                    statsUI.renderFullPage();
                    setTimeout(() => statsUI.switchStatsTab('insights'), 120);
                }
                break;
            case 'presupuestos':
                if (typeof budgetsUI !== 'undefined') {
                    budgetsUI.render();
                }
                break;
            case 'recordatorios':
                if (typeof recordatoriosUI !== 'undefined') {
                    recordatoriosUI.render();
                }
                break;
            case 'cliente-detalle':
                if (typeof clienteDetalleUI !== 'undefined') {
                    const clienteId = params?.clienteId;
                    if (clienteId) {
                        clienteDetalleUI.showCliente(clienteId);
                    }
                }
                break;
            case 'stats':
                if (typeof statsUI !== 'undefined') {
                    statsUI.renderFullPage();
                }
                break;
        }
    }

    /**
     * Obtiene la vista actual
     */
    getCurrentView() {
        return this.currentView;
    }
}

// Instancia global
const navigation = new Navigation();
