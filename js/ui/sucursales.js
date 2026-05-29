/**
 * Sucursales UI Module
 * Gestión de sucursales (multisitio)
 */
class SucursalesUI {
    constructor() {
        this.selectedSucursalId = 'default';
    }

    async init() {
        this.selectedSucursalId = await db.getSelectedSucursalId();
        this.renderBranchSwitcher();
        this.renderSucursalesList();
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
        container.style.display = 'block';

        const current = sucursales.find(s => s.id === this.selectedSucursalId) || sucursales[0];
        const currentName = current ? current.nombre : 'Sucursal Principal';

        container.innerHTML = `
            <div class="branch-switcher">
                <span class="branch-label">${i18n.t('suc_branch') || 'Sucursal'}:</span>
                <select id="branch-select" class="form-select" style="width: 100%; margin-top: 4px;">
                    ${sucursales.map(s => `
                        <option value="${s.id}" ${s.id === this.selectedSucursalId ? 'selected' : ''}>
                            ${s.esCentral ? '🏢 ' : '🏪 '}${s.nombre}
                        </option>
                    `).join('')}
                </select>
            </div>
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
     * Renderiza la lista de sucursales (en Settings)
     */
    async renderSucursalesList() {
        const container = document.getElementById('sucursales-list');
        if (!container) return;

        const sucursales = await db.getAllSucursales();

        if (sucursales.length === 0) {
            container.innerHTML = '<p class="text-muted">No hay sucursales configuradas</p>';
            return;
        }

        container.innerHTML = sucursales.map(s => `
            <div class="sucursal-card" style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 12px; padding: 16px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center;">
                <div style="flex: 1;">
                    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
                        <span style="font-size: 1.2em;">${s.esCentral ? '🏢' : '🏪'}</span>
                        <strong style="color: var(--text-primary); font-size: 1rem;">${s.nombre}</strong>
                        ${s.esCentral ? '<span class="badge badge-primary" style="font-size: 0.7rem;">Central</span>' : ''}
                    </div>
                    ${s.direccion ? `<p style="margin: 2px 0; font-size: 0.85rem; color: var(--text-secondary);">📍 ${s.direccion}</p>` : ''}
                    ${s.telefono ? `<p style="margin: 2px 0; font-size: 0.85rem; color: var(--text-secondary);">📞 ${s.telefono}</p>` : ''}
                </div>
                <div style="display: flex; gap: 8px;">
                    <button class="btn btn-sm btn-secondary btn-edit-sucursal" data-id="${s.id}" title="Editar">✏️</button>
                    ${!s.esCentral ? `<button class="btn btn-sm btn-danger btn-delete-sucursal" data-id="${s.id}" title="Eliminar">🗑️</button>` : ''}
                </div>
            </div>
        `).join('');

        // Attach listeners
        container.querySelectorAll('.btn-edit-sucursal').forEach(btn => {
            btn.addEventListener('click', () => this.openSucursalModal(btn.dataset.id));
        });

        container.querySelectorAll('.btn-delete-sucursal').forEach(btn => {
            btn.addEventListener('click', () => this.deleteSucursal(btn.dataset.id));
        });
    }

    /**
     * Abre el modal para crear/editar sucursal
     */
    async openSucursalModal(id = null) {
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

        await this.renderSucursalesList();
        await this.renderBranchSwitcher();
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

        app.showConfirm(
            i18n.t('suc_confirm_delete_title') || 'Eliminar Sucursal',
            i18n.t('suc_confirm_delete_msg') || `¿Eliminar "${sucursal.nombre}"? Los datos asociados se migrarán a otra sucursal.`,
            async () => {
                // Migrar datos a la central antes de eliminar
                const sucursales = await db.getAllSucursales();
                const central = sucursales.find(s => s.esCentral && s.id !== id);
                if (central) {
                    // Migrate all data from this branch to central
                    const stores = ['clientes', 'reparaciones', 'facturas', 'products', 'gastos', 'ingresos_extra', 'caja'];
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

                await this.renderSucursalesList();
                await this.renderBranchSwitcher();
                app.showToast('Sucursal eliminada', 'success');
            }
        );
    }
}

// Global instance
const sucursalesUI = new SucursalesUI();
window.sucursalesUI = sucursalesUI;