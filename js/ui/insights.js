/**
 * Insights UI Module
 * Interfaz de Smart Insights y Pronóstico de Compras
 */
class InsightsUI {
    constructor() {
        this.insights = [];
        this.forecast = [];
        this.providers = [];
        this.markedOrders = new Set();
    }

    async init() {
        document.getElementById('btn-export-forecast-csv')?.addEventListener('click', () => this.exportForecastCsv());
    }

    async render() {
        try {
            this.insights = await BusinessInsightsManager.generateInsights();
            this.forecast = await BusinessInsightsManager.generatePurchaseForecast();
            try { this.providers = await db.getAllProveedores(); } catch (_) { this.providers = []; }
            try {
                const saved = await db.getConfig('forecast_marked_orders');
                const arr = Array.isArray(saved) ? saved : (saved ? JSON.parse(saved) : []);
                this.markedOrders = new Set((arr || []).map(String));
            } catch (_) { this.markedOrders = new Set(); }

            this.renderInsightsCards();
            this.renderForecastTable();
            this.renderSupplierOrders();
        } catch (e) {
            console.error('Error rendering Insights:', e);
        }
    }

    renderInsightsCards() {
        const container = document.getElementById('insights-cards-container');
        if (!container) return;

        if (this.insights.length === 0) {
            container.innerHTML = '<p style="color:var(--text-muted); padding:10px;">No hay suficientes datos para generar diagnósticos de negocio.</p>';
            return;
        }

        container.innerHTML = this.insights.map(item => {
            let borderColor = 'var(--cyber-cyan)';
            let bgColor = 'rgba(0, 240, 255, 0.05)';
            if (item.type === 'POSITIVE') {
                borderColor = 'var(--cyber-green)';
                bgColor = 'rgba(57, 255, 20, 0.05)';
            } else if (item.type === 'WARNING') {
                borderColor = 'var(--cyber-pink)';
                bgColor = 'rgba(255, 0, 85, 0.05)';
            }

            return `
                <div style="background: ${bgColor}; border-left: 4px solid ${borderColor}; padding: 16px; border-radius: 8px; display: flex; align-items: center; justify-content: space-between; border-top: 1px solid var(--border-color); border-right: 1px solid var(--border-color); border-bottom: 1px solid var(--border-color);">
                    <div style="display: flex; align-items: center; gap: 14px;">
                        <span style="font-size: 28px;">${item.icon}</span>
                        <div>
                            <h4 style="margin: 0 0 4px 0; font-size: 1rem; color: var(--text-primary);">${this.escapeHtml(item.title)}</h4>
                            <p style="margin: 0; font-size: 0.85rem; color: var(--text-secondary);">${this.escapeHtml(item.description)}</p>
                        </div>
                    </div>
                    <div style="font-size: 1.1rem; font-weight: 800; color: ${borderColor}; white-space: nowrap; margin-left: 15px;">
                        ${this.escapeHtml(item.metric)}
                    </div>
                </div>
            `;
        }).join('');
    }

    renderForecastTable() {
        const body = document.getElementById('forecast-table-body');
        const empty = document.getElementById('empty-forecast');
        if (!body) return;

        if (this.forecast.length === 0) {
            body.innerHTML = '';
            if (empty) empty.style.display = 'flex';
            return;
        }

        if (empty) empty.style.display = 'none';
        let totalEstimadoSum = 0;

        body.innerHTML = this.forecast.map(item => {
            totalEstimadoSum += parseFloat(item.costeTotalEstimado || 0);
            return `
                <tr>
                    <td style="font-weight:700; color:var(--text-primary);">${this.escapeHtml(item.nombre)}</td>
                    <td style="font-size:0.85rem; color:var(--text-muted);">${this.escapeHtml(item.sku)}</td>
                    <td class="text-center"><span class="status-badge pending">${item.stockActual}</span></td>
                    <td class="text-center">${item.stockMinimo}</td>
                    <td class="text-center" style="color:var(--cyber-cyan); font-weight:700;">${item.unidadesEnReparaciones}</td>
                    <td class="text-center" style="color:var(--cyber-pink); font-weight:800; font-size:1rem;">+${item.cantidadSugerida}</td>
                    <td class="text-right">${app.formatPrice(item.precioCoste)}</td>
                    <td class="text-right" style="font-weight:700; color:var(--electric-cyan);">${app.formatPrice(item.costeTotalEstimado)}</td>
                </tr>
            `;
        }).join('');

        const totalFoot = document.getElementById('forecast-total-summary');
        if (totalFoot) {
            totalFoot.textContent = `Total Compra Estimada: ${app.formatPrice(totalEstimadoSum)}`;
        }
    }

