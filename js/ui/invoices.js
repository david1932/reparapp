/**
 * Invoices UI Module
 * Interfaz de gestión de facturas
 */

class InvoicesUI {
    constructor() {
        this.facturas = [];
        this.clientes = [];
        this.searchQuery = '';
        this.filterClienteId = null;
        this.filterTipo = '';
        this.filterMetodo = '';
        this.filterDesde = '';
        this.filterHasta = '';
        this.lineas = [];
        this._allInventario = [];
        this._allReparaciones = [];
    }

    /**
     * Inicializa el módulo
     */
    init() {
        // Botón nueva factura
        document.getElementById('btn-add-factura')?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            // Cerrar teclado si estuviera abierto
            if (document.activeElement && document.activeElement.tagName !== 'BODY') {
                document.activeElement.blur();
            }
            this.openModal();
        });

        // Búsqueda
        document.getElementById('search-facturas')?.addEventListener('input', (e) => {
            this.searchQuery = e.target.value;
            this.render();
        });

        // Filtro cliente
        document.getElementById('filter-fac-cliente')?.addEventListener('change', (e) => {
            this.filterClienteId = e.target.value || null;
            this.render();
        });

        // Filtro tipo
        document.getElementById('filter-fac-tipo')?.addEventListener('change', (e) => {
            this.filterTipo = e.target.value;
            this.render();
        });

        // Filtro metodo pago
        document.getElementById('filter-fac-metodo')?.addEventListener('change', (e) => {
            this.filterMetodo = e.target.value;
            this.render();
        });

        // Filtro fecha desde
        document.getElementById('filter-fac-desde')?.addEventListener('change', (e) => {
            this.filterDesde = e.target.value;
            this.render();
        });

        // Filtro fecha hasta
        document.getElementById('filter-fac-hasta')?.addEventListener('change', (e) => {
            this.filterHasta = e.target.value;
            this.render();
        });

        // Formulario
        document.getElementById('form-factura')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveFactura();
        });

        // Cerrar modal
        document.querySelectorAll('[data-close-modal="modal-factura"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeModal());
        });

        // Selección de cliente - auto-rellenar datos y filtrar reparaciones
        document.getElementById('factura-cliente')?.addEventListener('change', (e) => {
            this.onClienteChange(e.target.value);
            this.loadReparacionesByCliente(e.target.value);
        });

        // Añadir línea
        document.getElementById('btn-add-linea')?.addEventListener('click', () => {
            this.addLinea();
        });

        // Botón editar fecha (abrir calendario)
        document.getElementById('btn-edit-fecha')?.addEventListener('click', () => {
            document.getElementById('factura-fecha')?.showPicker();
        });

        // View Mode Toggle
        document.querySelectorAll('#view-facturas .view-mode-toggle button').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.classList.contains('mode-list') ? 'mode-list' :
                    btn.classList.contains('mode-small') ? 'mode-small' : 'mode-large';
                this.setViewMode(mode);
            });
        });

        // Restore saved view mode
        this.setViewMode(localStorage.getItem('invoices-view-mode') || 'mode-large');
    }

    setViewMode(mode) {
        // Update grid class
        const grid = document.getElementById('facturas-grid');
        grid.classList.remove('mode-list', 'mode-small', 'mode-large');
        grid.classList.add(mode);

        // Update active button
        document.querySelectorAll('#view-facturas .view-mode-toggle button').forEach(btn => {
            btn.classList.remove('active');
            if (btn.classList.contains(mode)) {
                btn.classList.add('active');
            }
        });

        // Save preference
        localStorage.setItem('invoices-view-mode', mode);
    }

    populateClienteFilter() {
        const select = document.getElementById('filter-fac-cliente');
        if (!select || select.dataset.populated) return;
        select.dataset.populated = '1';
        const currentVal = select.value;
        select.innerHTML = '<option value="">Todos los clientes</option>';
        (this.clientes || []).forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.id;
            opt.textContent = c.nombre + (c.apellido ? ' ' + c.apellido : '');
            select.appendChild(opt);
        });
        select.value = currentVal;
    }

    clearFilters() {
        this.filterClienteId = null;
        this.filterTipo = '';
        this.filterMetodo = '';
        this.filterDesde = '';
        this.filterHasta = '';
        document.getElementById('filter-fac-cliente') && (document.getElementById('filter-fac-cliente').value = '');
        document.getElementById('filter-fac-tipo') && (document.getElementById('filter-fac-tipo').value = '');
        document.getElementById('filter-fac-metodo') && (document.getElementById('filter-fac-metodo').value = '');
        document.getElementById('filter-fac-desde') && (document.getElementById('filter-fac-desde').value = '');
        document.getElementById('filter-fac-hasta') && (document.getElementById('filter-fac-hasta').value = '');
        this.searchQuery = '';
        const searchInput = document.getElementById('search-facturas');
        if (searchInput) searchInput.value = '';
        this.render();
    }

    applyFilters(invoices) {
        if (this.filterClienteId) {
            invoices = invoices.filter(f => String(f.cliente_id || f.clienteId || '') === String(this.filterClienteId));
        }
        if (this.filterTipo) {
            const targetTipo = this.filterTipo.toLowerCase();
            invoices = invoices.filter(f => {
                const tipo = (f.tipo || 'factura').toLowerCase();
                if (targetTipo === 'factura') return tipo === 'factura' || tipo === 'ticket' || tipo === 'venta';
                return tipo === targetTipo;
            });
        }
        if (this.filterMetodo) {
            const targetMetodo = this.filterMetodo.toUpperCase();
            invoices = invoices.filter(f => {
                const metodo = (f.metodo_pago || f.metodoPago || f.metodo || '').toUpperCase();
                return metodo.includes(targetMetodo);
            });
        }
        if (this.filterDesde) {
            const desde = new Date(this.filterDesde + 'T00:00:00').getTime();
            if (!isNaN(desde)) {
                invoices = invoices.filter(f => {
                    const fecha = Number(f.fecha || f.fecha_creacion || f.ultima_modificacion || 0);
                    return fecha > 0 && fecha >= desde;
                });
            }
        }
        if (this.filterHasta) {
            const hasta = new Date(this.filterHasta + 'T23:59:59').getTime();
            if (!isNaN(hasta)) {
                invoices = invoices.filter(f => {
                    const fecha = Number(f.fecha || f.fecha_creacion || f.ultima_modificacion || 0);
                    return fecha > 0 && fecha <= hasta;
                });
            }
        }
        return invoices;
    }

    /**
     * Cuando cambia el cliente seleccionado
     */
    async onClienteChange(clienteId) {
        const infoDiv = document.getElementById('factura-cliente-info');

        if (!clienteId) {
            infoDiv.style.display = 'none';
            return;
        }

        const cliente = await db.getCliente(clienteId);
        if (cliente) {
            const apellido = cliente.apellido || cliente.apellidos || '';
            const fullName = `${cliente.nombre || ''} ${apellido}`.trim();
            document.getElementById('factura-info-nombre').textContent = fullName || '-';
            document.getElementById('factura-info-dni').textContent = cliente.dni || '-';
            document.getElementById('factura-info-telefono').textContent = cliente.telefono || '-';
            document.getElementById('factura-info-email').textContent = cliente.email || '-';
            document.getElementById('factura-info-direccion').textContent = cliente.direccion || '-';
            infoDiv.style.display = 'block';
        }
    }

    /**
     * Añade una línea de factura
     */
    addLinea(concepto = '', cantidad = 1, precio = 0) {
        const container = document.getElementById('factura-lineas');
        const index = container.children.length;

        const lineaHtml = `
            <div class="factura-linea" data-index="${index}" style="display: grid; grid-template-columns: 2fr 80px 100px 100px 40px; gap: var(--spacing-sm); margin-bottom: var(--spacing-sm); align-items: center;">
                <input type="text" class="form-input linea-concepto" placeholder="Producto" value="${this.escapeHtml(concepto)}">
                <input type="number" class="form-input linea-cantidad" placeholder="Und" value="${cantidad}" min="1">
                <input type="number" class="form-input linea-precio" placeholder="Precio" value="${precio}" step="0.01" min="0">
                <span class="linea-total" style="text-align: right; font-weight: 600; color: var(--electric-cyan);">${this.formatPrice(cantidad * precio)}</span>
                <button type="button" class="btn btn-icon btn-remove-linea" style="padding: 4px;">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
            </div>
        `;

        container.insertAdjacentHTML('beforeend', lineaHtml);

        // Añadir listeners
        const linea = container.lastElementChild;
        linea.querySelector('.linea-cantidad').addEventListener('input', () => this.updateTotales());
        linea.querySelector('.linea-precio').addEventListener('input', () => this.updateTotales());
        linea.querySelector('.btn-remove-linea').addEventListener('click', () => {
            linea.remove();
            this.updateTotales();
        });

        this.updateTotales();
    }

    async updateTotales() {
        const lineas = document.querySelectorAll('.factura-linea');
        let totalSum = 0;

        lineas.forEach(linea => {
            const cantidad = parseFloat(linea.querySelector('.linea-cantidad').value) || 0;
            const precio = parseFloat(linea.querySelector('.linea-precio').value) || 0;
            const lineaTotal = cantidad * precio;
            linea.querySelector('.linea-total').textContent = this.formatPrice(lineaTotal);
            totalSum += lineaTotal;
        });

        const taxRateSelect = document.getElementById('factura-tax-rate');
        const retRateSelect = document.getElementById('factura-ret-rate');
        const excluidoFiscal = document.getElementById('factura-excluido-fiscal')?.checked;
        const ivaRate = excluidoFiscal ? 0 : (parseFloat(taxRateSelect?.value) || 0);
        const irpfRate = parseFloat(retRateSelect?.value) || 0;
        const preciosConIva = document.getElementById('factura-precio-con-iva')?.checked !== false;
        const descInput = document.getElementById('factura-descuento');
        let descuentoAmount = parseFloat(descInput?.value) || 0;
        if (this._descuentoMode === 'pct') {
            const pct = parseFloat(document.getElementById('factura-descuento-pct')?.value) || 0;
            descuentoAmount = totalSum * pct / 100;
            if (descInput) descInput.value = descuentoAmount.toFixed(2);
        }
        descuentoAmount = Math.min(Math.max(0, descuentoAmount), totalSum);
        totalSum = Math.max(0, totalSum - descuentoAmount);

        // Mostrar/ocultar selector de IVA y retención según excluido fiscal
        const ivaRow = document.getElementById('factura-tax-row');
        const retRow = document.getElementById('factura-retention-row');
        const excluidoBadge = document.getElementById('factura-excluido-badge');
        if (excluidoFiscal) {
            if (ivaRow) ivaRow.style.display = 'none';
            if (retRow) retRow.style.display = 'none';
            if (excluidoBadge) excluidoBadge.style.display = 'block';
        } else {
            if (ivaRow) ivaRow.style.display = '';
            if (retRow) retRow.style.display = '';
            if (excluidoBadge) excluidoBadge.style.display = 'none';
        }

        let base, iva, irpf;
        if (preciosConIva) {
            base = excluidoFiscal ? totalSum : (totalSum / (1 + (ivaRate - irpfRate) / 100));
            iva = excluidoFiscal ? 0 : (base * (ivaRate / 100));
            irpf = excluidoFiscal ? 0 : (base * (irpfRate / 100));
        } else {
            base = totalSum;
            iva = excluidoFiscal ? 0 : (base * (ivaRate / 100));
            irpf = excluidoFiscal ? 0 : (base * (irpfRate / 100));
            totalSum = base + iva - irpf;
        }

        const moneda = document.getElementById('factura-moneda')?.value === 'EUR' ? '€' :
            document.getElementById('factura-moneda')?.value === 'USD' ? '$' :
            document.getElementById('factura-moneda')?.value === 'GBP' ? '£' :
            document.getElementById('factura-moneda')?.value === 'MXN' ? 'MX$' :
            document.getElementById('factura-moneda')?.value === 'ARS' ? 'AR$' : '€';

        document.getElementById('factura-subtotal').textContent = `${this.formatPrice(base)} ${moneda}`;
        document.getElementById('factura-iva').textContent = excluidoFiscal ? `EXENTO` : `+${this.formatPrice(iva)} ${moneda}`;
        document.getElementById('factura-retention').textContent = excluidoFiscal ? `-0.00 ${moneda}` : `-${this.formatPrice(irpf)} ${moneda}`;
        document.getElementById('factura-total').textContent = `${this.formatPrice(totalSum)} ${moneda}`;

        // Compute estimated cost and margin
        let costeSum = 0;
        try {
            if (!this._allInventario || this._allInventario.length === 0) {
                this._allInventario = await db.getAllProducts().catch(() => []);
            }
            lineas.forEach(linea => {
                const concepto = (linea.querySelector('.linea-concepto').value || '').trim();
                const cantidad = parseFloat(linea.querySelector('.linea-cantidad').value) || 0;
                if (concepto && this._allInventario.length > 0) {
                    const match = this._allInventario.find(p =>
                        (p.nombre || '').toLowerCase() === concepto.toLowerCase()
                    );
                    if (match) {
                        const costeUnit = Number(match.precioCompra || match.cost || 0);
                        costeSum += costeUnit * cantidad;
                    }
                }
            });
        } catch (e) {}
        const costeEl = document.getElementById('factura-coste-repuestos');
        const margenEl = document.getElementById('factura-margen-neto');
        if (costeEl) costeEl.textContent = `${this.formatPrice(costeSum)} ${moneda}`;
        if (margenEl) margenEl.textContent = `${this.formatPrice(base - costeSum)} ${moneda}`;
    }

    /** Cambia entre Factura y Presupuesto */
    setTipo(tipo) {
        document.getElementById('factura-tipo').value = tipo;
        const btnF = document.getElementById('btn-tipo-factura');
        const btnP = document.getElementById('btn-tipo-presupuesto');
        const title = document.getElementById('modal-factura-title');
        const saveBtn = document.getElementById('btn-guardar-factura');
        if (tipo === 'presupuesto') {
            if (btnF) btnF.classList.remove('active');
            if (btnP) btnP.classList.add('active');
            title.textContent = 'Nuevo Presupuesto';
            if (saveBtn) saveBtn.textContent = 'Guardar Presupuesto';
        } else {
            if (btnP) btnP.classList.remove('active');
            if (btnF) btnF.classList.add('active');
            title.textContent = 'Nueva Factura';
            if (saveBtn) saveBtn.textContent = 'Guardar Factura';
        }
    }

    /** Selecciona método de pago */
    setMetodoPago(metodo) {
        document.getElementById('factura-metodo-pago').value = metodo;
        document.querySelectorAll('.metodo-pago-btn').forEach(btn => {
            const isActive = btn.dataset.metodo === metodo;
            if (isActive) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
        // Si es efectivo, marcar por defecto "cobrado en efectivo"
        const cobradoCheck = document.getElementById('factura-cobrado-efectivo');
        if (cobradoCheck) cobradoCheck.checked = metodo === 'EFECTIVO';
    }

    /** Descuento Android: importe o porcentaje */
    onDescuentoChange(mode) {
        this._descuentoMode = mode;
        const total = Array.from(document.querySelectorAll('.factura-linea')).reduce((acc, l) => {
            const c = parseFloat(l.querySelector('.linea-cantidad').value) || 0;
            const p = parseFloat(l.querySelector('.linea-precio').value) || 0;
            return acc + c * p;
        }, 0);
        if (mode === 'pct') {
            const pct = parseFloat(document.getElementById('factura-descuento-pct')?.value) || 0;
            const amt = total * pct / 100;
            const el = document.getElementById('factura-descuento'); if (el) el.value = amt.toFixed(2);
        } else {
            const amt = parseFloat(document.getElementById('factura-descuento')?.value) || 0;
            const pct = total > 0 ? (amt / total) * 100 : 0;
            const el = document.getElementById('factura-descuento-pct'); if (el) el.value = pct.toFixed(1);
        }
        this.updateTotales();
    }

    /** Botones rápidos IRPF */
    setIrpfQuick(pct) {
        const sel = document.getElementById('factura-ret-rate');
        if (sel) {
            // Añadir la opción si no existe
            if (!Array.from(sel.options).some(o => parseFloat(o.value) === pct)) {
                const opt = document.createElement('option');
                opt.value = pct; opt.textContent = pct + '%';
                sel.appendChild(opt);
            }
            sel.value = pct;
        }
        // Highlight botones
        document.querySelectorAll('.irpf-quick-btn').forEach(btn => {
            const isActive = parseFloat(btn.dataset.pct) === pct;
            if (isActive) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
        this.updateTotales();
    }

    /** Cuando cambia la moneda, actualiza el símbolo en los totales */
    onMonedaChange() {
        this.updateTotales();
    }

    /** Sincroniza highlights IRPF al cambiar el select manualmente */
    onIrpfChange() {
        const pct = parseFloat(document.getElementById('factura-ret-rate')?.value) || 0;
        document.querySelectorAll('.irpf-quick-btn').forEach(btn => {
            const isActive = parseFloat(btn.dataset.pct) === pct;
            if (isActive) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
        this.updateTotales();
    }

    /** Abre el buscador de inventario */
    async openInventorySearch() {
        const modal = document.getElementById('modal-inv-search-factura');
        if (!modal) return;
        // Cargar inventario
        try {
            this._allInventario = await db.getAllProducts();
        } catch(e) { this._allInventario = []; }
        this.filterInventorySearch('');
        document.getElementById('inv-search-factura-input').value = '';
        modal.classList.add('active');
        setTimeout(() => document.getElementById('inv-search-factura-input')?.focus(), 100);
    }

    /** Cierra el buscador de inventario */
    closeInventorySearch() {
        document.getElementById('modal-inv-search-factura')?.classList.remove('active');
    }

    /** Filtra resultados del buscador de inventario */
    filterInventorySearch(query) {
        const container = document.getElementById('inv-search-factura-results');
        if (!container) return;
        const q = (query || '').toLowerCase().trim();
        const items = q
            ? this._allInventario.filter(p =>
                (p.nombre || '').toLowerCase().includes(q) ||
                (p.sku || '').toLowerCase().includes(q))
            : this._allInventario;

        if (items.length === 0) {
            container.innerHTML = '<p style="color:var(--text-muted); text-align:center; padding:20px;">No se encontraron productos</p>';
            return;
        }
        container.innerHTML = items.map(p => `
            <div onclick="window.invoicesUI.selectInventoryItem('${p.id}')" style="padding:10px 12px; border-radius:var(--radius-sm); cursor:pointer; border-bottom:1px solid var(--border-color); display:flex; justify-content:space-between; align-items:center;" onmouseover="this.style.background='var(--bg-card)'" onmouseout="this.style.background='transparent'">
                <div>
                    <div style="font-weight:600;">${this.escapeHtml(p.nombre || '')}</div>
                    <div style="font-size:0.8rem; color:var(--text-muted);">${p.sku ? 'SKU: ' + this.escapeHtml(p.sku) : ''} ${p.stock !== undefined ? '· Stock: ' + p.stock : ''}</div>
                </div>
                <div style="font-weight:700; color:var(--electric-cyan);">${this.formatPrice(p.precio_venta || p.precio || 0)}</div>
            </div>
        `).join('');
    }

    /** Añade un producto del inventario como línea de factura */
    selectInventoryItem(id) {
        const producto = this._allInventario.find(p => p.id === id || p.id == id);
        if (!producto) return;
        this.addLinea(producto.nombre || '', 1, producto.precio_venta || producto.precio || 0);
        this.closeInventorySearch();
    }

    /** Carga las reparaciones del cliente seleccionado */
    async loadReparacionesByCliente(clienteId) {
        const sel = document.getElementById('factura-reparacion');
        if (!sel) return;
        sel.innerHTML = '<option value="">Sin reparacion asociada</option>';
        document.getElementById('factura-reparacion-info').style.display = 'none';
        if (!clienteId) return;
        try {
            const reps = await db.getReparacionesByCliente ? db.getReparacionesByCliente(clienteId) : db.getAllReparaciones();
            const lista = await reps;
            const filtradas = clienteId ? lista.filter(r => String(r.cliente_id) === String(clienteId)) : lista;
            filtradas.forEach(r => {
                const opt = document.createElement('option');
                opt.value = r.id;
                opt.textContent = `[${r.estado || '?'}] ${r.dispositivo || r.descripcion || 'Reparacion'} - ${this.formatPrice(r.precio_total || r.mano_obra || 0)}`;
                sel.appendChild(opt);
            });
            this._allReparaciones = filtradas;
        } catch(e) { console.warn('No se pudieron cargar reparaciones:', e); }
    }

    /** Al seleccionar una reparación, auto-añade la mano de obra */
    onReparacionChange(repId) {
        const infoDiv = document.getElementById('factura-reparacion-info');
        const descSpan = document.getElementById('factura-rep-desc');
        if (!repId) { infoDiv.style.display = 'none'; return; }
        const rep = this._allReparaciones.find(r => String(r.id) === String(repId));
        if (!rep) { infoDiv.style.display = 'none'; return; }
        // Mostrar info
        descSpan.textContent = `${rep.dispositivo || rep.descripcion || 'Reparacion'} · ${rep.estado || ''} · Mano de obra: ${this.formatPrice(rep.mano_obra || 0)}`;
        infoDiv.style.display = 'block';
        // Añadir línea de mano de obra si hay precio
        if (rep.mano_obra && parseFloat(rep.mano_obra) > 0) {
            this.addLinea('Mano de obra - ' + (rep.dispositivo || rep.descripcion || ''), 1, parseFloat(rep.mano_obra));
        }
    }

    /** Vista previa PDF con datos actuales del formulario */
    async previewPdf() {
        // Construir objeto factura temporal con los datos actuales
        const clienteId = document.getElementById('factura-cliente').value;
        const numero = document.getElementById('factura-numero').value || 'BORRADOR';
        const fecha = new Date(document.getElementById('factura-fecha').value).getTime() || Date.now();
        const notas = document.getElementById('factura-notas').value;
        const excluidoFiscal = document.getElementById('factura-excluido-fiscal')?.checked;
        const ivaRate = excluidoFiscal ? 0 : (parseFloat(document.getElementById('factura-tax-rate')?.value) || 0);
        const irpfRate = excluidoFiscal ? 0 : (parseFloat(document.getElementById('factura-ret-rate')?.value) || 0);
        const lineasEls = document.querySelectorAll('.factura-linea');
        const lineas = [];
        lineasEls.forEach(el => {
            const concepto = el.querySelector('.linea-concepto').value.trim();
            const cantidad = parseFloat(el.querySelector('.linea-cantidad').value) || 0;
            const precio = parseFloat(el.querySelector('.linea-precio').value) || 0;
            if (concepto) lineas.push({ concepto, cantidad, precio });
        });
        const totalSum = lineas.reduce((a, l) => a + l.cantidad * l.precio, 0);
        const subtotal = excluidoFiscal ? totalSum : (totalSum / (1 + (ivaRate - irpfRate) / 100));
        const tempFactura = { numero, fecha, lineas, subtotal, iva: 0, irpf: 0, impuestos: ivaRate,
                retencion: irpfRate,
                descuento_amount: descuentoAmount,
                descuento_pct: descuentoPct,
                descuento: descuentoAmount, total: totalSum, notas, cliente_id: clienteId, excluido_fiscal: excluidoFiscal || false };
        await this.generatePDFFromObject(tempFactura);
    }

    /**
     * Genera número de factura
     */
    /**
     * Genera número de factura
     */
    async generateNumeroFactura() {
        return await db.generateNextInvoiceNumber();
    }

    /**
     * Renderiza la lista de facturas
     */
    async render(params = null) {
        try {
            this.currentParams = params;
            this.clientes = await db.getAllClientes();
            this.facturas = await db.getAllFacturas();

            // Sincronizar filtros con elementos DOM y parametros
            const filterSelect = document.getElementById('filter-fac-cliente');
            if (params && params.clienteId) {
                this.filterClienteId = params.clienteId;
            } else if (filterSelect && filterSelect.value) {
                this.filterClienteId = filterSelect.value;
            } else {
                this.filterClienteId = null;
            }

            this.populateClienteFilter();
            if (filterSelect) {
                filterSelect.value = this.filterClienteId || '';
            }

            const filterTipoEl = document.getElementById('filter-fac-tipo');
            if (filterTipoEl) this.filterTipo = filterTipoEl.value || '';
            const filterMetodoEl = document.getElementById('filter-fac-metodo');
            if (filterMetodoEl) this.filterMetodo = filterMetodoEl.value || '';
            const filterDesdeEl = document.getElementById('filter-fac-desde');
            if (filterDesdeEl) this.filterDesde = filterDesdeEl.value || '';
            const filterHastaEl = document.getElementById('filter-fac-hasta');
            if (filterHastaEl) this.filterHasta = filterHastaEl.value || '';
            const searchInput = document.getElementById('search-facturas');
            if (searchInput) this.searchQuery = searchInput.value || '';

            // Auto-repair invoices with total === 0 but containing line items
            // Also migrate legacy invoices without tipo field
            let repairedAny = false;
            for (const f of this.facturas) {
                if ((!f.total || f.total === 0) && f.lineas && f.lineas.length > 0) {
                    const lineasSum = f.lineas.reduce((acc, l) => acc + (l.cantidad * l.precio), 0);
                    if (lineasSum > 0) {
                        f.total = lineasSum;
                        const ivaRate = f.impuestos || 21;
                        const irpfRate = f.retencion || 0;
                        f.subtotal = lineasSum / (1 + (ivaRate - irpfRate) / 100);
                        f.iva = f.subtotal * (ivaRate / 100);
                        f.irpf = f.subtotal * (irpfRate / 100);
                        f.ultima_modificacion = Date.now();
                        await db.saveFactura(f);
                        repairedAny = true;
                    }
                }
                if (!f.tipo) {
                    f.tipo = 'factura';
                    f.ultima_modificacion = Date.now();
                    await db.saveFactura(f);
                    repairedAny = true;
                }
            }
            if (repairedAny) {
                this.facturas = await db.getAllFacturas();
            }

            // Filtrar por búsqueda
            if (this.searchQuery) {
                const query = this.searchQuery.toLowerCase();
                this.facturas = this.facturas.filter(f =>
                    f.numero?.toLowerCase().includes(query) ||
                    this.getClienteName(f.cliente_id || f.clienteId).toLowerCase().includes(query)
                );
            }

            // Aplicar filtros adicionales
            if (window.sucursalesUI) {
                this.facturas = window.sucursalesUI.filterByBranch(this.facturas);
            }
            this.facturas = this.applyFilters(this.facturas);

            // Ordenar por fecha (más recientes primero)
            this.facturas.sort((a, b) => (Number(b.fecha_creacion || b.fecha || b.ultima_modificacion) || 0) - (Number(a.fecha_creacion || a.fecha || a.ultima_modificacion) || 0));

            const grid = document.getElementById('facturas-grid');
            const empty = document.getElementById('empty-facturas');

            if (this.facturas.length === 0) {
                grid.innerHTML = '';
                empty.style.display = 'flex';
                return;
            }

            empty.style.display = 'none';
            grid.innerHTML = this.facturas.map(factura => this.renderCard(factura)).join('');

            this.attachCardListeners();
        } catch (error) {
            console.error('Error rendering invoices:', error);
            app.showToast(i18n.t('toast_error_loading'), 'error');
        }
    }

    /**
     * Obtiene el nombre del cliente por ID
     */
    getClienteName(clienteId) {
        const cliente = this.clientes.find(c => String(c.id) === String(clienteId));
        if (!cliente) return i18n.t('cliente_desconocido');
        const apellido = cliente.apellido || cliente.apellidos || '';
        return `${cliente.nombre || ''} ${apellido}`.trim();
    }

    /**
     * Formatea precio
     */
    formatPrice(precio) {
        return app.formatPrice(precio);
    }

    /**
     * Formatea fecha
     */
    formatDate(timestamp) {
        if (!timestamp) return '-';
        return new Date(timestamp).toLocaleDateString(i18n.currentLocale || 'es-ES', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        });
    }

    /**
     * Renderiza una tarjeta de factura
     */
    renderCard(factura) {
        const clienteName = this.getClienteName(factura.cliente_id || factura.clienteId);
        const fecha = factura.fecha || factura.fecha_creacion || factura.ultima_modificacion;

        return `
            <div class="card" data-id="${factura.id}">
                <!-- Left: Invoice data -->
                <div style="flex: 1; min-width: 0; text-align: left;">
                    <div style="display: flex; align-items: baseline; gap: 8px; justify-content: flex-start; margin-bottom: 2px;">
                        <h3 class="card-title" style="margin: 0; font-size: 1rem; font-weight: 700; color: var(--text-primary); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">
                            ${this.escapeHtml(factura.numero || 'Sin número')}
                        </h3>
                        <span class="price" style="font-size: 0.95rem; font-weight: 800;">${this.formatPrice(factura.total)}</span>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 2px; font-size: 0.9rem; color: var(--text-secondary);">
                        <div style="display: flex; align-items: center; gap: 4px;">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 13px; height: 13px; color: var(--text-muted); flex-shrink: 0;">
                                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                                <circle cx="9" cy="7" r="4"></circle>
                            </svg>
                            <span>${this.escapeHtml(clienteName)}</span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 4px; font-size: 0.85rem; color: var(--text-muted);">
                            <span>Fecha: ${this.formatDate(fecha)}</span>
                        </div>
                    </div>
                </div>
                <!-- Right: Action buttons -->
                <div style="display: flex; gap: 6px; flex-shrink: 0; align-items: center;">
                    <button class="btn btn-icon btn-sm btn-pdf" data-action="pdf" data-id="${factura.id}" title="PDF">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                            <polyline points="14 2 14 8 20 8"></polyline>
                            <line x1="12" y1="18" x2="12" y2="12"></line>
                            <line x1="9" y1="15" x2="15" y2="15"></line>
                        </svg>
                    </button>
                    <button class="btn btn-icon btn-sm btn-share" data-action="share" data-id="${factura.id}" title="Compartir PDF" style="color: var(--electric-blue);">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="18" cy="5" r="3"></circle>
                            <circle cx="6" cy="12" r="3"></circle>
                            <circle cx="18" cy="19" r="3"></circle>
                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
                        </svg>
                    </button>
                    <button class="btn btn-icon btn-sm btn-print" data-action="print" data-id="${factura.id}" title="${i18n.t('btn_print')}">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="6 9 6 2 18 2 18 9"></polyline>
                            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                            <rect x="6" y="14" width="12" height="8"></rect>
                        </svg>
                    </button>
                    <button class="btn btn-icon btn-sm btn-rectify" data-action="rectify" data-id="${factura.id}" title="Rectificar / Nota crédito" style="color: var(--electric-purple);">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="1 4 1 10 7 10"></polyline>
                            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
                        </svg>
                    </button>
                    <button class="btn btn-icon btn-sm btn-edit" data-action="edit" data-id="${factura.id}" title="${i18n.t('btn_edit')}">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                        </svg>
                    </button>
                    <button class="btn btn-icon btn-sm btn-delete" data-action="delete" data-id="${factura.id}" title="${i18n.t('btn_delete')}" style="color: var(--danger);">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        </svg>
                    </button>
                </div>
            </div>
        `;
    }

    /**
     * Adjunta listeners a las tarjetas
     */
    attachCardListeners() {
        // Editar
        document.querySelectorAll('#facturas-grid .btn-edit').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                this.openModal(id);
            });
        });

        // Eliminar
        document.querySelectorAll('#facturas-grid .btn-delete').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                app.confirmDelete(
                    i18n.t('inv_delete_confirm'),
                    i18n.t('dlg_delete_warning'),
                    async () => {
                        await this.deleteFactura(id);
                    }
                );
            });
        });

        // Generar PDF
        document.querySelectorAll('#facturas-grid .btn-pdf').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                await this.generatePDF(id);
            });
        });

        // Compartir PDF
        document.querySelectorAll('#facturas-grid .btn-share').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                const factura = await db.getFactura(id);
                if (!factura) return;
                if (factura.pdf_data) {
                    try {
                        const byteString = atob(factura.pdf_data.split(',')[1]);
                        const ab = new ArrayBuffer(byteString.length);
                        const ia = new Uint8Array(ab);
                        for (let i = 0; i < byteString.length; i++) ia[i] = byteString.charCodeAt(i);
                        const blob = new Blob([ab], { type: 'application/pdf' });
                        const file = new File([blob], `Factura_${factura.numero || id}.pdf`, { type: 'application/pdf' });
                        if (navigator.share) {
                            await navigator.share({ title: `Factura ${factura.numero || id}`, files: [file] });
                        } else {
                            window.open(URL.createObjectURL(blob), '_blank');
                        }
                    } catch (e) {
                        if (e.name !== 'AbortError') console.error('Error sharing PDF:', e);
                    }
                } else {
                    app.showToast('Genera el PDF primero con el botón 👁️', 'info');
                }
            });
        });

        // Rectificar / Nota de crédito
        document.querySelectorAll('#facturas-grid .btn-rectify').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                const factura = await db.getFactura(id);
                if (!factura) return;

                const motivo = await new Promise(resolve => {
                    const select = document.createElement('select');
                    select.className = 'form-input';
                    select.style.width = '100%';
                    select.style.padding = '10px';
                    select.innerHTML = `
                        <option value="S1">S1 - Error material, de cálculo o de hecho</option>
                        <option value="S2">S2 - Cambio de criterio de interpretación normativa</option>
                        <option value="I1">I1 - Devolución de bienes o envases</option>
                        <option value="I2">I2 - Descuentos o bonificaciones posteriores</option>
                        <option value="I3">I3 - Operaciones nulas o no sujetas</option>
                        <option value="I4">I4 - Otro motivo no contemplado en los anteriores</option>
                    `;
                    app.showPromptModal
                        ? app.showPromptModal(i18n.t('inv_rectify_title') || 'Rectificar Factura (Veri*Factu)', 'Seleccione el motivo normativo de la rectificación:', select, () => resolve(select.value))
                        : resolve(prompt('Motivo de la rectificación (S1/S2/I1-I4):', 'S1'));
                });
                if (!motivo) return;

                const rectificativa = {
                    id: 'rect_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
                    cliente_id: factura.cliente_id,
                    numero: (factura.numero || 'F-' + new Date().toISOString().slice(0, 10)) + '-R',
                    fecha: Date.now(),
                    fecha_creacion: Date.now(),
                    total: -(parseFloat(factura.total) || 0),
                    subtotal: -(parseFloat(factura.subtotal) || 0),
                    base_imponible: -(parseFloat(factura.subtotal) || 0),
                    iva: -(parseFloat(factura.iva) || 0),
                    irpf: -(parseFloat(factura.irpf) || 0),
                    impuestos: factura.impuestos || 21,
                    porcentaje_iva: factura.impuestos || factura.porcentaje_iva || 21,
                    retencion: factura.retencion || 0,
                    porcentaje_irpf: factura.retencion || factura.porcentaje_irpf || 0,
                    tipo: 'FR',
                    tipo_documento: 'FR',
                    tipoDocumento: 'FR',
                    motivoRectificacion: motivo,
                    metodo_pago: factura.metodo_pago || '',
                    estado: 'emitida',
                    notas: `Rectificativa de ${factura.numero || id}. Motivo: ${motivo}`,
                    factura_original_id: factura.id,
                    facturaOriginalId: factura.id,
                    lineas: (factura.lineas || []).map(l => ({ ...l, cantidad: -(l.cantidad || 0) })),
                    excluido_fiscal: factura.excluido_fiscal || factura.excluidoFiscal || false,
                    monedaSimbolo: factura.monedaSimbolo || '€',
                    monedaCodigo: factura.monedaCodigo || 'EUR',
                    sucursal_id: factura.sucursal_id || null,
                    ultima_modificacion: Date.now()
                };
                if (window.VerifactuHasher) {
                    rectificativa.desglose_iva = VerifactuHasher.serializarDesgloseIva(VerifactuHasher.calcularDesgloseIva(rectificativa));
                    rectificativa.desgloseIva = rectificativa.desglose_iva;
                }

                await db.saveFactura(rectificativa);
                let savedRectificativa = await db.getFactura(rectificativa.id) || rectificativa;

                // Registrar evento Veri*Factu de rectificación con la misma cadena que Android
                if (window.VerifactuHasher && !(factura.excluido_fiscal || factura.excluidoFiscal)) {
                    try {
                        const prevEvento = await db.getLastVerifactuEvento(savedRectificativa.sucursal_id || savedRectificativa.sucursalId || null);
                        const eventoFiscal = await VerifactuHasher.generarEventoFiscalDesdeFactura(savedRectificativa, 'RECTIFICACION', motivo, prevEvento);

                        await db.addVerifactuEvento(eventoFiscal);
                        savedRectificativa.hashVerifactu = eventoFiscal.hashEvento;
                        savedRectificativa.verifactuSecuencia = eventoFiscal.secuencia;
                        savedRectificativa.hashEventoId = eventoFiscal.id;
                        if (eventoFiscal.aeatEnvelope) { savedRectificativa.desglose_iva = eventoFiscal.aeatEnvelope; savedRectificativa.desgloseIva = eventoFiscal.aeatEnvelope; }
                        await db.saveFactura(savedRectificativa);
                    } catch (vfErr) {
                        console.warn('Error al registrar evento Veri*Factu de rectificación:', vfErr);
                    }
                }

                app.showToast(i18n.t('toast_rectify_ok') || 'Factura rectificativa emitida con éxito', 'success');
                this.render(this.currentParams);
            });
        });

        // Imprimir: selector de formato Android (Doc A4 / Recibo) con Vista, PDF e Impresión
        document.querySelectorAll('#facturas-grid .btn-print').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                try {
                    if (window.AndroidPrintTemplates) {
                        await window.AndroidPrintTemplates.openInvoiceDialog(id);
                    } else {
                        const factura = await db.getFactura(id);
                        const cliente = factura?.cliente_id ? await db.getCliente(factura.cliente_id) : null;
                        if (factura && window.printer) window.printer.printInvoiceTicket(factura, cliente);
                    }
                } catch (error) {
                    console.error('Error printing invoice ticket:', error);
                    app.showInfoModal({
                        type: 'error',
                        title: i18n.t('dlg_error_title'),
                        message: i18n.t('toast_error_printing') + error.message
                    });
                }
            });
        });

        // Click en la tarjeta para editar (UX improvement)
        document.querySelectorAll('.card[data-id]').forEach(card => {
            card.addEventListener('click', (e) => {
                // Si el click fue en un botón o dentro de un botón, ignorar
                if (e.target.closest('button')) return;

                const id = card.dataset.id;
                this.openModal(id);
            });
            // Añadir cursor pointer
            card.style.cursor = 'pointer';
        });
    }

    /**
     * Genera un PDF a partir de un objeto factura temporal (para preview).
     * Guarda temporalmente la factura, muestra el PDF y la elimina.
     */
    async generatePDFFromObject(factura) {
        try {
            const tempId = '__preview__' + Date.now();
            factura.id = tempId;
            await db.saveFactura(factura);
            await this.generatePDF(tempId);
            setTimeout(async () => { try { await db.deleteFactura(tempId); } catch(e) {} }, 3000);
        } catch(e) {
            console.error('Error en preview PDF:', e);
            app.showToast('Error al generar vista previa', 'error');
        }
    }

    /**
     * Genera un PDF de la factura (vía impresión)
     * Si la factura tiene un PDF guardado (importado de Android), lo abre directamente
     */
    async generatePDF(id) {
        const factura = await db.getFactura(id);
        if (!factura) return;

        // Si tiene PDF guardado (importado de Android), abrirlo directamente
        if (factura.pdf_data) {
            try {
                // Crear blob y abrir en nueva ventana
                const byteString = atob(factura.pdf_data.split(',')[1]);
                const ab = new ArrayBuffer(byteString.length);
                const ia = new Uint8Array(ab);
                for (let i = 0; i < byteString.length; i++) {
                    ia[i] = byteString.charCodeAt(i);
                }
                const blob = new Blob([ab], { type: 'application/pdf' });
                const url = URL.createObjectURL(blob);
                window.open(url, '_blank');
                return;
            } catch (e) {
                console.error('Error abriendo PDF guardado:', e);
                // Si falla, continuar con generación normal
            }
        }

        // Plantilla Android (Doc A4 con modelo visual configurado)
        if (window.AndroidPrintTemplates) {
            const cliente = factura.cliente_id ? await db.getCliente(factura.cliente_id) : null;
            let items = factura.items || factura.lineas || [];
            if ((!items || !items.length) && factura.reparacion_id) {
                try {
                    const rep = await db.get('reparaciones', factura.reparacion_id);
                    if (rep) {
                        items = [{ concepto: rep.solucion || rep.problema || 'Reparación', cantidad: 1, precio: factura.subtotal || factura.baseImponible || factura.total, total: factura.total }];
                        factura.lineas = items;
                    }
                } catch (_) {}
            }
            const company = await window.AndroidPrintTemplates.loadCompanyData();
            const visualModel = await db.getConfig('invoice_visual_model') || 'MODERN';
            const html = await window.AndroidPrintTemplates.invoiceA4(factura, cliente, company, { visualModel });
            await window.AndroidPrintTemplates.showPreview(html, 'Factura ' + (factura.numero || factura.id), {
                filename: `Factura_${factura.numero || factura.id}.pdf`,
                widthMm: 210, heightMm: 297, formatName: 'a4'
            });
            return;
        }

        const cliente = await db.getCliente(factura.cliente_id);
        const apellido = cliente ? (cliente.apellido || cliente.apellidos || '') : '';
        const clienteNombre = cliente ? `${cliente.nombre || ''} ${apellido}`.trim() : 'Cliente desconocido';
        const clienteDni = cliente ? cliente.dni || '' : '';
        const clienteDireccion = cliente ? cliente.direccion || '' : '';
        const clienteEmail = cliente ? cliente.email || '' : '';
        const clienteTelefono = cliente ? cliente.telefono || '' : '';

        // Cargar Datos de Empresa y Logo
        const companyName = (await db.getConfig('company_name')) || 'Mi Empresa de Reparaciones';
        const companyLegalName = (await db.getConfig('company_legal_name')) || '';
        const taxEntity = (await db.getConfig('tax_entity')) || 'autonomo';
        const issuerName = taxEntity === 'autonomo' && companyLegalName ? companyLegalName : companyName;
        const companyDni = (await db.getConfig('company_dni')) || '';
        const companyAddress = (await db.getConfig('company_address')) || 'Calle Principal, 123, Madrid';
        const companyPhone = (await db.getConfig('company_phone')) || '91 123 45 67';
        const companyEmail = (await db.getConfig('company_email')) || 'contacto@ejemplo.com';
        const legalGdpr = (await db.getConfig('legal_gdpr_text')) || '';
        const legalWarranty = (await db.getConfig('legal_warranty_text')) || '';
        const logo = await db.getConfig('app_logo');

        let lineasHtml = '';
        const lineas = factura.lineas || factura.items || [];
        lineas.forEach(l => {
            lineasHtml += `
                <tr>
                    <td>${this.escapeHtml(l.concepto || l.descripcion || '')}</td>
                    <td class="text-center">${l.cantidad}</td>
                    <td class="text-right">${this.formatPrice(l.precio)}</td>
                    <td class="text-right">${this.formatPrice(l.cantidad * l.precio)}</td>
                </tr>
            `;
        });

        const visualModel = await db.getConfig('invoice_visual_model') || 'MODERN';

        let primaryColor = '#192a56'; // Modern: Midnight Blue
        let accentColor = '#c29d41';  // Modern: Gold
        let issuerBg = '#f5f6fa';     // Modern: Light grey-blue
        let clientBg = '#f0f5ff';     // Modern: Light blue
        let baseFontSize = '14px';
        let titleFontSize = '32px';
        let paddingSize = '10px';
        let cardPadding = '15px';
        let cardRadius = '10px';
        let tableHeaderBg = '#192a56';
        let tableHeaderColor = '#ffffff';

        if (visualModel === 'CLASSIC') {
            primaryColor = '#000000';
            accentColor = '#000000';
            issuerBg = '#ffffff';
            clientBg = '#ffffff';
            tableHeaderBg = '#e0e0e0';
            tableHeaderColor = '#333333';
        } else if (visualModel === 'COMPACT') {
            primaryColor = '#2d3436';
            accentColor = '#636e72';
            issuerBg = '#f5f6fa';
            clientBg = '#f5f6fa';
            baseFontSize = '11px';
            titleFontSize = '24px';
            paddingSize = '6px';
            cardPadding = '8px';
            cardRadius = '4px';
            tableHeaderBg = '#2d3436';
            tableHeaderColor = '#ffffff';
        } else if (visualModel === 'ELEGANT') {
            primaryColor = '#064e3b';
            accentColor = '#d4af37';
            issuerBg = '#f0fdf4';
            clientBg = '#ecfdf5';
            tableHeaderBg = '#064e3b';
            tableHeaderColor = '#ffffff';
        } else if (visualModel === 'CORPORATE') {
            primaryColor = '#1e293b';
            accentColor = '#2563eb';
            issuerBg = '#f8fafc';
            clientBg = '#f1f5f9';
            tableHeaderBg = '#1e293b';
            tableHeaderColor = '#ffffff';
        }

        const html = `
            <!DOCTYPE html>
            <html lang="es">
            <head>
                <meta charset="UTF-8">
                <title>Factura ${factura.numero}</title>
                <style>
                    body { font-family: 'Segoe UI', Arial, sans-serif; padding: 20px; color: #333; line-height: 1.4; font-size: ${baseFontSize}; }
                    
                    /* Header Container: Logo | Title | Meta */
                    .header-container { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; border-bottom: 2px solid ${primaryColor}; padding-bottom: 20px; }
                    
                    .header-logo { flex: 0 0 200px; }
                    .header-logo img { max-width: 180px; max-height: 100px; display: block; }
                    
                    .header-title { flex: 1; text-align: center; }
                    .header-title h1 { margin: 0; font-size: ${titleFontSize}; font-weight: bold; letter-spacing: 2px; text-transform: uppercase; color: ${primaryColor}; }
                    
                    .header-meta { flex: 0 0 250px; text-align: right; background: ${issuerBg}; padding: ${cardPadding}; border-radius: ${cardRadius}; border: 1px solid #ddd; }
                    .header-meta p { margin: 4px 0; font-size: 14px; font-weight: bold; }

                    /* Info Columns: Emisor | Cliente */
                    .info-container { display: flex; justify-content: space-between; margin-bottom: 30px; gap: 40px; }
                    .info-col { flex: 1; }
                    .info-col.emisor { background: ${issuerBg}; padding: ${cardPadding}; border-radius: ${cardRadius}; }
                    .info-col.cliente { background: ${clientBg}; padding: ${cardPadding}; border-radius: ${cardRadius}; }
                    .info-col h3 { margin: 0 0 10px 0; font-size: 16px; text-transform: uppercase; border-bottom: 1px solid #eee; padding-bottom: 5px; color: ${accentColor}; }
                    .info-col .name { font-size: 18px; font-weight: bold; margin-bottom: 8px; color: #000; }
                    .info-col p { margin: 3px 0; font-size: 14px; }
                    .info-label { font-weight: bold; width: 80px; display: inline-block; color: #555; }

                    /* Table */
                    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: ${baseFontSize}; }
                    th { background-color: ${tableHeaderBg}; color: ${tableHeaderColor}; font-weight: bold; padding: ${paddingSize}; text-align: left; border-top: 2px solid ${primaryColor}; border-bottom: 2px solid ${primaryColor}; }
                    td { padding: ${paddingSize}; border-bottom: 1px solid #eee; }
                    tr:nth-child(even) { background-color: #f9f9f9; }
                    
                    /* Utility */
                    .text-right { text-align: right; }
                    .text-center { text-align: center; }
                    
                    /* Totals */
                    .totals-container { display: flex; justify-content: flex-end; }
                    .totals-box { width: 300px; }
                    .total-row { display: flex; justify-content: space-between; padding: 6px 0; }
                    .total-row.final { font-weight: bold; font-size: 20px; border-top: 2px solid ${primaryColor}; margin-top: 10px; padding-top: 10px; color: ${primaryColor}; }

                    /* Footer */
                    .footer { text-align: center; margin-top: 40px; font-size: 12px; color: #999; }

                    @media print {
                        @page { margin: 0; }
                        body { margin: 1cm; -webkit-print-color-adjust: exact; }
                    }
                </style>
            </head>
            <body>
                <div class="header-container">
                    <div class="header-logo">
                        ${logo ? `<img src="${logo}" alt="Logo">` : '<div style="font-size: 24px; font-weight: bold; color: #ddd;">LOGO</div>'}
                    </div>
                    <div class="header-title">
                        <h1>FACTURA</h1>
                    </div>
                    <div class="header-meta">
                        <p>Nº Factura: ${factura.numero || '-'}</p>
                        <p>Fecha: ${this.formatDate(factura.fecha)}</p>
                    </div>
                </div>

                <div class="info-container">
                    <div class="info-col emisor">
                        <h3>Emisor:</h3>
                        <div class="name">${this.escapeHtml(issuerName)}</div>
                        <p>${this.escapeHtml(companyAddress)}</p>
                        ${companyDni ? `<p>NIF/CIF: ${this.escapeHtml(companyDni)}</p>` : ''}
                        <p>Tel: ${this.escapeHtml(companyPhone)}</p>
                        <p>Email: ${this.escapeHtml(companyEmail)}</p>
                    </div>
                    <div class="info-col cliente">
                        <h3>Cliente:</h3>
                        <div class="name">Nombre: <span style="font-weight: normal">${this.escapeHtml(clienteNombre)}</span></div>
                        ${clienteDni ? `<p><span class="info-label">DNI/NIF:</span> ${this.escapeHtml(clienteDni)}</p>` : ''}
                        ${clienteDireccion ? `<p><span class="info-label">Dirección:</span> ${this.escapeHtml(clienteDireccion)}</p>` : ''}
                        ${clienteTelefono ? `<p><span class="info-label">Teléfono:</span> ${this.escapeHtml(clienteTelefono)}</p>` : ''}
                        ${clienteEmail ? `<p><span class="info-label">Email:</span> ${this.escapeHtml(clienteEmail)}</p>` : ''}
                    </div>
                </div>

                <table>
                    <thead>
                        <tr>
                            <th>Producto</th>
                            <th class="text-center" width="60">Und</th>
                            <th class="text-right" width="100">Precio</th>
                            <th class="text-right" width="100">Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${lineasHtml}
                    </tbody>
                </table>

                ${factura.excluido_fiscal ? `
                <div style="margin: 16px 0; padding: 10px; background: #fff3cd; border: 2px solid #ffc107; border-radius: 6px; text-align: center; font-size: 16px; font-weight: 700; letter-spacing: 1px; color: #856404;">
                    EXCLUIDO FISCAL / EXENTO DE IVA
                </div>
                ` : ''}
                <div class="totals-container">
                    <div class="totals-box">
                        <div class="total-row">
                            <span>Base Imponible:</span>
                            <span>${this.formatPrice(factura.subtotal)} ${factura.monedaSimbolo || '€'}</span>
                        </div>
                        ${!factura.excluido_fiscal ? `
                        <div class="total-row">
                            <span>${this.escapeHtml(factura.tax_label || window.app_tax_label || 'IVA')} (${factura.impuestos !== undefined ? factura.impuestos : (window.app_tax_rate || 21)}%):</span>
                            <span>${this.formatPrice(factura.iva)} ${factura.monedaSimbolo || '€'}</span>
                        </div>
                        ${factura.retencion > 0 ? `
                        <div class="total-row">
                            <span>${this.escapeHtml(factura.ret_label || 'IRPF')} (${factura.retencion}%):</span>
                            <span> - ${this.formatPrice(factura.irpf)} ${factura.monedaSimbolo || '€'}</span>
                        </div>
                        ` : ''}
                        ` : ''}
                        ${factura.costeTotalRepuestos > 0 ? `
                        <div class="total-row" style="font-size:0.85rem; color:#666;">
                            <span>Coste Repuestos:</span>
                            <span>${this.formatPrice(factura.costeTotalRepuestos)} ${factura.monedaSimbolo || '€'}</span>
                        </div>
                        <div class="total-row" style="font-size:0.85rem; color:#666;">
                            <span>Margen Neto:</span>
                            <span>${this.formatPrice(factura.margenNeto)} ${factura.monedaSimbolo || '€'}</span>
                        </div>
                        ` : ''}
                        <div class="total-row final">
                            <span>TOTAL A PAGAR:</span>
                            <span>${this.formatPrice(factura.total)} ${factura.monedaSimbolo || '€'}</span>
                        </div>
                    </div>
                </div>

                ${factura.notas ? `
                <div style="margin-top: 30px; font-style: italic; color: #666; font-size: 13px;">
                    <strong>Notas:</strong> ${this.escapeHtml(factura.notas)}
                </div>
                ` : ''}
                
                <div class="footer" style="display: flex; justify-content: space-between; align-items: flex-end; margin-top: 40px;">
                    <div style="flex: 0 0 100px; text-align: left;">
                        ${(() => {
                            let qrUrl = '';
                            if (window.VerifactuQrBuilder && companyDni) {
                                qrUrl = window.VerifactuQrBuilder.buildSedeUrl({
                                    nif: companyDni,
                                    numeroFactura: factura.numero,
                                    fecha: new Date(factura.fecha),
                                    importe: factura.total
                                });
                            } else {
                                qrUrl = factura.numero || factura.id || 'INVALID';
                            }
                            const qrEnc = encodeURIComponent(qrUrl);
                            return `<img src="https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${qrEnc}" alt="Veri*Factu QR" style="width:90px; height:90px;" onerror="this.style.display='none'">`;
                        })()}
                        <p style="margin: 4px 0 0 0; font-size: 8px; color: #999; font-style: italic;">Cotejo Sede AEAT Veri*Factu</p>
                    </div>
                    <div style="flex: 1; text-align: center;">
                        <p style="margin: 0; font-size: 12px; color: #999;">Gracias por su confianza</p>
                        ${legalWarranty ? `<p style="margin-top: 10px; font-size: 12px; color: #666;">${this.escapeHtml(legalWarranty)}</p>` : ''}
                        ${legalGdpr ? `<p style="margin-top: 6px; font-size: 11px; color: #999; font-style: italic;">${this.escapeHtml(legalGdpr)}</p>` : ''}
                    </div>
                </div>

                <div class="no-print" style="position: fixed; top: 20px; right: 20px; z-index: 1000;">
                    <button onclick="window.print()" style="padding: 10px 20px; background: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 14px; box-shadow: 0 2px 5px rgba(0,0,0,0.2);">
                        🖨️ Imprimir / Guardar PDF
                    </button>
                    <button onclick="window.close()" style="padding: 10px 20px; background: #6c757d; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 14px; margin-left: 10px; box-shadow: 0 2px 5px rgba(0,0,0,0.2);">
                        Cerrar
                    </button>
                </div>

                <style>
                    @media print {
                        .no-print { display: none !important; }
                    }
                </style>
            </body>
            </html>
        `;

        if (window.printer && window.printer.showDocumentPreview) {
            window.printer.showDocumentPreview(html, 'Previsualizar Factura - ' + (factura.numero || 'Sin número'));
        } else {
            console.error('showDocumentPreview is not loaded');
        }
    }

    /**
     * Abre el modal de factura
     */
    async openModal(id = null) {
        try {
            const modal = document.getElementById('modal-factura');
            const title = document.getElementById('modal-factura-title');
            const form = document.getElementById('form-factura');
            const selectCliente = document.getElementById('factura-cliente');
            const lineasContainer = document.getElementById('factura-lineas');

            // Force Blur
            if (document.activeElement && document.activeElement.tagName !== 'BODY') {
                document.activeElement.blur();
            }

            form.reset();
            document.getElementById('factura-id').value = '';
            this._descuentoMode = 'amount';
            const dAmt = document.getElementById('factura-descuento'); if (dAmt) dAmt.value = '';
            const dPct = document.getElementById('factura-descuento-pct'); if (dPct) dPct.value = '';
            document.getElementById('factura-cliente-info').style.display = 'none';
            document.getElementById('factura-reparacion-info').style.display = 'none';
            document.getElementById('factura-tipo').value = 'factura';
            lineasContainer.innerHTML = '';
            // Reset tipo buttons
            this.setTipo('factura');
            // Reset metodo pago
            this.setMetodoPago('EFECTIVO');
            // Reset IRPF quick buttons
            this.setIrpfQuick(0);

            // Show modal immediately
            modal.classList.add('active');

            // Show loading state
            selectCliente.innerHTML = `<option value="">${i18n.t('loading_clients')}</option>`;

            // Fecha actual por defecto
            const today = new Date().toISOString().split('T')[0];
            const dateInput = document.getElementById('factura-fecha');
            dateInput.value = today;
            dateInput.removeAttribute('readonly');
            dateInput.removeAttribute('disabled');

            // Load Data
            try {
                // Pre-load inventory for cost calculation
                this._allInventario = await db.getAllProducts().catch(() => []);

                // Cargar clientes
                const clientes = await db.getAllClientes();
                selectCliente.innerHTML = `<option value="">${i18n.t('rep_sel_client')}</option>` +
                    clientes.map(c => `<option value="${c.id}">${this.escapeHtml(c.nombre)} ${this.escapeHtml(c.apellido || '')}</option>`).join('');

                // Initialize SearchSelect
                if (typeof SearchSelect !== 'undefined') {
                    if (!this.clientSearchWidget) {
                        this.clientSearchWidget = new SearchSelect('factura-cliente', {
                            onSelect: (val) => this.onClienteChange(val)
                        });
                    } else {
                        this.clientSearchWidget.syncOptionsFromSelect();
                    }
                }

                // Configuración de Impuestos (España vs Internacional)
                const mode = await db.getConfig('accounting_mode') || 'spain';
                const taxLabelEl = document.getElementById('factura-tax-label');
                const taxRateSelect = document.getElementById('factura-tax-rate');
                const retLabelEl = document.getElementById('factura-ret-label');
                const retRateSelect = document.getElementById('factura-ret-rate');

                if (mode === 'spain') {
                    taxLabelEl.textContent = 'IVA:';
                    taxRateSelect.innerHTML = [21, 10, 4, 0].map(r => `<option value="${r}">${r}%</option>`).join('');
                    retLabelEl.textContent = 'IRPF:';
                    retRateSelect.innerHTML = [0, 15, 7, 1, 19, 21].map(r => `<option value="${r}">${r}%</option>`).join('');
                } else {
                    const intlTaxLabel = await db.getConfig('intl_tax_label') || 'Tax';
                    const intlTaxRates = (await db.getConfig('intl_tax_rates') || '21').split(',').map(r => r.trim());
                    const intlRetLabel = await db.getConfig('intl_ret_label') || 'Retention';
                    const intlRetRates = (await db.getConfig('intl_ret_rates') || '0').split(',').map(r => r.trim());

                    taxLabelEl.textContent = intlTaxLabel + ':';
                    taxRateSelect.innerHTML = intlTaxRates.map(r => `<option value="${r}">${r}%</option>`).join('');
                    retLabelEl.textContent = intlRetLabel + ':';
                    retRateSelect.innerHTML = intlRetRates.map(r => `<option value="${r}">${r}%</option>`).join('');
                }

                if (id) {
                    // Modo edición
                    title.textContent = i18n.t('inv_edit_title');
                    const factura = await db.getFactura(id);
                    if (factura) {
                        document.getElementById('factura-id').value = factura.id;
                        document.getElementById('factura-cliente').value = factura.cliente_id;

                        // Update SearchSelect value
                        if (this.clientSearchWidget) {
                            this.clientSearchWidget.setValue(factura.cliente_id);
                        }

                        document.getElementById('factura-numero').value = factura.numero || '';
                        document.getElementById('factura-fecha').value = factura.fecha ? new Date(factura.fecha).toISOString().split('T')[0] : today;
                        document.getElementById('factura-notas').value = factura.notas || '';

                        // Configurar tasas si existen en la factura
                        if (factura.impuestos !== undefined) {
                            // Si la tasa no está en el select, la añadimos temporalmente
                            if (!Array.from(taxRateSelect.options).some(opt => opt.value == factura.impuestos)) {
                                taxRateSelect.innerHTML += `<option value="${factura.impuestos}">${factura.impuestos}%</option>`;
                            }
                            taxRateSelect.value = factura.impuestos;
                        }
                        if (factura.retencion !== undefined) {
                            if (!Array.from(retRateSelect.options).some(opt => opt.value == factura.retencion)) {
                                retRateSelect.innerHTML += `<option value="${factura.retencion}">${factura.retencion}%</option>`;
                            }
                            retRateSelect.value = factura.retencion;
                        }
                        if (factura.excluido_fiscal) {
                            document.getElementById('factura-excluido-fiscal').checked = true;
                        }

                        // Cargar moneda
                        if (factura.monedaCodigo) {
                            document.getElementById('factura-moneda').value = factura.monedaCodigo;
                        }
                        // Cargar coste/margen
                        const costeEl = document.getElementById('factura-coste-repuestos');
                        const margenEl = document.getElementById('factura-margen-neto');
                        const monedaS = factura.monedaSimbolo || '€';
                        if (costeEl && factura.costeTotalRepuestos !== undefined) {
                            costeEl.textContent = `${this.formatPrice(factura.costeTotalRepuestos)} ${monedaS}`;
                        }
                        if (margenEl && factura.margenNeto !== undefined) {
                            margenEl.textContent = `${this.formatPrice(factura.margenNeto)} ${monedaS}`;
                        }

                        // Cargar datos del cliente
                        this.onClienteChange(factura.cliente_id);

                        // Cargar líneas
                        const editLineas = factura.lineas || factura.items || [];
                        if (editLineas.length > 0) {
                            editLineas.forEach(l => {
                                this.addLinea(l.concepto || l.descripcion || '', l.cantidad, l.precio);
                            });
                        }
                    }
                } else {
                    title.textContent = i18n.t('inv_new');

                    // Default rates from global config (optional, but good for user flow)
                    if (mode === 'spain') {
                        const defaultIva = await db.getConfig('tax_iva');
                        const defaultIrpf = await db.getConfig('tax_irpf');
                        if (defaultIva) taxRateSelect.value = defaultIva;
                        if (defaultIrpf) retRateSelect.value = defaultIrpf;
                    }

                    // Generar número de factura
                    try {
                        const nextNum = await this.generateNumeroFactura();
                        document.getElementById('factura-numero').value = nextNum;
                    } catch (numErr) {
                        console.error('Error generating invoice number:', numErr);
                    }
                    // Añadir una línea vacía
                    this.addLinea();
                }

                this.updateTotales();
            } catch (dataError) {
                console.error('Error loading data for invoice modal:', dataError);
                selectCliente.innerHTML = `<option value="">${i18n.t('toast_error_loading')}</option>`;
            }

        } catch (error) {
            console.error('Error opening invoice modal:', error);
            document.getElementById('modal-factura').classList.remove('active');
            app.showInfoModal({
                type: 'error',
                title: i18n.t('app_error_title'),
                message: i18n.t('app_error_modal_invoice') + error.message
            });
        }
    }

    /**
     * Cierra el modal
     */
    closeModal() {
        document.getElementById('modal-factura').classList.remove('active');
    }

    /**
     * Guarda una factura
     */
    async saveFactura() {
        try {
            const id = document.getElementById('factura-id').value;

            // Recoger líneas
            const lineasElements = document.querySelectorAll('.factura-linea');
            const lineas = [];

            lineasElements.forEach(linea => {
                const concepto = linea.querySelector('.linea-concepto').value.trim();
                const cantidad = parseFloat(linea.querySelector('.linea-cantidad').value) || 0;
                const precio = parseFloat(linea.querySelector('.linea-precio').value) || 0;

                if (concepto) {
                    lineas.push({ concepto, cantidad, precio });
                }
            });

            // NEW LOGIC: Line prices are already PVP
            const rawTotalSum = lineas.reduce((acc, l) => acc + (l.cantidad * l.precio), 0);
            let descuentoAmount = parseFloat(document.getElementById('factura-descuento')?.value) || 0;
            const descuentoPct = parseFloat(document.getElementById('factura-descuento-pct')?.value) || 0;
            if (this._descuentoMode === 'pct') descuentoAmount = rawTotalSum * descuentoPct / 100;
            descuentoAmount = Math.min(Math.max(0, descuentoAmount), rawTotalSum);
            const totalSum = Math.max(0, rawTotalSum - descuentoAmount);

            // Obtener tasas seleccionadas
            const excluidoFiscal = document.getElementById('factura-excluido-fiscal')?.checked;
            const ivaRate = excluidoFiscal ? 0 : (parseFloat(document.getElementById('factura-tax-rate').value) || 0);
            const irpfRate = excluidoFiscal ? 0 : (parseFloat(document.getElementById('factura-ret-rate').value) || 0);
            const taxLabel = document.getElementById('factura-tax-label').textContent.replace(':', '').trim();
            const retLabel = document.getElementById('factura-ret-label').textContent.replace(':', '').trim();

            const subtotal = excluidoFiscal ? totalSum : (totalSum / (1 + (ivaRate - irpfRate) / 100));
            const iva = excluidoFiscal ? 0 : (subtotal * (ivaRate / 100));
            const irpf = excluidoFiscal ? 0 : (subtotal * (irpfRate / 100));

            const monedaSimbolo = document.getElementById('factura-moneda')?.value === 'EUR' ? '€' :
                document.getElementById('factura-moneda')?.value === 'USD' ? '$' :
                document.getElementById('factura-moneda')?.value === 'GBP' ? '£' :
                document.getElementById('factura-moneda')?.value === 'MXN' ? 'MX$' :
                document.getElementById('factura-moneda')?.value === 'ARS' ? 'AR$' : '€';
            const monedaCodigo = document.getElementById('factura-moneda')?.value || 'EUR';

            const factura = {
                cliente_id: document.getElementById('factura-cliente').value,
                reparacion_id: document.getElementById('factura-reparacion')?.value || null,
                tipo: document.getElementById('factura-tipo')?.value || 'factura',
                numero: document.getElementById('factura-numero').value.trim(),
                fecha: new Date(document.getElementById('factura-fecha').value).getTime(),
                lineas: lineas,
                subtotal: subtotal,
                iva: iva,
                irpf: irpf,
                impuestos: ivaRate,
                retencion: irpfRate,
                tax_label: taxLabel,
                ret_label: retLabel,
                total: totalSum,
                notas: document.getElementById('factura-notas').value.trim() || null,
                metodo_pago: document.getElementById('factura-metodo-pago')?.value || 'EFECTIVO',
                cobrado_efectivo: document.getElementById('factura-cobrado-efectivo')?.checked || false,
                excluido_fiscal: excluidoFiscal || false,
                monedaSimbolo,
                monedaCodigo
            };

            if (!factura.cliente_id) {
                app.showToast(i18n.t('toast_err_select_client'), 'error');
                return;
            }

            if (lineas.length === 0) {
                app.showToast(i18n.t('toast_err_no_lines'), 'error');
                return;
            }

            if (id) {
                const previa = await db.getFactura(id);
                if (previa && (previa.hashVerifactu || previa.hash_evento_id)) {
                    app.showToast('Una factura con registro VeriFactu no puede modificarse: emite una factura rectificativa.', 'error');
                    return;
                }
                factura.id = id;
            }

            // Comprobar si el número ya existe (y no es la misma factura)
            const existingFacturas = await db.getAllFacturas();
            const duplicate = existingFacturas.find(f => f.numero === factura.numero && f.id !== (id || ''));
            if (duplicate) {
                app.showToast(`El número de factura ${factura.numero} ya existe`, 'error');
                return;
            }

            const isNew = !id;
            await db.saveFactura(factura);
            let savedFactura = await db.getFactura(factura.id || id) || factura;

            // Generar y encadenar evento fiscal Veri*Factu (Ley Antifraude) con la cadena de Android
            const esFiscal = window.VerifactuHasher
                ? ['FAC', 'T', 'FR'].includes(VerifactuHasher._tipoDocumento(savedFactura))
                : false;
            if (window.VerifactuHasher && esFiscal && !(savedFactura.excluido_fiscal || savedFactura.excluidoFiscal)) {
                try {
                    savedFactura.desglose_iva = VerifactuHasher.serializarDesgloseIva(VerifactuHasher.calcularDesgloseIva(savedFactura));
                    savedFactura.desgloseIva = savedFactura.desglose_iva;
                    await db.saveFactura(savedFactura);
                    savedFactura = await db.getFactura(savedFactura.id) || savedFactura;
                    const prevEvento = await db.getLastVerifactuEvento(savedFactura.sucursal_id || savedFactura.sucursalId || null);
                    const eventoFiscal = await VerifactuHasher.generarEventoFiscalDesdeFactura(
                        savedFactura,
                        isNew ? 'EMISION' : 'RECTIFICACION',
                        isNew ? null : (savedFactura.motivoRectificacion || null),
                        prevEvento
                    );

                    await db.addVerifactuEvento(eventoFiscal);
                    savedFactura.hashVerifactu = eventoFiscal.hashEvento;
                    savedFactura.verifactuSecuencia = eventoFiscal.secuencia;
                    savedFactura.hashEventoId = eventoFiscal.id;
                    if (eventoFiscal.aeatEnvelope) { savedFactura.desglose_iva = eventoFiscal.aeatEnvelope; savedFactura.desgloseIva = eventoFiscal.aeatEnvelope; }
                    await db.saveFactura(savedFactura);
                } catch (vfErr) {
                    console.warn('Error al registrar evento fiscal Veri*Factu:', vfErr);
                }
            }

            this.closeModal();
            await this.render();

            app.showToast(id ? i18n.t('toast_updated') : i18n.t('toast_saved'), 'success');
        } catch (error) {
            console.error('Error saving invoice:', error);
            app.showToast(i18n.t('toast_error'), 'error');
        }
    }

    /**
     * Elimina una factura
     */
    async deleteFactura(id) {
        try {
            const factura = await db.getFactura(id);
            if (factura && (factura.hashVerifactu || factura.hash_evento_id)) {
                app.showToast('Una factura con registro VeriFactu no puede eliminarse: debe conservarse.', 'error');
                return;
            }
            await db.deleteFactura(id);
            await this.render();
            app.showToast(i18n.t('toast_deleted'), 'success');
        } catch (error) {
            console.error('Error deleting invoice:', error);
            app.showToast(i18n.t('toast_error'), 'error');
        }
    }

    /**
     * Escapa HTML
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text || '';
        return div.innerHTML;
    }
}

// Instancia global
// Instancia global
window.invoicesUI = new InvoicesUI();
