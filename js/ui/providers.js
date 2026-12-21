/**
 * Providers UI Module
 * Gestión completa de proveedores (paridad Android ProteedoresScreen)
 */
class ProvidersUI {
    constructor() {
        this.providers = [];
        this.selectedBranchId = '';
        this._listenersBound = false;
    }

    esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    async init() {
        if (!this._listenersBound) {
            this._listenersBound = true;
            document.getElementById('form-proveedor')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                await this.saveProvider();
            });
            document.getElementById('search-proveedores')?.addEventListener('input', (e) => this.filterList(e.target.value));
            document.getElementById('btn-add-proveedor')?.addEventListener('click', () => this.openModal());
        }
        this.selectedBranchId = await db.getSelectedSucursalId().catch(() => '') || '';
        await this.render();
    }

    branchOf(rec) {
        return String(rec?.sucursalId || rec?.sucursal_id || rec?.sucursal || '').trim();
    }

    matchesBranch(rec) {
        if (!this.selectedBranchId || this.selectedBranchId === 'all' || this.selectedBranchId === 'default') return true;
        const b = this.branchOf(rec);
        return !b || b === this.selectedBranchId || b === 'default';
    }

    async loadProviders() {
        try {
            this.selectedBranchId = await db.getSelectedSucursalId().catch(() => this.selectedBranchId) || this.selectedBranchId;
            const all = await db.getAllProveedores();
            this.providers = (all || []).filter(p => !p.deleted && this.matchesBranch(p));
        } catch (err) {
            console.error('Error loading providers:', err);
            app.showToast('Error al cargar proveedores', 'error');
            this.providers = [];
        }
    }

    async render() {
        await this.loadProviders();
        this.renderGrid(this.providers);
        await this.populateProviderSelects();
    }

    normalizePhone(phone) {
        return String(phone || '').replace(/[^0-9+]/g, '');
    }

    actionPhone(phone) {
        return this.normalizePhone(phone).replace(/^\+/, '');
    }

    renderGrid(list) {
        const grid = document.getElementById('proveedores-grid');
        if (!grid) return;

        if (!list.length) {
            grid.innerHTML = `
                <div class="empty-state" style="grid-column: 1 / -1; text-align: center; padding: 40px; color: var(--text-secondary);">
                    <div style="font-size: 3rem; margin-bottom: 10px;">🤝</div>
                    <h3>No hay proveedores registrados</h3>
                    <p>Registra tus proveedores para asociarlos a tus productos y gastos.</p>
                </div>`;
            return;
        }

        grid.innerHTML = list.map(p => {
            const activo = p.activo !== false && p.activo !== 0 && p.activo !== 'false';
            const forma = p.formaPago || p.forma_pago || '';
            const plazo = p.plazoPagoDias ?? p.plazo_pago_dias ?? '';
            const phoneRaw = this.actionPhone(p.telefono);
            return `
            <div class="client-card" style="position: relative; background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 12px; padding: 18px; transition: transform 0.2s, box-shadow 0.2s;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;">
                    <h3 style="color: var(--electric-cyan); font-size: 1.05rem; margin:0; font-weight: 700; word-break:break-word;">${this.esc(p.nombre)}</h3>
                    <span class="status-badge ${activo ? 'completed' : 'rejected'}" style="font-size:0.65rem;white-space:nowrap;">${activo ? 'Activo' : 'Inactivo'}</span>
                </div>
                ${p.contacto ? `<p style="margin: 3px 0; font-size: 0.83rem; color: var(--text-primary);">👤 ${this.esc(p.contacto)}</p>` : ''}
                ${p.cif ? `<p style="margin: 3px 0; font-size: 0.8rem; color: var(--text-secondary);">🪪 CIF/NIF: ${this.esc(p.cif)}</p>` : ''}
                ${p.telefono ? `<p style="margin: 3px 0; font-size: 0.83rem; color: var(--text-primary);">📞 ${this.esc(p.telefono)}</p>` : ''}
                ${p.email ? `<p style="margin: 3px 0; font-size: 0.8rem; color: var(--text-secondary);text-overflow:ellipsis;overflow:hidden;white-space:nowrap;">📧 ${this.esc(p.email)}</p>` : ''}
                ${p.direccion ? `<p style="margin: 3px 0; font-size: 0.8rem; color: var(--text-secondary);text-overflow:ellipsis;overflow:hidden;white-space:nowrap;">📍 ${this.esc(p.direccion)}</p>` : ''}
                ${(plazo !== '' || forma) ? `<p style="margin: 4px 0; font-size: 0.78rem; color: var(--text-muted);">${plazo !== '' ? `⏱️ ${this.esc(plazo)} días` : ''}${plazo !== '' && forma ? ' · ' : ''}${forma ? `💳 ${this.esc(this.formaPagoLabel(forma))}` : ''}</p>` : ''}
                ${p.notas ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border-color);font-size:0.76rem;color:var(--text-muted);font-style:italic;">${this.esc(p.notas)}</div>` : ''}

                <div style="display:flex;gap:6px;margin-top:12px;flex-wrap:wrap;">
                    ${phoneRaw ? `<button class="btn btn-sm btn-secondary" title="Llamar" data-provider-contact="call" data-id="${p.id}">📞</button>
                    <button class="btn btn-sm btn-secondary" title="WhatsApp" data-provider-contact="whatsapp" data-id="${p.id}" style="color:#25D366;">💬</button>` : ''}
                    ${p.email ? `<button class="btn btn-sm btn-secondary" title="Email" data-provider-contact="email" data-id="${p.id}">📧</button>` : ''}
                    ${(p.web) ? `<button class="btn btn-sm btn-secondary" title="Abrir web" data-provider-contact="web" data-id="${p.id}">🌐</button>` : ''}
                    ${p.direccion ? `<button class="btn btn-sm btn-secondary" title="Ver en el mapa" data-provider-contact="map" data-id="${p.id}">🗺️</button>` : ''}
                </div>
                <div style="display:flex;gap:8px;margin-top:10px;justify-content:flex-end;flex-wrap:wrap;">
                    <button class="btn btn-sm btn-primary" data-provider-detail="${p.id}">📋 Historial</button>
                    <button class="btn btn-sm btn-secondary" data-provider-edit="${p.id}">✏️ Editar</button>
                    <button class="btn btn-sm btn-danger" data-provider-delete="${p.id}">🗑️</button>
                </div>
            </div>`;
        }).join('');

        grid.querySelectorAll('[data-provider-detail]').forEach(b => b.addEventListener('click', () => this.openDetail(b.dataset.providerDetail)));
        grid.querySelectorAll('[data-provider-edit]').forEach(b => b.addEventListener('click', () => this.openModal(b.dataset.providerEdit)));
        grid.querySelectorAll('[data-provider-delete]').forEach(b => b.addEventListener('click', () => this.deleteProvider(b.dataset.providerDelete)));
        grid.querySelectorAll('[data-provider-contact]').forEach(b => b.addEventListener('click', () => this.contact(b.dataset.id, b.dataset.providerContact)));
    }

    formaPagoLabel(v) {
        const map = { EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia', TARJETA: 'Tarjeta', CONTRA_REEMBOLSO: 'Contra reembolso', OTRO: 'Otro' };
        return map[String(v || '').toUpperCase()] || String(v || '');
    }

    filterList(query) {
        const q = String(query || '').toLowerCase().trim();
        if (!q) { this.renderGrid(this.providers); return; }
        const filtered = this.providers.filter(p =>
            (p.nombre || '').toLowerCase().includes(q) ||
            (p.contacto || '').toLowerCase().includes(q) ||
            (p.telefono || '').includes(q) ||
            (p.email || '').toLowerCase().includes(q) ||
            (p.cif || '').toLowerCase().includes(q) ||
            (p.web || '').toLowerCase().includes(q)
        );
        this.renderGrid(filtered);
    }

    async openModal(id = null) {
        const modal = document.getElementById('modal-proveedor');
        if (!modal) return;
        const titleEl = document.getElementById('modal-proveedor-title');
        document.getElementById('form-proveedor')?.reset();
        document.getElementById('proveedor-id').value = id || '';
        const set = (elId, val) => { const el = document.getElementById(elId); if (el) el.value = val == null ? '' : val; };

        if (id) {
            if (titleEl) titleEl.textContent = 'Editar Proveedor';
            try {
                const p = await db.getProveedor(id);
                if (p) {
                    set('proveedor-nombre', p.nombre);
                    set('proveedor-contacto', p.contacto);
                    set('proveedor-telefono', p.telefono);
                    set('proveedor-email', p.email);
                    set('proveedor-cif', p.cif);
                    set('proveedor-web', p.web);
                    set('proveedor-direccion', p.direccion);
                    set('proveedor-plazo-pago', p.plazoPagoDias ?? p.plazo_pago_dias ?? '');
                    set('proveedor-forma-pago', String(p.formaPago || p.forma_pago || '').toUpperCase());
                    set('proveedor-notas', p.notas);
                    const act = document.getElementById('proveedor-activo');
                    if (act) act.checked = !(p.activo === false || p.activo === 0 || p.activo === 'false');
                }
            } catch (err) {
                console.error('Error fetching provider:', err);
                app.showToast('Error al cargar datos del proveedor', 'error');
                return;
            }
        } else {
            if (titleEl) titleEl.textContent = 'Nuevo Proveedor';
            const act = document.getElementById('proveedor-activo');
            if (act) act.checked = true;
        }
        modal.classList.add('active');
    }

    closeModal() {
        document.getElementById('modal-proveedor')?.classList.remove('active');
    }

    async saveProvider() {
        const val = (id) => (document.getElementById(id)?.value || '').trim();
        const id = val('proveedor-id');
        const nombre = val('proveedor-nombre');
        const contacto = val('proveedor-contacto');
        const telefono = val('proveedor-telefono');
        const email = val('proveedor-email');
        const cif = val('proveedor-cif').toUpperCase();
        const webRaw = val('proveedor-web');
        const direccion = val('proveedor-direccion');
        const plazoRaw = val('proveedor-plazo-pago');
        const formaPago = val('proveedor-forma-pago').toUpperCase();
        const notas = val('proveedor-notas');
        const activo = document.getElementById('proveedor-activo')?.checked !== false;

        if (!nombre) { app.showToast('El nombre del proveedor es obligatorio', 'error'); return; }
        if (telefono && !/^[+0-9\s().-]{6,}$/.test(telefono)) { app.showToast('Teléfono inválido', 'error'); return; }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { app.showToast('Email inválido', 'error'); return; }
        if (cif && !/^[A-Za-z0-9-]{8,10}$/.test(cif)) { app.showToast('CIF/NIF inválido', 'error'); return; }
        let plazo = null;
        if (plazoRaw !== '') {
            plazo = parseInt(plazoRaw, 10);
            if (!Number.isFinite(plazo) || plazo < 0) { app.showToast('Plazo de pago inválido', 'error'); return; }
        }
        let web = '';
        if (webRaw) {
            web = /^https?:\/\//i.test(webRaw) ? webRaw : 'https://' + webRaw;
            try { new URL(web); } catch (_) { app.showToast('Sitio web inválido', 'error'); return; }
        }

        // Detección de duplicados: mismo nombre/email/CIF en la misma sucursal
        const norm = (v) => String(v || '').trim().toLowerCase();
        const dup = this.providers.find(p => p.id !== id && (
            norm(p.nombre) === norm(nombre) ||
            (email && norm(p.email) === norm(email)) ||
            (cif && norm(p.cif) === norm(cif))
        ));
        if (dup && !confirm(`Ya existe un proveedor con datos coincidentes: "${dup.nombre}". ¿Guardar de todos modos?`)) return;

        const branch = this.selectedBranchId || (await db.getSelectedSucursalId().catch(() => '')) || 'default';
        let existing = null;
        if (id) { try { existing = await db.getProveedor(id); } catch (_) {} }
        const data = {
            ...(existing || {}),
            id: id || undefined,
            nombre, contacto, telefono, email, cif, web, direccion, notas,
            plazoPagoDias: plazo, plazo_pago_dias: plazo,
            formaPago, forma_pago: formaPago,
            activo,
            sucursalId: existing?.sucursalId || existing?.sucursal_id || branch,
            sucursal_id: existing?.sucursalId || existing?.sucursal_id || branch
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
        if (!confirm('¿Estás seguro de que deseas eliminar este proveedor? Esta acción no se puede deshacer.')) return;
        try {
            await db.deleteProveedor(id);
            app.showToast('Proveedor eliminado correctamente', 'success');
            await this.render();
        } catch (err) {
            console.error('Error deleting provider:', err);
            app.showToast('Error al eliminar el proveedor: ' + err.message, 'error');
        }
    }

    async contact(id, type) {
        const p = this.providers.find(x => x.id === id);
        if (!p) return;
        const phone = this.actionPhone(p.telefono);
        if (type === 'call') { if (phone) window.open('tel:' + phone, '_self'); }
        else if (type === 'whatsapp') {
            if (phone) { const url = window.buildWhatsAppUrl ? window.buildWhatsAppUrl(phone, `Hola ${p.contacto || p.nombre}, le contactamos desde el taller.`) : `https://wa.me/${phone}?text=${encodeURIComponent(`Hola ${p.contacto || p.nombre}, le contactamos desde el taller.`)}`; window.open(url, '_blank'); }
        } else if (type === 'email') {
            if (p.email) {
                const empresa = await db.getConfig('company_name').catch(() => '') || 'ReparApp';
                const tplSub = await db.getConfig('tpl_email_subject').catch(() => '') || 'Consulta de {CLIENTE} - {EMPRESA}';
                const tplBody = await db.getConfig('tpl_email_body').catch(() => '') || 'Hola {CLIENTE},\n\nLe contactamos desde {EMPRESA}.\n\nSaludos.';
                const nombre = p.contacto || p.nombre || 'proveedor';
                const subject = String(tplSub).replaceAll('{CLIENTE}', nombre).replaceAll('{EMPRESA}', empresa);
                const body = String(tplBody).replaceAll('{CLIENTE}', nombre).replaceAll('{EMPRESA}', empresa);
                window.location.href = `mailto:${p.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
            }
        } else if (type === 'web') {
            const web = p.web || '';
            if (web) window.open(/^https?:\/\//i.test(web) ? web : 'https://' + web, '_blank');
        } else if (type === 'map') {
            if (p.direccion) window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(p.direccion), '_blank');
        }
    }

    async computeStats(provider) {
        const products = await db.getAllProducts().catch(() => []);
        const movements = await db.getAllStockMovements().catch(() => []);
        const byId = new Map(products.map(p => [String(p.id), p]));
        const myProducts = products.filter(p => !p.deleted && String(p.proveedor_id || p.proveedorId || '') === String(provider.id) && this.matchesBranch(p));
        const entries = [];
        for (const m of movements) {
            if (!m || m.deleted) continue;
            const item = byId.get(String(m.itemId || m.item_id || m.productId || ''));
            const pid = String(m.proveedorId || m.proveedor_id || item?.proveedor_id || item?.proveedorId || '');
            if (pid !== String(provider.id)) continue;
            const cantidad = Number(m.cantidad || 0);
            const coste = Number(item?.precio_compra ?? item?.precioCompra ?? item?.precio ?? 0) * cantidad;
            entries.push({
                fecha: Number(m.fecha || 0),
                producto: item?.nombre || m.notas || m.motivo || 'Movimiento de stock',
                cantidad,
                coste,
                tipo: m.tipo || ''
            });
        }
        entries.sort((a, b) => b.fecha - a.fecha);
        const total = entries.reduce((s, x) => s + x.coste, 0);
        return {
            products: myProducts,
            purchases: entries,
            total,
            count: entries.length,
            last: entries.length ? entries[0].fecha : 0
        };
    }

    async openDetail(id) {
        const p = this.providers.find(x => x.id === id);
        if (!p) return;
        const stats = await this.computeStats(p);
        const fecha = (ts) => ts ? new Date(Number(ts)).toLocaleDateString('es-ES') : '—';
        const rows = stats.purchases.slice(0, 30).map(e => `
            <div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--border-color);font-size:0.8rem;">
                <span style="color:var(--text-secondary);white-space:nowrap;">${fecha(e.fecha)}</span>
                <span style="flex:1;color:var(--text-primary);">${this.esc(e.producto)} · x${e.cantidad}</span>
                <strong style="color:var(--electric-cyan);">${app.formatPrice(e.coste)}</strong>
            </div>`).join('');
        const pieces = stats.products.slice(0, 40).map(pr => `
            <span style="display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;background:rgba(255,255,255,0.05);border:1px solid var(--border-color);font-size:0.75rem;">
                ${this.esc(pr.nombre || 'Artículo')} <strong style="color:var(--text-secondary);">${Number(pr.stock ?? pr.stock_actual ?? pr.cantidad ?? 0)}</strong>
            </span>`).join(' ');
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.id = 'modal-proveedor-detalle';
        overlay.style.zIndex = '5200';
        overlay.innerHTML = `
            <div class="modal" style="max-width:620px;">
                <div class="modal-header">
                    <h2 class="modal-title" style="color:var(--electric-cyan);">📋 ${this.esc(p.nombre)}</h2>
                    <button class="modal-close" data-provider-detail-close>✕</button>
                </div>
                <div class="modal-body" style="max-height:65vh;overflow-y:auto;">
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:0.83rem;margin-bottom:12px;">
                        <div><strong>Contacto:</strong> ${this.esc(p.contacto || '—')}</div>
                        <div><strong>Teléfono:</strong> ${this.esc(p.telefono || '—')}</div>
                        <div><strong>Email:</strong> ${this.esc(p.email || '—')}</div>
                        <div><strong>CIF/NIF:</strong> ${this.esc(p.cif || '—')}</div>
                        <div><strong>Web:</strong> ${this.esc(p.web || '—')}</div>
                        <div><strong>Pago:</strong> ${this.esc(this.formaPagoLabel(p.formaPago || p.forma_pago || '') || '—')}${(p.plazoPagoDias || p.plazo_pago_dias) ? ' · ' + (p.plazoPagoDias || p.plazo_pago_dias) + ' días' : ''}</div>
                        <div style="grid-column:1/-1;"><strong>Dirección:</strong> ${this.esc(p.direccion || '—')}</div>
                    </div>
                    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px;">
                        <div class="stat-box" style="background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:10px;padding:10px;text-align:center;">
                            <div style="font-size:0.7rem;color:var(--text-secondary);">Compras</div>
                            <strong style="font-size:1.1rem;color:var(--electric-cyan);">${stats.count}</strong>
                        </div>
                        <div class="stat-box" style="background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:10px;padding:10px;text-align:center;">
                            <div style="font-size:0.7rem;color:var(--text-secondary);">Gasto total</div>
                            <strong style="font-size:1.05rem;color:var(--status-completed);">${app.formatPrice(stats.total)}</strong>
                        </div>
                        <div class="stat-box" style="background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:10px;padding:10px;text-align:center;">
                            <div style="font-size:0.7rem;color:var(--text-secondary);">Última compra</div>
                            <strong style="font-size:0.9rem;">${fecha(stats.last)}</strong>
                        </div>
                    </div>
                    <h4 style="color:var(--electric-cyan);margin:0 0 6px;">Últimas compras</h4>
                    ${rows || '<p style="color:var(--text-muted);font-size:0.82rem;">No hay compras registradas.</p>'}
                    <h4 style="color:var(--electric-cyan);margin:14px 0 6px;">Piezas del proveedor</h4>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">${pieces || '<span style="color:var(--text-muted);font-size:0.82rem;">Sin piezas asociadas.</span>'}</div>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" data-provider-detail-close>Cerrar</button>
                    <button type="button" class="btn btn-primary" data-provider-detail-edit="${p.id}">✏️ Editar</button>
                </div>
            </div>`;
        document.body.appendChild(overlay);
        const close = () => overlay.remove();
        overlay.querySelectorAll('[data-provider-detail-close]').forEach(b => b.addEventListener('click', close));
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
        overlay.querySelector('[data-provider-detail-edit]')?.addEventListener('click', () => { close(); this.openModal(p.id); });
    }

    async populateProviderSelects() {
        const select = document.getElementById('producto-proveedor');
        if (!select) return;
        const currentVal = select.value;
        select.innerHTML = '<option value="">Ninguno / Sin asignar</option>';
        const providers = await db.getAllProveedores();
        (providers || []).filter(p => !p.deleted && this.matchesBranch(p)).forEach(p => {
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = p.nombre;
            select.appendChild(opt);
        });
        if (currentVal) select.value = currentVal;
    }
}

window.providersUI = new ProvidersUI();