    _supplierGroups() {
        const groups = new Map();
        const provById = new Map((this.providers || []).map(p => [String(p.id), p]));
        for (const item of this.forecast) {
            const key = item.proveedorId || '__sin_proveedor__';
            if (!groups.has(key)) {
                const prov = item.proveedorId ? provById.get(String(item.proveedorId)) : null;
                groups.set(key, {
                    key,
                    nombre: prov?.nombre || item.proveedorNombre || 'Sin proveedor asignado',
                    telefono: prov?.telefono || item.proveedorTelefono || '',
                    items: []
                });
            }
            groups.get(key).items.push(item);
        }
        return [...groups.values()];
    }

    renderSupplierOrders() {
        const container = document.getElementById('supplier-orders-container');
        if (!container) return;
        if (!this.forecast.length) { container.innerHTML = ''; return; }
        const groups = this._supplierGroups();
        container.innerHTML = groups.map(g => {
            const marked = this.markedOrders.has(g.key);
            return `
                <div style="background:var(--bg-card);border:1px solid var(--border-color);border-radius:10px;padding:12px;margin-bottom:8px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;">
                    <div style="flex:1;min-width:220px;">
                        <div style="font-weight:700;color:var(--electric-cyan);">🏭 ${this.escapeHtml(g.nombre)} ${marked ? '<span class="badge badge-primary" style="font-size:0.65rem;">Pedido marcado</span>' : ''}</div>
                        <div style="font-size:0.78rem;color:var(--text-secondary);margin-top:4px;">${g.items.slice(0,4).map(i => `${this.escapeHtml(i.nombre)}: ${i.cantidadSugerida} uds.`).join(' · ')}${g.items.length > 4 ? ' · +' + (g.items.length - 4) + ' más' : ''}</div>
                    </div>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-primary btn-sm" data-supplier-order="${this.escapeHtml(g.key)}">📲 Enviar pedido WhatsApp</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-supplier-mark="${this.escapeHtml(g.key)}">${marked ? '↩️ Desmarcar' : '✅ Marcar pedido'}</button>
                    </div>
                </div>`;
        }).join('');
        container.querySelectorAll('[data-supplier-order]').forEach(b => b.addEventListener('click', () => this.sendSupplierOrder(b.dataset.supplierOrder)));
        container.querySelectorAll('[data-supplier-mark]').forEach(b => b.addEventListener('click', () => this.toggleMarkedOrder(b.dataset.supplierMark)));
    }

    async toggleMarkedOrder(key) {
        if (this.markedOrders.has(key)) this.markedOrders.delete(key); else this.markedOrders.add(key);
        try { await db.saveConfig('forecast_marked_orders', [...this.markedOrders]); } catch (_) {}
        this.renderSupplierOrders();
    }

    sendSupplierOrder(key) {
        const g = this._supplierGroups().find(x => String(x.key) === String(key));
        if (!g) return;
        const lines = g.items.map(i => `- ${i.nombre}: ${i.cantidadSugerida} uds. (Stock actual: ${i.stockActual})`).join('\n');
        const msg = `📋 *PEDIDO DE REPOSICIÓN - TALLER*\nProveedor: ${g.nombre}\n\n${lines}\n\nPor favor, confirme la recepción y plazo estimado de este pedido. ¡Gracias!`;
        const phone = String(g.telefono || '').replace(/[^0-9+]/g, '').replace(/^\+/, '');
        const url = window.buildWhatsAppUrl ? window.buildWhatsAppUrl(phone, msg) : (phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`);
        window.open(url, '_blank');
        if (key !== '__sin_proveedor__' && !this.markedOrders.has(key)) this.toggleMarkedOrder(key);
    }

    async exportForecastCsv() {
        if (this.forecast.length === 0) {
            app.showToast('No hay datos de pronóstico para exportar', 'warning');
            return;
        }

        const header = 'Producto,SKU,Categoría,Stock Actual,Stock Mínimo,En Reparaciones Activas,Cantidad Sugerida,Precio Coste,Coste Total Estimado';
        const rows = this.forecast.map(i => {
            const esc = v => `"${String(v || '').replace(/"/g, '""')}"`;
            return [
                esc(i.nombre),
                esc(i.sku),
                esc(i.categoria),
                i.stockActual,
                i.stockMinimo,
                i.unidadesEnReparaciones,
                i.cantidadSugerida,
                esc(i.precioCoste),
                esc(i.costeTotalEstimado)
            ].join(',');
        });

        const csvContent = [header, ...rows].join('\n');
        backupManager.downloadFile(csvContent, `Pronostico_Compras_${new Date().toISOString().split('T')[0]}.csv`, 'text/csv;charset=utf-8;');
        app.showToast('Reporte de pronóstico exportado', 'success');
    }

    escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str || '';
        return div.innerHTML;
    }
}

window.insightsUI = new InsightsUI();
