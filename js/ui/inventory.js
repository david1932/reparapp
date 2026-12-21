/**
 * Inventory UI Module
 * Gestión de inventario y stock
 */

const CATEGORY_HIERARCHY = {
    "Móviles": [
        "Pantallas", "Baterías", "Puertos de Carga", "Cámaras", 
        "Cristales Traseros", "Chasis / Marco", "Altavoces / Auriculares", 
        "Flex", "Placa Base", "Accesorios"
    ],
    "Consolas": [
        "Mandos / Joysticks", "Lectores / Lentes", "Puerto HDMI", 
        "Fuentes de Alimentación", "Ventiladores / Disipadores", "SSD/HDD", "Accesorios"
    ],
    "Ordenadores": [
        "Pantallas / Paneles", "Teclados / Touchpads", "Baterías Laptop", 
        "SSD/HDD", "Memorias RAM", "Cargadores / Adaptadores", 
        "Bisagras / Carcasas", "Accesorios"
    ],
    "Dispositivos": [
        "Móviles Nuevos", "Móviles Reacondicionados", "Tablets / iPads", 
        "Ordenadores / Portátiles", "Consolas", "Smartwatches / Wearables"
    ],
    "Servicios": [
        "Reparaciones", "Mantenimiento", "Limpieza", "Diagnósticos", "Software"
    ],
    "Otros": [
        "Accesorios", "Limpieza y Mantenimiento", "Software y Desbloqueos", "Herramientas"
    ]
};

class InventoryUI {
    constructor() {
        this.products = [];
        this.searchQuery = '';
        this.html5QrcodeScanner = null;
        this.isScanning = false;
        this.itemsPerPage = 20;
        this.displayedCount = 20;
        this.currentCategory = null;
        this.currentSubcategory = null;
    }

