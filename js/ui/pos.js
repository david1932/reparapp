/**
 * POS UI Module
 * Punto de Venta / Caja
 */

class POSUI {
    constructor() {
        this.cart = [];
        this.products = [];
        this.categories = new Set();
        this.searchQuery = '';
        this.categoryFilter = '';
        this.currentCategory = null;
        this.isShiftOpen = false;
        this.currentSession = null;
        this.initialCash = 0;
        // Discount (porcentaje o importe fijo)
        this.discountPercent = 0;
        this.discountAmount = 0;
        this.discountType = 'pct';
        this.discountValue = 0;
        this.docType = 'ticket';
        this.lastSaleIsInvoice = false;
        this.lastSaleId = null;
        this.lastSaleClientId = null;
        this.clients = [];
        // Split tender
        this.splitMode = false;
        this.splitPayments = [];
        // Denomination assistant
        this.denomValues = [200, 100, 50, 20, 10, 5, 2, 1, 0.50, 0.20, 0.10, 0.05, 0.02, 0.01];
        this._denomSyncing = false;
    }

    async init() {
        // Search
        document.getElementById('pos-search')?.addEventListener('input', (e) => {
            this.searchQuery = e.target.value.toLowerCase();
            this.renderProducts();
        });
        document.getElementById('pos-search')?.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const q = String(e.target.value || '').trim().toLowerCase();
            if (!q) return;
            const p = (this.products || []).find(x => [x.id, x.sku, x.barcode, x.codigoBarras, x.name, x.nombre]
                .some(v => String(v || '').trim().toLowerCase() === q));
            if (p) {
                this.addToCart(p);
                e.target.value = '';
                this.searchQuery = '';
                this.renderProducts();
                app.showToast('Producto añadido: ' + (p.name || p.nombre), 'success');
            }
        });

        // Category Filter
        document.getElementById('pos-category-filter')?.addEventListener('change', (e) => {
            this.categoryFilter = e.target.value;
            this.renderProducts();
        });

        // Clear Cart
        document.getElementById('btn-pos-clear')?.addEventListener('click', () => {
            if (confirm(i18n.t('pos_clear_cart_confirm') || '¿Vaciar carrito?')) {
                this.clearCart();
            }
        });

        // Pay Button
        document.getElementById('btn-pos-pay')?.addEventListener('click', () => {
            if (this.cart.length === 0) return;
            this.openPayModal();
        });

        // Modal Close
        document.querySelectorAll('[data-close-modal="modal-pos-pay"]').forEach(btn => {
            btn.addEventListener('click', () => document.getElementById('modal-pos-pay').classList.remove('active'));
        });

        // Payment Method Toggle (single mode)
        const payMethods = document.querySelectorAll('.segmented-option');
        payMethods.forEach(btn => {
            btn.addEventListener('click', () => {
                if (this.splitMode) return;
                payMethods.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.updatePayUI(btn.dataset.method);
            });
        });

        // Split toggle
        document.getElementById('btn-pos-split-toggle')?.addEventListener('click', () => {
            this.splitMode = !this.splitMode;
            this._renderSplitUI();
        });

        // Descuento (diálogo importe/porcentaje)
        document.getElementById('btn-pos-discount-dialog')?.addEventListener('click', () => this._openDiscountModal());
        document.querySelectorAll('[data-close-modal="modal-pos-discount"]').forEach(btn => {
            btn.addEventListener('click', () => document.getElementById('modal-pos-discount').classList.remove('active'));
        });
        document.getElementById('btn-pos-discount-clear')?.addEventListener('click', () => this._clearDiscountModal());
        document.getElementById('btn-pos-discount-save')?.addEventListener('click', () => this._saveDiscountModal());
        document.getElementById('pos-discount-amount-input')?.addEventListener('input', () => this._syncDiscountInputs('amount'));
        document.getElementById('pos-discount-pct-input')?.addEventListener('input', () => this._syncDiscountInputs('pct'));
        // Tipo de documento: Ticket / Factura
        document.getElementById('btn-pos-doc-ticket')?.addEventListener('click', () => this.setDocType('ticket'));
        document.getElementById('btn-pos-doc-invoice')?.addEventListener('click', () => this.setDocType('invoice'));
        document.getElementById('pos-invoice-client-select')?.addEventListener('change', (e) => this._onInvoiceClientSelected(e.target.value));
        document.getElementById('pos-invoice-client-search')?.addEventListener('input', (e) => this._filterInvoiceClients(e.target.value));

        // Control de Caja Button
        document.getElementById('btn-pos-control-caja')?.addEventListener('click', () => {
            if (this.isShiftOpen) {
                this.openModalCloseShift();
            } else {
                this.openModalOpenShift();
            }
        });

        // Check Shift Status
        await this.checkShiftStatus();

        // Manual Movement Listeners
        document.getElementById('btn-pos-manual-mov')?.addEventListener('click', () => {
            if (!this.isShiftOpen) {
                app.showToast(i18n.t('pos_toast_need_open'), 'warning');
                return;
            }
            this.openModalManualMov();
        });

        document.querySelectorAll('[data-close-modal="modal-pos-manual-mov"]').forEach(btn => {
            btn.addEventListener('click', () => document.getElementById('modal-pos-manual-mov').classList.remove('active'));
        });

        const movOptions = document.querySelectorAll('#modal-pos-manual-mov .segmented-option');
        movOptions.forEach(btn => {
            btn.addEventListener('click', () => {
                movOptions.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });

        // Cash Input Change -> Calc Change
        document.getElementById('pos-pay-amount')?.addEventListener('input', () => this.calcChange());

        // Denomination inputs
        document.querySelectorAll('.pos-denom-input').forEach(inp => {
            inp.addEventListener('input', () => this._calcFromDenominations());
        });

        // Split amount inputs
        document.querySelectorAll('.pos-split-amount').forEach(inp => {
            inp.addEventListener('input', () => this._validateSplit());
        });
        document.getElementById('pos-split-cash-delivered')?.addEventListener('input', () => this._validateSplit());
        document.querySelectorAll('.pos-split-fill').forEach(btn => {
            btn.addEventListener('click', () => this._fillSplitRemaining(btn.dataset.splitFill));
        });

        // Confirm Payment
        document.getElementById('btn-pos-confirm')?.addEventListener('click', () => this.finalizeSale());

        // Back Button
        document.getElementById('btn-pos-back')?.addEventListener('click', () => {
            this.currentCategory = null;
            this.renderProducts();
        });

        // Close shift real-time diff calculation
        document.getElementById('pos-close-amount')?.addEventListener('input', () => this.calcCloseDiff());
    }

    calcCloseDiff() {
        const esperadoEl = document.getElementById('arqueo-esperado');
        if (!esperadoEl) return;
        let txt = esperadoEl.textContent.replace(/[^0-9,.-]/g, '');
        txt = txt.replace(/\./g, '').replace(',', '.');
        const esperado = parseFloat(txt) || 0;
        let val = document.getElementById('pos-close-amount').value || '0';
        val = val.replace(',', '.');
        const real = parseFloat(val) || 0;
        const diff = real - esperado;
        const diffEl = document.getElementById('arqueo-diff-value');
        const container = document.getElementById('arqueo-diff-container');
        if (diffEl && container) {
            diffEl.textContent = app.formatPrice(diff);
            container.style.display = 'block';
        }
    }

    async loadData() {
        try {
            this.products = await db.getAllProducts();
            if (!this.products || !Array.isArray(this.products)) {
                this.products = [];
            }
            this.categories.clear();
            this.products.forEach(p => {
                if (p.category) this.categories.add(p.category);
            });
            this.renderFilters();
            this.renderProducts();
            const clients = await db.getAllClientes() || [];
            this.clients = clients;
            const optionsHtml = clients.map(c =>
                `<option value="${c.id}">${this._esc(c.nombre || '')} ${this._esc(c.apellidos || c.apellido || '')}${c.dni ? ' · ' + this._esc(c.dni) : ''}</option>`
            ).join('');
            const clientSelect = document.getElementById('pos-client-select');
            if (clientSelect) {
                clientSelect.innerHTML = '<option value="">Cliente General / Contado</option>' + optionsHtml;
            }
            const invSelect = document.getElementById('pos-invoice-client-select');
            if (invSelect) {
                invSelect.innerHTML = '<option value="">— Seleccionar cliente existente o rellenar abajo —</option>' + optionsHtml;
            }
        } catch (e) {
            console.error("Error loading POS data", e);
            app.showToast(i18n.t('toast_error_loading'), 'error');
        }
    }

    renderFilters() {
        const select = document.getElementById('pos-category-filter');
        if (!select) return;
        const currentVal = select.value;
        select.innerHTML = `<option value="">${i18n.t('pos_filter_all')}</option>`;
        this.categories.forEach(cat => {
            select.innerHTML += `<option value="${this._esc(cat)}">${this._esc(cat)}</option>`;
        });
        select.value = currentVal;
    }

    renderProducts() {
        const grid = document.getElementById('pos-products-grid');
        if (!grid) return;
        grid.innerHTML = '';
        if (this.searchQuery) {
            this.renderFlatList(grid);
            this.updateHeader(i18n.t('pos_search_title'), true);
            return;
        }
        if (this.currentCategory) {
            const filtered = this.products.filter(p => p.category === this.currentCategory);
            this.renderProductGrid(filtered, grid);
            this.updateHeader(`${i18n.t('nav_pos')} > ${this.currentCategory}`, true);
        } else {
            this.renderRootLevel(grid);
            this.updateHeader(i18n.t('nav_pos'), false);
        }
    }

    renderRootLevel(grid) {
        const categories = {};
        const uncategorized = [];
        this.products.forEach(p => {
            if (p.category && p.category.trim() !== '') {
                if (!categories[p.category]) categories[p.category] = 0;
                categories[p.category]++;
            } else {
                uncategorized.push(p);
            }
        });
        let html = '';
        Object.keys(categories).sort().forEach(cat => {
            html += this.renderFolderCard(cat, categories[cat]);
        });
        if (uncategorized.length > 0) {
            uncategorized.forEach(p => { html += this.renderProductCardHTML(p); });
        }
        grid.innerHTML = html || `<div style="grid-column: 1/-1; text-align: center; padding: 40px; color: var(--text-secondary);">${i18n.t('pos_empty_inventory')}</div>`;
        this.attachFolderListeners();
    }

    renderProductGrid(filtered, grid) {
        filtered.sort((a, b) => a.name.localeCompare(b.name));
        grid.innerHTML = filtered.map(p => this.renderProductCardHTML(p)).join('');
    }

    renderFlatList(grid) {
        const filtered = this.products.filter(p => {
            const searchStr = `${p.name} ${p.sku || ''} ${p.category || ''}`.toLowerCase();
            return searchStr.includes(this.searchQuery);
        });
        if (filtered.length === 0) {
            grid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 40px; color: var(--text-secondary);">${i18n.t('pos_no_results')}</div>`;
            return;
        }
        grid.innerHTML = filtered.map(p => this.renderProductCardHTML(p)).join('');
    }

    renderProductCardHTML(p) {
        const stock = parseInt(p.stock) || 0;
        const price = parseFloat(p.price) || 0;
        const isOOS = p.type !== 'service' && stock <= 0;
        const isLow = p.type !== 'service' && stock < 3;
        return `
            <div class="pos-product-card ${isOOS ? 'oos' : ''}" 
                 onclick="window.posUI.addToCartById(decodeURIComponent('${encodeURIComponent(String(p.id ?? '')).replace(/'/g, '%27')}'))"
                 style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 10px; cursor: pointer; transition: transform 0.1s; opacity: ${isOOS ? 0.6 : 1}; display: flex; flex-direction: column; justify-content: space-between; height: 120px;">
                <div style="font-weight: 600; font-size: 0.95rem; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;">${this._esc(p.name || p.nombre || '')}</div>
                <div>
                     <div style="font-size: 0.8rem; color: ${isOOS ? 'var(--danger)' : (isLow ? 'var(--status-pending)' : 'var(--text-secondary)')}; margin-bottom: 5px;">
                        ${p.type === 'service' ? i18n.t('pos_type_service') : (isOOS ? i18n.t('pos_type_oos') : `Stock: ${stock}`)}
                    </div>
                    <div style="font-weight: bold; color: var(--electric-cyan); font-size: 1.1rem;">${app.formatPrice(price)}</div>
                </div>
            </div>
        `;
    }

    renderFolderCard(category, count) {
        let icon = this.getCategoryIcon(category);
        return `
            <div class="inventory-folder-card pos-folder-card" data-category="${this._esc(category)}" 
                 style="height: 120px; padding: 15px; background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-md);">
                <div class="folder-icon" style="font-size: 2rem; margin-bottom: 5px;">${icon}</div>
                <div class="folder-name" style="font-size: 0.9rem; font-weight: 600; color: var(--text-primary); text-align: center;">${this._esc(category)}</div>
                <div class="folder-count" style="font-size: 0.75rem; color: var(--text-secondary);">${count} items</div>
            </div>
        `;
    }

    getCategoryIcon(category) {
        const cat = category.toLowerCase();
        if (cat.includes('pantalla') || cat.includes('lcd') || cat.includes('display') || cat.includes('screen')) return '📱';
        if (cat.includes('bater') || cat.includes('batt') || cat.includes('carga')) return '🔋';
        if (cat.includes('cristal') || cat.includes('tapa') || cat.includes('traser')) return '🔙';
        if (cat.includes('flex') || cat.includes('cable') || cat.includes('conector')) return '🔌';
        if (cat.includes('funda') || cat.includes('carcasa') || cat.includes('case')) return '🛡️';
        if (cat.includes('protector') || cat.includes('templado')) return '💎';
        if (cat.includes('audio') || cat.includes('altavoz') || cat.includes('auricular')) return '🔊';
        if (cat.includes('placa') || cat.includes('chip') || cat.includes('microsoldadura')) return '🔬';
        if (cat.includes('camara') || cat.includes('lens')) return '📷';
        if (cat.includes('otros') || cat.includes('misc')) return '📦';
        return '📁';
    }

    attachFolderListeners() {
        document.querySelectorAll('.pos-folder-card').forEach(folder => {
            folder.onclick = () => {
                this.currentCategory = folder.dataset.category;
                this.renderProducts();
            };
        });
    }

    updateHeader(title, showBack) {
        const titleEl = document.getElementById('pos-header-title');
        const backBtn = document.getElementById('btn-pos-back');
        if (titleEl) titleEl.textContent = title;
        if (backBtn) backBtn.style.display = showBack ? 'flex' : 'none';
    }

    async addToCartById(id) {
        const product = this.products.find(p => p.id === id);
        if (product) this.addToCart(product);
    }

    addToCart(product) {
        const existing = this.cart.find(item => item.product.id === product.id);
        const stock = parseInt(product.stock) || 0;
        const currentQtyInCart = existing ? existing.qty : 0;
        if (product.type !== 'service' && currentQtyInCart + 1 > stock) {
            app.showToast(i18n.t('pos_error_stock') || 'No hay suficiente stock', 'warning');
            return;
        }
        if (existing) {
            existing.qty++;
        } else {
            this.cart.push({
                product: product,
                qty: 1,
                price: parseFloat(product.price) || 0
            });
        }
        this.renderCart();
    }

    removeFromCart(productId) {
        const idx = this.cart.findIndex(item => item.product.id === productId);
        if (idx !== -1) {
            this.cart.splice(idx, 1);
            this.renderCart();
        }
    }

    updateQty(productId, change) {
        const item = this.cart.find(item => item.product.id === productId);
        if (!item) return;
        const newQty = item.qty + change;
        const stock = parseInt(item.product.stock) || 0;
        if (newQty <= 0) {
            this.removeFromCart(productId);
            return;
        }
        if (item.product.type !== 'service' && newQty > stock) {
            app.showToast(i18n.t('pos_error_stock') || 'No hay suficiente stock', 'warning');
            return;
        }
        item.qty = newQty;
        this.renderCart();
    }

    clearCart() {
        this.cart = [];
        this.discountPercent = 0;
        this.discountAmount = 0;
        this.discountType = 'pct';
        this.discountValue = 0;
        this.renderCart();
        const discDisplay = document.getElementById('pos-discount-amount');
        if (discDisplay) discDisplay.textContent = app.formatPrice(0);
        const discBtn = document.getElementById('btn-pos-discount-dialog');
        if (discBtn) discBtn.textContent = '💸 Aplicar descuento';
    }

    renderCart() {
        const container = document.getElementById('pos-cart-items');
        const countBadge = document.getElementById('pos-cart-count');
        if (!container) return;
        container.innerHTML = '';
        if (this.cart.length === 0) {
            container.innerHTML = `
                <div id="pos-empty-cart" style="text-align: center; color: var(--text-muted); padding-top: 50px;">
                    <p>${i18n.t('pos_empty_cart')}</p>
                </div>`;
            this.updateTotals();
            return;
        }
        this.cart.forEach(item => {
            const div = document.createElement('div');
            div.style.cssText = `display: flex; justify-content: space-between; align-items: center; background: var(--bg-card); padding: 10px; margin-bottom: 8px; border-radius: 8px;`;
            div.innerHTML = `
                <div style="flex: 1; min-width: 0; padding-right: 10px;">
                    <div style="font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${this._esc(item.product.name || item.product.nombre || '')}</div>
                    <div style="font-size: 0.85rem; color: var(--text-secondary);">${app.formatPrice(item.price)} x ${item.qty}</div>
                </div>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <button class="btn-qty-minus" style="width: 25px; height: 25px; border-radius: 50%; border: 1px solid var(--border-color); background: none; color: var(--text-primary); cursor: pointer;">-</button>
                    <span style="font-weight: bold; width: 20px; text-align: center;">${item.qty}</span>
                    <button class="btn-qty-plus" style="width: 25px; height: 25px; border-radius: 50%; border: 1px solid var(--border-color); background: var(--electric-cyan); color: #000; cursor: pointer;">+</button>
                    <div style="font-weight: bold; min-width: 60px; text-align: right;">${app.formatPrice(item.price * item.qty)}</div>
                </div>
            `;
            div.querySelector('.btn-qty-minus').onclick = () => this.updateQty(item.product.id, -1);
            div.querySelector('.btn-qty-plus').onclick = () => this.updateQty(item.product.id, 1);
            container.appendChild(div);
        });
        this.updateTotals();
    }

    updateTotals() {
        const rawTotal = this.cart.reduce((sum, item) => sum + (item.price * item.qty), 0);
        const taxRate = window.app_tax_rate || 21;
        const discountAmount = this.discountType === 'amount'
            ? Math.min(rawTotal, Math.max(0, Number(this.discountValue) || 0))
            : rawTotal * (Math.max(0, Math.min(100, Number(this.discountValue) || 0)) / 100);
        this.discountAmount = discountAmount;
        this.discountPercent = rawTotal > 0 ? (discountAmount / rawTotal) * 100 : 0;
        const discountedTotal = rawTotal - discountAmount;
        const base = discountedTotal / (1 + taxRate / 100);
        const tax = discountedTotal - base;

        document.getElementById('pos-total-subtotal').textContent = app.formatPrice(base);
        document.getElementById('pos-total-tax').textContent = app.formatPrice(tax);
        document.getElementById('pos-total-total').textContent = app.formatPrice(discountedTotal);
        this.currentTotal = discountedTotal;

        const discDisplay = document.getElementById('pos-discount-amount');
        if (discDisplay) {
            discDisplay.textContent = discountAmount > 0 ? `-${app.formatPrice(discountAmount)}` : app.formatPrice(0);
            discDisplay.style.color = discountAmount > 0 ? '#f59e0b' : 'var(--text-secondary)';
        }
    }

    _onDiscountChange() {
        this.updateTotals();
        const payTotalEl = document.getElementById('pos-pay-total');
        if (payTotalEl && payTotalEl.closest('.modal-overlay.active')) {
            payTotalEl.textContent = app.formatPrice(this.currentTotal);
        }
    }

    _esc(v) {
        return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    _rawTotal() {
        return this.cart.reduce((sum, item) => sum + (item.price * item.qty), 0);
    }

    _openDiscountModal() {
        const modal = document.getElementById('modal-pos-discount');
        if (!modal) return;
        const amountEl = document.getElementById('pos-discount-amount-input');
        const pctEl = document.getElementById('pos-discount-pct-input');
        if (this.discountType === 'amount' && this.discountValue > 0) {
            amountEl.value = Number(this.discountValue).toFixed(2).replace('.', ',');
            pctEl.value = this.discountPercent ? this.discountPercent.toFixed(1).replace('.', ',') : '';
        } else if (this.discountType === 'pct' && this.discountValue > 0) {
            pctEl.value = String(this.discountValue).replace('.', ',');
            amountEl.value = this.discountAmount ? this.discountAmount.toFixed(2).replace('.', ',') : '';
        } else {
            amountEl.value = ''; pctEl.value = '';
        }
        this._updateDiscountPreview();
        modal.classList.add('active');
        setTimeout(() => amountEl.focus(), 80);
    }

    _syncDiscountInputs(changed) {
        const raw = this._rawTotal();
        const amountEl = document.getElementById('pos-discount-amount-input');
        const pctEl = document.getElementById('pos-discount-pct-input');
        if (changed === 'amount') {
            const amt = Math.min(raw, Math.max(0, parseFloat(String(amountEl.value || '').replace(',', '.')) || 0));
            pctEl.value = raw > 0 && amt > 0 ? (amt / raw * 100).toFixed(1).replace('.', ',') : '';
        } else {
            const pct = Math.max(0, Math.min(100, parseFloat(String(pctEl.value || '').replace(',', '.')) || 0));
            amountEl.value = raw > 0 && pct > 0 ? (raw * pct / 100).toFixed(2).replace('.', ',') : '';
        }
        this._updateDiscountPreview();
    }

    _updateDiscountPreview() {
        const raw = this._rawTotal();
        const amtTxt = document.getElementById('pos-discount-amount-input')?.value || '';
        const pctTxt = document.getElementById('pos-discount-pct-input')?.value || '';
        let amount = 0;
        if (amtTxt.trim() !== '') amount = Math.min(raw, Math.max(0, parseFloat(amtTxt.replace(',', '.')) || 0));
        else if (pctTxt.trim() !== '') amount = raw * Math.max(0, Math.min(100, parseFloat(pctTxt.replace(',', '.')) || 0)) / 100;
        const prev = document.getElementById('pos-discount-modal-preview');
        if (prev) prev.textContent = app.formatPrice(amount);
    }

    _saveDiscountModal() {
        const raw = this._rawTotal();
        const amtTxt = String(document.getElementById('pos-discount-amount-input')?.value || '').trim();
        const pctTxt = String(document.getElementById('pos-discount-pct-input')?.value || '').trim();
        const amt = parseFloat(amtTxt.replace(',', '.')) || 0;
        const pct = parseFloat(pctTxt.replace(',', '.')) || 0;
        if (amt > 0) {
            this.discountType = 'amount';
            this.discountValue = Math.min(raw, amt);
        } else if (pct > 0) {
            this.discountType = 'pct';
            this.discountValue = Math.max(0, Math.min(100, pct));
        } else {
            this.discountType = 'pct'; this.discountValue = 0;
        }
        document.getElementById('modal-pos-discount')?.classList.remove('active');
        this.updateTotals();
    }

    _clearDiscountModal() {
        this.discountType = 'pct'; this.discountValue = 0;
        document.getElementById('modal-pos-discount')?.classList.remove('active');
        this.updateTotals();
    }

    setDocType(type) {
        this.docType = type === 'invoice' ? 'invoice' : 'ticket';
        const isInv = this.docType === 'invoice';
        document.getElementById('btn-pos-doc-ticket')?.classList.toggle('active', !isInv);
        document.getElementById('btn-pos-doc-invoice')?.classList.toggle('active', isInv);
        const ticketGroup = document.getElementById('pos-ticket-client-group');
        const invGroup = document.getElementById('pos-invoice-client-group');
        if (ticketGroup) ticketGroup.style.display = isInv ? 'none' : 'block';
        if (invGroup) invGroup.style.display = isInv ? 'block' : 'none';
    }

    _onInvoiceClientSelected(clientId) {
        if (!clientId) return;
        const cli = (this.clients || []).find(c => String(c.id) === String(clientId));
        if (!cli) return;
        document.getElementById('pos-invoice-name').value = cli.nombre || '';
        document.getElementById('pos-invoice-surnames').value = cli.apellidos || cli.apellido || '';
        document.getElementById('pos-invoice-nif').value = cli.dni || '';
        const tipoVia = cli.tipoVia || cli.tipo_via || '';
        const dir = cli.direccion || '';
        const dirLow = dir.toLowerCase();
        const viaLow = tipoVia.toLowerCase();
        let address = dir;
        if (tipoVia && dir && !dirLow.startsWith(viaLow)) address = tipoVia + ' ' + dir;
        else if (tipoVia && !dir) address = tipoVia;
        document.getElementById('pos-invoice-address').value = address;
        document.getElementById('pos-invoice-phone').value = cli.telefono || '';
    }

    _filterInvoiceClients(query) {
        const sel = document.getElementById('pos-invoice-client-select');
        if (!sel) return;
        const q = String(query || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const list = (this.clients || []).filter(c => {
            if (!q) return true;
            const hay = `${c.nombre || ''} ${c.apellidos || c.apellido || ''} ${c.dni || ''} ${c.telefono || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            return hay.includes(q);
        });
        const current = sel.value;
        sel.innerHTML = '<option value="">— Seleccionar cliente existente o rellenar abajo —</option>' + list.map(c =>
            `<option value="${c.id}">${this._esc(c.nombre || '')} ${this._esc(c.apellidos || c.apellido || '')}${c.dni ? ' · ' + this._esc(c.dni) : ''}</option>`
        ).join('');
        if (list.some(c => String(c.id) === String(current))) sel.value = current;
    }

    openPayModal() {
        const modal = document.getElementById('modal-pos-pay');
        modal.classList.add('active');

        // Reset documento/cliente factura
        this.setDocType('ticket');
        const invSel = document.getElementById('pos-invoice-client-select');
        if (invSel) invSel.value = '';
        const invSearch = document.getElementById('pos-invoice-client-search');
        if (invSearch) invSearch.value = '';
        this._filterInvoiceClients('');
        ['pos-invoice-name','pos-invoice-surnames','pos-invoice-nif','pos-invoice-address','pos-invoice-phone'].forEach(id => {
            const el = document.getElementById(id); if (el) el.value = '';
        });

        // Reset views
        document.getElementById('pos-cash-container').style.display = 'block';
        document.getElementById('pos-success-container').style.display = 'none';
        document.getElementById('pos-pay-actions').style.display = 'flex';
        document.getElementById('pos-pay-total').textContent = app.formatPrice(this.currentTotal);

        // Reset split mode
        this.splitMode = false;
        this.splitPayments = [];

        // Reset single method
        this.paymentMethod = 'cash';
        this.updatePayUI('cash');
        document.querySelectorAll('.segmented-option').forEach(b => b.classList.remove('active'));
        document.getElementById('btn-pay-cash').classList.add('active');

        // Reset denomination inputs
        document.querySelectorAll('.pos-denom-input').forEach(inp => { inp.value = ''; });
        document.getElementById('pos-denom-total').textContent = app.formatPrice(0);

        // Pre-fill with Total
        const totalStr = this.currentTotal.toFixed(2).replace('.', ',');
        const input = document.getElementById('pos-pay-amount');
        input.value = totalStr;
        input.disabled = false;

        this.calcChange();
        this._renderSplitUI();
        this._renderDenominations();

        document.querySelectorAll('.pos-split-amount').forEach(inp => { inp.value = ''; });
        const splitDelivered = document.getElementById('pos-split-cash-delivered');
        if (splitDelivered) splitDelivered.value = '';
        const firstSplit = document.querySelector('.pos-split-amount');
        if (firstSplit) firstSplit.value = totalStr;
        this._validateSplit();

        setTimeout(() => { input.focus(); }, 100);
    }

    updatePayUI(method) {
        this.paymentMethod = method;
        const cashContainer = document.getElementById('pos-cash-container');
        if (method === 'cash') {
            cashContainer.style.display = 'block';
        } else {
            cashContainer.style.display = 'none';
        }
    }

    calcChange() {
        let val = document.getElementById('pos-pay-amount').value || '0';
        val = val.replace(',', '.');
        const paid = parseFloat(val) || 0;
        const change = paid - this.currentTotal;
        const changeEl = document.getElementById('pos-pay-change');
        if (change < 0) {
            changeEl.textContent = app.formatPrice(0);
            changeEl.style.color = 'var(--text-secondary)';
        } else {
            changeEl.textContent = app.formatPrice(change);
            changeEl.style.color = 'var(--status-completed)';
        }
        // Recommend denominations for change
        this._renderChangeDenominations(change);
    }

    _renderSplitUI() {
        const container = document.getElementById('pos-split-container');
        const singleContainer = document.getElementById('pos-pay-methods-single');
        const btnToggle = document.getElementById('btn-pos-split-toggle');
        if (!container || !singleContainer || !btnToggle) return;

        if (this.splitMode) {
            singleContainer.style.display = 'none';
            container.style.display = 'block';
            btnToggle.textContent = i18n.t('pos_split_off') || '◀ Pago Único';
            btnToggle.classList.add('active');
        } else {
            singleContainer.style.display = 'block';
            container.style.display = 'none';
            btnToggle.textContent = i18n.t('pos_split_on') || '🔀 Pago Mixto';
            btnToggle.classList.remove('active');
        }
        this._validateSplit();
    }

    _splitValues() {
        const num = (id) => parseFloat(String(document.getElementById(id)?.value || '').replace(',', '.')) || 0;
        return {
            cash: Math.max(0, num('pos-split-cash')),
            card: Math.max(0, num('pos-split-card')),
            transfer: Math.max(0, num('pos-split-transfer')),
            bizum: Math.max(0, num('pos-split-bizum')),
            deliveredRaw: String(document.getElementById('pos-split-cash-delivered')?.value || '').trim()
        };
    }

    _computeSplitAllocation() {
        const v = this._splitValues();
        const total = Number(this.currentTotal) || 0;
        const totalAllocated = Math.round((v.cash + v.card + v.transfer + v.bizum) * 100) / 100;
        let remaining = total;
        const cardApplied = Math.min(v.card, Math.max(0, remaining)); remaining -= cardApplied;
        const transferApplied = Math.min(v.transfer, Math.max(0, remaining)); remaining -= transferApplied;
        const bizumApplied = Math.min(v.bizum, Math.max(0, remaining)); remaining -= bizumApplied;
        const cashApplied = Math.min(v.cash, Math.max(0, remaining)); remaining -= cashApplied;
        const delivered = v.deliveredRaw !== '' ? (parseFloat(v.deliveredRaw.replace(',', '.')) || 0) : v.cash;
        const change = v.cash > 0 ? Math.max(0, Math.round((delivered - cashApplied) * 100) / 100) : 0;
        return {
            inputs: v, total, totalAllocated, delivered, change,
            cardApplied: Math.round(cardApplied * 100) / 100,
            transferApplied: Math.round(transferApplied * 100) / 100,
            bizumApplied: Math.round(bizumApplied * 100) / 100,
            cashApplied: Math.round(cashApplied * 100) / 100
        };
    }

    _fillSplitRemaining(kind) {
        const ids = { cash: 'pos-split-cash', card: 'pos-split-card', transfer: 'pos-split-transfer', bizum: 'pos-split-bizum' };
        const id = ids[kind]; if (!id) return;
        const v = this._splitValues();
        const remaining = Math.round(((Number(this.currentTotal) || 0) - (v.cash + v.card + v.transfer + v.bizum)) * 100) / 100;
        if (remaining <= 0.009) return;
        const inp = document.getElementById(id); if (!inp) return;
        inp.value = remaining.toFixed(2).replace('.', ',');
        this._validateSplit();
    }

    _validateSplit() {
        const alloc = this._computeSplitAllocation();
        const indicator = document.getElementById('pos-split-remaining');
        if (indicator) {
            const diff = Math.round((alloc.totalAllocated - alloc.total) * 100) / 100;
            if (Math.abs(diff) < 0.01) {
                indicator.textContent = alloc.inputs.cash > 0 && alloc.change > 0
                    ? `✓ Cubierto · Cambio: ${app.formatPrice(alloc.change)}`
                    : `✓ ${app.formatPrice(0)}`;
                indicator.style.color = '#10b981';
            } else if (diff < 0) {
                indicator.textContent = `${i18n.t('pos_split_pending') || 'Pendiente'}: ${app.formatPrice(-diff)}`;
                indicator.style.color = '#f59e0b';
            } else if (alloc.inputs.cash > 0) {
                indicator.textContent = `✓ Cubierto · Cambio: ${app.formatPrice(alloc.change)}`;
                indicator.style.color = '#10b981';
            } else {
                indicator.textContent = `${i18n.t('pos_split_excess') || 'Exceso'}: ${app.formatPrice(diff)}`;
                indicator.style.color = '#ef4444';
            }
        }
        const inputMap = { cash: 'pos-split-cash', card: 'pos-split-card', transfer: 'pos-split-transfer', bizum: 'pos-split-bizum' };
        document.querySelectorAll('.pos-split-fill').forEach(btn => {
            const inp = document.getElementById(inputMap[btn.dataset.splitFill] || '');
            const show = alloc.totalAllocated < alloc.total - 0.009 && !String(inp?.value || '').trim();
            btn.style.display = show ? 'inline-flex' : 'none';
        });
        const cashbox = document.getElementById('pos-split-cashbox');
        if (cashbox) cashbox.style.display = alloc.inputs.cash > 0 ? 'block' : 'none';
        const changeEl = document.getElementById('pos-split-change');
        if (changeEl) changeEl.textContent = app.formatPrice(alloc.change);
    }

    _renderDenominations() {
        const container = document.getElementById('pos-denom-grid');
        if (!container) return;
        let html = '';
        this.denomValues.forEach(val => {
            const label = val >= 1 ? `${val}€` : `${Math.round(val * 100)}c`;
            html += `
                <div style="display:flex;flex-direction:column;align-items:center;gap:2px;">
                    <span style="font-size:0.7rem;color:var(--text-secondary);">${label}</span>
                    <input type="number" min="0" step="1" value=""
                        class="pos-denom-input"
                        data-denom="${val}"
                        style="width:50px;text-align:center;padding:4px;border:1px solid var(--border-color);border-radius:4px;background:var(--bg-primary);color:var(--text-primary);font-size:0.85rem;">
                </div>`;
        });
        container.innerHTML = html;
        // Re-bind events
        container.querySelectorAll('.pos-denom-input').forEach(inp => {
            inp.addEventListener('input', () => this._calcFromDenominations());
        });
    }

    _calcFromDenominations() {
        if (this._denomSyncing) return;
        let total = 0;
        document.querySelectorAll('.pos-denom-input').forEach(inp => {
            const qty = parseInt(inp.value) || 0;
            const val = parseFloat(inp.dataset.denom) || 0;
            total += qty * val;
        });
        document.getElementById('pos-denom-total').textContent = app.formatPrice(total);
        // Sync to cash amount input
        this._denomSyncing = true;
        const payInput = document.getElementById('pos-pay-amount');
        if (total > 0) {
            payInput.value = total.toFixed(2).replace('.', ',');
        }
        this._denomSyncing = false;
        this.calcChange();
    }

    _renderChangeDenominations(amount) {
        const el = document.getElementById('pos-change-denoms');
        if (!el) return;
        if (amount <= 0) { el.innerHTML = ''; return; }
        let remaining = Math.round(amount * 100) / 100;
        let parts = [];
        for (const val of this.denomValues) {
            if (remaining < 0.01) break;
            const qty = Math.floor(remaining / val);
            if (qty > 0) {
                const label = val >= 1 ? `${val}€` : `${Math.round(val * 100)}c`;
                parts.push(`${qty}x${label}`);
                remaining = Math.round((remaining - qty * val) * 100) / 100;
            }
        }
        el.innerHTML = parts.length ? parts.join(' ') : '';
    }

    async finalizeSale() {
        const esFactura = this.docType === 'invoice';
        let clientId = document.getElementById('pos-client-select')?.value || 'CLIENTE_GENERAL';
        let invoiceClientData = null;
        if (esFactura) {
            const nif = String(document.getElementById('pos-invoice-nif')?.value || '').trim().toUpperCase();
            if (!nif) {
                app.showToast('Para emitir factura el DNI/NIF es obligatorio', 'error');
                return;
            }
            invoiceClientData = {
                nif,
                nombre: String(document.getElementById('pos-invoice-name')?.value || '').trim(),
                apellidos: String(document.getElementById('pos-invoice-surnames')?.value || '').trim(),
                direccionRaw: String(document.getElementById('pos-invoice-address')?.value || '').trim(),
                telefono: String(document.getElementById('pos-invoice-phone')?.value || '').replace(/[^\d+]/g, '')
            };
        } else {
            clientId = clientId || 'CLIENTE_GENERAL';
        }

        let notasPartes = [];
        let movements = [];
        let cashChange = 0;

        if (this.splitMode) {
            // Pago mixto: los importes indicados cubren el total; si hay efectivo de más se calcula cambio.
            const alloc = this._computeSplitAllocation();
            if (alloc.totalAllocated + 0.01 < alloc.total) {
                app.showToast(i18n.t('pos_split_error') || 'La suma de los pagos no coincide con el total', 'error');
                return;
            }
            if (alloc.inputs.cash <= 0 && alloc.totalAllocated > alloc.total + 0.01) {
                app.showToast('El importe de tarjeta, transferencia o Bizum no puede superar el total', 'error');
                return;
            }
            const splitApplied = [
                { tipo: 'cash', movType: 'VENTA_EFECTIVO', amount: alloc.cashApplied },
                { tipo: 'card', movType: 'VENTA_TARJETA', amount: alloc.cardApplied },
                { tipo: 'transfer', movType: 'VENTA_TRANSFERENCIA', amount: alloc.transferApplied },
                { tipo: 'bizum', movType: 'VENTA_BIZUM', amount: alloc.bizumApplied }
            ];
            cashChange = alloc.change || 0;
            for (const m of splitApplied) {
                if (m.tipo === 'cash') {
                    const grossCash = Math.round((m.amount + cashChange) * 100) / 100;
                    if (m.amount > 0) notasPartes.push(`${m.tipo.toUpperCase()}: ${app.formatPrice(m.amount)}`);
                    if (grossCash > 0) movements.push({ tipo: m.movType, cantidad: grossCash });
                } else if (m.amount > 0) {
                    notasPartes.push(`${m.tipo.toUpperCase()}: ${app.formatPrice(m.amount)}`);
                    movements.push({ tipo: m.movType, cantidad: m.amount });
                }
            }
            notasPartes.unshift(i18n.t('pos_sale_note'));
        } else {
            // Single payment method
            let val = document.getElementById('pos-pay-amount').value || '0';
            val = val.replace(',', '.');
            const paidAmount = parseFloat(val) || 0;

            if ((this.paymentMethod || 'cash') === 'cash' && paidAmount < this.currentTotal) {
                app.showToast(i18n.t('pos_error_payment_amount') || 'Importe insuficiente', 'error');
                return;
            }

            const payMethod = this.paymentMethod || 'cash';
            notasPartes.push(i18n.t('pos_sale_note'), payMethod.toUpperCase());
            const tipoMap = {
                cash: 'VENTA_EFECTIVO',
                card: 'VENTA_TARJETA',
                transfer: 'VENTA_TRANSFERENCIA',
                bizum: 'VENTA_BIZUM'
            };
            if (payMethod === 'cash') {
                const grossCash = Math.max(this.currentTotal, paidAmount);
                cashChange = Math.round((grossCash - this.currentTotal) * 100) / 100;
                movements.push({ tipo: 'VENTA_EFECTIVO', cantidad: grossCash });
            } else {
                movements.push({ tipo: tipoMap[payMethod] || 'VENTA_EFECTIVO', cantidad: this.currentTotal });
            }
        }

        try {
            if (esFactura && invoiceClientData) {
                const normDoc = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
                const clientes = await db.getAllClientes() || [];
                let cli = clientes.find(c => normDoc(c.dni) === normDoc(invoiceClientData.nif));
                const nowCli = Date.now();
                if (cli) {
                    if (invoiceClientData.nombre) cli.nombre = invoiceClientData.nombre;
                    if (invoiceClientData.apellidos) { cli.apellidos = invoiceClientData.apellidos; cli.apellido = invoiceClientData.apellidos; }
                    if (invoiceClientData.direccionRaw) cli.direccion = invoiceClientData.direccionRaw;
                    if (invoiceClientData.telefono) cli.telefono = invoiceClientData.telefono;
                    cli.dni = invoiceClientData.nif;
                    cli.ultima_modificacion = nowCli;
                    await db.saveCliente(cli);
                } else {
                    const sid = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
                    cli = {
                        id: (crypto.randomUUID ? crypto.randomUUID() : ('cli-' + Date.now() + '-' + Math.random().toString(16).slice(2))),
                        nombre: invoiceClientData.nombre || 'Cliente',
                        apellidos: invoiceClientData.apellidos || '',
                        apellido: invoiceClientData.apellidos || '',
                        dni: invoiceClientData.nif,
                        telefono: invoiceClientData.telefono || '',
                        email: '', direccion: invoiceClientData.direccionRaw || '',
                        tipoVia: '', tipo_via: '', cp: '', notas: '',
                        fecha_creacion: nowCli, ultima_modificacion: nowCli, deleted: 0,
                        sucursal_id: sid, sucursalId: sid
                    };
                    await db.saveCliente(cli);
                }
                clientId = cli.id;
                this.lastSaleClientId = cli.id;
                this.clients = await db.getAllClientes() || [];
            }

            const nextNum = esFactura ? await db.generateNextInvoiceNumber() : await db.generateNextTicketNumber();

            const factura = {
                numero: nextNum,
                fecha: Date.now(),
                cliente_id: clientId,
                subtotal: (this.currentTotal) / (1 + (window.app_tax_rate || 21) / 100),
                iva: (this.currentTotal) - ((this.currentTotal) / (1 + (window.app_tax_rate || 21) / 100)),
                irpf: 0,
                total: this.currentTotal,
                impuestos: window.app_tax_rate || 21,
                tax_label: window.app_tax_label || 'IVA',
                estado: 'pagada',
                tipo: esFactura ? 'factura' : 'ticket',
                tipo_documento: esFactura ? 'FAC' : 'T',
                tipoDocumento: esFactura ? 'FAC' : 'T',
                notas: notasPartes.join(' | '),
                descuento_pct: this.discountPercent || 0,
                descuento_amount: this.discountAmount || 0,
                lineas: this.cart.map(item => ({
                    concepto: item.product.name,
                    descripcion: item.product.name,
                    cantidad: item.qty,
                    precio: item.price,
                    total: item.price * item.qty,
                    stockItemId: item.product.id,
                    stock_item_id: item.product.id
                })),
                fecha_creacion: Date.now(),
                fecha_modificacion: Date.now()
            };

            if (this.splitMode) {
                factura.metodo_pago = movements.map(m => m.tipo.replace('VENTA_', '')).join('/');
            } else {
                factura.metodo_pago = (this.paymentMethod || 'cash').toUpperCase();
            }

            let savedInvoice = await db.saveFactura(factura);
            const invoiceId = savedInvoice.id;

            // Cadena fiscal Veri*Factu para tickets de TPV
            try {
                if (window.VerifactuHasher && ['FAC', 'T', 'FR'].includes(VerifactuHasher._tipoDocumento(savedInvoice)) && !(savedInvoice.excluido_fiscal || savedInvoice.excluidoFiscal)) {
                    savedInvoice.desglose_iva = VerifactuHasher.serializarDesgloseIva(VerifactuHasher.calcularDesgloseIva(savedInvoice));
                    savedInvoice.desgloseIva = savedInvoice.desglose_iva;
                    await db.saveFactura(savedInvoice);
                    savedInvoice = await db.getFactura(savedInvoice.id) || savedInvoice;
                    const prevEvento = await db.getLastVerifactuEvento(savedInvoice.sucursal_id || savedInvoice.sucursalId || null);
                    const eventoFiscal = await VerifactuHasher.generarEventoFiscalDesdeFactura(savedInvoice, 'EMISION', null, prevEvento);
                    await db.addVerifactuEvento(eventoFiscal);
                    savedInvoice.hashVerifactu = eventoFiscal.hashEvento;
                    savedInvoice.verifactuSecuencia = eventoFiscal.secuencia;
                    savedInvoice.hashEventoId = eventoFiscal.id;
                    if (eventoFiscal.aeatEnvelope) { savedInvoice.desglose_iva = eventoFiscal.aeatEnvelope; savedInvoice.desgloseIva = eventoFiscal.aeatEnvelope; }
                    await db.saveFactura(savedInvoice);
                }
            } catch (vfErr) { console.warn('POS Veri*Factu error:', vfErr); }

            // Update Stock
            for (const item of this.cart) {
                const product = await db.getProduct(item.product.id);
                if (product && product.type !== 'service') {
                    const oldStock = parseInt(product.stock) || 0;
                    const newStock = oldStock - item.qty;
                    product.stock = newStock;
                    await db.saveProduct(product);
                    try {
                        await db.addStockMovement({
                            productId: product.id,
                            productoNombre: product.nombre || product.name || '',
                            cantidad: item.qty,
                            tipo: 'SALIDA',
                            motivo: 'VENTA',
                            stockAnterior: oldStock,
                            stockNuevo: newStock,
                            referenciaId: invoiceId,
                            sucursalId: await db.getSelectedSucursalId().catch(() => 'default') || 'default',
                            sucursal_id: await db.getSelectedSucursalId().catch(() => 'default') || 'default',
                            fecha: Date.now(),
                            synced: false
                        });
                    } catch (mvErr) { console.warn('POS stock movement error:', mvErr); }
                }
            }

            // Register Cash Movements
            if (this.currentSession) {
                for (const mov of movements) {
                    await db.addCajaMovimiento({
                        sesionId: this.currentSession.id,
                        tipo: mov.tipo,
                        cantidad: mov.cantidad,
                        concepto: `${i18n.t('pos_sale_ticket')} ${nextNum}`,
                        referenciaId: invoiceId,
                        referencia_id: invoiceId,
                        fecha: Date.now()
                    });
                }
                if (cashChange > 0.009) {
                    await db.addCajaMovimiento({
                        sesionId: this.currentSession.id,
                        tipo: 'RETIRO',
                        cantidad: Math.round(cashChange * 100) / 100,
                        concepto: `CAMBIO ENTREGADO venta ${nextNum}`,
                        referenciaId: invoiceId,
                        referencia_id: invoiceId,
                        fecha: Date.now()
                    });
                }
            }

            const hayEfectivo = movements.some(m => m.tipo === 'VENTA_EFECTIVO') || cashChange > 0.009;
            const autoDrawer = (await db.getConfig('auto_open_cash_drawer')) !== false;
            const demoDrawer = (await db.getConfig('demo_cash_drawer')) === true;
            if (hayEfectivo && autoDrawer) {
                if (demoDrawer) {
                    app.showToast('Modo demo: apertura de cajón simulada', 'info');
                } else if (window.printer && window.printer.openDrawer) {
                    window.printer.openDrawer();
                }
            }

            this.lastInvoiceId = invoiceId;
            this.lastClientId = clientId;
            this.lastSaleId = invoiceId;
            this.lastSaleIsInvoice = esFactura;

            this.showSuccess();
            this.clearCart();
            this.loadData();
            if (window.SoundManager) SoundManager.playCash();
            this._autoSaveSalePdf(savedInvoice).catch(pdfErr => console.warn('Auto-guardado PDF TPV:', pdfErr));

        } catch (err) {
            console.error('POS Error', err);
            app.showToast('Error: ' + err.message, 'error');
            if (window.SoundManager) SoundManager.playError();
        }
    }

    showSuccess() {
        document.getElementById('pos-cash-container').style.display = 'none';
        document.getElementById('pos-pay-actions').style.display = 'none';
        document.getElementById('pos-success-container').style.display = 'block';
        const label = document.getElementById('pos-print-last-label');
        if (label) label.textContent = this.lastSaleIsInvoice ? 'Imprimir Factura' : 'Imprimir Ticket';
        document.getElementById('btn-pos-print-last').onclick = () => this.printLastTicket();
        const shareBtn = document.getElementById('btn-pos-share-last');
        if (shareBtn) shareBtn.onclick = () => this.shareLastSale();
        document.getElementById('btn-pos-new-sale').onclick = () => {
            document.getElementById('modal-pos-pay').classList.remove('active');
        };
    }

    async _buildSaleDocumentHtml(savedFactura, client) {
        const company = await window.AndroidPrintTemplates.loadCompanyData();
        if (this.lastSaleIsInvoice) {
            const visualModel = await db.getConfig('invoice_visual_model') || 'MODERN';
            return {
                html: await window.AndroidPrintTemplates.invoiceA4(savedFactura, client, company, { visualModel }),
                filename: `Factura_${savedFactura.numero || savedFactura.id}.pdf`,
                opts: { widthMm: 210, heightMm: 297, formatName: 'a4' }
            };
        }
        return {
            html: await window.AndroidPrintTemplates.invoiceReceipt(savedFactura, client, company, {}),
            filename: `Ticket_${savedFactura.numero || savedFactura.id}.pdf`,
            opts: { widthMm: 80, formatName: [80, 180] }
        };
    }

    async _autoSaveSalePdf(savedFactura) {
        if (!window.api?.pdf?.saveAuto || !window.AndroidPrintTemplates?.buildPdfBlobFromHtml) return;
        const client = this.lastClientId ? await db.getCliente(this.lastClientId) : { nombre: i18n.t('pos_client_general') };
        const doc = await this._buildSaleDocumentHtml(savedFactura, client || { nombre: i18n.t('pos_client_general') });
        const blob = await window.AndroidPrintTemplates.buildPdfBlobFromHtml(doc.html, doc.filename, doc.opts);
        if (!blob || blob.size === 0) return;
        const buf = await blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        const CHUNK = 0x8000;
        for (let i = 0; i < bytes.length; i += CHUNK) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
        }
        const customFolder = String(await db.getConfig('pdf_save_folder') || '').trim();
        const res = await window.api.pdf.saveAuto({
            kind: this.lastSaleIsInvoice ? 'invoice' : 'ticket',
            filename: doc.filename,
            folder: customFolder,
            base64: btoa(binary)
        });
        if (res && res.success) app.showToast('PDF guardado automáticamente en ' + res.path, 'success');
        else if (res && res.error) console.warn('Auto-guardado PDF fallo:', res.error);
    }

    async printLastTicket() {
        if (!this.lastInvoiceId) {
            app.showToast(i18n.t('pos_no_recent_sale'), 'warning');
            return;
        }
        try {
            const savedFactura = await db.getFactura(this.lastInvoiceId);
            if (!savedFactura) throw new Error(i18n.t('pos_invoice_not_found'));
            const client = this.lastClientId ? await db.getCliente(this.lastClientId) : { nombre: i18n.t('pos_client_general') };
            if (this.lastSaleIsInvoice && window.AndroidPrintTemplates?.printDocument) {
                const doc = await this._buildSaleDocumentHtml(savedFactura, client);
                await window.AndroidPrintTemplates.printDocument(doc.html, { ...doc.opts, filename: doc.filename });
            } else if (window.printer) {
                window.printer.printInvoiceTicket(savedFactura, client);
            } else {
                app.showToast(i18n.t('pos_printer_unavailable'), 'error');
            }
        } catch (e) {
            app.showToast(i18n.t('pos_toast_print_error', { error: e.message }), 'error');
            if (window.SoundManager) SoundManager.playError();
        }
    }

    async shareLastSale() {
        if (!this.lastInvoiceId) {
            app.showToast(i18n.t('pos_no_recent_sale'), 'warning');
            return;
        }
        try {
            if (!window.AndroidPrintTemplates?.savePdfFromHtml) throw new Error('Módulo de impresión no disponible');
            const savedFactura = await db.getFactura(this.lastInvoiceId);
            if (!savedFactura) throw new Error(i18n.t('pos_invoice_not_found'));
            const client = this.lastClientId ? await db.getCliente(this.lastClientId) : { nombre: i18n.t('pos_client_general') };
            const doc = await this._buildSaleDocumentHtml(savedFactura, client);
            let savedPath = '';
            if (window.api?.pdf?.saveAuto && window.AndroidPrintTemplates?.buildPdfBlobFromHtml) {
                const blob = await window.AndroidPrintTemplates.buildPdfBlobFromHtml(doc.html, doc.filename, doc.opts);
                if (blob && blob.size > 0) {
                    const bytes = new Uint8Array(await blob.arrayBuffer());
                    let binary = '';
                    const CHUNK = 0x8000;
                    for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
                    const folder = String(await db.getConfig('pdf_save_folder') || '').trim();
                    const res = await window.api.pdf.saveAuto({ kind: this.lastSaleIsInvoice ? 'invoice' : 'ticket', filename: doc.filename, folder, base64: btoa(binary) });
                    if (res && res.success) savedPath = res.path || '';
                }
            }
            if (!savedPath) {
                await window.AndroidPrintTemplates.savePdfFromHtml(doc.html, doc.filename, doc.opts);
            } else if (window.api?.pdf?.reveal) {
                await window.api.pdf.reveal(savedPath);
            }
            const phone = String(client?.telefono || '').replace(/\D/g, '');
            const nombre = `${client?.nombre || ''} ${client?.apellidos || client?.apellido || ''}`.trim() || 'cliente';
            if (phone.length >= 9) {
                const fullPhone = phone.startsWith('34') ? phone : '34' + phone;
                const tipo = this.lastSaleIsInvoice ? 'factura' : 'ticket';
                const msg = `Hola ${nombre}, te comparto tu ${tipo} ${savedFactura.numero || ''} por ${app.formatPrice(savedFactura.total || 0)}. Te envío el PDF adjunto.`;
                const url = `https://wa.me/${fullPhone}?text=${encodeURIComponent(msg)}`;
                if (window.api?.openExternal) window.api.openExternal(url);
                else window.open(url, '_blank');
                app.showToast(savedPath ? 'PDF guardado y seleccionado en el Explorador. Adjúntalo en el WhatsApp abierto.' : 'PDF guardado en Descargas. Adjúntalo en el WhatsApp abierto.', 'success');
            } else {
                app.showToast(savedPath ? 'PDF guardado en ' + savedPath : 'PDF guardado en Descargas', 'success');
            }
        } catch (e) {
            app.showToast('Error al compartir PDF: ' + (e.message || e), 'error');
        }
    }

    async checkShiftStatus() {
        const session = await db.getActiveSession();
        if (session && session.estado === 'ABIERTA') {
            this.isShiftOpen = true;
            this.currentSession = session;
            this.initialCash = session.saldoInicial || 0;
        } else {
            this.isShiftOpen = false;
            this.currentSession = null;
        }
        this.renderShiftStatus();
    }

    renderShiftStatus() {
        const statusBadge = document.getElementById('pos-shift-status');
        const controlText = document.getElementById('pos-control-text');
        const overlay = document.getElementById('pos-closed-overlay');
        if (this.isShiftOpen) {
            if (statusBadge) {
                statusBadge.textContent = i18n.t('pos_shift_status_open');
                statusBadge.style.background = 'rgba(16, 185, 129, 0.2)';
                statusBadge.style.color = '#10b981';
            }
            if (controlText) controlText.textContent = i18n.t('pos_control_close');
            if (overlay) overlay.style.display = 'none';
        } else {
            if (statusBadge) {
                statusBadge.textContent = i18n.t('pos_shift_status_closed');
                statusBadge.style.background = 'rgba(239, 68, 68, 0.2)';
                statusBadge.style.color = '#ef4444';
            }
            if (controlText) controlText.textContent = i18n.t('pos_control_open');
            if (overlay) overlay.style.display = 'flex';
        }
    }

    openModalOpenShift() {
        document.getElementById('pos-open-amount').value = "0.00";
        const notes = document.getElementById('pos-open-notes');
        if (notes) notes.value = '';
        document.getElementById('modal-pos-open-shift').classList.add('active');
    }

    _renderCloseDenoms() {
        const container = document.getElementById('pos-close-denoms');
        if (!container) return;
        const denoms = [500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01];
        const labels = { 0.5: '50c', 0.2: '20c', 0.1: '10c', 0.05: '5c', 0.02: '2c', 0.01: '1c' };
        container.innerHTML = denoms.map(d => `
            <div style="display:flex;align-items:center;gap:4px;background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:6px;padding:4px 6px;">
                <span style="font-size:0.75rem;color:var(--text-secondary);min-width:34px;">${labels[d] || d + '€'}</span>
                <input type="number" min="0" step="1" class="form-input" data-denom="${d}" value="0" style="padding:2px 4px;font-size:0.8rem;width:100%;text-align:center;">
            </div>`).join('');
        container.querySelectorAll('[data-denom]').forEach(inp => {
            inp.addEventListener('input', () => this._recalcCloseDenoms());
        });
        const tot = document.getElementById('pos-denoms-total');
        if (tot) tot.textContent = app.formatPrice(0);
    }

    _recalcCloseDenoms() {
        let total = 0;
        document.querySelectorAll('#pos-close-denoms [data-denom]').forEach(inp => {
            const qty = parseInt(inp.value || '0', 10) || 0;
            total += qty * (parseFloat(inp.dataset.denom) || 0);
        });
        total = Math.round(total * 100) / 100;
        const tot = document.getElementById('pos-denoms-total');
        if (tot) tot.textContent = app.formatPrice(total);
        const amountInput = document.getElementById('pos-close-amount');
        if (amountInput && total > 0) {
            amountInput.value = total.toFixed(2);
            this.calcCloseDiff();
        }
    }

    async openShift() {
        const amount = parseFloat(document.getElementById('pos-open-amount').value) || 0;
        const openNotes = (document.getElementById('pos-open-notes')?.value || '').trim();
        try {
            const branch = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
            const session = await db.createCajaSession(amount, branch, openNotes);
            await db.addCajaMovimiento({
                sesionId: session.id,
                tipo: 'APERTURA',
                cantidad: amount,
                concepto: i18n.t('pos_shift_open_concept'),
                fecha: Date.now()
            });
            app.showToast(i18n.t('pos_toast_open_success'), 'success');
            if (window.SoundManager) SoundManager.playCash();
            document.getElementById('modal-pos-open-shift').classList.remove('active');
            await this.checkShiftStatus();
        } catch (e) {
            app.showToast(i18n.t('pos_toast_open_error', { error: e.message }), 'error');
            if (window.SoundManager) SoundManager.playError();
        }
    }

    async openModalCloseShift() {
        if (!this.currentSession) return;
        const session = this.currentSession;
        const movs = await db.getMovimientosBySession(session.id);

        let ventasCash = 0, ventasCard = 0, ventasTransfer = 0, ventasBizum = 0, otros = 0;
        for (const m of movs) {
            if (m.tipo === 'VENTA_EFECTIVO') ventasCash += Number(m.cantidad) || 0;
            else if (m.tipo === 'VENTA_TARJETA') ventasCard += Number(m.cantidad) || 0;
            else if (m.tipo === 'VENTA_TRANSFERENCIA') ventasTransfer += Number(m.cantidad) || 0;
            else if (m.tipo === 'VENTA_BIZUM') ventasBizum += Number(m.cantidad) || 0;
            else if (m.tipo === 'INGRESO') otros += Number(m.cantidad) || 0;
            else if (m.tipo === 'RETIRO') otros -= Number(m.cantidad) || 0;
        }

        const esperado = session.saldoInicial + ventasCash;

        document.getElementById('arqueo-fondo-inicial').textContent = app.formatPrice(session.saldoInicial);
        document.getElementById('arqueo-ventas-cash').textContent = app.formatPrice(ventasCash);
        document.getElementById('arqueo-otros-movs').textContent = app.formatPrice(otros);
        document.getElementById('arqueo-esperado').textContent = app.formatPrice(esperado);
        document.getElementById('pos-close-amount').value = esperado.toFixed(2);
        document.getElementById('pos-close-notes').value = '';
        document.getElementById('arqueo-diff-container').style.display = 'none';
        this._renderCloseDenoms();

        document.getElementById('modal-pos-close-shift').classList.add('active');
    }

    async closeShift() {
        const actualAmount = parseFloat(document.getElementById('pos-close-amount').value);
        if (isNaN(actualAmount)) {
            app.showToast(i18n.t('pos_toast_close_amount_error'), 'warning');
            return;
        }
        const notes = document.getElementById('pos-close-notes').value;
        if (!this.currentSession) {
            app.showToast('No hay sesión activa', 'error');
            return;
        }
        try {
            const closed = await db.closeCajaSession(this.currentSession.id, actualAmount, notes);
            if (closed.diferencia && Math.abs(closed.diferencia) > 0.01) {
                const diffEl = document.getElementById('arqueo-diff-value');
                if (diffEl) diffEl.textContent = app.formatPrice(closed.diferencia);
                document.getElementById('arqueo-diff-container').style.display = 'block';
            }
            app.showToast(i18n.t('pos_toast_close_success'), 'success');
            if (window.SoundManager) SoundManager.playCash();
            document.getElementById('modal-pos-close-shift').classList.remove('active');
            await this.checkShiftStatus();
        } catch (e) {
            app.showToast(i18n.t('pos_toast_close_error', { error: e.message }), 'error');
            if (window.SoundManager) SoundManager.playError();
        }
    }

    openModalManualMov() {
        document.getElementById('pos-mov-amount').value = "";
        document.getElementById('pos-mov-concept').value = "";
        document.getElementById('modal-pos-manual-mov').classList.add('active');
    }

    async saveManualMovement() {
        const amount = parseFloat(document.getElementById('pos-mov-amount').value);
        const concept = document.getElementById('pos-mov-concept').value.trim();
        const type = document.querySelector('#modal-pos-manual-mov .segmented-option.active').dataset.type;

        if (isNaN(amount) || amount <= 0 || !concept) {
            app.showToast(i18n.t('pos_toast_form_error'), 'warning');
            return;
        }

        try {
            const movTipo = type === 'IN' ? 'INGRESO' : 'RETIRO';
            await db.addCajaMovimiento({
                sesionId: this.currentSession ? this.currentSession.id : null,
                tipo: movTipo,
                cantidad: amount,
                concepto: '[Manual] ' + concept,
                fecha: Date.now()
            });
            app.showToast(i18n.t('pos_toast_manual_mov_success'), 'success');
            if (window.SoundManager) SoundManager.playCash();
            document.getElementById('modal-pos-manual-mov').classList.remove('active');
        } catch (e) {
            app.showToast('Error: ' + e.message, 'error');
            if (window.SoundManager) SoundManager.playError();
        }
    }
}

window.posUI = new POSUI();
