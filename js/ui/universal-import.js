/**
 * Universal Import Module
 * Asistente de importación de Clientes e Inventario desde CSV
 */

class UniversalImportUI {
    constructor() {
        this.csvData = [];
        this.csvHeaders = [];
        this.importType = ''; // 'clients' or 'stock'
        this.mapping = {};
        this.fileInput = null;
        this.migrationFiles = [];
        this.migrationDatasets = [];
        this.migrationBuilt = null;
    }

    init() {
        this.fileInput = document.getElementById('import-input-csv');
        
        // Trigger import wizard (opens type selection, then file picker)
        document.getElementById('btn-trigger-import-csv')?.addEventListener('click', (e) => {
            e.preventDefault();
            this.startImportWizard();
        });

        // Listen for file selection
        this.fileInput?.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                this.handleFileSelected(e.target.files[0]);
            }
        });

        // Step 1: Type selection
        document.getElementById('btn-import-type-clients')?.addEventListener('click', () => {
            this.setImportType('clients');
        });
        document.getElementById('btn-import-type-stock')?.addEventListener('click', () => {
            this.setImportType('stock');
        });
        document.getElementById('btn-import-type-migration')?.addEventListener('click', () => {
            this.openMigrationWizard();
        });
        document.getElementById('ai-csv-files')?.addEventListener('change', (e) => {
            this.handleMigrationFiles(e.target.files);
        });
        document.getElementById('ai-csv-ai-btn')?.addEventListener('click', () => this.runMigrationAI());
        document.getElementById('ai-csv-download-btn')?.addEventListener('click', () => this.downloadMigrationBackup());
        document.getElementById('ai-csv-back-btn')?.addEventListener('click', () => this.showStep(1));

        // Prev button on step 2
        document.getElementById('btn-import-prev')?.addEventListener('click', () => {
            this.showStep(1);
        });

        // Confirm import
        document.getElementById('btn-import-confirm')?.addEventListener('click', () => {
            this.executeImport();
        });

        // Close modal buttons
        document.querySelectorAll('[data-close-modal="modal-universal-import"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                document.getElementById('modal-universal-import').classList.remove('active');
            });
        });
    }

    showStep(stepNum) {
        document.getElementById('import-step-1').style.display = stepNum === 1 ? 'block' : 'none';
        document.getElementById('import-step-2').style.display = stepNum === 2 ? 'block' : 'none';
        document.getElementById('import-step-3').style.display = stepNum === 3 ? 'block' : 'none';
        const mig = document.getElementById('import-step-migration');
        if (mig) mig.style.display = stepNum === 'migration' ? 'block' : 'none';
    }

    openMigrationWizard() {
        this.importType = 'migration';
        this.migrationFiles = [];
        this.migrationDatasets = [];
        this.migrationBuilt = null;
        const fi = document.getElementById('ai-csv-files');
        if (fi) fi.value = '';
        const inst = document.getElementById('ai-csv-instructions');
        if (inst) inst.value = '';
        const status = document.getElementById('ai-csv-status');
        if (status) status.textContent = 'Selecciona uno o varios CSV de clientes y/o facturación de la app anterior.';
        const prev = document.getElementById('ai-csv-preview');
        if (prev) prev.innerHTML = '';
        const actions = document.getElementById('ai-csv-actions');
        if (actions) actions.style.display = 'none';
        this.showStep('migration');
        document.getElementById('modal-universal-import')?.classList.add('active');
    }

    _kindLabel(k) { return (window.AiCsvConverter && window.AiCsvConverter.kindLabel) ? window.AiCsvConverter.kindLabel(k) : k; }

    _migrationStatus(msg) {
        const el = document.getElementById('ai-csv-status');
        if (el) el.innerHTML = msg || '';
    }

    async handleMigrationFiles(fileList) {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        this.migrationFiles = files;
        this.migrationBuilt = null;
        this._migrationStatus('⏳ Analizando archivos CSV…');
        try {
            const res = await window.AiCsvConverter.analyzeFiles(files, { useAI: false });
            this.migrationDatasets = res.datasets || [];
            const kinds = this.migrationDatasets.map(d => `${d.fileName}: ${this._kindLabel(d.kind)} (${d.rows.length} filas)`).join(' · ');
            this._migrationStatus(`✅ Analizado con motor offline: ${kinds}`);
            this.renderMigrationPreview();
            await this.refreshMigrationBuilt();
        } catch (e) {
            this._migrationStatus('❌ Error leyendo CSV: ' + this.escapeHtml(e.message || e));
        }
    }

    _migrationMappedSummary(ds) {
        const defs = window.AiCsvConverter.fieldsForKind ? window.AiCsvConverter.fieldsForKind(ds.kind) : (ds.kind === 'clients' ? window.AiCsvConverter.CLIENT_FIELDS : window.AiCsvConverter.INVOICE_FIELDS);
        const mapped = [];
        for (const f of defs) {
            const h = ds.mapping && ds.mapping[f.key];
            if (h) mapped.push(`${this.escapeHtml(f.label)} ← <b>${this.escapeHtml(h)}</b>`);
        }
        return mapped.length ? mapped.join(' · ') : '<span style="color:var(--text-secondary);">Sin columnas mapeadas</span>';
    }

    renderMigrationPreview() {
        const container = document.getElementById('ai-csv-preview');
        if (!container) return;
        if (!this.migrationDatasets.length) { container.innerHTML = ''; return; }
        container.innerHTML = this.migrationDatasets.map((ds, idx) => `
            <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-color);border-radius:8px;padding:10px;margin-bottom:8px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <div style="font-weight:700;font-size:0.86rem;">📄 ${this.escapeHtml(ds.fileName)} <span style="font-weight:400;color:var(--text-secondary);">· ${ds.rows.length} filas · ${ds.headers.length} columnas · ${ds.source === 'ai' ? '🤖 IA local' : '⚙️ motor offline'}</span></div>
                    <select class="form-input ai-csv-kind" data-index="${idx}" style="width:auto;padding:4px 8px;font-size:0.78rem;">
                        ${(window.AiCsvConverter.ALL_KINDS || ['clients','invoices','suppliers']).map(k => `<option value="${k}" ${ds.kind === k ? 'selected' : ''}>${this._kindLabel(k)}</option>`).join('')}
                    </select>
                </div>
                <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:6px;line-height:1.45;">${this._migrationMappedSummary(ds)}</div>
                ${ds.aiNotes ? `<div style="font-size:0.72rem;color:var(--accent-color);margin-top:4px;">🤖 ${this.escapeHtml(ds.aiNotes)}</div>` : ''}
            </div>
        `).join('');
        container.querySelectorAll('.ai-csv-kind').forEach(sel => {
            sel.addEventListener('change', async () => {
                const idx = parseInt(sel.dataset.index, 10);
                const ds = this.migrationDatasets[idx];
                if (!ds) return;
                ds.kind = (window.AiCsvConverter.ALL_KINDS || ['clients', 'invoices', 'suppliers']).includes(sel.value) ? sel.value : 'clients';
                ds.mapping = window.AiCsvConverter.autoMap(ds.kind, ds.headers, ds.rows);
                ds.source = 'manual';
                this.migrationBuilt = null;
                this.renderMigrationPreview();
                await this.refreshMigrationBuilt();
            });
        });
    }

    async refreshMigrationBuilt() {
        if (!this.migrationDatasets.length) return;
        try {
            const built = await window.AiCsvConverter.buildBackup(this.migrationDatasets);
            this.migrationBuilt = built;
            const actions = document.getElementById('ai-csv-actions');
            const sum = document.getElementById('ai-csv-summary');
            const warn = document.getElementById('ai-csv-warnings');
            const btn = document.getElementById('ai-csv-download-btn');
            if (actions) actions.style.display = 'block';
            const sm = built.summary || {};
            const parts = [];
            const add = (v, label) => { if (v) parts.push(`${v} ${label}`); };
            add(sm.clientes,'clientes'); add(sm.facturas,'facturas'); add(sm.proveedores,'proveedores'); add(sm.reparaciones,'reparaciones'); add(sm.stockItems,'artículos de stock'); add(sm.stockMovements,'movs. stock'); add(sm.gastos,'gastos'); add(sm.ingresos,'ingresos'); add(sm.citas,'citas'); add(sm.recordatorios,'recordatorios'); add(sm.presupuestos,'presupuestos'); add(sm.cajaSessions,'sesiones caja'); add(sm.cajaMovimientos,'movs. caja'); add(sm.reclamaciones,'reclamaciones'); add(sm.fixedAssets,'inmovilizado'); add(sm.lineas,'líneas de factura');
            if (sum) sum.innerHTML = `<b>Vista previa:</b> ${parts.join(' · ') || 'sin registros detectados'} <br><span style="color:var(--text-secondary);font-size:0.78rem;">Sucursal destino: ${this.escapeHtml(built.data.originSucursalNombre || built.data.originSucursalId || 'actual')}</span>`;
            if (warn) warn.innerHTML = (built.warnings || []).map(w => '⚠️ ' + this.escapeHtml(w)).join('<br>');
            const totalBuilt = Object.values(built.summary || {}).reduce((a, v) => a + (typeof v === 'number' ? v : 0), 0);
            if (btn) btn.disabled = totalBuilt === 0;
        } catch (e) {
            this._migrationStatus('❌ Error construyendo la vista previa: ' + this.escapeHtml(e.message || e));
        }
    }

    async runMigrationAI() {
        if (!this.migrationDatasets.length) { app.showToast('Selecciona primero uno o varios CSV', 'warning'); return; }
        const inst = document.getElementById('ai-csv-instructions')?.value || '';
        this._migrationStatus('🤖 Consultando IA local para entender cabeceras y valores…');
        try {
            const res = await window.AiCsvConverter.reanalyzeWithAI(this.migrationDatasets, inst);
            if (!res.usedAI) throw new Error(res.error || 'IA local no configurada');
            this.migrationBuilt = null;
            this._migrationStatus('✅ La IA local ha refinado el mapeo de columnas. Revisa la vista previa.');
            this.renderMigrationPreview();
            await this.refreshMigrationBuilt();
        } catch (e) {
            this._migrationStatus('⚠️ IA local no disponible: ' + this.escapeHtml(e.message || e) + '. Se mantiene el mapeo del motor offline; puedes editar los tipos de archivo o configurar el LLM en Ajustes → IA.');
        }
    }

    async downloadMigrationBackup() {
        if (!this.migrationDatasets.length) return;
        try {
            this._migrationStatus('⏳ Generando copia compatible…');
            const res = await window.AiCsvConverter.buildAndDownload(this.migrationDatasets);
            this.migrationBuilt = res;
            const sm = res.summary || {};
            const brief = [sm.clientes ? `${sm.clientes} clientes` : '', sm.facturas ? `${sm.facturas} facturas` : '', sm.proveedores ? `${sm.proveedores} proveedores` : '', sm.reparaciones ? `${sm.reparaciones} reparaciones` : '', sm.stockItems ? `${sm.stockItems} artículos stock` : '', sm.gastos ? `${sm.gastos} gastos` : '', sm.ingresos ? `${sm.ingresos} ingresos` : '', sm.citas ? `${sm.citas} citas` : '', sm.presupuestos ? `${sm.presupuestos} presupuestos` : '', sm.fixedAssets ? `${sm.fixedAssets} inmovilizado` : ''].filter(Boolean).join(', ');
            this._migrationStatus(`✅ Copia generada: ${this.escapeHtml(res.fileName)} (${brief}). Restáurala en Ajustes → Importar → Restauración 1:1.`);
            if (window.app && app.showInfoModal) {
                app.showInfoModal({
                    type: 'success',
                    title: 'Copia compatible generada',
                    message: `Archivo: ${res.fileName}\n${Object.entries(res.summary || {}).filter(([k,v])=>typeof v==='number' && !['lineas'].includes(k)).map(([k,v])=>`${k}: ${v}`).join(' · ')}\nSucursal: ${res.data.originSucursalNombre || res.data.originSucursalId}.\n\nRestáurala desde Ajustes → Importar → Restauración 1:1.`
                });
            }
        } catch (e) {
            this._migrationStatus('❌ Error generando la copia: ' + this.escapeHtml(e.message || e));
            app.showToast('Error generando copia: ' + (e.message || e), 'error');
        }
    }

    /**
     * Reads and parses the selected CSV file
     */
    handleFileSelected(file) {
        const reader = new FileReader();
        reader.onload = (event) => {
            const text = event.target.result;
            this.parseCSV(text);
            
            // Reset wizard states
            this.mapping = {};
            document.getElementById('import-success-icon').style.display = 'none';
            document.getElementById('import-progress-bar').style.width = '0%';
            document.getElementById('import-progress-percent').textContent = '0%';
            document.getElementById('import-progress-title').textContent = 'Importando datos...';
            document.getElementById('import-progress-bar').parentElement.style.display = 'block';
            document.getElementById('import-progress-percent').style.display = 'inline';

            // Go to mapping step (modal already open from startImportWizard)
            this.renderMappingWizard();
            this.showStep(2);
        };
        reader.onerror = () => {
            app.showToast('Error al leer el archivo CSV', 'error');
        };
        reader.readAsText(file, 'UTF-8');
    }

    /**
     * Simple but robust CSV parser that handles quotes and commas
     */
    parseCSV(text) {
        const lines = [];
        let row = [""];
        let inQuotes = false;

        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            const next = text[i + 1];

            if (c === '"') {
                if (inQuotes && next === '"') {
                    row[row.length - 1] += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (c === ',' && !inQuotes) {
                row.push("");
            } else if ((c === '\r' || c === '\n') && !inQuotes) {
                if (c === '\r' && next === '\n') {
                    i++;
                }
                lines.push(row);
                row = [""];
            } else {
                row[row.length - 1] += c;
            }
        }
        if (row.length > 1 || row[0] !== "") {
            lines.push(row);
        }

        if (lines.length === 0) {
            this.csvHeaders = [];
            this.csvData = [];
            return;
        }

        this.csvHeaders = lines[0].map(h => h.trim());
        this.csvData = lines.slice(1).filter(r => r.some(cell => cell.trim() !== ''));
        console.log(`Parsed CSV. Headers: ${this.csvHeaders.join(', ')}. Rows: ${this.csvData.length}`);
    }

    startImportWizard() {
        this.importType = '';
        this.mapping = {};
        this.showStep(1);
        document.getElementById('modal-universal-import').classList.add('active');
    }

    setImportType(type) {
        if (type === 'migration') { this.openMigrationWizard(); return; }
        this.importType = type;
        this.fileInput.value = '';
        this.fileInput.click();
    }

    /**
     * Renders matching options between CSV columns and DB fields
     */
    renderMappingWizard() {
        const container = document.getElementById('import-mapping-container');
        container.innerHTML = '';

        const fields = this.getTargetFields();
        document.getElementById('import-detected-format').textContent = 
            `Format Detectado: CSV con ${this.csvHeaders.length} columnas y ${this.csvData.length} registros`;

        fields.forEach(field => {
            const div = document.createElement('div');
            div.style.cssText = 'display: flex; justify-content: space-between; align-items: center; background: rgba(255,255,255,0.03); padding: 10px; border-radius: 8px; border: 1px solid var(--border-color);';

            // Try to auto-detect matching headers based on keywords
            const autoMatch = this.detectAutoMatch(field.key, this.csvHeaders);
            if (autoMatch) {
                this.mapping[field.key] = autoMatch;
            }

            const headerOptions = this.csvHeaders.map(header => {
                const selected = this.mapping[field.key] === header ? 'selected' : '';
                return `<option value="${this.escapeHtml(header)}" ${selected}>${this.escapeHtml(header)}</option>`;
            }).join('');

            div.innerHTML = `
                <div style="flex: 1;">
                    <span style="font-weight: 600; font-size: 0.9rem; color: var(--text-primary);">${field.label}</span>
                    ${field.required ? '<span style="color: var(--danger); font-size: 0.75rem; display: block;">Requerido</span>' : '<span style="color: var(--text-muted); font-size: 0.75rem; display: block;">Opcional</span>'}
                </div>
                <select class="form-select mapping-select" data-field="${field.key}" style="width: 250px;">
                    <option value="">-- Ignorar --</option>
                    ${headerOptions}
                </select>
            `;

            // Listen for changes
            div.querySelector('.mapping-select').addEventListener('change', (e) => {
                this.mapping[field.key] = e.target.value;
            });

            container.appendChild(div);
        });
    }

    /**
     * Heuristics to auto-map CSV headers to DB fields
     */
    detectAutoMatch(fieldKey, headers) {
        // Multi-language keywords matching Android's CsvUtils.getVal() (es, en, de, fr, pt)
        const keywords = {
            nombre: ['nombre', 'name', 'firstname', 'first_name', 'vorname', 'prenom', 'cliente', 'customer', 'kunde', 'client'],
            apellido: ['apellido', 'lastname', 'last_name', 'apellidos', 'surname', 'nachname', 'nom', 'sobrenome'],
            telefono: ['telefono', 'tel', 'phone', 'mobile', 'móvil', 'movil', 'telefon', 'telf', 'celular', 'handy', 'portable'],
            email: ['email', 'correo', 'mail', 'e-mail', 'kontakt', 'courriel'],
            dni: ['dni', 'nif', 'cif', 'id_number', 'documento', 'identificación', 'identificacion', 'tax_id', 'steuernummer'],
            direccion: ['direccion', 'dirección', 'address', 'domicilio', 'calle', 'adresse', 'morada', 'location', 'strasse'],
            notas: ['notas', 'notes', 'observaciones', 'description', 'notas_cliente', 'comentarios', 'bemerkungen', 'anmerkungen'],
            
            // Stock
            name: ['nombre', 'name', 'artículo', 'articulo', 'producto', 'repuesto', 'produkt', 'artikel', 'product', 'item'],
            sku: ['sku', 'código', 'codigo', 'referencia', 'ref', 'code', 'sku_code', 'artikelnummer'],
            category: ['category', 'categoría', 'categoria', 'tipo', 'type', 'kategorie', 'categorie'],
            stock: ['stock', 'cantidad', 'qty', 'quantity', 'inventario', 'unidades', 'menge', 'quantidade', 'bestand'],
            min_stock: ['min', 'mínimo', 'minimo', 'alerta', 'stock_minimo', 'minstock', 'minimumstock', 'mindestbestand', 'stockminimum'],
            price: ['precio', 'p_venta', 'venta', 'price', 'pvp', 'verkaufspreis', 'prixvente', 'sellingprice'],
            purchase_price: ['compra', 'coste', 'costo', 'p_compra', 'purchase', 'costprice', 'einkaufspreis', 'prixachat'],
            barcode: ['barcode', 'barras', 'ean', 'upc', 'código_barras', 'codigobarras', 'codebarre', 'strichcode'],
            description: ['descripcion', 'descripción', 'notas', 'detalles', 'details', 'beschreibung', 'descricao']
        };

        const list = keywords[fieldKey] || [];
        for (const header of headers) {
            const hLower = header.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (list.some(k => hLower.includes(k.replace(/[^a-z0-9]/g, '')) || k.replace(/[^a-z0-9]/g, '').includes(hLower))) {
                return header;
            }
        }
        return '';
    }

    getTargetFields() {
        if (this.importType === 'clients') {
            return [
                { key: 'nombre', label: 'Nombre', required: true },
                { key: 'apellido', label: 'Apellidos', required: false },
                { key: 'telefono', label: 'Teléfono', required: true },
                { key: 'email', label: 'Correo Electrónico', required: false },
                { key: 'dni', label: 'CIF / NIF / DNI', required: false },
                { key: 'direccion', label: 'Dirección', required: false },
                { key: 'notas', label: 'Notas', required: false }
            ];
        } else {
            return [
                { key: 'name', label: 'Nombre del Artículo', required: true },
                { key: 'sku', label: 'SKU / Código / Referencia', required: false },
                { key: 'category', label: 'Categoría', required: false },
                { key: 'stock', label: 'Cantidad en Stock', required: true },
                { key: 'min_stock', label: 'Stock Mínimo', required: false },
                { key: 'price', label: 'Precio de Venta', required: true },
                { key: 'purchase_price', label: 'Precio de Compra', required: false },
                { key: 'barcode', label: 'Código de Barras (EAN/UPC)', required: false },
                { key: 'description', label: 'Descripción', required: false }
            ];
        }
    }

    /**
     * Runs the bulk import transaction
     */
    async executeImport() {
        // Validate required fields are mapped
        const fields = this.getTargetFields();
        const missing = fields.filter(f => f.required && !this.mapping[f.key]);
        if (missing.length > 0) {
            app.showToast(`Por favor mapea los campos requeridos: ${missing.map(f => f.label).join(', ')}`, 'error');
            return;
        }

        this.showStep(3);
        const progressBar = document.getElementById('import-progress-bar');
        const progressPercent = document.getElementById('import-progress-percent');
        const progressTitle = document.getElementById('import-progress-title');

        const total = this.csvData.length;
        let imported = 0;
        let errors = 0;

        // Perform import in batches of 20 to avoid locking UI
        const batchSize = 20;
        
        for (let i = 0; i < total; i += batchSize) {
            const batch = this.csvData.slice(i, i + batchSize);
            
            await Promise.all(batch.map(async (row) => {
                try {
                    const rowData = {};
                    this.csvHeaders.forEach((header, idx) => {
                        rowData[header] = row[idx] ? row[idx].trim() : '';
                    });

                    if (this.importType === 'clients') {
                        const nameHeader = this.mapping['nombre'];
                        const phoneHeader = this.mapping['telefono'];
                        
                        const nombre = rowData[nameHeader];
                        const telefono = rowData[phoneHeader] || '000000000';

                        if (!nombre) return; // Skip empty rows

                        const client = {
                            nombre: nombre,
                            apellido: this.mapping['apellido'] ? rowData[this.mapping['apellido']] : null,
                            telefono: telefono,
                            email: this.mapping['email'] ? rowData[this.mapping['email']] : null,
                            dni: this.mapping['dni'] ? rowData[this.mapping['dni']] : null,
                            direccion: this.mapping['direccion'] ? rowData[this.mapping['direccion']] : null,
                            notas: this.mapping['notas'] ? rowData[this.mapping['notas']] : null,
                            deleted: 0
                        };
                        await db.saveCliente(client);
                    } else {
                        const nameHeader = this.mapping['name'];
                        const stockHeader = this.mapping['stock'];
                        const priceHeader = this.mapping['price'];

                        const name = rowData[nameHeader];
                        if (!name) return;

                        const rawStock = this.mapping['stock'] ? rowData[stockHeader] : '0';
                        const rawPrice = this.mapping['price'] ? rowData[priceHeader] : '0';

                        // European number parsing (supports 1.500,00 and 1500.00 formats)
                        const parseEuroNum = (s) => {
                            if (!s) return 0;
                            let str = String(s).trim();
                            // European: detect comma as decimal (e.g., 1.500,50 → 1500.50)
                            if (str.includes(',') && (str.includes('.') || str.indexOf(',') > str.lastIndexOf('.') || !str.includes('.'))) {
                                str = str.replace(/\./g, '').replace(',', '.');
                            } else {
                                str = str.replace(',', '.');
                            }
                            const num = parseFloat(str.replace(/[^\d.-]/g, ''));
                            return isNaN(num) ? 0 : num;
                        };
                        const stock = parseInt(rawStock.replace(/[^\d-]/g, '')) || 0;
                        const price = parseEuroNum(rawPrice);
                        const pPrice = this.mapping['purchase_price'] ? parseEuroNum(rowData[this.mapping['purchase_price']]) : 0;
                        const minStock = this.mapping['min_stock'] ? parseInt(rowData[this.mapping['min_stock']].replace(/[^\d-]/g, '')) || 0 : 0;

                        const product = {
                            name: name,
                            sku: this.mapping['sku'] ? rowData[this.mapping['sku']] : '',
                            category: this.mapping['category'] ? rowData[this.mapping['category']] : 'General',
                            stock: stock,
                            min_stock: minStock,
                            price: price,
                            purchase_price: pPrice,
                            barcode: this.mapping['barcode'] ? rowData[this.mapping['barcode']] : '',
                            description: this.mapping['description'] ? rowData[this.mapping['description']] : '',
                            deleted: 0
                        };
                        await db.saveProduct(product);
                    }
                    imported++;
                } catch (e) {
                    console.error('Import row error:', e);
                    errors++;
                }
            }));

            // Update UI progress
            const percent = Math.round((imported / total) * 100);
            progressBar.style.width = `${percent}%`;
            progressPercent.textContent = `${percent}%`;
            progressTitle.textContent = `Procesando: ${imported} de ${total}...`;
            
            // Allow render thread to breath
            await new Promise(r => setTimeout(r, 30));
        }

        // Show Success
        progressTitle.textContent = 'Proceso terminado';
        document.getElementById('import-progress-bar').parentElement.style.display = 'none';
        document.getElementById('import-progress-percent').style.display = 'none';
        
        const successMsg = document.getElementById('import-success-message');
        successMsg.innerHTML = `Se han importado con éxito <b>${imported}</b> registros.<br>Errores u omisiones: <b>${errors}</b>.`;
        document.getElementById('import-success-icon').style.display = 'block';

        // Refresh lists if relevant views are active
        if (typeof navigation !== 'undefined') {
            if (navigation.getCurrentView() === 'clientes' && typeof clientsUI !== 'undefined') {
                clientsUI.render();
            } else if (navigation.getCurrentView() === 'inventory' && typeof inventoryUI !== 'undefined') {
                inventoryUI.render();
            }
        }
    }

    escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// Global instance initialization
window.universalImportUI = new UniversalImportUI();

// Hook to app init after DOM loaded
document.addEventListener('DOMContentLoaded', () => {
    window.universalImportUI.init();
});