    /**
     * Inicializa el módulo
     */
    init() {
        // Botón nuevo producto
        document.getElementById('btn-add-product')?.addEventListener('click', () => {
            this.openModal();
        });

        // Botón Escanear SKU
        document.getElementById('btn-scan-sku')?.addEventListener('click', () => {
            this.handleScan();
        });
        // Escáner reutilizable: IMEI reparación
        document.getElementById('btn-scan-imei')?.addEventListener('click', () => {
            this.handleScan((code) => {
                const el = document.getElementById('reparacion-imei');
                if (el) { el.value = code; el.dispatchEvent(new Event('input', { bubbles: true })); }
            });
        });
        // Escáner reutilizable: TPV añade producto al carrito
        document.getElementById('btn-scan-pos')?.addEventListener('click', () => {
            this.handleScan((code) => {
                const products = window.posUI?.products || [];
                const norm = String(code || '').trim().toLowerCase();
                const p = products.find(x => String(x.id).toLowerCase() === norm || String(x.sku || '').trim().toLowerCase() === norm || String(x.barcode || x.codigoBarras || '').trim().toLowerCase() === norm || String(x.nombre || x.name || '').trim().toLowerCase() === norm);
                if (p && window.posUI) {
                    window.posUI.addToCart(p);
                    app.showToast('Producto añadido: ' + (p.nombre || p.name), 'success');
                } else {
                    const search = document.getElementById('pos-search');
                    if (search) { search.value = code; search.dispatchEvent(new Event('input', { bubbles: true })); }
                    app.showToast('Código escaneado: ' + code, 'info');
                }
            });
        });

        // Búsqueda
        document.getElementById('search-inventory')?.addEventListener('input', (e) => {
            this.searchQuery = e.target.value.toLowerCase();
            this.displayedCount = this.itemsPerPage; // Reset
            this.render();
        });

        // Formulario
        document.getElementById('form-producto')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveProduct();
        });

        // Evento cambio de categoría en modal
        document.getElementById('producto-categoria')?.addEventListener('change', (e) => {
            this.updateSubcategoryOptions(e.target.value);
        });
        document.getElementById('producto-categoria')?.addEventListener('input', (e) => {
            this.updateSubcategoryOptions(e.target.value);
        });

        // Cerrar modal
        document.querySelectorAll('[data-close-modal="modal-producto"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeModal());
        });

        document.querySelectorAll('[data-close-modal="modal-scanner"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeScanner());
        });

        // View Mode Toggle
        document.querySelectorAll('#view-inventory .view-mode-toggle button').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.classList.contains('mode-list') ? 'mode-list' :
                    btn.classList.contains('mode-small') ? 'mode-small' : 'mode-large';
                this.setViewMode(mode);
            });
        });

        // Restore saved view mode
        this.setViewMode(localStorage.getItem('inventory-view-mode') || 'mode-large');
    }

    setViewMode(mode) {
        // Update grid class
        const grid = document.getElementById('inventory-grid');
        if (!grid) return;

        // Ensure we keep base classes
        if (!grid.classList.contains('cards-grid')) grid.classList.add('cards-grid');
        if (!grid.classList.contains('inventory-grid')) grid.classList.add('inventory-grid');

        grid.classList.remove('mode-list', 'mode-small', 'mode-large');
        grid.classList.add(mode);

        // Update active button
        document.querySelectorAll('#view-inventory .view-mode-toggle button').forEach(btn => {
            btn.classList.remove('active');
            if (btn.classList.contains(mode)) {
                btn.classList.add('active');
            }
        });

        // Save preference
        localStorage.setItem('inventory-view-mode', mode);
    }

    /**
     * Renderiza la lista de productos o categorías
     */
    async render() {
        try {
            this.products = await db.getAllProducts();
            if (window.sucursalesUI) {
                this.products = window.sucursalesUI.filterByBranch(this.products);
            }
            const allProducts = this.products;
            const grid = document.getElementById('inventory-grid');
            const empty = document.getElementById('empty-inventory');

            if (!grid) return;
            grid.innerHTML = '';

            // 1. Handling Search (Flat List)
            if (this.searchQuery) {
                this.renderFlatList(allProducts, grid, empty);
                this.updateHeader('Inventario (Búsqueda)', false);
                return;
            }

            // 2. Handling Special View: Stock Bajo
            if (this.currentCategory === '⚠️ Stock Bajo') {
                const lowStockProducts = allProducts.filter(p => (parseInt(p.stock) || 0) <= (parseInt(p.minStock) || 2) && p.type !== 'service');
                this.renderProductGrid(lowStockProducts, grid, empty);
                this.updateHeader(`Inventario > ⚠️ Stock Bajo`, true);
                return;
            }

            // 3. Handling Items View (Both Category & Subcategory selected)
            if (this.currentCategory && this.currentSubcategory) {
                const filtered = allProducts.filter(p => {
                    const cat = (p.category || p.categoria || '').trim();
                    const subcat = (p.subcategoria || p.subCategory || '').trim();
                    if (this.currentCategory === 'Sin Categoría') return !cat;
                    if (this.currentSubcategory === 'Sin Subcategoría') return cat === this.currentCategory && !subcat;
                    return cat === this.currentCategory && subcat === this.currentSubcategory;
                });
                this.renderProductGrid(filtered, grid, empty);
                this.updateHeader(`Inventario > ${this.currentCategory} > ${this.currentSubcategory}`, true);
                return;
            }

            // 4. Handling Subcategories View (Category selected, Subcategory null)
            if (this.currentCategory) {
                if (this.currentCategory === 'Sin Categoría') {
                    const uncategorized = allProducts.filter(p => !(p.category || p.categoria || '').trim());
                    this.renderProductGrid(uncategorized, grid, empty);
                    this.updateHeader(`Inventario > Sin Categoría`, true);
                } else {
                    this.renderSubcategoriesLevel(allProducts, grid, empty);
                    this.updateHeader(`Inventario > ${this.currentCategory}`, true);
                }
                return;
            }

            // 5. ROOT LEVEL: Show Main Categories (Folders) + Stock Bajo + Uncategorized
            this.renderRootLevel(allProducts, grid, empty);
            this.updateHeader('Inventario', false);

        } catch (error) {
            console.error('Error rendering inventory:', error);
            app.showToast(i18n.t('toast_error_loading'), 'error');
        }
    }

    renderFlatList(allProducts, grid, empty) {
        const filtered = allProducts.filter(p => {
            const searchStr = `${p.name || p.nombre || ''} ${p.sku || p.codigoBarras || ''} ${p.category || p.categoria || ''} ${p.subcategoria || p.subCategory || ''}`.toLowerCase();
            return searchStr.includes(this.searchQuery);
        });

        filtered.sort((a, b) => (a.name || a.nombre || '').localeCompare(b.name || b.nombre || ''));

        if (filtered.length === 0) {
            empty.style.display = 'flex';
            return;
        }
        empty.style.display = 'none';

        // PAGINACIÓN
        const toShow = filtered.slice(0, this.displayedCount);
        grid.innerHTML = toShow.map(p => this.renderCard(p)).join('');

        if (filtered.length > this.displayedCount) {
            const loadMoreBtn = document.createElement('button');
            loadMoreBtn.className = 'btn-load-more';
            loadMoreBtn.style = 'grid-column: 1 / -1; margin-top: 20px; padding: 15px; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--accent); border-radius: var(--radius-md); cursor: pointer;';
            loadMoreBtn.textContent = `Mostrar más resultados (${filtered.length - this.displayedCount})`;
            loadMoreBtn.onclick = () => {
                this.displayedCount += this.itemsPerPage;
                this.render();
            };
            grid.appendChild(loadMoreBtn);
        }
        this.attachCardListeners();
    }

    renderRootLevel(products, grid, empty) {
        grid.innerHTML = '';
        grid.classList.add('cards-grid', 'inventory-grid');
        const savedMode = localStorage.getItem('inventory-view-mode') || 'mode-large';
        if (!grid.classList.contains('mode-list') &&
            !grid.classList.contains('mode-small') &&
            !grid.classList.contains('mode-large')) {
            grid.classList.add(savedMode);
        }

        const categories = {};
        Object.keys(CATEGORY_HIERARCHY).forEach(c => categories[c] = 0);

        let lowStockCount = 0;
        let uncategorizedCount = 0;

        products.forEach(p => {
            const stock = parseInt(p.stock) || 0;
            const minStock = parseInt(p.minStock) || 2;
            if (stock <= minStock && p.type !== 'service') lowStockCount++;

            const cat = (p.category || p.categoria || '').trim();
            if (cat) {
                if (categories[cat] === undefined) categories[cat] = 0;
                categories[cat]++;
            } else {
                uncategorizedCount++;
            }
        });

        let html = '';

        // 1. Render "Stock Bajo" Folder if any
        if (lowStockCount > 0) {
            html += this.renderFolderCard('⚠️ Stock Bajo', lowStockCount, 'low-stock');
        }

        // 2. Render Main Category Folders
        Object.keys(categories).forEach(cat => {
            const count = categories[cat];
            html += this.renderFolderCard(cat, count, 'category');
        });

        // 3. Render Uncategorized Folder if any
        if (uncategorizedCount > 0) {
            html += this.renderFolderCard('Sin Categoría', uncategorizedCount, 'uncategorized');
        }

        if (html === '') {
            empty.style.display = 'flex';
        } else {
            empty.style.display = 'none';
            grid.innerHTML = html;
        }

        this.attachFolderListeners();
    }

    renderSubcategoriesLevel(products, grid, empty) {
        grid.innerHTML = '';
        grid.classList.add('cards-grid', 'inventory-grid');
        const savedMode = localStorage.getItem('inventory-view-mode') || 'mode-large';
        if (!grid.classList.contains('mode-list') &&
            !grid.classList.contains('mode-small') &&
            !grid.classList.contains('mode-large')) {
            grid.classList.add(savedMode);
        }

        const stdSubcats = CATEGORY_HIERARCHY[this.currentCategory] || [];
        const subcatCounts = {};
        stdSubcats.forEach(s => subcatCounts[s] = 0);

        const categoryProducts = products.filter(p => (p.category || p.categoria || '').trim() === this.currentCategory);
        let uncategorizedSubCount = 0;

        categoryProducts.forEach(p => {
            const subcat = (p.subcategoria || p.subCategory || '').trim();
            if (subcat) {
                if (subcatCounts[subcat] === undefined) subcatCounts[subcat] = 0;
                subcatCounts[subcat]++;
            } else {
                uncategorizedSubCount++;
            }
        });

        let html = '';

        // Render subcategory folders
        Object.keys(subcatCounts).forEach(subcat => {
            const count = subcatCounts[subcat];
            html += this.renderFolderCard(subcat, count, 'subcategory');
        });

        // If there are items without subcategory in this category
        if (uncategorizedSubCount > 0) {
            html += this.renderFolderCard('Sin Subcategoría', uncategorizedSubCount, 'uncategorized-sub');
        }

        if (html === '') {
            empty.style.display = 'flex';
        } else {
            empty.style.display = 'none';
            grid.innerHTML = html;
        }

        this.attachFolderListeners();
    }

    renderProductGrid(products, grid, empty) {
        products.sort((a, b) => (a.name || a.nombre || '').localeCompare(b.name || b.nombre || ''));

        if (products.length === 0) {
            empty.style.display = 'flex';
            return;
        }
        empty.style.display = 'none';

        // PAGINACIÓN
        const toShow = products.slice(0, this.displayedCount);
        grid.innerHTML = toShow.map(p => this.renderCard(p)).join('');

        if (products.length > this.displayedCount) {
            const loadMoreBtn = document.createElement('button');
            loadMoreBtn.className = 'btn-load-more';
            loadMoreBtn.style = 'grid-column: 1 / -1; margin-top: 20px; padding: 15px; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--accent); border-radius: var(--radius-md); cursor: pointer;';
            loadMoreBtn.textContent = `Mostrar más productos (${products.length - this.displayedCount})`;
            loadMoreBtn.onclick = () => {
                this.displayedCount += this.itemsPerPage;
                this.render();
            };
            grid.appendChild(loadMoreBtn);
        }

        this.attachCardListeners();
    }

    renderFolderCard(name, count, folderType = 'category') {
        let icon = this.getCategoryIcon(name);
        let customClass = '';

        if (folderType === 'low-stock') {
            icon = '⚠️';
            customClass = 'stock-low-card';
        }

        return `
            <div class="inventory-folder-card ${customClass}" data-name="${name}" data-foldertype="${folderType}">
                <div class="folder-icon">${icon}</div>
                <div class="folder-name">${name}</div>
                <div class="folder-count">${count} ${count === 1 ? 'producto' : 'productos'}</div>
            </div>
        `;
    }

    getCategoryIcon(category) {
        const cat = (category || '').toLowerCase();
        if (cat.includes('móvil') || cat.includes('movil') || cat.includes('teléfono') || cat.includes('celular')) return '📱';
        if (cat.includes('consola') || cat.includes('gaming') || cat.includes('juego')) return '🎮';
        if (cat.includes('ordenador') || cat.includes('pc') || cat.includes('laptop') || cat.includes('portátil')) return '💻';
        if (cat.includes('dispositivo') || cat.includes('tablet') || cat.includes('ipad')) return '📲';
        if (cat.includes('servicio') || cat.includes('reparación') || cat.includes('mano de obra')) return '👨‍🔧';
        if (cat.includes('pantalla') || cat.includes('lcd') || cat.includes('display') || cat.includes('panel')) return '📱';
        if (cat.includes('batería') || cat.includes('bateria') || cat.includes('carga')) return '🔋';
        if (cat.includes('cristal') || cat.includes('tapa') || cat.includes('traser')) return '🔲';
        if (cat.includes('flex') || cat.includes('cable') || cat.includes('conector') || cat.includes('puerto')) return '🔌';
        if (cat.includes('funda') || cat.includes('carcasa') || cat.includes('case') || cat.includes('marco')) return '🛡️';
        if (cat.includes('protector') || cat.includes('templado')) return '💎';
        if (cat.includes('audio') || cat.includes('altavoz') || cat.includes('auricular')) return '🔊';
        if (cat.includes('cámara') || cat.includes('camara') || cat.includes('lente')) return '📷';
        if (cat.includes('placa') || cat.includes('base') || cat.includes('chip') || cat.includes('ram') || cat.includes('ssd') || cat.includes('hdd') || cat.includes('disco')) return '💾';
        if (cat.includes('mando') || cat.includes('joystick')) return '🎮';
        if (cat.includes('teclado') || cat.includes('touchpad')) return '⌨️';
        if (cat.includes('herramienta') || cat.includes('tool') || cat.includes('mantenimiento') || cat.includes('limpieza')) return '🛠️';
        if (cat.includes('accesorio')) return '🎧';
        if (cat.includes('otro') || cat.includes('vario') || cat.includes('misc')) return '📦';
        return '📁';
    }

    attachFolderListeners() {
        document.querySelectorAll('.inventory-folder-card').forEach(card => {
            card.onclick = () => {
                const name = card.dataset.name;
                const folderType = card.dataset.foldertype;
                this.displayedCount = this.itemsPerPage; // RESET PAGINATION

                if (folderType === 'low-stock') {
                    this.currentCategory = '⚠️ Stock Bajo';
                    this.currentSubcategory = null;
                } else if (folderType === 'uncategorized') {
                    this.currentCategory = 'Sin Categoría';
                    this.currentSubcategory = null;
                } else if (folderType === 'category') {
                    this.currentCategory = name;
                    this.currentSubcategory = null;
                } else if (folderType === 'subcategory') {
                    this.currentSubcategory = name;
                } else if (folderType === 'uncategorized-sub') {
                    this.currentSubcategory = 'Sin Subcategoría';
                }
                this.render();
            };
        });
    }

    updateHeader(titleText, showBack = false) {
        const header = document.querySelector('#view-inventory .page-title');
        if (header) {
            if (showBack) {
                header.innerHTML = `
                    <button id="btn-inventory-back" class="btn-icon" style="margin-right: 10px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 4px; border-radius: 4px; border: 1px solid var(--border-color); background: var(--bg-secondary);">
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>
                    </button>
                    <span>${titleText}</span>
                 `;
                document.getElementById('btn-inventory-back').onclick = () => {
                    if (this.currentSubcategory !== null) {
                        this.currentSubcategory = null;
                    } else {
                        this.currentCategory = null;
                    }
                    this.render();
                };
            } else {
                header.textContent = titleText;
            }
        }
    }

    /**
     * Formatea un precio
     */
    formatPrice(precio) {
        return app.formatPrice(precio);
    }

    renderCard(product) {
        // Determinar estado de stock
        const stock = parseInt(product.stock) || 0;
        const minStock = parseInt(product.minStock) || 2;
        let stockClass = 'stock-ok';
        let stockLabel = i18n.t('stk_status_ok');

        if (product.type === 'service') {
            stockLabel = 'SERVICIO';
            stockClass = 'stock-ok'; // Use green or specific color
        } else if (stock <= 0) {
            stockClass = 'stock-out';
            stockLabel = i18n.t('stk_status_out');
        } else if (stock <= minStock) {
            stockClass = 'stock-low';
            stockLabel = i18n.t('stk_status_low') + ` (${stock})`;
        } else {
            stockLabel = i18n.t('stk_status_ok') + ` (${stock})`;
        }
        const stockColor = stock <= 0 ? 'var(--status-rejected)' : (stock <= minStock ? 'var(--status-pending)' : 'var(--status-completed)');

        return `
            <div class="card product-card" data-id="${product.id}">
                <div class="card-header">
                    <div class="product-info">
                        <h3 class="card-title">${product.name}</h3>
                        <p class="card-subtitle">${product.category || 'General'} ${product.sku ? `• SKU: ${product.sku}` : ''}</p>
                    </div>
                    <div class="stock-badge" style="color: ${stockColor}; font-weight: bold; font-size: 0.8rem;">
                        ${stock} un.
                    </div>
                </div>
                <div class="card-body">
                    <div class="price-row" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <span class="price-label" style="color: var(--text-secondary); font-size: 0.9rem;">${i18n.t('stk_label_price')}:</span>
                        <span class="price-value" style="font-weight: bold; font-size: 1.1rem;">${this.formatPrice(product.price)}</span>
                    </div>
                    <div class="cost-row" style="display: flex; justify-content: space-between; align-items: center; font-size: 0.85rem;">
                         <span class="cost-label" style="color: var(--text-secondary);">${i18n.t('stk_label_cost')}:</span>
                         <span class="cost-value">${product.cost ? this.formatPrice(product.cost) : '-'}</span>
                    </div>
                </div>
                <div class="card-footer">
                    <button class="btn-icon btn-print-product-label" data-id="${product.id}" title="Imprimir etiqueta" style="color:var(--electric-cyan);">
                        <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9V2h12v7"></path><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>
                    </button>
                    <button class="btn-icon btn-movements-product" data-id="${product.id}" title="Ver movimientos" style="color:var(--text-muted);">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
                    </button>
                    <button class="btn-icon btn-edit-product" data-id="${product.id}" title="${i18n.t('btn_edit')}">
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                    </button>
                    <button class="btn-icon btn-delete-product" data-id="${product.id}" title="${i18n.t('btn_delete')}" style="color: var(--status-rejected);">
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                    </button>
                </div>
            </div>
        `;
    }

    attachCardListeners() {
        // Editar
        document.querySelectorAll('.btn-edit-product').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                const product = this.products.find(p => p.id === id);
                if (product) this.openModal(product);
            });
        });

        // Eliminar
        document.querySelectorAll('.btn-delete-product').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.deleteProduct(btn.dataset.id);
            });
        });

        // Imprimir etiqueta de producto
        document.querySelectorAll('.btn-print-product-label').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                try {
                    if (window.AndroidPrintTemplates) {
                        await window.AndroidPrintTemplates.openStockLabelDialog(btn.dataset.id);
                    }
                } catch (err) { console.error('Error label:', err); app.showToast('Error al generar etiqueta', 'error'); }
            });
        });

        // Movimientos
        document.querySelectorAll('.btn-movements-product').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.showMovementsModal(btn.dataset.id);
            });
        });
    }

    async showMovementsModal(productId) {
        const product = this.products.find(p => p.id === productId);
        if (!product) return;
        const movements = await db.getAllStockMovements(productId);
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.style.display = 'flex';
        overlay.innerHTML = `
            <div class="modal" style="max-width:500px;">
                <div class="modal-header">
                    <h2 class="modal-title">Movimientos: ${product.name}</h2>
                    <button class="modal-close" id="modal-close-sm">&times;</button>
                </div>
                <div class="modal-body">
                    <div style="margin-bottom:10px;">Stock actual: <strong>${product.stock}</strong></div>
                    ${movements.length === 0 ? '<p style="color:var(--text-muted);">Sin movimientos registrados.</p>' : `
                        <div style="display:flex; flex-direction:column; gap:6px; max-height:300px; overflow-y:auto;">
                            ${movements.sort((a,b) => (b.fecha||0)-(a.fecha||0)).map(m => `
                                <div style="display:flex; justify-content:space-between; padding:8px 10px; background:var(--bg); border-radius:6px; font-size:13px;">
                                    <span style="color:${m.tipo === 'ENTRADA' ? 'var(--status-completed)' : 'var(--status-rejected)'};">${m.tipo === 'ENTRADA' ? '+' : '-'}${m.cantidad}</span>
                                    <span style="color:var(--text-muted);">${m.tipo}</span>
                                    <span style="color:var(--text-muted);font-size:11px;">${this.formatDate(m.fecha)}</span>
                                </div>
                            `).join('')}
                        </div>
                    `}
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        document.getElementById('modal-close-sm').onclick = () => overlay.remove();
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    }

    formatDate(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        if (isNaN(d)) return ts;
        return d.toLocaleDateString('es-ES', { year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
    }

    updateSubcategoryOptions(category, selectedSubcat = '') {
        const subcatInput = document.getElementById('producto-subcategoria');
        const datalist = document.getElementById('subcategorias-list');
        if (!datalist) return;

        datalist.innerHTML = '';
        const options = CATEGORY_HIERARCHY[category] || [];
        options.forEach(sub => {
            const opt = document.createElement('option');
            opt.value = sub;
            datalist.appendChild(opt);
        });

        if (selectedSubcat && subcatInput) {
            subcatInput.value = selectedSubcat;
        }
    }

    async openModal(product = null) {
        const modal = document.getElementById('modal-producto');
        const form = document.getElementById('form-producto');
        const title = document.getElementById('modal-producto-title');

        // Populate provider dropdown dynamically before showing modal
        await this._populateProviderSelect(product?.proveedor_id || '');

        if (product) {
            title.textContent = i18n.t('stk_edit_title');
            document.getElementById('producto-id').value = product.id;
            document.getElementById('producto-tipo').value = product.type || 'product';
            document.getElementById('producto-nombre').value = product.name || product.nombre || '';
            document.getElementById('producto-sku').value = product.sku || product.codigoBarras || '';
            const catVal = product.category || product.categoria || '';
            document.getElementById('producto-categoria').value = catVal;
            document.getElementById('producto-coste').value = product.cost || product.precioCompra || '';
            document.getElementById('producto-precio').value = product.price || product.precio || '';
            document.getElementById('producto-stock').value = product.stock || 0;
            document.getElementById('producto-stock-min').value = product.minStock || product.stockMinimo || 2;
            
            const subcatVal = product.subcategoria || product.subCategory || '';
            this.updateSubcategoryOptions(catVal, subcatVal);

            const provEl = document.getElementById('producto-proveedor');
            if (provEl) provEl.value = product.proveedor_id || '';
            const compEl = document.getElementById('producto-compatibilidad');
            if (compEl) compEl.value = product.compatibilidad || product.compatibility || '';
            const dispEl = document.getElementById('producto-dispositivo');
            if (dispEl) dispEl.value = (product.dispositivo || product.deviceType || 'MOVIL').toUpperCase();
        } else {
            title.textContent = i18n.t('mod_product_new');
            form.reset();
            document.getElementById('producto-id').value = '';
            document.getElementById('producto-tipo').value = 'product'; // Default
            document.getElementById('producto-stock').value = '0';
            document.getElementById('producto-stock-min').value = '2';

            const defaultCat = this.currentCategory && !['Sin Categoría', '⚠️ Stock Bajo'].includes(this.currentCategory) ? this.currentCategory : '';
            const defaultSubcat = this.currentSubcategory && this.currentSubcategory !== 'Sin Subcategoría' ? this.currentSubcategory : '';
            document.getElementById('producto-categoria').value = defaultCat;
            this.updateSubcategoryOptions(defaultCat, defaultSubcat);
        }

        this.toggleStockFields();
        modal.classList.add('active');
    }

    /**
     * Populates the #producto-proveedor select with current providers from DB.
     * @param {string} selectedId - ID of the provider to pre-select.
     */
    async _populateProviderSelect(selectedId = '') {
        const select = document.getElementById('producto-proveedor');
        if (!select) return;
        select.innerHTML = '<option value="">Ninguno / Sin asignar</option>';
        try {
            const providers = await db.getAllProveedores();
            providers.forEach(p => {
                const opt = document.createElement('option');
                opt.value = p.id;
                opt.textContent = p.nombre;
                select.appendChild(opt);
            });
            if (selectedId) select.value = selectedId;
        } catch (err) {
            console.warn('Could not load providers for product modal:', err);
        }
    }

    toggleStockFields() {
        const type = document.getElementById('producto-tipo').value;
        const compatGroup = document.getElementById('producto-compatibilidad-group');
        const deviceGroup = document.getElementById('producto-dispositivo-group');
        if (compatGroup) compatGroup.style.display = type === 'service' ? 'none' : 'block';
        if (deviceGroup) deviceGroup.style.display = type === 'service' ? 'block' : 'none';
        if (type === 'service') {
            const cat = document.getElementById('producto-categoria');
            const sub = document.getElementById('producto-subcategoria');
            const st = document.getElementById('producto-stock');
            const min = document.getElementById('producto-stock-min');
            if (cat && !cat.value) cat.value = 'Servicios';
            if (sub && !sub.value) sub.value = 'Reparaciones';
            if (st && st.value === '0') st.value = '1';
            if (min && min.value === '2') min.value = '0';
        }
        const stockRow = document.getElementById('producto-stock').closest('.modal-body').lastElementChild.previousElementSibling;
        // We need a better way to target the stock row.
        // Let's assume the stock inputs are in the last grid container before footer?
        // Actually, let's use IDs to be safe in the replacement.
        const stockInput = document.getElementById('producto-stock');
        if (stockInput) {
            const container = stockInput.closest('.form-group').parentElement; // The grid div
            if (type === 'service') {
                container.style.display = 'none';
            } else {
                container.style.display = 'grid';
            }
        }
    }

    closeModal() {
        document.getElementById('modal-producto').classList.remove('active');
    }

    async saveProduct() {
        const id = document.getElementById('producto-id').value;
        const name = document.getElementById('producto-nombre').value;
        const type = document.getElementById('producto-tipo').value;

        if (!name) return;

        const subcatEl = document.getElementById('producto-subcategoria');
        const provEl = document.getElementById('producto-proveedor');

        const existingProduct = id ? this.products.find(p => p.id === id) : null;

        const product = {
            id: id || undefined,
            name: name,
            type: type,
            sku: document.getElementById('producto-sku').value,
            category: document.getElementById('producto-categoria').value,
            subcategoria: subcatEl ? subcatEl.value.trim() : '',
            compatibilidad: document.getElementById('producto-compatibilidad')?.value.trim() || '',
            compatibility: document.getElementById('producto-compatibilidad')?.value.trim() || '',
            dispositivo: (document.getElementById('producto-dispositivo')?.value || 'MOVIL').toUpperCase(),
            proveedor_id: provEl ? provEl.value : '',
            sucursal_id: existingProduct ? (existingProduct.sucursal_id || existingProduct.sucursalId || 'default') : (window.sucursalesUI ? window.sucursalesUI.getSelectedId() : 'default'),
            cost: parseFloat(document.getElementById('producto-coste').value) || 0,
            price: parseFloat(document.getElementById('producto-precio').value) || 0,
            stock: type === 'service' ? 9999 : (parseInt(document.getElementById('producto-stock').value) || 0),
            minStock: parseInt(document.getElementById('producto-stock-min').value) || 2
        };

        try {
            const oldProduct = product.id ? await db.get('products', product.id) : null;
            const oldStock = oldProduct ? (parseInt(oldProduct.stock) || 0) : 0;
            const newStock = product.stock;
            const diff = newStock - oldStock;

            await db.saveProduct(product);

            // ── Si estábamos en vista "Stock Bajo", volver a raíz ──
            if (this.currentCategory === '⚠️ Stock Bajo') {
                this.currentCategory = null;
            }

            if (diff !== 0 && product.type !== 'service') {
                await db.addStockMovement({
                    productId: product.id,
                    productoNombre: product.name,
                    cantidad: Math.abs(diff),
                    tipo: diff > 0 ? 'ENTRADA' : 'SALIDA',
                    stockAnterior: oldStock,
                    stockNuevo: newStock
                });
            }

            app.showToast(i18n.t('toast_saved'), 'success');
            this.closeModal();
            this.render();
        } catch (error) {
            console.error('Error saving product:', error);
            app.showToast(i18n.t('toast_error'), 'error');
            if (window.SoundManager) SoundManager.playError();
        }
    }

    async deleteProduct(id) {
        app.confirmDelete(
            i18n.t('stk_delete_confirm'),
            i18n.t('dlg_delete_warning'),
            async () => {
                try {
                    await db.deleteProduct(id);
                    app.showToast(i18n.t('toast_deleted'), 'success');
                    this.render();
                } catch (error) {
                    console.error('Error deleting product:', error);
                    app.showToast(i18n.t('toast_error'), 'error');
                }
            }
        );
    }

    /* Scanner Methods */
    async handleScan(callback = null) {
        this._scanCallback = typeof callback === 'function' ? callback : null;
        const modal = document.getElementById('modal-scanner');
        modal.classList.add('active');

        if (!this.html5QrcodeScanner) {
            this.html5QrcodeScanner = new Html5Qrcode("reader");
        }

        try {
            const cameras = await Html5Qrcode.getCameras();
            if (cameras && cameras.length) {
                const cameraId = cameras[0].id;
                await this.html5QrcodeScanner.start(
                    cameraId,
                    {
                        fps: 10,
                        qrbox: { width: 250, height: 250 }
                    },
                    (decodedText, decodedResult) => this.onScanSuccess(decodedText, decodedResult),
                    (errorMessage) => {
                        // ignore validation errors
                    }
                );
                this.isScanning = true;
            } else {
                app.showInfoModal({
                    type: 'warning',
                    title: i18n.t('dlg_warning_title'),
                    message: i18n.t('ocr_camera_not_found')
                });
                this.closeScanner();
            }
        } catch (err) {
            console.error('Error starting scanner', err);
            if (window.SoundManager) SoundManager.playError();
            app.showInfoModal({
                type: 'error',
                title: i18n.t('ocr_camera_error_title'),
                message: i18n.t('ocr_camera_start_error') + err
            });
            this.closeScanner();
        }
    }

    onScanSuccess(decodedText, decodedResult) {
        if (!this.isScanning) return;


        // Play beep
        // const audio = new Audio('assets/beep.mp3'); audio.play().catch(e=>{}); 

        // Stop scanning
        this.closeScanner();

        // Fill Input
        if (this._scanCallback) {
            const cb = this._scanCallback;
            this._scanCallback = null;
            if (window.SoundManager) SoundManager.playScan();
            try { cb(decodedText); } catch (e) { console.error('Scan callback error:', e); }
            return;
        }
        const skuInput = document.getElementById('producto-sku');
        if (skuInput) {
            skuInput.value = decodedText;
            app.showToast(`Código escaneado: ${decodedText}`, 'success');
            if (window.SoundManager) SoundManager.playScan();
        }
    }

    async closeScanner() {
        this._scanCallback = null;
        const modal = document.getElementById('modal-scanner');
        modal.classList.remove('active');

        if (this.html5QrcodeScanner && this.isScanning) {
            try {
                await this.html5QrcodeScanner.stop();
                this.isScanning = false;
            } catch (ignore) {
                console.warn('Error stopping scanner', ignore);
                this.isScanning = false; // Force reset
            }
        }
    }
}

// Instancia global
window.inventoryUI = new InventoryUI();
