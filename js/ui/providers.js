/**
 * Providers UI Module
 * Gestión de proveedores
 */
class ProvidersUI {
    constructor() {
        this.providers = [];
    }

    async init() {
        this.setupEventListeners();
        await this.render();
    }

    setupEventListeners() {
        // Form submission
        document.getElementById('form-proveedor')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            await this.saveProvider();
        });

        // Search input
        document.getElementById('search-proveedores')?.addEventListener('input', (e) => {
            this.filterList(e.target.value);
        });

        // Add button trigger
        document.getElementById('btn-add-proveedor')?.addEventListener('click', () => {
            this.openModal();
        });
    }

    async render() {
        await this.loadProviders();
        this.renderGrid(this.providers);
        await this.populateProviderSelects();
    }

    async loadProviders() {
        try {
            this.providers = await db.getAllProveedores();
        } catch (err) {
            console.error('Error loading providers:', err);
            app.showToast('Error al cargar proveedores', 'error');
        }
    }

    renderGrid(list) {
        const grid = document.getElementById('proveedores-grid');
        if (!grid) return;

        if (list.length === 0) {
            grid.innerHTML = `
                <div class="empty-state" style="grid-column: 1 / -1; text-align: center; padding: 40px; color: var(--text-secondary);">
                    <div style="font-size: 3rem; margin-bottom: 10px;">🤝</div>
                    <h3>No hay proveedores registrados</h3>
                    <p>Registra tus proveedores para asociarlos a tus productos y gastos.</p>
                </div>
            `;
            return;
        }

        grid.innerHTML = list.map(p => `
            <div class="client-card" style="position: relative; background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 12px; padding: 20px; transition: transform 0.2s, box-shadow 0.2s;">
                <h3 style="color: var(--electric-cyan); font-size: 1.1rem; margin-bottom: 12px; font-weight: 700;">${p.nombre}</h3>
                
                ${p.contacto ? `<p style="margin: 4px 0; font-size: 0.85rem; color: var(--text-primary);">👤 <strong>Contacto:</strong> ${p.contacto}</p>` : ''}
                ${p.telefono ? `<p style="margin: 4px 0; font-size: 0.85rem; color: var(--text-primary);">📞 <strong>Teléfono:</strong> ${p.telefono}</p>` : ''}
                ${p.email ? `<p style="margin: 4px 0; font-size: 0.85rem; color: var(--text-primary); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">📧 <strong>Email:</strong> ${p.email}</p>` : ''}
                ${p.direccion ? `<p style="margin: 4px 0; font-size: 0.85rem; color: var(--text-secondary); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">📍 <strong>Dir:</strong> ${p.direccion}</p>` : ''}
                
                ${p.notas ? `
                    <div style="margin-top: 10px; padding-top: 8px; border-top: 1px dashed var(--border-color); font-size: 0.78rem; color: var(--text-muted); font-style: italic;">
                        ${p.notas}
                    </div>
                ` : ''}

                <div style="display: flex; gap: 8px; margin-top: 16px; justify-content: flex-end;">
                    <button class="btn btn-sm btn-secondary" onclick="window.providersUI.openModal('${p.id}')">✏️ Editar</button>
                    <button class="btn btn-sm btn-danger" onclick="window.providersUI.deleteProvider('${p.id}')">🗑️ Eliminar</button>
                </div>
            </div>
        `).join('');
    }

    filterList(query) {
        if (!query) {
            this.renderGrid(this.providers);
            return;
        }
        const q = query.toLowerCase().trim();
        const filtered = this.providers.filter(p => 
            (p.nombre || '').toLowerCase().includes(q) ||
            (p.contacto || '').toLowerCase().includes(q) ||
            (p.telefono || '').includes(q) ||
            (p.email || '').toLowerCase().includes(q)
        );
        this.renderGrid(filtered);
    }

    async openModal(id = null) {
        const modal = document.getElementById('modal-proveedor');
        if (!modal) return;

        const titleEl = document.getElementById('modal-proveedor-title');
        const form = document.getElementById('form-proveedor');
        if (form) form.reset();

        document.getElementById('proveedor-id').value = id || '';

        if (id) {
            if (titleEl) titleEl.textContent = 'Editar Proveedor';
            try {
                const p = await db.getProveedor(id);
                if (p) {
                    document.getElementById('proveedor-nombre').value = p.nombre || '';
                    document.getElementById('proveedor-contacto').value = p.contacto || '';
                    document.getElementById('proveedor-telefono').value = p.telefono || '';
                    document.getElementById('proveedor-email').value = p.email || '';
                    document.getElementById('proveedor-direccion').value = p.direccion || '';
                    document.getElementById('proveedor-notas').value = p.notas || '';
                }
            } catch (err) {
                console.error('Error fetching provider details:', err);
                app.showToast('Error al cargar datos del proveedor', 'error');
                return;
            }
        } else {
            if (titleEl) titleEl.textContent = 'Nuevo Proveedor';
        }

        modal.classList.add('active');
    }

    closeModal() {
        const modal = document.getElementById('modal-proveedor');
        if (modal) modal.classList.remove('active');
    }

    async saveProvider() {
        const id = document.getElementById('proveedor-id').value;
        const nombre = document.getElementById('proveedor-nombre').value.trim();
        const contacto = document.getElementById('proveedor-contacto').value.trim();
        const telefono = document.getElementById('proveedor-telefono').value.trim();
        const email = document.getElementById('proveedor-email').value.trim();
        const direccion = document.getElementById('proveedor-direccion').value.trim();
        const notas = document.getElementById('proveedor-notas').value.trim();

        if (!nombre) {
            app.showToast('El nombre del proveedor es obligatorio', 'error');
            return;
        }

        const data = {
            id: id || null,
            nombre,
            contacto,
            telefono,
            email,
            direccion,
            notas
        };

        try {
            await db.saveProveedor(data);
            app.showToast(id ? 'Proveedor actualizado correctamente' : 'Proveedor creado correctamente', 'success');
            this.closeModal();
            await this.render();
        } catch (err) {
            console.error('Error saving provider:', err);
            app.showToast('Error al guardar el proveedor: ' + err.message, 'error');
        }
    }

    async deleteProvider(id) {
        if (!confirm('¿Estás seguro de que deseas eliminar este proveedor?')) return;
        try {
            await db.deleteProveedor(id);
            app.showToast('Proveedor eliminado correctamente', 'success');
            await this.render();
        } catch (err) {
            console.error('Error deleting provider:', err);
            app.showToast('Error al eliminar el proveedor: ' + err.message, 'error');
        }
    }

    /**
     * Llena el selector de proveedores en el formulario de producto
     */
    async populateProviderSelects() {
        const select = document.getElementById('producto-proveedor');
        if (!select) return;

        const currentVal = select.value;
        select.innerHTML = '<option value="">Ninguno / Sin asignar</option>';

        const providers = await db.getAllProveedores();
        providers.forEach(p => {
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = p.nombre;
            select.appendChild(opt);
        });

        if (currentVal) {
            select.value = currentVal;
        }
    }
}

// Registrar controlador global
window.providersUI = new ProvidersUI();
