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
                            if (!local || local.nombre !== s.nombre || local.direccion !== s.direccion || local.telefono !== s.telefono) {
                                // Guardar directamente sin trigger de sync
                                const data = {
                                    id: s.id,
                                    nombre: s.nombre,
                                    direccion: s.direccion || '',
                                    telefono: s.telefono || '',
                                    esCentral: local ? local.esCentral : (s.id === 'default'),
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
        if (sucursales.length <= 1) {
            container.style.display = 'none';
            return;
        }
        container.style.display = 'inline-block';

        const current = sucursales.find(s => s.id === this.selectedSucursalId) || sucursales[0];
        const currentName = current ? current.nombre : 'Sucursal Principal';

        container.innerHTML = `
            <select id="branch-select" class="form-select" style="width:auto; min-width:160px; display:inline-block;">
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
     * Selecciona una sucursal y refresca la UI
     */
    async selectSucursal(id) {
        this.selectedSucursalId = id;
        await db.setSelectedSucursalId(id);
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
        return data.filter(item => {
            const itemBranch = item.sucursalId || item.sucursal_id || 'default';
            return itemBranch === this.selectedSucursalId || this.selectedSucursalId === 'default';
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
                    <div class="sucursales-cards-container">
                        ${listHtml}
                    </div>
                `;
            }
        }
    }

    /**
     * Abre el modal para crear/editar sucursal
     */
    async openSucursalModal(id = null) {
        try {
            // Cerrar el modal de lista temporalmente para que el prompt sea visible
            this.closeModal();

            let sucursal = null;
            if (id) sucursal = await db.getSucursal(id);

            const title = sucursal ? 'Editar Sucursal' : 'Nueva Sucursal';
            const nombre = await app.showPrompt({
                title,
                message: 'Nombre de la sucursal:',
                placeholder: 'Ej: Sucursal Centro',
                defaultValue: sucursal?.nombre || '',
                icon: '🏢'
            });
            if (!nombre) return;

            const direccion = await app.showPrompt({
                title: `${title} - Dirección`,
                message: 'Dirección (opcional):',
                placeholder: 'Calle, Ciudad, etc.',
                defaultValue: sucursal?.direccion || '',
                icon: '📍'
            });

            const telefono = await app.showPrompt({
                title: `${title} - Teléfono`,
                message: 'Teléfono (opcional):',
                placeholder: '+34 600 000 000',
                defaultValue: sucursal?.telefono || '',
                icon: '📞'
            });

            const data = {
                id: sucursal?.id || null,
                nombre,
                direccion: direccion || '',
                telefono: telefono || '',
                esCentral: sucursal?.esCentral || false,
                synced: sucursal?.synced || false
            };

            await db.saveSucursal(data);
            app.showToast(sucursal ? 'Sucursal actualizada' : 'Sucursal creada', 'success');

            // Auto-select if first branch
            if (!id && (await db.getAllSucursales()).length === 1) {
                await this.selectSucursal(data.id);
            }

            // Reabrir modal de lista con datos actualizados
            this.openModal();
            await this.renderBranchSwitcher();
        } catch (err) {
            // Reabrir modal aunque falle
            this.openModal();
            console.error('Error in openSucursalModal:', err);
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