/**
 * VentasHistorialUI — Historial de ventas TPV y devoluciones parciales (paridad Android VentasHistorialScreen)
 */
class VentasHistorialUI {
    constructor() {
        this.facturas = [];
        this.search = '';
        this.bound = false;
    }

    async init() {
        if (!this.bound) {
            this.bound = true;
            document.getElementById('vh-search')?.addEventListener('input', (e) => {
                this.search = e.target.value || '';
                this.renderList();
            });
            document.getElementById('vh-list')?.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-vh-refund]');
                if (btn) this.openRefundModal(btn.dataset.vhRefund);
            });
        }
        await this.render();
    }

    esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    fmtDate(ts) {
        if (!ts) return '—';
        const d = new Date(ts);
        return isNaN(d) ? '—' : d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    isRefund(f) {
        const tipo = String(f.tipo_documento || f.tipoDocumento || f.tipo || '').toUpperCase();
        return tipo === 'FR' || tipo === 'RECTIFICATIVA' || !!f.factura_original_id || !!f.facturaOriginalId;
    }

    isBudget(f) {
        const tipo = String(f.tipo_documento || f.tipoDocumento || f.tipo || '').toUpperCase();
        return tipo === 'PRE' || tipo === 'PRO' || tipo === 'PRESUPUESTO' || f.tipo === 'presupuesto';
    }

    async load() {
        try {
            const all = await db.getAllFacturas();
            let list = (all || []).filter(f => !f.deleted && !this.isBudget(f));
            list = list.filter(f => this.isRefund(f) || true);
            if (window.sucursalesUI) list = window.sucursalesUI.filterByBranch(list) || list;
            list.sort((a, b) => Number(b.fecha || b.fecha_creacion || 0) - Number(a.fecha || a.fecha_creacion || 0));
            this.facturas = list;
        } catch (e) {
            console.error('VentasHistorial load error:', e);
            this.facturas = [];
        }
    }

    async render() {
        await this.load();
        this.renderList();
    }

    renderList() {
        const container = document.getElementById('vh-list');
        const totalEl = document.getElementById('vh-total');
        if (!container) return;
        const q = this.search.trim().toLowerCase();
        const filtered = this.facturas.filter(f => {
            if (!q) return true;
            const cli = (f.cliente_nombre || f.clienteNombre || f.cliente_id || '').toString().toLowerCase();
            const num = (f.numero || f.numeroFactura || '').toString().toLowerCase();
            return cli.includes(q) || num.includes(q);
        });

        const total = filtered.reduce((s, f) => s + Number(f.total || 0), 0);
        if (totalEl) totalEl.textContent = `Total recaudado: ${app.formatPrice(total)}`;

        if (!filtered.length) {
            container.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted);">No hay ventas registradas.</div>';
            return;
        }
        container.innerHTML = filtered.map(f => {
            const items = (f.lineas || f.items || []).map((l, i) => ({ idx: i, concepto: l.concepto || l.descripcion || 'Concepto', cantidad: Number(l.cantidad || 1), precio: Number(l.precio ?? l.precio_unitario ?? 0), total: Number(l.total ?? (Number(l.cantidad || 1) * Number(l.precio ?? 0))) }));
            const isRefundDoc = this.isRefund(f);
            const alreadyRefunded = this.facturas.some(x => this.isRefund(x) && String(x.factura_original_id || x.facturaOriginalId) === String(f.id));
            const canRefund = !isRefundDoc && items.length > 0 && !alreadyRefunded && !f.anulada;
            return `
            <div class="glass-panel" style="padding:14px;margin-bottom:10px;border:1px solid var(--border-color);">
                <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:flex-start;">
                    <div>
                        <div style="font-weight:800;color:${isRefundDoc ? 'var(--status-warning)' : 'var(--electric-cyan)'};font-size:1rem;">${this.esc(f.numero || f.numeroFactura || 'T-?')} ${isRefundDoc ? '· ABONO/DEVOLUCIÓN' : ''}</div>
                        <div style="font-size:0.78rem;color:var(--text-muted);">${this.fmtDate(f.fecha || f.fecha_creacion)}</div>
                        <div style="font-size:0.82rem;color:var(--text-secondary);margin-top:4px;">Cliente: ${this.esc(f.cliente_nombre || f.clienteNombre || f.cliente_id || '—')}${f.metodo_pago ? ' · Pago: ' + this.esc(f.metodo_pago) : ''}</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-size:1.1rem;font-weight:800;color:${isRefundDoc ? 'var(--danger)' : 'var(--status-completed)'};">${app.formatPrice(Number(f.total || 0))}</div>
                        ${f.rectificada ? '<span style="font-size:0.68rem;color:var(--text-muted);">Rectificada</span>' : ''}
                    </div>
                </div>
                <div style="margin-top:8px;font-size:0.8rem;color:var(--text-secondary);">
                    ${items.map(it => `<div style="display:flex;justify-content:space-between;gap:8px;padding:2px 0;"><span>${this.esc(it.concepto)} × ${it.cantidad}</span><span>${app.formatPrice(it.total)}</span></div>`).join('')}
                </div>
                ${f.notas ? `<div style="margin-top:6px;font-size:0.75rem;color:var(--text-muted);font-style:italic;">${this.esc(f.notas)}</div>` : ''}
                <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
                    ${canRefund ? `<button class="btn btn-sm btn-primary" data-vh-refund="${f.id}">↩️ Devolución / Abono</button>` : ''}
                    ${alreadyRefunded && !isRefundDoc ? '<span style="font-size:0.75rem;color:var(--status-warning);">Ya devuelta</span>' : ''}
                </div>
            </div>`;
        }).join('');
    }

    getItems(f) {
        return (f.lineas || f.items || []).map((l, idx) => ({
            idx,
            concepto: l.concepto || l.descripcion || 'Concepto',
            cantidad: Number(l.cantidad ?? l.quantity ?? 1),
            precio: Number(l.precio ?? l.precio_unitario ?? l.unitPrice ?? 0),
            total: Number(l.total ?? (Number(l.cantidad ?? 1) * Number(l.precio ?? 0))),
            stockItemId: l.stockItemId || l.stock_item_id || null
        }));
    }

    async openRefundModal(facturaId) {
        const original = await db.getFactura(facturaId);
        if (!original) { app.showToast('Venta no encontrada', 'error'); return; }
        if (this.isRefund(original)) { app.showToast('No se puede devolver un abono', 'error'); return; }
        if (original.anulada) { app.showToast('La venta está anulada', 'error'); return; }
        const already = this.facturas.find(x => this.isRefund(x) && String(x.factura_original_id || x.facturaOriginalId) === String(original.id));
        if (already) { app.showToast('Esta venta ya tiene una devolución registrada', 'warning'); return; }
        const items = this.getItems(original);
        if (!items.length) { app.showToast('La venta no tiene líneas para devolver', 'warning'); return; }

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.style.zIndex = '5600';
        overlay.innerHTML = `
            <div class="modal" style="max-width:520px;">
                <div class="modal-header">
                    <h2 class="modal-title">↩️ Devolución de ${this.esc(original.numero || original.numeroFactura || 'venta')}</h2>
                    <button class="modal-close" data-vh-close>✕</button>
                </div>
                <div class="modal-body" style="max-height:65vh;overflow-y:auto;">
                    <div id="vh-refund-items" style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;">
                        ${items.map(it => {
                            const max = Math.max(1, Math.floor(it.cantidad));
                            const unit = it.cantidad ? it.total / it.cantidad : it.precio;
                            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;border:1px solid var(--border-color);border-radius:8px;">
                                <div style="flex:1;">
                                    <div style="font-weight:600;font-size:0.88rem;">${this.esc(it.concepto)}</div>
                                    <div style="font-size:0.75rem;color:var(--text-secondary);">${app.formatPrice(unit)} / ud · disponible ${max}</div>
                                </div>
                                <select class="form-input" data-vh-qty="${it.idx}" style="width:78px;padding:5px;">
                                    ${Array.from({length:max+1},(_,q)=>`<option value="${q}">${q}</option>`).join('')}
                                </select>
                            </div>`;
                        }).join('')}
                    </div>
                    <div class="form-group">
                        <label class="form-label">Motivo de la devolución *</label>
                        <textarea id="vh-refund-motive" class="form-textarea" rows="2" placeholder="Describe el motivo de la devolución..."></textarea>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Motivo fiscal VeriFactu</label>
                        <select id="vh-refund-verifactu-motivo" class="form-input">
                            <option value="">Sin motivo fiscal</option>
                            <option value="S1">S1 - Número de la factura</option>
                            <option value="S2">S2 - Serie de la factura</option>
                            <option value="I1">I1 - Devolución de bienes o envases</option>
                            <option value="I2">I2 - Devolución de servicios</option>
                            <option value="I3">I3 - Descuentos y bonificaciones</option>
                            <option value="I4">I4 - Otras causas</option>
                        </select>
                    </div>
                    <div style="text-align:right;font-weight:800;color:var(--electric-cyan);font-size:1.05rem;">Total a devolver: <span id="vh-refund-total">0,00 €</span></div>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" data-vh-close>Cancelar</button>
                    <button type="button" class="btn btn-primary" id="vh-refund-confirm">CONFIRMAR DEVOLUCIÓN</button>
                </div>
            </div>`;
        document.body.appendChild(overlay);
        const close = () => overlay.remove();
        overlay.querySelectorAll('[data-vh-close]').forEach(b => b.addEventListener('click', close));
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

        const recalc = () => {
            let total = 0;
            overlay.querySelectorAll('[data-vh-qty]').forEach(sel => {
                const it = items.find(x => String(x.idx) === String(sel.dataset.vhQty));
                const q = Number(sel.value || 0);
                if (it && q > 0) total += (it.total / it.cantidad) * q;
            });
            document.getElementById('vh-refund-total').textContent = app.formatPrice(total);
        };
        overlay.querySelectorAll('[data-vh-qty]').forEach(sel => sel.addEventListener('change', recalc));
        document.getElementById('vh-refund-confirm')?.addEventListener('click', async () => {
            const selections = [];
            overlay.querySelectorAll('[data-vh-qty]').forEach(sel => {
                const it = items.find(x => String(x.idx) === String(sel.dataset.vhQty));
                const q = Number(sel.value || 0);
                if (it && q > 0) selections.push({ ...it, qty: q });
            });
            const motivo = (document.getElementById('vh-refund-motive')?.value || '').trim();
            const motivoFiscal = (document.getElementById('vh-refund-verifactu-motivo')?.value || '').toUpperCase() || null;
            if (!selections.length) { app.showToast('Selecciona al menos una unidad a devolver', 'error'); return; }
            if (!motivo) { app.showToast('Indica el motivo de la devolución', 'error'); return; }
            try {
                const num = await this.processRefund(original, selections, motivo, motivoFiscal);
                close();
                app.showToast(`Devolución registrada: ${num}`, 'success');
                await this.render();
            } catch (e) {
                console.error('Refund error:', e);
                app.showToast('Error en devolución: ' + (e.message || e), 'error');
            }
        });
    }

    async nextRefundNumber() {
        const year = new Date().getFullYear();
        const all = await db.getAllFacturas();
        let max = 0;
        (all || []).forEach(f => {
            const n = String(f.numero || f.numeroFactura || '');
            if (n.startsWith(`FR-${year}-`)) {
                const m = n.match(/(\d+)$/);
                if (m) max = Math.max(max, parseInt(m[1], 10) || 0);
            }
        });
        return `FR-${year}-${String(max + 1).padStart(4, '0')}`;
    }

    async processRefund(original, selections, motivo, motivoFiscal) {
        const activeSession = await db.getActiveSession().catch(() => null);
        if (!activeSession) throw new Error('No hay una sesión de caja abierta. Ábrela antes de devolver.');
        const branch = (await db.getSelectedSucursalId().catch(() => '')) || original.sucursal_id || original.sucursalId || 'default';
        const refundTotal = selections.reduce((s, x) => s + (x.total / x.cantidad) * x.qty, 0);
        const totalOriginal = Number(original.total || 0);
        const baseOriginal = Number(original.base_imponible ?? original.subtotal ?? 0);
        const ivaRate = baseOriginal > 0 ? (Number(original.iva || 0) / baseOriginal) : ((Number(original.impuestos ?? original.porcentaje_iva ?? 21) || 21) / 100);
        const baseRefund = -(refundTotal / (1 + (Number.isFinite(ivaRate) ? ivaRate : 0.21)));
        const ivaRefund = -(refundTotal + baseRefund);
        const refundId = (crypto.randomUUID ? crypto.randomUUID() : ('refund-' + Date.now() + '-' + Math.random().toString(16).slice(2)));
        const frNumero = await this.nextRefundNumber();

        const lineas = selections.map(sel => {
            const qty = -Math.abs(sel.qty);
            const totalLine = -Math.abs((sel.total / sel.cantidad) * sel.qty);
            return {
                descripcion: '[DEVOLUCIÓN] ' + sel.concepto,
                concepto: '[DEVOLUCIÓN] ' + sel.concepto,
                cantidad: qty,
                precio: sel.precio,
                total: totalLine,
                stockItemId: sel.stockItemId || null,
                stock_item_id: sel.stockItemId || null
            };
        });

        const refund = {
            id: refundId,
            numero: frNumero,
            numeroFactura: frNumero,
            fecha: Date.now(),
            fecha_creacion: Date.now(),
            cliente_id: original.cliente_id || original.clienteId,
            clienteId: original.cliente_id || original.clienteId,
            cliente_nombre: original.cliente_nombre || original.clienteNombre || '',
            base_imponible: baseRefund,
            subtotal: baseRefund,
            baseImponible: baseRefund,
            iva: ivaRefund,
            irpf: 0,
            porcentaje_iva: Number(original.porcentaje_iva ?? original.impuestos ?? 21) || 21,
            porcentajeIVA: Number(original.porcentaje_iva ?? original.impuestos ?? 21) || 21,
            impuestos: Number(original.porcentaje_iva ?? original.impuestos ?? 21) || 21,
            total: -Math.abs(refundTotal),
            metodo_pago: original.metodo_pago || 'EFECTIVO',
            estado: 'pagada',
            pagada: true,
            anulada: false,
            rectificada: false,
            tipo: 'FR',
            tipo_documento: 'FR',
            tipoDocumento: 'FR',
            factura_original_id: original.id,
            facturaOriginalId: original.id,
            notas: `DEVOLUCIÓN DE: ${original.numero || original.numeroFactura || ''}. MOTIVO: ${motivo}${motivoFiscal ? ' | VERIFACTU: ' + motivoFiscal : ''}`,
            lineas,
            items: lineas,
            sucursalId: branch,
            sucursal_id: branch,
            monedaSimbolo: original.monedaSimbolo || original.moneda_simbolo || '€',
            monedaCodigo: original.monedaCodigo || original.moneda_codigo || 'EUR',
            moneda_simbolo: original.moneda_simbolo || original.monedaSimbolo || '€',
            moneda_codigo: original.moneda_codigo || original.monedaCodigo || 'EUR',
            motivoRectificacion: motivoFiscal || 'I4',
            descripcion: motivo,
            sincronizado: false,
            synced: false
        };

        let saved = await db.saveFactura(refund);
        try {
            if (window.VerifactuHasher && ['FAC', 'T', 'FR'].includes(VerifactuHasher._tipoDocumento(saved))) {
                saved.desglose_iva = VerifactuHasher.serializarDesgloseIva(VerifactuHasher.calcularDesgloseIva(saved));
                saved.desgloseIva = saved.desglose_iva;
                await db.saveFactura(saved);
                saved = await db.getFactura(saved.id) || saved;
                const prevEvento = await db.getLastVerifactuEvento(saved.sucursal_id || saved.sucursalId || null);
                const eventoFiscal = await VerifactuHasher.generarEventoFiscalDesdeFactura(saved, 'RECTIFICACION', motivoFiscal || 'I4', prevEvento);
                await db.addVerifactuEvento(eventoFiscal);
                saved.hashVerifactu = eventoFiscal.hashEvento;
                saved.verifactuSecuencia = eventoFiscal.secuencia;
                saved.hashEventoId = eventoFiscal.id;
                if (eventoFiscal.aeatEnvelope) { saved.desglose_iva = eventoFiscal.aeatEnvelope; saved.desgloseIva = eventoFiscal.aeatEnvelope; }
                await db.saveFactura(saved);
            }
        } catch (vfErr) { console.warn('Refund Veri*Factu error:', vfErr); }
        original.rectificada = true;
        original.rectificada_por = saved.id;
        await db.saveFactura(original);

        // Restaurar stock de los artículos devueltos
        for (const sel of selections) {
            let prod = null;
            if (sel.stockItemId) prod = await db.getProduct(sel.stockItemId).catch(() => null);
            if (!prod) {
                const prods = await db.getAllProducts().catch(() => []);
                prod = (prods || []).find(p => String(p.nombre || '').trim().toLowerCase() === String(sel.concepto || '').trim().toLowerCase());
            }
            if (prod && prod.type !== 'service' && !prod.esServicio) {
                const oldStock = parseInt(prod.stock ?? prod.stock_actual ?? prod.cantidad) || 0;
                const newStock = oldStock + Math.abs(sel.qty);
                prod.stock = newStock;
                await db.saveProduct(prod);
                try {
                    await db.addStockMovement({
                        productId: prod.id,
                        productoNombre: prod.nombre || prod.name,
                        cantidad: Math.abs(sel.qty),
                        tipo: 'ENTRADA',
                        motivo: 'DEVOLUCION',
                        stockAnterior: oldStock,
                        stockNuevo: newStock,
                        sucursalId: branch,
                        sucursal_id: branch,
                        fecha: Date.now()
                    });
                } catch (e) { console.warn('Refund stock movement:', e); }
            }
        }

        // Movimiento negativo de caja (según método de pago original o reparto por movimientos originales)
        try {
            const movs = await db.getMovimientosBySession(activeSession.id).catch(() => []);
            const method = String(original.metodo_pago || 'EFECTIVO').toUpperCase();
            const map = {
                EFECTIVO: 'VENTA_EFECTIVO', CASH: 'VENTA_EFECTIVO',
                TARJETA: 'VENTA_TARJETA', CARD: 'VENTA_TARJETA',
                TRANSFERENCIA: 'VENTA_TRANSFERENCIA', TRANSFER: 'VENTA_TRANSFERENCIA',
                BIZUM: 'VENTA_BIZUM'
            };
            await db.addCajaMovimiento({
                sesionId: activeSession.id,
                fecha: Date.now(),
                tipo: map[method] || 'VENTA_EFECTIVO',
                cantidad: -Math.abs(refundTotal),
                concepto: `DEVOLUCIÓN ${frNumero} (abono de ${original.numero || ''})`,
                referenciaId: refundId,
                referencia_id: refundId,
                sucursalId: branch,
                sucursal_id: branch
            });
        } catch (e) { console.warn('Refund cash movement:', e); }

        // Trigger sync without blocking UI
        setTimeout(() => { try { window.syncManager?.sync(false, { silent: true }); } catch (_) {} }, 800);
        return frNumero;
    }
}

window.ventasHistorialUI = new VentasHistorialUI();
