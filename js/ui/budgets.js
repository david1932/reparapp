class BudgetsUI {
    constructor() {
        this.items = [];
        this.editingId = null;
    }

    async render() {
        const container = document.getElementById('view-presupuestos');
        if (!container) return;

        this.items = await db.getAllPresupuestos();
        container.innerHTML = this.renderHtml();
        this.bindEvents();
    }

    renderHtml() {
        const pendientes = this.items.filter(p => p.estado === 'pendiente');
        const aprobados = this.items.filter(p => p.estado === 'aprobado');
        const convertidos = this.items.filter(p => p.estado === 'convertido');
        const rechazados = this.items.filter(p => p.estado === 'rechazado');

        return `
            <header class="content-header">
                <h1 class="page-title">📋 Presupuestos</h1>
                <button class="btn btn-primary" id="btn-nuevo-presupuesto">+ Nuevo presupuesto</button>
            </header>
            <div class="content-body" style="padding: var(--spacing-lg);">
                <div style="display:flex; gap:12px; margin-bottom:20px; flex-wrap:wrap;">
                    <div style="flex:1; min-width:120px; padding:12px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.5rem; font-weight:700;">${this.items.length}</div>
                        <div style="color:var(--text-muted); font-size:0.8rem;">Total</div>
                    </div>
                    <div style="flex:1; min-width:120px; padding:12px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.5rem; font-weight:700; color:var(--status-pending);">${pendientes.length}</div>
                        <div style="color:var(--text-muted); font-size:0.8rem;">Pendientes</div>
                    </div>
                    <div style="flex:1; min-width:120px; padding:12px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.5rem; font-weight:700; color:var(--status-completed);">${aprobados.length}</div>
                        <div style="color:var(--text-muted); font-size:0.8rem;">Aprobados</div>
                    </div>
                    <div style="flex:1; min-width:120px; padding:12px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.5rem; font-weight:700; color:var(--text-muted);">${convertidos.length}</div>
                        <div style="color:var(--text-muted); font-size:0.8rem;">Convertidos</div>
                    </div>
                    <div style="flex:1; min-width:120px; padding:12px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.5rem; font-weight:700; color:var(--danger);">${rechazados.length}</div>
                        <div style="color:var(--text-muted); font-size:0.8rem;">Rechazados</div>
                    </div>
                </div>
                <div style="display:flex; gap:8px; margin-bottom:12px; flex-wrap:wrap;">
                    <button class="btn btn-sm btn-secondary filter-btn active" data-filter="all">Todos</button>
                    <button class="btn btn-sm btn-secondary filter-btn" data-filter="pendiente">Pendientes</button>
                    <button class="btn btn-sm btn-secondary filter-btn" data-filter="aprobado">Aprobados</button>
                    <button class="btn btn-sm btn-secondary filter-btn" data-filter="convertido">Convertidos</button>
                    <button class="btn btn-sm btn-secondary filter-btn" data-filter="rechazado">Rechazados</button>
                </div>
                <div id="presupuestos-list">
                    ${this.renderList('all')}
                </div>
            </div>
        `;
    }

    renderList(filter) {
        let list = this.items;
        if (filter !== 'all') list = list.filter(p => p.estado === filter);

        list.sort((a, b) => (b.fecha || 0) - (a.fecha || 0));

        if (!list.length) {
            return '<div style="text-align:center; padding:40px; color:var(--text-muted);">No hay presupuestos.</div>';
        }

        return list.map(p => {
            const total = this.calcTotal(p);
            const estadoColor = { pendiente: 'var(--status-pending)', aprobado: 'var(--status-completed)', convertido: 'var(--text-muted)', rechazado: 'var(--danger)' }[p.estado] || 'var(--text-muted)';
            return `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 15px; background:var(--card-bg); border-radius:8px; border:1px solid var(--border-color); margin-bottom:6px;">
                    <div style="flex:1;">
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <strong>${p.numero || '#' + p.id.substring(0, 8)}</strong>
                            <span style="background:${estadoColor}; color:#fff; padding:2px 8px; border-radius:10px; font-size:11px; text-transform:capitalize;">${p.estado || 'pendiente'}</span>
                        </div>
                        <div style="font-size:13px; color:var(--text-muted); margin-top:4px;">
                            ${p.clienteNombre ? this.escapeHtml(p.clienteNombre) : ''}
                            ${p.fecha ? ' — ' + this.formatDate(p.fecha) : ''}
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span style="font-weight:600;">${this.formatCurrency(total)}</span>
                        <button class="btn btn-icon btn-sm" data-action="edit-presupuesto" data-id="${p.id}" title="Editar" style="color:var(--text-muted);">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                        </button>
                        ${p.estado === 'aprobado' ? `<button class="btn btn-sm btn-primary" data-action="convertir-factura" data-id="${p.id}" title="Convertir a factura" style="font-size:11px; padding:4px 10px;">→ Factura</button>` : ''}
                        <button class="btn btn-icon btn-sm" data-action="delete-presupuesto" data-id="${p.id}" title="Eliminar" style="color:var(--danger);">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                        </button>
                    </div>
                </div>
            `;
        }).join('');
    }

    calcTotal(p) {
        if (p.total) return p.total;
        if (Array.isArray(p.lineas)) {
            return p.lineas.reduce((s, l) => s + (parseFloat(l.cantidad) || 1) * (parseFloat(l.precio) || 0), 0);
        }
        return 0;
    }

    bindEvents() {
        document.getElementById('btn-nuevo-presupuesto')?.addEventListener('click', () => this.openModal());

        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                document.getElementById('presupuestos-list').innerHTML = this.renderList(btn.dataset.filter);
            });
        });

        document.getElementById('presupuestos-list')?.addEventListener('click', async (e) => {
            const editBtn = e.target.closest('[data-action="edit-presupuesto"]');
            if (editBtn) {
                const id = editBtn.dataset.id;
                const p = this.items.find(x => x.id === id);
                if (p) this.openModal(p);
                return;
            }

            const deleteBtn = e.target.closest('[data-action="delete-presupuesto"]');
            if (deleteBtn) {
                const id = deleteBtn.dataset.id;
                if (confirm('¿Eliminar este presupuesto?')) {
                    await db.deletePresupuesto(id);
                    await this.render();
                }
                return;
            }

            const convertBtn = e.target.closest('[data-action="convertir-factura"]');
            if (convertBtn) {
                const id = convertBtn.dataset.id;
                await this.convertirAFactura(id);
                return;
            }
        });
    }

    async openModal(presupuesto = null) {
        this.editingId = presupuesto?.id || null;

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.style.display = 'flex';

        const clientes = await db.getAllClientes().catch(() => []);
        const clienteOpts = clientes.map(c => `<option value="${c.id}" ${presupuesto?.clienteId === c.id ? 'selected' : ''}>${this.escapeHtml(c.nombre + ' ' + (c.apellidos || ''))}</option>`).join('');

        const lineas = presupuesto?.lineas?.length ? presupuesto.lineas : [{ descripcion: '', cantidad: 1, precio: 0 }];

        overlay.innerHTML = `
            <div class="modal" style="max-width:550px;">
                <div class="modal-header">
                    <h2 class="modal-title">${presupuesto ? 'Editar presupuesto' : 'Nuevo presupuesto'}</h2>
                    <button class="modal-close" id="modal-close-budget">&times;</button>
                </div>
                <div class="modal-body">
                    <label>Número</label>
                    <input type="text" id="budget-numero" class="form-input" value="${presupuesto?.numero || ''}" placeholder="P-001" style="width:100%; margin-bottom:10px;">
                    <label>Cliente</label>
                    <select id="budget-cliente" class="form-input" style="width:100%; margin-bottom:10px;">
                        <option value="">Seleccionar cliente</option>
                        ${clienteOpts}
                    </select>
                    <label>Líneas</label>
                    <div id="budget-lineas" style="margin-bottom:10px;">
                        ${lineas.map((l, i) => `
                            <div class="budget-linea" style="display:flex; gap:6px; margin-bottom:6px; align-items:center;">
                                <input type="text" class="form-input linea-desc" value="${this.escapeHtml(l.descripcion || '')}" placeholder="Descripción" style="flex:2;">
                                <input type="number" class="form-input linea-cant" value="${l.cantidad || 1}" min="1" style="width:60px;">
                                <input type="number" class="form-input linea-precio" value="${l.precio || 0}" step="0.01" min="0" style="width:90px;">
                                <button class="btn btn-icon btn-sm btn-remove-linea" style="color:var(--danger);">&times;</button>
                            </div>
                        `).join('')}
                    </div>
                    <button class="btn btn-sm btn-secondary" id="btn-add-linea">+ Añadir línea</button>
                    <div style="text-align:right; margin-top:10px; font-weight:600;">Total: <span id="budget-total-preview">${this.formatCurrency(this.calcTotal(presupuesto || { lineas }))}</span></div>
                    <label style="margin-top:10px; display:block;">Válido hasta</label>
                    <input type="date" id="budget-validez" class="form-input" value="${this.escapeHtml(presupuesto?.validez || '')}" style="width:100%; margin-bottom:10px;">
                    <label>Notas</label>
                    <textarea id="budget-notas" class="form-input" rows="2" style="width:100%; margin-bottom:15px;">${this.escapeHtml(presupuesto?.notas || '')}</textarea>
                    <div style="display:flex; gap:10px; justify-content:flex-end; flex-wrap:wrap;">
                        <button class="btn btn-secondary" id="btn-cancel-budget">Cancelar</button>
                        ${presupuesto && presupuesto.estado === 'pendiente' ? `<button class="btn btn-success" id="btn-aprobar-budget">✓ Aprobar</button>` : ''}
                        <button class="btn btn-primary" id="btn-save-budget">${presupuesto ? 'Guardar cambios' : 'Crear presupuesto'}</button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);

        // Events
        document.getElementById('modal-close-budget').onclick = () => overlay.remove();
        document.getElementById('btn-cancel-budget').onclick = () => overlay.remove();

        const updateTotal = () => {
            const total = this._calcLinesTotal();
            document.getElementById('budget-total-preview').textContent = this.formatCurrency(total);
        };

        overlay.addEventListener('input', (e) => {
            if (e.target.closest('.budget-linea')) updateTotal();
        });

        document.getElementById('btn-add-linea').onclick = () => {
            const div = document.createElement('div');
            div.className = 'budget-linea';
            div.style.cssText = 'display:flex; gap:6px; margin-bottom:6px; align-items:center;';
            div.innerHTML = `
                <input type="text" class="form-input linea-desc" placeholder="Descripción" style="flex:2;">
                <input type="number" class="form-input linea-cant" value="1" min="1" style="width:60px;">
                <input type="number" class="form-input linea-precio" value="0" step="0.01" min="0" style="width:90px;">
                <button class="btn btn-icon btn-sm btn-remove-linea" style="color:var(--danger);">&times;</button>
            `;
            document.getElementById('budget-lineas').appendChild(div);
            div.querySelector('.btn-remove-linea').onclick = () => { div.remove(); updateTotal(); };
            div.addEventListener('input', updateTotal);
        };

        document.querySelectorAll('.btn-remove-linea').forEach(btn => {
            btn.onclick = () => { btn.closest('.budget-linea').remove(); updateTotal(); };
        });

        document.getElementById('btn-save-budget').onclick = async () => {
            await this._saveBudget(overlay);
        };

        const aprobarBtn = document.getElementById('btn-aprobar-budget');
        if (aprobarBtn) {
            aprobarBtn.onclick = async () => {
                await this._saveBudget(overlay, 'aprobado');
            };
        }

        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    }

    _calcLinesTotal() {
        let total = 0;
        document.querySelectorAll('.budget-linea').forEach(row => {
            const cant = parseFloat(row.querySelector('.linea-cant')?.value) || 1;
            const precio = parseFloat(row.querySelector('.linea-precio')?.value) || 0;
            total += cant * precio;
        });
        return total;
    }

    _getLinesFromForm() {
        const lineas = [];
        document.querySelectorAll('.budget-linea').forEach(row => {
            const desc = row.querySelector('.linea-desc')?.value?.trim();
            if (!desc) return;
            lineas.push({
                descripcion: desc,
                cantidad: parseFloat(row.querySelector('.linea-cant')?.value) || 1,
                precio: parseFloat(row.querySelector('.linea-precio')?.value) || 0
            });
        });
        return lineas;
    }

    async _saveBudget(overlay, estadoForzado = null) {
        const numero = document.getElementById('budget-numero').value.trim();
        const clienteId = document.getElementById('budget-cliente').value;
        const clienteNombre = document.getElementById('budget-cliente').selectedOptions[0]?.text || '';
        const validez = document.getElementById('budget-validez').value;
        const notas = document.getElementById('budget-notas').value.trim();
        const lineas = this._getLinesFromForm();

        if (!numero) return app.showToast('El número es obligatorio', 'error');
        if (!lineas.length) return app.showToast('Añade al menos una línea', 'error');

        const existing = this.editingId ? await db.getPresupuesto(this.editingId) : null;

        const presupuesto = {
            id: existing?.id || undefined,
            numero,
            clienteId,
            clienteNombre,
            fecha: existing?.fecha || Date.now(),
            lineas,
            total: this._calcLinesTotal(),
            validez,
            notas,
            estado: existing?.estado || 'pendiente'
        };

        if (estadoForzado) presupuesto.estado = estadoForzado;

        await db.savePresupuesto(presupuesto);
        overlay.remove();
        await this.render();
        app.showToast(estadoForzado === 'aprobado' ? 'Presupuesto aprobado' : 'Presupuesto guardado', 'success');
    }

    async convertirAFactura(id) {
        const presupuesto = await db.getPresupuesto(id);
        if (!presupuesto) return app.showToast('Presupuesto no encontrado', 'error');

        const confirmar = confirm(`Convertir presupuesto ${presupuesto.numero} en factura?`);
        if (!confirmar) return;

        // Copy data to invoice module and navigate
        presupuesto.estado = 'convertido';
        await db.savePresupuesto(presupuesto);

        // Navigate to invoices with presupuesto data
        if (typeof navigation !== 'undefined') {
            navigation.navigateTo('facturas', {
                presupuestoData: {
                    clienteId: presupuesto.clienteId,
                    clienteNombre: presupuesto.clienteNombre,
                    lineas: presupuesto.lineas,
                    notas: presupuesto.notas
                }
            });
        }

        await this.render();
        app.showToast('Presupuesto convertido. Crea la factura desde la pantalla de facturación.', 'success');
    }

    escapeHtml(text) {
        if (!text) return '';
        return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    formatDate(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        if (isNaN(d)) return ts;
        return d.toLocaleDateString('es-ES', { year: 'numeric', month: '2-digit', day: '2-digit' });
    }

    formatCurrency(amount) {
        return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount || 0);
    }
}

window.budgetsUI = new BudgetsUI();
