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
        // Discount
        this.discountPercent = 0;
        this.discountAmount = 0;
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

        // Discount
        document.getElementById('pos-discount-pct')?.addEventListener('input', (e) => {
            this.discountPercent = parseFloat(e.target.value) || 0;
            this._onDiscountChange();
        });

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
            const clients = await db.getAllClientes();
            const clientSelect = document.getElementById('pos-client-select');
            if (clientSelect) {
                clientSelect.innerHTML = clients.map(c =>
                    `<option value="${c.id}">${c.nombre} ${c.apellido || ''}</option>`
                ).join('');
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
            select.innerHTML += `<option value="${cat}">${cat}</option>`;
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
                 onclick="window.posUI.addToCartById('${p.id}')"
                 style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 10px; cursor: pointer; transition: transform 0.1s; opacity: ${isOOS ? 0.6 : 1}; display: flex; flex-direction: column; justify-content: space-between; height: 120px;">
                <div style="font-weight: 600; font-size: 0.95rem; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;">${p.name}</div>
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
            <div class="inventory-folder-card pos-folder-card" data-category="${category}" 
                 style="height: 120px; padding: 15px; background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-md);">
                <div class="folder-icon" style="font-size: 2rem; margin-bottom: 5px;">${icon}</div>
                <div class="folder-name" style="font-size: 0.9rem; font-weight: 600; color: var(--text-primary); text-align: center;">${category}</div>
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
        this.renderCart();
        const discEl = document.getElementById('pos-discount-pct');
        if (discEl) discEl.value = '0';
        const discDisplay = document.getElementById('pos-discount-amount');
        if (discDisplay) discDisplay.textContent = app.formatPrice(0);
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
                    <div style="font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${item.product.name}</div>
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
        const discountPct = this.discountPercent || 0;
        const discountAmount = rawTotal * (discountPct / 100);
        this.discountAmount = discountAmount;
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
        // Re-render totals in modal if open
        const payTotalEl = document.getElementById('pos-pay-total');
        if (payTotalEl && payTotalEl.closest('.modal-overlay.active')) {
            payTotalEl.textContent = app.formatPrice(this.currentTotal);
        }
    }

    openPayModal() {
        const modal = document.getElementById('modal-pos-pay');
        modal.classList.add('active');

        // Reset views
        document.getElementById('pos-cash-container').style.display = 'block';
        document.getElementById('pos-success-container').style.display = 'none';
        document.getElementById('pos-pay-actions').style.display = 'flex';
        document.getElementById('pos-pay-total').textContent = app.formatPrice(this.currentTotal);

        // Reset split mode
        this.splitMode = false;
        this.splitPayments = [];

        // Reset single method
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
        const firstSplit = document.querySelector('.pos-split-amount');
        if (firstSplit) firstSplit.value = totalStr;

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
    }

    _validateSplit() {
        const inputs = document.querySelectorAll('.pos-split-amount');
        let total = 0;
        inputs.forEach(inp => {
            let v = inp.value.replace(',', '.');
            total += parseFloat(v) || 0;
        });
        const remaining = this.currentTotal - total;
        const indicator = document.getElementById('pos-split-remaining');
        if (indicator) {
            const diff = Math.abs(remaining);
            if (diff < 0.01) {
                indicator.textContent = `✓ ${app.formatPrice(0)}`;
                indicator.style.color = '#10b981';
            } else if (remaining > 0) {
                indicator.textContent = `${i18n.t('pos_split_pending') || 'Pendiente'}: ${app.formatPrice(remaining)}`;
                indicator.style.color = '#f59e0b';
            } else {
                indicator.textContent = `${i18n.t('pos_split_excess') || 'Exceso'}: ${app.formatPrice(-remaining)}`;
                indicator.style.color = '#ef4444';
            }
        }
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
        const clientId = document.getElementById('pos-client-select').value || 'CLIENTE_GENERAL';

        let notasPartes = [];
        let movements = [];

        if (this.splitMode) {
            // Split tender mode
            const splitMethods = [
                { id: 'pos-split-cash', tipo: 'cash', movType: 'VENTA_EFECTIVO' },
                { id: 'pos-split-card', tipo: 'card', movType: 'VENTA_TARJETA' },
                { id: 'pos-split-transfer', tipo: 'transfer', movType: 'VENTA_TRANSFERENCIA' },
                { id: 'pos-split-bizum', tipo: 'bizum', movType: 'VENTA_BIZUM' }
            ];
            let totalAllocated = 0;
            for (const m of splitMethods) {
                const inp = document.getElementById(m.id);
                const val = parseFloat(inp?.value?.replace(',', '.') || '0') || 0;
                if (val > 0) {
                    totalAllocated += val;
                    notasPartes.push(`${m.tipo.toUpperCase()}: ${app.formatPrice(val)}`);
                    movements.push({ tipo: m.movType, cantidad: val });
                }
            }

            if (Math.abs(totalAllocated - this.currentTotal) > 0.01) {
                app.showToast(i18n.t('pos_split_error') || 'La suma de los pagos no coincide con el total', 'error');
                return;
            }
            notasPartes.unshift(i18n.t('pos_sale_note'));
        } else {
            // Single payment method
            let val = document.getElementById('pos-pay-amount').value || '0';
            val = val.replace(',', '.');
            const paidAmount = parseFloat(val) || 0;

            if (this.paymentMethod === 'cash' && paidAmount < this.currentTotal) {
                app.showToast(i18n.t('pos_error_payment_amount') || 'Importe insuficiente', 'error');
                return;
            }

            notasPartes.push(i18n.t('pos_sale_note'), this.paymentMethod.toUpperCase());
            const tipoMap = {
                cash: 'VENTA_EFECTIVO',
                card: 'VENTA_TARJETA',
                transfer: 'VENTA_TRANSFERENCIA',
                bizum: 'VENTA_BIZUM'
            };
            movements.push({ tipo: tipoMap[this.paymentMethod] || 'VENTA_EFECTIVO', cantidad: this.currentTotal });
        }

        try {
            const nextNum = await db.generateNextInvoiceNumber();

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
                tipo: 'ticket',
                tipo_documento: 'T',
                tipoDocumento: 'T',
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
                factura.metodo_pago = this.paymentMethod ? this.paymentMethod.toUpperCase() : 'EFECTIVO';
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
            }

            // OPEN CASH DRAWER (always)
            if (window.printer && window.printer.openDrawer) {
                window.printer.openDrawer();
            }

            this.lastInvoiceId = invoiceId;
            this.lastClientId = clientId;

            this.showSuccess();
            this.clearCart();
            this.loadData();
            if (window.SoundManager) SoundManager.playCash();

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
        document.getElementById('btn-pos-print-last').onclick = () => this.printLastTicket();
        document.getElementById('btn-pos-new-sale').onclick = () => {
            document.getElementById('modal-pos-pay').classList.remove('active');
        };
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
            if (window.printer) {
                window.printer.printInvoiceTicket(savedFactura, client);
            } else {
                app.showToast(i18n.t('pos_printer_unavailable'), 'error');
            }
        } catch (e) {
            app.showToast(i18n.t('pos_toast_print_error', { error: e.message }), 'error');
            if (window.SoundManager) SoundManager.playError();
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
