/** Reparaciones Listas — paridad Android ReparacionesListasScreen */
class ReparacionesListasUI {
    constructor() { this.bound = false; }
    async init() {
        if (!this.bound) {
            this.bound = true;
            document.getElementById('rl-search')?.addEventListener('input', () => this.render());
            document.getElementById('rl-list')?.addEventListener('click', (e) => {
                const wa = e.target.closest('[data-rl-wa]');
                if (wa) return this.notify(wa.dataset.rlWa);
                const del = e.target.closest('[data-rl-del]');
                if (del) return this.remove(del.dataset.rlDel);
            });
        }
        await this.render();
    }
    esc(v){ return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
    async render() {
        const list = document.getElementById('rl-list');
        if (!list) return;
        const q = (document.getElementById('rl-search')?.value || '').trim().toLowerCase();
        let repairs = await db.getAllReparaciones().catch(() => []);
        if (window.sucursalesUI) repairs = window.sucursalesUI.filterByBranch(repairs) || repairs;
        repairs = (repairs || []).filter(r => ['listo', 'entregado'].includes(String(r.estado || '').toLowerCase()));
        const clients = await db.getAllClientes().catch(() => []);
        const cMap = new Map((clients || []).map(c => [String(c.id), c]));
        if (q) repairs = repairs.filter(r => {
            const c = cMap.get(String(r.cliente_id || r.clienteId)) || {};
            return String(r.marca + ' ' + r.modelo + ' ' + (c.nombre || '') + ' ' + (c.apellido || c.apellidos || '') + ' ' + (r.dni || c.dni || '')).toLowerCase().includes(q);
        });
        repairs.sort((a,b) => Number(b.fecha_entrega || b.fecha_entrega || b.ultima_modificacion || 0) - Number(a.fecha_entrega || a.ultima_modificacion || 0));
        if (!repairs.length) { list.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted);">No hay reparaciones listas para entregar.</div>'; return; }
        list.innerHTML = repairs.map(r => {
            const c = cMap.get(String(r.cliente_id || r.clienteId)) || {};
            const nombre = `${c.nombre || ''} ${c.apellido || c.apellidos || ''}`.trim() || 'Desconocido';
            const dni = r.dni || c.dni || '';
            const price = Number(r.precio_final ?? r.precioFinal ?? r.precio ?? 0);
            const estado = String(r.estado || '').toLowerCase();
            return `<div class="glass-panel" style="padding:14px;margin-bottom:10px;border:1px solid var(--border-color);display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;">
                <div style="flex:1;min-width:220px;">
                    <div style="font-weight:800;color:var(--electric-cyan);font-size:1rem;">${this.esc(nombre)} <span style="font-size:0.7rem;color:var(--text-muted);">${estado === 'entregado' ? 'ENTREGADO' : 'LISTO'}</span></div>
                    <div style="font-size:0.85rem;color:var(--text-secondary);margin-top:3px;">📱 ${this.esc(r.marca || '')} ${this.esc(r.modelo || '')} ${r.imei ? '· IMEI ' + this.esc(r.imei) : ''}</div>
                    ${dni ? `<div style="font-size:0.78rem;color:var(--text-muted);">DNI: ${this.esc(dni)}</div>` : ''}
                    ${r.problema ? `<div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px;">${this.esc(String(r.problema).slice(0,120))}</div>` : ''}
                </div>
                <div style="text-align:right;">
                    <div style="font-weight:800;color:var(--status-completed);font-size:1.05rem;">${app.formatPrice(price)}</div>
                    <div style="display:flex;gap:6px;margin-top:8px;justify-content:flex-end;">
                        <button class="btn btn-sm btn-primary" data-rl-wa="${r.id}">💬 WhatsApp</button>
                        <button class="btn btn-sm btn-danger" data-rl-del="${r.id}">🗑️</button>
                    </div>
                </div>
            </div>`;
        }).join('');
    }
    async notify(id) {
        const r = await db.getReparacion(id).catch(() => null);
        if (!r) return;
        if (window.repairsUI?.sendWhatsAppPro) return window.repairsUI.sendWhatsAppPro(id);
        app.showToast('Abre la reparación para notificar por WhatsApp', 'info');
    }
    async remove(id) {
        if (!confirm('¿Seguro que deseas eliminar esta reparación?')) return;
        try {
            await db.deleteReparacion(id);
            app.showToast('Reparación eliminada', 'success');
            await this.render();
        } catch (e) { app.showToast('Error: ' + e.message, 'error'); }
    }
}
window.reparacionesListasUI = new ReparacionesListasUI();
