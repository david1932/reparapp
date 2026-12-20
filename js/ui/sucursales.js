/**
 * Sucursales UI Module
 * Gestión de sucursales (multisitio)
 */
class SucursalesUI {
    constructor() {
        this.selectedSucursalId = 'default';
        this._initModalListeners();
    }

    _initModalListeners() {
        document.querySelectorAll('[data-close-modal="modal-sucursales"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeModal());
        });
    }

    async init() {
        // Descargar sucursales desde Supabase para que el selector se muestre
        try {
            const supabaseAvailable = window.supabaseClient && window.supabaseClient.checkConfiguration();
            if (supabaseAvailable) {
                let licenseKey = '';
                if (window.licenseManager && window.licenseManager.licenseData) {
                    licenseKey = window.licenseManager.licenseData.licenseKey || '';
                }
                if (licenseKey === 'REDACTED_OWNER_TOKEN') {
                    licenseKey = 'REDACTED_TENANT_KEY';
                }
                if (licenseKey) {
                    const serverSucursales = await window.supabaseClient.getSucursales(licenseKey);
                    if (serverSucursales && serverSucursales.length > 0) {
                        for (const s of serverSucursales) {
                            const local = await db.getSucursal(s.id);
                            if (!local || local.nombre !== s.nombre || local.direccion !== s.direccion || local.telefono !== s.telefono || local.titular !== s.titular || local.cif !== s.cif) {
                                // Guardar directamente sin trigger de sync
                                const data = {
                                    id: s.id,
                                    nombre: s.nombre,
                                    direccion: s.direccion || '',
                                    telefono: s.telefono || '',
                                    titular: s.titular || '',
                                    cif: s.cif || '',
                                    iae: s.iae || '',
                                    email: s.email || '',
                                    esCentral: local ? local.esCentral : (s.id === 'df0e8586-0ee4-4f93-8f06-d3dd3fd1a29e' || s.nombre === 'REPARAL0'),
                                    deleted: 0,
                                    ultima_modificacion: Date.now()
                                };
                                if (!db.db) await db.init();
                                await new Promise((resolve, reject) => {
                                    const transaction = db.db.transaction(['sucursales'], 'readwrite');
                                    const store = transaction.objectStore('sucursales');
                                    const request = store.put(data);
                                    request.onsuccess = () => resolve();
                                    request.onerror = () => reject(request.error);
                                });
                            }
                        }
                    }
                }
            }
        } catch (e) {
            console.warn('SucursalesUI: Error downloading branches from Supabase:', e);
        }

        this.selectedSucursalId = await db.getSelectedSucursalId();
        this.renderBranchSwitcher();
    }

    /**
     * Renderiza el selector de sucursales en el sidebar
     */
    async renderBranchSwitcher() {
        const container = document.getElementById('branch-switcher');
        if (!container) return;

        const sucursales = await db.getAllSucursales();
        if (sucursales.length === 0) {
            container.style.display = 'none';
            return;
        }
        container.style.display = 'inline-block';

        const validIds = sucursales.map(s => s.id);
        if (!validIds.includes(this.selectedSucursalId) && this.selectedSucursalId !== 'all') {
            const main = sucursales.find(s => s.esCentral) || sucursales[0];
            this.selectedSucursalId = main ? main.id : 'all';
            await db.setSelectedSucursalId(this.selectedSucursalId);
        }

        const hasMultiple = sucursales.length > 1;

        container.innerHTML = `
            <select id="branch-select" class="form-select" style="width:auto; min-width:160px; display:inline-block; font-size:0.85rem; padding:6px 12px; background:var(--bg-card); color:var(--text-primary); border:1px solid var(--border-color); border-radius:8px; cursor:pointer;">
                ${hasMultiple ? `<option value="all" ${this.selectedSucursalId === 'all' ? 'selected' : ''}>🌐 Todas las sucursales</option>` : ''}
                ${sucursales.map(s => `
                    <option value="${s.id}" ${s.id === this.selectedSucursalId ? 'selected' : ''}>
                        ${s.esCentral ? '🏢 ' : '🏪 '}${s.nombre}
                    </option>
                `).join('')}
            </select>
        `;

        document.getElementById('branch-select')?.addEventListener('change', (e) => {
            this.selectSucursal(e.target.value);
        });
    }

    /**
     * Selecciona una sucursal y refresca la UI (incluyendo Datos de Empresa y Configuración Fiscal)
     */
    async selectSucursal(id) {
        this.selectedSucursalId = id;
        await db.setSelectedSucursalId(id);
        if (id && id !== 'all' && id !== 'default') {
            await db.saveConfig('sucursal_id', id);
        }

        // Cargar los datos de empresa y fiscales específicos de la sucursal seleccionada
        try {
            let sucursal = null;
            if (id === 'all') {
                const sucursales = await db.getAllSucursales();
                sucursal = sucursales.find(s => s.esCentral) || sucursales[0];
            } else {
                sucursal = await db.getSucursal(id);
            }

            if (sucursal) {
                if (sucursal.nombre) await db.saveConfig('company_name', sucursal.nombre);
                if (sucursal.titular || sucursal.razon_social) await db.saveConfig('company_legal_name', sucursal.titular || sucursal.razon_social);
                if (sucursal.cif || sucursal.nif) await db.saveConfig('company_dni', sucursal.cif || sucursal.nif);
                if (sucursal.direccion) await db.saveConfig('company_address', sucursal.direccion);
                if (sucursal.telefono) await db.saveConfig('company_phone', sucursal.telefono);
                if (sucursal.email) await db.saveConfig('company_email', sucursal.email);
                if (sucursal.iae) await db.saveConfig('company_iae_codes', sucursal.iae);
                if (sucursal.tax_iva) await db.saveConfig('tax_iva', sucursal.tax_iva);
                if (sucursal.tax_irpf) await db.saveConfig('tax_irpf', sucursal.tax_irpf);
                if (sucursal.verifactu_enabled !== undefined) await db.saveConfig('tax_alerts_enabled', sucursal.verifactu_enabled);

                // Recargar el formulario de Ajustes
                if (window.settingsUI) {
                    await window.settingsUI.loadSettings();
                }
            }
        } catch (err) {
            console.error('Error updating company data on sucursal switch:', err);
        }

        app.showToast(i18n.t('suc_changed') || 'Sucursal cambiada', 'success');
        // Migrar datos default si es necesario
        await db.migrateDefaultSucursal(id);
        // Refrescar toda la app
        if (window.repairsUI) window.repairsUI.render();
        if (window.clientsUI) window.clientsUI.render();
        if (window.invoicesUI) window.invoicesUI.render();
        if (window.inventoryUI) window.inventoryUI.render();
        if (window.managerUI) window.managerUI.renderDashboard();
        app.renderDashboard();
    }

    /**
     * Obtiene la sucursal actualmente seleccionada
     */
    getSelectedId() {
        return this.selectedSucursalId;
    }

    /**
     * Filtra datos por la sucursal seleccionada
     */
    filterByBranch(data) {
        if (!data || !Array.isArray(data)) return data;
        const currentId = this.selectedSucursalId;
        if (!currentId || currentId === 'all' || currentId === 'default') return data;
        return data.filter(item => {
            const itemBranch = item.sucursal_id || item.sucursalId;
            if (!itemBranch || itemBranch === 'default') return true;
            return itemBranch === currentId;
        });
    }

    /**
     * Abre el modal de sucursales y renderiza la lista
     */
    async openModal() {
        const modal = document.getElementById('modal-sucursales');
        if (!modal) return;
        const container = document.getElementById('sucursales-modal-content');
        if (!container) return;

        const sucursales = await db.getAllSucursales();

        let listHtml = '';
        if (sucursales.length === 0) {
            listHtml = '<p class="text-muted" style="text-align:center; padding:20px;">No hay sucursales configuradas</p>';
        } else {
            listHtml = sucursales.map(s => `
                <div class="sucursal-card" style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 8px 14px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
                    <div style="flex: 1;">
                        <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px;">
                            <span style="font-size: 1rem;">${s.esCentral ? '🏢' : '🏪'}</span>
                            <strong style="color: var(--text-primary); font-size: 0.88rem;">${s.nombre}</strong>
                            ${s.esCentral ? '<span class="badge badge-primary" style="font-size: 0.65rem; padding: 2px 6px; background: var(--electric-purple);">Central</span>' : ''}
                        </div>
                        ${s.direccion ? `<p style="margin: 1px 0; font-size: 0.75rem; color: var(--text-secondary);">📍 ${s.direccion}</p>` : ''}
                        ${s.telefono ? `<p style="margin: 1px 0; font-size: 0.75rem; color: var(--text-secondary);">📞 ${s.telefono}</p>` : ''}
                    </div>
                    <div style="display: flex; gap: 8px;">
                        <button class="btn btn-sm btn-secondary" onclick="window.sucursalesUI.openSucursalModal('${s.id}')" title="Editar">✏️</button>
                        ${!s.esCentral ? `<button class="btn btn-sm btn-danger" onclick="window.sucursalesUI.deleteSucursal('${s.id}')" title="Eliminar">🗑️</button>` : ''}
                    </div>
                </div>
            `).join('');
        }

        container.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px dashed var(--border-color);">
                <span style="font-size: 0.9rem; font-weight: 600; color: var(--text-primary);">Lista de Sucursales</span>
                <button class="btn btn-primary btn-sm" onclick="window.sucursalesUI.openSucursalModal()" style="display: flex; align-items: center; gap: 6px; padding: 6px 12px; font-size: 0.8rem; border-radius: 8px; background: var(--electric-cyan); border: none; color: #000; font-weight: bold; cursor: pointer;">
                    ➕ Nueva Sucursal
                </button>
            </div>
            <div id="sucursal-form-container" style="display:none; margin-bottom: 12px; padding: 12px; background: var(--bg-primary); border: 1px solid var(--border-color); border-radius: 8px;"></div>
            <div class="sucursales-cards-container">
                ${listHtml}
            </div>
        `;

        modal.classList.add('active');
    }

    closeModal() {
        const modal = document.getElementById('modal-sucursales');
        if (modal) modal.classList.remove('active');
    }

    /**
     * Renderiza la lista de sucursales en el modal (por si se llama desde CRUD)
     */
    async renderSucursalesList() {
        const modal = document.getElementById('modal-sucursales');
        if (modal && modal.classList.contains('active')) {
            const container = document.getElementById('sucursales-modal-content');
            if (container) {
                const sucursales = await db.getAllSucursales();
                let listHtml = '';
                if (sucursales.length === 0) {
                    listHtml = '<p class="text-muted" style="text-align:center; padding:20px;">No hay sucursales configuradas</p>';
                } else {
                    listHtml = sucursales.map(s => `
                        <div class="sucursal-card" style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 8px 14px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
                            <div style="flex: 1;">
                                <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px;">
                                    <span style="font-size: 1rem;">${s.esCentral ? '🏢' : '🏪'}</span>
                                    <strong style="color: var(--text-primary); font-size: 0.88rem;">${s.nombre}</strong>
                                    ${s.esCentral ? '<span class="badge badge-primary" style="font-size: 0.65rem; padding: 2px 6px; background: var(--electric-purple);">Central</span>' : ''}
                                </div>
                                ${s.direccion ? `<p style="margin: 1px 0; font-size: 0.75rem; color: var(--text-secondary);">📍 ${s.direccion}</p>` : ''}
                                ${s.telefono ? `<p style="margin: 1px 0; font-size: 0.75rem; color: var(--text-secondary);">📞 ${s.telefono}</p>` : ''}
                            </div>
                            <div style="display: flex; gap: 8px;">
                                <button class="btn btn-sm btn-secondary" onclick="window.sucursalesUI.openSucursalModal('${s.id}')" title="Editar">✏️</button>
                                ${!s.esCentral ? `<button class="btn btn-sm btn-danger" onclick="window.sucursalesUI.deleteSucursal('${s.id}')" title="Eliminar">🗑️</button>` : ''}
                            </div>
                        </div>
                    `).join('');
                }
                container.innerHTML = `
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px dashed var(--border-color);">
                        <span style="font-size: 0.9rem; font-weight: 600; color: var(--text-primary);">Lista de Sucursales</span>
                        <button class="btn btn-primary btn-sm" onclick="window.sucursalesUI.openSucursalModal()" style="display: flex; align-items: center; gap: 6px; padding: 6px 12px; font-size: 0.8rem; border-radius: 8px; background: var(--electric-cyan); border: none; color: #000; font-weight: bold; cursor: pointer;">
                            ➕ Nueva Sucursal
                        </button>
                    </div>
                    <div id="sucursal-form-container" style="display:none; margin-bottom: 12px; padding: 12px; background: var(--bg-primary); border: 1px solid var(--border-color); border-radius: 8px;"></div>
                    <div class="sucursales-cards-container">
                        ${listHtml}
                    </div>
                `;
            }
        }
    }

    /**
     * Alias para abrir el modal / formulario de sucursal
     */
    openSucursalModal(id = null) {
        return this.showForm(id);
    }

    /**
     * Muestra el formulario embebido para crear/editar sucursal
     */
    async showForm(id = null) {
        try {
            const formContainer = document.getElementById('sucursal-form-container');
            if (!formContainer) return;

            let sucursal = null;
            if (id) sucursal = await db.getSucursal(id);

            formContainer.innerHTML = `
                <h4 style="margin: 0 0 10px 0; color: var(--cyber-cyan); font-size: 0.88rem; display: flex; align-items: center; gap: 6px;">
                    ${sucursal ? '✏️ Editar Sucursal' : '➕ Nueva Sucursal'}
                </h4>
                <input type="hidden" id="sucursal-edit-id" value="${sucursal ? sucursal.id : ''}">
                <div style="display: flex; flex-direction: column; gap: 8px;">
                    <div>
                        <label class="form-label" style="font-size: 0.75rem; margin-bottom: 2px;">Nombre de la Sucursal *</label>
                        <input type="text" id="sucursal-input-nombre" class="form-input" placeholder="Ej: Sucursal Centro" value="${sucursal ? sucursal.nombre : ''}" style="padding: 6px 10px; font-size: 0.85rem; width: 100%;" required>
                    </div>
                    <div>
                        <label class="form-label" style="font-size: 0.75rem; margin-bottom: 2px;">Dirección</label>
                        <input type="text" id="sucursal-input-direccion" class="form-input" placeholder="Ej: Calle Principal 123" value="${sucursal ? (sucursal.direccion || '') : ''}" style="padding: 6px 10px; font-size: 0.85rem; width: 100%;">
                    </div>
                    <div>
                        <label class="form-label" style="font-size: 0.75rem; margin-bottom: 2px;">Teléfono</label>
                        <input type="tel" id="sucursal-input-telefono" class="form-input" placeholder="Ej: +34 600 000 000" value="${sucursal ? (sucursal.telefono || '') : ''}" style="padding: 6px 10px; font-size: 0.85rem; width: 100%;">
                    </div>
                    <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px;">
                        <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('sucursal-form-container').style.display='none'" style="padding: 4px 10px; font-size: 0.8rem;">Cancelar</button>
                        <button type="button" class="btn btn-primary btn-sm" onclick="window.sucursalesUI.saveInlineSucursal()" style="padding: 4px 12px; font-size: 0.8rem; background: var(--cyber-pink); border: none; color: #fff; font-weight: bold;">Guardar</button>
                    </div>
                </div>
            `;
            formContainer.style.display = 'block';
            document.getElementById('sucursal-input-nombre')?.focus();
        } catch (err) {
            console.error('Error in showForm:', err);
        }
    }

    async saveInlineSucursal() {
        try {
            const id = document.getElementById('sucursal-edit-id')?.value || null;
            const nombre = document.getElementById('sucursal-input-nombre')?.value?.trim();
            const direccion = document.getElementById('sucursal-input-direccion')?.value?.trim() || '';
            const telefono = document.getElementById('sucursal-input-telefono')?.value?.trim() || '';

            if (!nombre) {
                app.showToast('Por favor ingrese el nombre de la sucursal', 'error');
                return;
            }

            // --- VALIDACIÓN DE LÍMITE DE SUCURSALES POR LICENCIA ---
            if (!id) {
                const currentSucursales = await db.getAllSucursales();
                const isOwner = window.licenseManager?.licenseData?.isOwner || false;
                const maxSucursales = window.licenseManager?.licenseData?.max_sucursales || (isOwner ? 999 : 1);

                if (!isOwner && currentSucursales.length >= maxSucursales) {
                    app.showToast(`Límite alcanzado: Tu licencia permite un máximo de ${maxSucursales} sucursal(es).`, 'error');
                    return;
                }
            }

            let sucursal = null;
            if (id) sucursal = await db.getSucursal(id);

            const data = {
                id: id || null,
                nombre,
                direccion,
                telefono,
                esCentral: sucursal?.esCentral || false,
                synced: sucursal?.synced || false
            };

            await db.saveSucursal(data);
            app.showToast(sucursal ? 'Sucursal actualizada' : 'Sucursal creada', 'success');

            // Auto-select if first branch
            if (!id && (await db.getAllSucursales()).length === 1) {
                await this.selectSucursal(data.id);
            }

            // Re-render sucursales list in modal and switcher
            await this.openModal();
            await this.renderBranchSwitcher();
            if (window.settingsUI) window.settingsUI.updateLicenseCard();
        } catch (err) {
            console.error('Error in saveInlineSucursal:', err);
            app.showToast('Error: ' + err.message, 'error');
        }
    }

    /**
     * Elimina una sucursal
     */
    async deleteSucursal(id) {
        const sucursal = await db.getSucursal(id);
        if (!sucursal || sucursal.esCentral) {
            app.showToast('No se puede eliminar la sucursal central', 'error');
            return;
        }

        // Cerrar modal de lista para que el confirm sea visible
        this.closeModal();

        app.showConfirm(
            i18n.t('suc_confirm_delete_title') || 'Eliminar Sucursal',
            i18n.t('suc_confirm_delete_msg') || `¿Eliminar "${sucursal.nombre}"? Los datos asociados se migrarán a otra sucursal.`,
            async () => {
                // Migrar datos a la central antes de eliminar
                const sucursales = await db.getAllSucursales();
                const central = sucursales.find(s => s.esCentral && s.id !== id);
                if (central) {
                    // Migrate all data from this branch to central
                    const stores = ['clientes', 'reparaciones', 'facturas', 'products', 'gastos', 'ingresos_extra', 'caja', 'caja_sessions'];
                    for (const storeName of stores) {
                        if (db.db.objectStoreNames.contains(storeName)) {
                            const all = await db.getAllFromStore(storeName);
                            for (const record of all) {
                                if (record.sucursalId === id || record.sucursal_id === id) {
                                    record.sucursalId = central.id;
                                    record.ultima_modificacion = db.getTimestamp();
                                    await db.addToStore(storeName, record);
                                }
                            }
                        }
                    }
                }

                await db.deleteSucursal(id);

                // If we deleted the selected one, switch to first available
                if (this.selectedSucursalId === id) {
                    const remaining = await db.getAllSucursales();
                    if (remaining.length > 0) {
                        await this.selectSucursal(remaining[0].id);
                    }
                }

                // Reabrir modal de lista
                this.openModal();
                await this.renderBranchSwitcher();
                app.showToast('Sucursal eliminada', 'success');
            }
        );
    }
}

// Global instance
const sucursalesUI = new SucursalesUI();
window.sucursalesUI = sucursalesUI;