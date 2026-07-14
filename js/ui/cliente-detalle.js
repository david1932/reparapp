class ClienteDetalleUI {
    constructor() {
        this.currentCliente = null;
        this._reparaciones = [];
        this._facturas = [];
    }

    async showCliente(clienteId) {
        const container = document.getElementById('view-cliente-detalle');
        if (!container) return;

        this.currentCliente = await db.getCliente(clienteId);
        if (!this.currentCliente) {
            container.innerHTML = `<div class="error-message">Cliente no encontrado</div>`;
            return;
        }

        const reparaciones = await this.getReparaciones(clienteId);
        const facturas = await this.getFacturas(clienteId);
        const totalGastado = facturas.reduce((s, f) => s + (parseFloat(f.total) || 0), 0);

        this._reparaciones = reparaciones;
        this._facturas = facturas;

        container.innerHTML = this.renderHtml(this.currentCliente, reparaciones, facturas, totalGastado);
        this.bindEvents(this.currentCliente, reparaciones, facturas);
    }

    getReparaciones(clienteId) {
        return new Promise(resolve => {
            const tx = db.db.transaction('reparaciones', 'readonly');
            const store = tx.objectStore('reparaciones');
            const index = store.index('cliente_id');
            const request = index.getAll(clienteId);
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => resolve([]);
        });
    }

    getFacturas(clienteId) {
        return new Promise(resolve => {
            const tx = db.db.transaction('facturas', 'readonly');
            const store = tx.objectStore('facturas');
            const index = store.index('cliente_id');
            const request = index.getAll(clienteId);
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => resolve([]);
        });
    }

    escapeHtml(text) {
        if (!text) return '';
        return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    formatDate(d) {
        if (!d) return 'N/A';
        const date = new Date(d);
        if (isNaN(date)) return d;
        return date.toLocaleDateString('es-ES', { year: 'numeric', month: '2-digit', day: '2-digit' });
    }

    formatCurrency(amount) {
        return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount || 0);
    }

    renderWarranties(reparaciones) {
        const now = Date.now();
        const conGarantia = reparaciones.filter(r =>
            r.estado === 'entregado' && r.garantia_meses && r.garantia_meses > 0
        );
        if (conGarantia.length === 0) return '';

        return `
        <div class="cliente-warranties" style="margin-bottom:16px;">
            <h4 style="font-size:0.95rem;margin:0 0 10px 0;color:var(--text-secondary);display:flex;align-items:center;gap:6px;">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4CAF50" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                Garantías activas
            </h4>
            <div style="display:grid;gap:8px;">
                ${conGarantia.map(r => {
                    const fechaBase = r.fecha_entrega || r.fecha_creacion || now;
                    const diasGarantia = r.garantia_meses * 30;
                    const vencimiento = fechaBase + diasGarantia * 86400000;
                    const diasRestantes = Math.ceil((vencimiento - now) / 86400000);
                    const activa = diasRestantes > 0;
                    return `
                    <div style="display:flex;align-items:center;gap:12px;padding:10px 14px;background:${activa ? 'rgba(76,175,80,0.06)' : 'var(--bg-secondary)'};border-radius:10px;border:1px solid ${activa ? 'rgba(76,175,80,0.2)' : 'var(--border-color)'};">
                        <span style="font-size:1.2rem;line-height:1;">${activa ? '✅' : '⚠️'}</span>
                        <div style="flex:1;min-width:0;">
                            <div style="font-weight:600;font-size:0.9rem;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${this.escapeHtml(r.marca || '')} ${this.escapeHtml(r.modelo || '')}</div>
                            <div style="font-size:0.8rem;color:var(--text-muted);margin-top:2px;">
                                ${activa ? `Expira: ${this.formatDate(vencimiento)} (${diasRestantes} días)` : 'Garantía vencida'}
                            </div>
                        </div>
                        <span style="font-size:0.8rem;color:var(--text-muted);white-space:nowrap;font-weight:500;">${r.garantia_meses} meses</span>
                    </div>`;
                }).join('')}
            </div>
        </div>`;
    }

    renderHtml(cliente, reparaciones, facturas, totalGastado) {
        const repCount = reparaciones.length;
        const facCount = facturas.length;

        return `
            <div class="page-header" style="padding:10px 0;">
                <button class="btn btn-sm btn-secondary" id="btn-back-clientes" style="font-size:0.85rem;">
                    ← Volver
                </button>
                <div style="display:flex;align-items:center;gap:10px;justify-content:center;flex:1;">
                    <h2 style="margin:0;font-size:1.25rem;line-height:1.3;text-align:center;">${this.escapeHtml(cliente.nombre)} ${this.escapeHtml(cliente.apellidos || '')}</h2>
                    <button class="btn-icon" id="btn-edit-cliente" title="Editar cliente" style="background:none;border:none;cursor:pointer;color:var(--primary);padding:4px;display:inline-flex;align-items:center;">
                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    </button>
                </div>
                <div style="display:flex;gap:6px;">
                    <button class="btn btn-sm btn-primary" id="btn-new-repair" style="font-size:0.85rem;">+ Reparación</button>
                    <button class="btn btn-sm btn-primary" id="btn-new-invoice" style="font-size:0.85rem;">+ Factura</button>
                </div>
            </div>
            <div class="cliente-detalle-hero">
                <div class="cliente-detalle-name">
                    ${this.escapeHtml(cliente.nombre)} ${this.escapeHtml(cliente.apellidos || '')}
                </div>
                ${cliente.dni ? `<div class="cliente-detalle-dni-badge">${this.escapeHtml(cliente.dni)}</div>` : ''}
                <div class="cliente-detalle-contact">
                    ${cliente.telefono ? `<div class="cliente-detalle-contact-row"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--cyber-cyan)" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg> ${this.escapeHtml(cliente.telefono)}</div>` : ''}
                    ${cliente.email ? `<div class="cliente-detalle-contact-row"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--cyber-purple)" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg> ${this.escapeHtml(cliente.email)}</div>` : ''}
                    ${cliente.direccion ? `<div class="cliente-detalle-contact-row"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--cyber-pink)" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> ${this.escapeHtml(cliente.direccion)}</div>` : ''}
                </div>
                <div class="cliente-detalle-stats">
                    <div class="cliente-detalle-stat">
                        <div class="cliente-detalle-stat-value">${this.formatCurrency(totalGastado)}</div>
                        <div class="cliente-detalle-stat-label">💰 Total gastado</div>
                    </div>
                    <div class="cliente-detalle-stat-sep"></div>
                    <div class="cliente-detalle-stat">
                        <div class="cliente-detalle-stat-value">${repCount}</div>
                        <div class="cliente-detalle-stat-label">🔧 Reparaciones</div>
                    </div>
                    <div class="cliente-detalle-stat-sep"></div>
                    <div class="cliente-detalle-stat">
                        <div class="cliente-detalle-stat-value">${facCount}</div>
                        <div class="cliente-detalle-stat-label">📄 Facturas</div>
                    </div>
                </div>
            </div>

                ${this.renderWarranties(reparaciones)}

                <div style="display:grid;grid-template-columns:1fr 20px 1fr;gap:0;margin-top:4px;">
                    <div>
                        <div class="cliente-detalle-section-header">
                            <svg class="cliente-header-icon" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
                            Reparaciones (${repCount})
                        </div>
                        ${this.renderReparaciones(reparaciones)}
                    </div>
                    <div style="display:flex;align-items:stretch;padding:0 9px;">
                        <div style="width:1px;background:linear-gradient(to bottom, transparent, rgba(0,168,255,0.3), transparent);"></div>
                    </div>
                    <div>
                        <div class="cliente-detalle-section-header">
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
                            Facturas (${facCount})
                        </div>
                        ${this.renderFacturas(facturas)}
                    </div>
                </div>`;
    }

    renderReparaciones(reparaciones) {
        if (!reparaciones.length) return '<p style="text-align:center;padding:40px 20px;color:var(--text-muted);font-size:0.9rem;">No hay reparaciones registradas.</p>';
        return `
            <div style="display:grid;gap:10px;">
                ${reparaciones.map(r => {
                    const disp = [r.marca, r.modelo].filter(Boolean).join(' ') || r.dispositivo || 'Sin dispositivo';
                    const estado = r.estado || 'pendiente';
                    const estadoClass = estado.toLowerCase().replace(/\s+/g, '-');
                    const precio = r.precio_final || r.precio;
                    return `
                    <div class="card repair-card-v2 cliente-repair-card" data-repair-id="${r.id}" style="flex-direction:column;padding:0;gap:0;">
                        <!-- Header: device + status -->
                        <div class="card-visible-info" style="padding:10px 12px 6px 12px;display:flex;align-items:flex-start;justify-content:space-between;gap:10px;cursor:pointer;user-select:none;width:100%;box-sizing:border-box;">
                            <div style="flex:1;min-width:0;">
                                <h3 class="card-title" style="margin:0 0 3px 0;font-size:0.95rem;font-weight:700;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;">${this.escapeHtml(disp)}</h3>
                                <div style="font-size:0.8rem;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;">${this.escapeHtml(r.problema || r.descripcionProblema || '')}</div>
                                <div style="font-size:0.72rem;color:var(--text-muted);margin-top:3px;">${this.formatDate(r.fecha_creacion || r.fechaEntrada)}</div>
                            </div>
                            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0;">
                                <span class="status-badge status-${estadoClass}" style="font-size:0.7rem;padding:2px 8px;">${estado}</span>
                                ${precio ? `<span class="price" style="font-size:0.9rem;font-weight:800;">${this.formatCurrency(precio)}</span>` : ''}
                            </div>
                        </div>
                        <!-- Footer: action buttons -->
                        <div class="card-footer" style="display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end;border-top:1px solid var(--border-color);padding:6px 10px;align-items:center;width:100%;box-sizing:border-box;">
                            <button class="btn btn-icon btn-sm" data-action="rep-status" data-id="${r.id}" title="Cambiar estado" style="color:var(--electric-blue);">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                            </button>
                            <button class="btn btn-icon btn-sm" data-action="rep-link" data-id="${r.id}" title="Copiar enlace seguimiento" style="color:var(--electric-cyan);">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                            </button>
                            <button class="btn btn-icon btn-sm" data-action="rep-whatsapp" data-id="${r.id}" title="WhatsApp" style="color:#25D366;">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 1 1-7.6-13.1 8.38 8.38 0 0 1 3.8.9L21 3z"/></svg>
                            </button>
                            <button class="btn btn-icon btn-sm" data-action="rep-edit" data-id="${r.id}" title="Editar">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                            </button>
                            <button class="btn btn-icon btn-sm" data-action="rep-print" data-id="${r.id}" title="Imprimir ticket">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                            </button>
                            <button class="btn btn-icon btn-sm" data-action="rep-label" data-id="${r.id}" title="Imprimir etiqueta" style="color:var(--electric-cyan);">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
                            </button>
                            <button class="btn btn-icon btn-sm" data-action="rep-convert" data-id="${r.id}" title="Convertir" style="color:#FF9800;">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
                            </button>
                            <button class="btn btn-icon btn-sm btn-delete" data-action="rep-delete" data-id="${r.id}" title="Eliminar" style="color:var(--danger);">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                            </button>
                        </div>
                    </div>`;
                }).join('')}
            </div>`;
    }

    renderFacturas(facturas) {
        if (!facturas.length) return '<p style="text-align:center;padding:40px 20px;color:var(--text-muted);font-size:0.9rem;">No hay facturas registradas.</p>';
        return `
            <div style="display:grid;gap:10px;">
                ${facturas.map(f => {
                    const tipo = (f.tipo || 'F').toUpperCase();
                    const tipoBadgeColor = tipo === 'P' ? 'var(--cyber-purple)' : 'var(--electric-blue)';
                    const tipoLabel = tipo === 'P' ? 'PRESUPUESTO' : 'FACTURA';
                    return `
                    <div class="card cliente-factura-card" data-factura-id="${f.id}" style="cursor:pointer;flex-direction:column;padding:0;gap:0;">
                        <!-- Top row: number + tipo + total -->
                        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:10px 12px 6px 12px;">
                            <div style="flex:1;min-width:0;">
                                <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">
                                    <span style="font-size:0.65rem;font-weight:700;padding:1px 6px;border:1px solid ${tipoBadgeColor};color:${tipoBadgeColor};letter-spacing:1px;">${tipoLabel}</span>
                                    <h3 class="card-title" style="margin:0;font-size:0.95rem;font-weight:700;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;">${this.escapeHtml(f.numero || f.id?.substring(0,8) || '')}</h3>
                                </div>
                                <div style="display:flex;align-items:center;gap:4px;font-size:0.78rem;color:var(--text-muted);">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    ${this.formatDate(f.fecha)}
                                </div>
                            </div>
                            <div style="text-align:right;flex-shrink:0;">
                                <span class="price" style="font-size:1rem;font-weight:800;">${this.formatCurrency(f.total)}</span>
                            </div>
                        </div>
                        <!-- Footer: action buttons -->
                        <div class="card-footer" style="display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end;border-top:1px solid var(--border-color);padding:6px 10px;align-items:center;width:100%;box-sizing:border-box;">
                            <button class="btn btn-icon btn-sm btn-pdf" data-action="fac-pdf" data-id="${f.id}" title="Ver / Generar PDF" style="color:var(--primary);">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>
                            </button>
                            <button class="btn btn-icon btn-sm" data-action="fac-print" data-id="${f.id}" title="Imprimir ticket">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                            </button>
                            <button class="btn btn-icon btn-sm" data-action="fac-edit" data-id="${f.id}" title="Editar">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                            </button>
                            <button class="btn btn-icon btn-sm btn-delete" data-action="fac-delete" data-id="${f.id}" title="Eliminar" style="color:var(--danger);">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                            </button>
                        </div>
                    </div>`;
                }).join('')}
            </div>`;
    }

    bindEvents(cliente, reparaciones, facturas) {
        document.getElementById('btn-back-clientes')?.addEventListener('click', () => {
            navigation.navigateTo('clientes');
        });

        document.getElementById('btn-edit-cliente')?.addEventListener('click', () => {
            if (typeof clientsUI !== 'undefined') {
                clientsUI.openModal(cliente.id);
            }
        });

        document.getElementById('btn-new-repair')?.addEventListener('click', () => {
            navigation.navigateTo('reparaciones', { clienteId: cliente.id });
        });

        document.getElementById('btn-new-invoice')?.addEventListener('click', () => {
            navigation.navigateTo('facturas', { clienteId: cliente.id });
        });

        this._bindRepairActions(reparaciones);
        this._bindInvoiceActions(facturas);
    }

    _bindRepairActions(reparaciones) {
        document.querySelectorAll('.cliente-repair-card').forEach(card => {
            card.addEventListener('click', (e) => {
                if (e.target.closest('button')) return;
                const id = card.dataset.repairId;
                const rep = reparaciones.find(r => r.id === id);
                if (rep && typeof repairsUI !== 'undefined') repairsUI.openModal(id);
            });
        });

        document.querySelectorAll('[data-action="rep-status"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof repairsUI !== 'undefined') repairsUI.cycleStatus(btn.dataset.id);
            });
        });

        document.querySelectorAll('[data-action="rep-link"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof repairsUI !== 'undefined') repairsUI.copyTrackingLink(btn.dataset.id);
            });
        });

        document.querySelectorAll('[data-action="rep-whatsapp"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof repairsUI !== 'undefined') repairsUI.sendWhatsAppPro(btn.dataset.id);
            });
        });

        document.querySelectorAll('[data-action="rep-edit"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof repairsUI !== 'undefined') repairsUI.openModal(btn.dataset.id);
            });
        });

        document.querySelectorAll('[data-action="rep-print"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                const rep = reparaciones.find(r => r.id === id) || await db.getReparacion(id);
                if (rep && window.printer) {
                    const cli = await db.getCliente(rep.cliente_id);
                    window.printer.printRepairTicket(rep, cli);
                }
            });
        });

        document.querySelectorAll('[data-action="rep-label"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                const rep = reparaciones.find(r => r.id === id) || await db.getReparacion(id);
                if (rep && window.printer && window.printer.printLabel) {
                    const cli = await db.getCliente(rep.cliente_id);
                    window.printer.printLabel(rep, cli);
                }
            });
        });

        document.querySelectorAll('[data-action="rep-convert"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof repairsUI !== 'undefined') repairsUI.showConversionOptions(btn.dataset.id);
            });
        });

        document.querySelectorAll('[data-action="rep-delete"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                if (typeof repairsUI !== 'undefined') {
                    repairsUI.confirmDeleteRepair ? repairsUI.confirmDeleteRepair(id) : (() => {
                        app.confirmDelete(
                            i18n.t('rep_delete_confirm'),
                            i18n.t('dlg_delete_warning'),
                            async () => {
                                await repairsUI.deleteReparacion(id);
                                this._reparaciones = this._reparaciones.filter(r => r.id !== id);
                                this.showCliente(this.currentCliente.id);
                            }
                        );
                    })();
                }
            });
        });
    }

    _bindInvoiceActions(facturas) {
        document.querySelectorAll('.cliente-factura-card').forEach(card => {
            card.addEventListener('click', async (e) => {
                if (e.target.closest('button')) return;
                const id = card.dataset.facturaId;
                if (!id) return;
                // Open the invoice modal/PDF directly
                if (typeof invoicesUI !== 'undefined') {
                    invoicesUI.openModal(id);
                } else {
                    const f = facturas.find(f => f.id === id);
                    if (f?.pdf_data) {
                        const win = window.open('');
                        if (win) {
                            win.document.write(`<iframe src="${f.pdf_data}" style="width:100%;height:100%;border:none;"></iframe>`);
                            win.document.title = `Factura ${f.numero || id}`;
                        }
                    }
                }
            });
        });

        document.querySelectorAll('[data-action="fac-pdf"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                if (typeof invoicesUI !== 'undefined') {
                    invoicesUI.generatePDF(id);
                } else {
                    const f = facturas.find(f => f.id === id);
                    if (f?.pdf_data) {
                        const win = window.open('');
                        if (win) {
                            win.document.write(`<iframe src="${f.pdf_data}" style="width:100%;height:100%;border:none;"></iframe>`);
                            win.document.title = `Factura ${f.numero || id}`;
                        }
                    }
                }
            });
        });

        document.querySelectorAll('[data-action="fac-print"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                const f = facturas.find(f => f.id === id) || await db.getFactura(id);
                if (f && window.printer) {
                    const cli = await db.getCliente(f.cliente_id);
                    window.printer.printInvoiceTicket(f, cli);
                }
            });
        });

        document.querySelectorAll('[data-action="fac-edit"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                if (typeof invoicesUI !== 'undefined') invoicesUI.openModal(id);
            });
        });

        document.querySelectorAll('[data-action="fac-delete"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                if (typeof invoicesUI !== 'undefined') {
                    app.confirmDelete(
                        i18n.t('inv_delete_confirm'),
                        i18n.t('dlg_delete_warning'),
                        async () => {
                            await invoicesUI.deleteFactura(id);
                            this._facturas = this._facturas.filter(f => f.id !== id);
                            this.showCliente(this.currentCliente.id);
                        }
                    );
                }
            });
        });
    }
}

window.clienteDetalleUI = new ClienteDetalleUI();
