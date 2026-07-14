class BackupManager {
    static VERSION = 2;

    // ===== HELPERS =====
    downloadFile(content, fileName, contentType = 'application/json') {
        const blob = new Blob([content], { type: contentType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    localStatusToAndroid(status) {
        return window.statusMapper.localToCloudStatus(status);
    }

    androidStatusToLocal(status) {
        return window.statusMapper.cloudToLocalStatus(status);
    }

    _ensureDataUrl(val) {
        if (!val) return '';
        if (val.startsWith('data:image/') || val.startsWith('data:application/')) return val;
        return 'data:image/png;base64,' + val;
    }

    parseAndroidDate(val) {
        if (!val) return Date.now();
        if (typeof val === 'number') return val;
        if (typeof val === 'string') {
            const parsed = Date.parse(val);
            if (!isNaN(parsed)) return parsed;
            const parts = val.split(/[/\-]/);
            if (parts.length === 3) {
                return new Date(parts[2], parts[1] - 1, parts[0]).getTime();
            }
        }
        return Date.now();
    }

    deviceTypeToLocal(type) {
        const map = {
            'MOVIL': 'movil', 'SMARTPHONE': 'movil', 'PHONE': 'movil', 'TABLET': 'tablet',
            'LAPTOP': 'portatil', 'NOTEBOOK': 'portatil', 'PC': 'ordenador', 'DESKTOP': 'ordenador',
            'MONITOR': 'monitor', 'TV': 'tv', 'PRINTER': 'impresora', 'IMPRESORA': 'impresora',
            'CONSOLE': 'consola', 'CONSOLA': 'consola', 'AUDIO': 'audio',
            'WEARABLE': 'wearable', 'OTRO': 'otro', 'OTROS': 'otro',
            'TABLET': 'tablet'
        };
        return map[type?.toUpperCase()] || (type?.toLowerCase() || 'otro');
    }

    deviceTypeToAndroid(type) {
        const map = {
            'movil': 'MOVIL', 'tablet': 'TABLET', 'portatil': 'LAPTOP',
            'ordenador': 'PC', 'monitor': 'MONITOR', 'impresora': 'PRINTER',
            'consola': 'CONSOLE', 'audio': 'AUDIO', 'wearable': 'WEARABLE',
            'tv': 'TV', 'otro': 'OTROS'
        };
        return map[type?.toLowerCase()] || 'OTROS';
    }

    // ===== BACKUP DATA (raw BackupData — no wrapper, no version/timestamp) =====
    async getBackupData() {
        const sucursales = await db.getAllSucursales().catch(() => []);
        const clientes = await db.getAllClientes().catch(() => []);
        this._reparacionItems = [];
        const reparaciones = await this.getAllReparacionesAndroid();
        const reparacionItems = this._reparacionItems;
        const facturas = await this.getAllFacturasAndroid();
        const stockItems = await this.getAllStockItemsAndroid();
        const gastos = await db.getAllGastos().catch(() => []);
        const ingresos = await db.getAllIngresosExtra().catch(() => []);
        const proveedores = await db.getAllProveedores().catch(() => []);
        const cajaSessions = await db.getAllCajaSessions(9999).catch(() => []);
        const cajaMovimientos = await db.getAllCajaMovimientos().catch(() => []);
        const recordatorios = await db.getAllRecordatorios().catch(() => []);
        const stockMovements = await db.getAllStockMovements().catch(() => []);
        const facturaItems = await this.getAllFacturaItems(facturas);
        const presupuestos = await db.getAllPresupuestos().catch(() => []);
        const citas = await db.getAllCitas().catch(() => []);
        const users = await db.getAllUsers().catch(() => []);
        const config = await db.getAllConfig().catch(() => {});
        const handles = await db.getAllFromStore('handles').catch(() => []);
        const fiscalPeriods = await db.getAllFromStore('fiscal_periods').catch(() => []);

        return {
            sucursales,
            clientes,
            reparaciones,
            reparacionItems,
            facturas,
            facturaItems,
            gastos,
            ingresos,
            stockItems,
            stockMovements,
            proveedores,
            recordatorios,
            cajaSessions,
            cajaMovimientos,
            presupuestos,
            citas,
            users,
            config,
            handles,
            fiscalPeriods
        };
    }

    getMetadata(data) {
        const ts = Date.now();
        const d = new Date(ts);
        const pad = (n) => String(n).padStart(2, '0');
        return {
            version: 1,
            timestamp: ts,
            fechaFormateada: `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
            totalClientes: (data.clientes || []).length,
            totalReparaciones: (data.reparaciones || []).length,
            totalFacturas: (data.facturas || []).length,
            totalStock: (data.stockItems || []).length,
            totalProveedores: (data.proveedores || []).length,
            format: 'hybrid'
        };
    }

    async getAllReparacionesAndroid() {
        const reparaciones = await db.getAllReparaciones().catch(() => []);
        this._reparacionItems = [];
        return reparaciones.map(r => {
            // Extract items from repair and add to reparacionItems collection
            const items = r.items || r.componentes || r.piezas || [];
            if (Array.isArray(items)) {
                items.forEach((item, idx) => {
                    this._reparacionItems.push({
                        id: `${r.id}_item_${idx}`,
                        reparacionId: r.id,
                        descripcion: item.descripcion || item.nombre || item.name || '',
                        cantidad: Number(item.cantidad || item.qty || 1),
                        precioUnitario: Number(item.precio || item.price || 0),
                        tipo: item.tipo || 'REPUESTO'
                    });
                });
            }
            return {
                id: r.id,
                clienteId: r.cliente_id || '',
                tipoDispositivo: this.deviceTypeToAndroid(r.dispositivo),
                marca: r.marca || '',
                modelo: r.modelo || '',
                descripcionProblema: r.problema || r.descripcion || '',
                descripcionSolucion: r.solucion || '',
                codigoPin: r.pin || '',
                costoEstimado: Number(r.precio || 0),
                costoFinal: Number(r.precio_final || r.precio || 0),
                estado: this.localStatusToAndroid(r.estado),
                fechaAdmision: r.fecha_creacion || Date.now(),
                fechaEntrega: r.fecha_entrega || r.fecha_creacion || Date.now(),
                notas: r.notas || '',
                sucursalId: r.sucursal_id || '',
                imei: r.imei || '',
                fotosIniciales: (r.photos || []).map((_, i) => `fotos/rep_${r.id.substring(0, 8)}_${i}.jpg`)
            };
        });
    }

    async getAllFacturasAndroid() {
        const facturas = await db.getAllFacturas().catch(() => []);
        return facturas.map(f => ({
            id: f.id,
            clienteId: f.cliente_id || '',
            numero: f.numero || '',
            fecha: f.fecha || Date.now(),
            total: Number(f.total || 0),
            base: Number(f.base || 0),
            iva: Number(f.iva || 0),
            notes: f.notas || '',
            itemsJson: JSON.stringify((f.lineas || []).map(l => ({
                description: l.concepto || l.descripcion || '',
                quantity: Number(l.cantidad || 1),
                unitPrice: Number(l.precio || 0)
            }))),
            filePath: f.archivo_url || '',
            sucursalId: f.sucursal_id || '',
            monedaSimbolo: f.monedaSimbolo || '€',
            monedaCodigo: f.monedaCodigo || 'EUR',
            costeTotalRepuestos: Number(f.costeTotalRepuestos || 0),
            margenNeto: Number(f.margenNeto || 0)
        }));
    }

    async getAllStockItemsAndroid() {
        const products = await db.getAllProducts().catch(() => []);
        return products.map(p => ({
            id: p.id,
            nombre: p.name || p.nombre || '',
            descripcion: p.descripcion || p.description || '',
            precio: Number(p.price || p.precio || 0),
            precioCompra: Number(p.cost || p.purchase_price || p.precioCompra || 0),
            stock: Number(p.stock || 0),
            stockMinimo: Number(p.minStock || p.stock_minimo || 0),
            categoria: p.category || p.categoria || '',
            proveedorId: p.proveedor_id || '',
            codigoBarras: p.codigo_barras || ''
        }));
    }

    async getAllFacturaItems(androidFacturas) {
        // Extract line items from invoice lineas
        const items = [];
        const rawFacturas = await db.getAllFacturas().catch(() => []);
        const facturaMap = new Map();
        // Build map of Android ID → raw invoice
        for (const f of rawFacturas) {
            // Try matching by numero or index
            const androidMatch = androidFacturas.find(af => af.numero === f.numero || af.id === f.id);
            if (androidMatch) facturaMap.set(androidMatch.id, f);
        }
        let idx = 0;
        for (const af of androidFacturas) {
            const raw = facturaMap.get(af.id);
            const lineas = raw?.lineas || raw?.items || [];
            if (Array.isArray(lineas)) {
                for (const linea of lineas) {
                    items.push({
                        id: `fi_${idx}`,
                        facturaId: af.id,
                        descripcion: linea.concepto || linea.descripcion || linea.nombre || '',
                        cantidad: Number(linea.cantidad || 1),
                        precioUnitario: Number(linea.precio || 0)
                    });
                    idx++;
                }
            }
        }
        return items;
    }

    // ===== EXPORT HYBRID ZIP (Backup Completo) =====
    async exportHybridZip() {
        app.progress.show('Exportando Backup Completo (ZIP)');
        try {
            app.progress.update(5, 'Recopilando datos...');
            const backupData = await this.getBackupData();
            const zip = new JSZip();

            app.progress.update(15, 'Generando backup_data.json...');
            zip.file('backup_data.json', JSON.stringify(backupData, null, 2));

            app.progress.update(18, 'Generando metadata.json...');
            zip.file('metadata.json', JSON.stringify(this.getMetadata(backupData), null, 2));

            app.progress.update(20, 'Generando CSVs...');
            this.addCsvToZip(zip, 'sucursales.csv', (backupData.sucursales || []).map(s => ({
                ID: s.id, Nombre: s.nombre, Direccion: s.direccion, Telefono: s.telefono
            })));
            this.addCsvToZip(zip, 'clientes.csv', backupData.clientes || []);
            this.addCsvToZip(zip, 'reparaciones.csv', backupData.reparaciones || []);
            this.addCsvToZip(zip, 'reparacion_items.csv', backupData.reparacionItems || []);
            this.addCsvToZip(zip, 'facturas.csv', (backupData.facturas || []).map(f => ({ ...f, itemsJson: undefined })));
            this.addCsvToZip(zip, 'factura_items.csv', this.flattenInvoiceItems(backupData.facturas || []));
            this.addCsvToZip(zip, 'gastos.csv', backupData.gastos || []);
            this.addCsvToZip(zip, 'ingresos.csv', backupData.ingresos || []);
            this.addCsvToZip(zip, 'stock_items.csv', backupData.stockItems || []);
            this.addCsvToZip(zip, 'stock_movements.csv', backupData.stockMovements || []);
            this.addCsvToZip(zip, 'proveedores.csv', backupData.proveedores || []);
            this.addCsvToZip(zip, 'recordatorios.csv', backupData.recordatorios || []);
            this.addCsvToZip(zip, 'caja_sessions.csv', backupData.cajaSessions || []);
            this.addCsvToZip(zip, 'caja_movimientos.csv', backupData.cajaMovimientos || []);
            this.addCsvToZip(zip, 'presupuestos.csv', backupData.presupuestos || []);
            this.addCsvToZip(zip, 'citas.csv', backupData.citas || []);

            app.progress.update(35, 'Procesando PDFs de facturas...');
            const pdfFolder = zip.folder('invoices');
            const facturas = await db.getAllFacturas().catch(() => []);
            let pdfCount = 0;
            if (facturas.length > 0 && typeof html2pdf !== 'undefined') {
                const hiddenContainer = document.createElement('div');
                hiddenContainer.style.cssText = 'position:absolute;left:-9999px;top:-9999px';
                document.body.appendChild(hiddenContainer);
                for (const f of facturas) {
                    try {
                        const html = await window.settingsUI?.getInvoiceHTML(f);
                        if (html) {
                            hiddenContainer.innerHTML = html;
                            const opt = { margin: 0, filename: `Factura_${f.numero}.pdf`, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2 }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } };
                            const pdfBlob = await html2pdf().set(opt).from(hiddenContainer).output('blob');
                            pdfFolder.file(`Factura_${f.numero}.pdf`, pdfBlob);
                            pdfCount++;
                        }
                    } catch (e) { console.warn('PDF skip:', f.numero, e.message); }
                }
                document.body.removeChild(hiddenContainer);
            }

            app.progress.update(50, 'Comprimiendo fotos de reparaciones...');
            let photoCount = 0;
            const reparaciones = await db.getAllReparaciones().catch(() => []);
            for (const r of reparaciones) {
                const photos = r.photos || [];
                if (photos.length === 0) continue;
                for (let i = 0; i < photos.length; i++) {
                    try {
                        const compressed = await this.compressPhoto(photos[i], 40, 800, 800);
                        if (compressed) {
                            const entryName = `fotos/rep_${r.id.substring(0, 8)}_${i}.jpg`;
                            const binary = atob(compressed.split(',')[1] || compressed);
                            const bytes = new Uint8Array(binary.length);
                            for (let j = 0; j < binary.length; j++) bytes[j] = binary.charCodeAt(j);
                            zip.file(entryName, bytes);
                            photoCount++;
                        }
                    } catch (e) { console.warn('Photo skip:', e.message); }
                }
            }

            app.progress.update(70, 'Comprimiendo ZIP...');
            const content = await zip.generateAsync({ type: 'blob' });

            app.progress.update(90, 'Descargando...');
            this.downloadFile(content, `reparapp_backup_${new Date().toISOString().slice(0, 10)}.zip`, 'application/zip');

            app.progress.update(100, 'Completado');
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({
                    type: 'success', title: 'Backup Completo',
                    message: `ZIP híbrido generado con ${backupData.clientes.length} clientes, ${backupData.reparaciones.length} reparaciones, ${backupData.facturas.length} facturas, ${backupData.cajaSessions.length} sesiones caja y ${pdfCount} PDFs.`,
                    stats: {
                        'Clientes': backupData.clientes.length,
                        'Reparaciones': backupData.reparaciones.length,
                        'Facturas': backupData.facturas.length,
                        'Stock': backupData.stockItems.length,
                        'Sesiones Caja': backupData.cajaSessions.length,
                        'Mov. Caja': backupData.cajaMovimientos.length,
                        'PDFs': pdfCount,
                        'Fotos': photoCount
                    }
                });
            }, 500);
        } catch (e) {
            app.progress.hide();
            console.error('Hybrid ZIP export error:', e);
            app.showInfoModal({ type: 'error', title: 'Error al Exportar', message: e.message });
        }
    }

    async exportHybridZipAsBlob() {
        const backupData = await this.getBackupData();
        const zip = new JSZip();
        zip.file('backup_data.json', JSON.stringify(backupData, null, 2));
        zip.file('metadata.json', JSON.stringify(this.getMetadata(backupData), null, 2));
        this.addCsvToZip(zip, 'sucursales.csv', (backupData.sucursales || []).map(s => ({
            ID: s.id, Nombre: s.nombre, Direccion: s.direccion, Telefono: s.telefono
        })));
        this.addCsvToZip(zip, 'clientes.csv', backupData.clientes || []);
        this.addCsvToZip(zip, 'reparaciones.csv', backupData.reparaciones || []);
        this.addCsvToZip(zip, 'reparacion_items.csv', backupData.reparacionItems || []);
        this.addCsvToZip(zip, 'facturas.csv', (backupData.facturas || []).map(f => ({ ...f, itemsJson: undefined })));
        this.addCsvToZip(zip, 'factura_items.csv', this.flattenInvoiceItems(backupData.facturas || []));
        this.addCsvToZip(zip, 'gastos.csv', backupData.gastos || []);
        this.addCsvToZip(zip, 'ingresos.csv', backupData.ingresos || []);
        this.addCsvToZip(zip, 'stock_items.csv', backupData.stockItems || []);
        this.addCsvToZip(zip, 'stock_movements.csv', backupData.stockMovements || []);
        this.addCsvToZip(zip, 'proveedores.csv', backupData.proveedores || []);
        this.addCsvToZip(zip, 'recordatorios.csv', backupData.recordatorios || []);
        this.addCsvToZip(zip, 'caja_sessions.csv', backupData.cajaSessions || []);
        this.addCsvToZip(zip, 'caja_movimientos.csv', backupData.cajaMovimientos || []);
        this.addCsvToZip(zip, 'presupuestos.csv', backupData.presupuestos || []);
        this.addCsvToZip(zip, 'citas.csv', backupData.citas || []);
        const pdfFolder = zip.folder('invoices');
        const facturas = await db.getAllFacturas().catch(() => []);
        if (facturas.length > 0 && typeof html2pdf !== 'undefined') {
            const hiddenContainer = document.createElement('div');
            hiddenContainer.style.cssText = 'position:absolute;left:-9999px;top:-9999px';
            document.body.appendChild(hiddenContainer);
            for (const f of facturas) {
                try {
                    const html = await window.settingsUI?.getInvoiceHTML(f);
                    if (html) {
                        hiddenContainer.innerHTML = html;
                        const opt = { margin: 0, filename: `Factura_${f.numero}.pdf`, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2 }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } };
                        const pdfBlob = await html2pdf().set(opt).from(hiddenContainer).output('blob');
                        pdfFolder.file(`Factura_${f.numero}.pdf`, pdfBlob);
                    }
                } catch (e) { console.warn('PDF skip:', f.numero, e.message); }
            }
            document.body.removeChild(hiddenContainer);
        }
        const reparaciones = await db.getAllReparaciones().catch(() => []);
        for (const r of reparaciones) {
            const photos = r.photos || [];
            if (photos.length === 0) continue;
            for (let i = 0; i < photos.length; i++) {
                try {
                    const compressed = await this.compressPhoto(photos[i], 40, 800, 800);
                    if (compressed) {
                        const entryName = `fotos/rep_${r.id.substring(0, 8)}_${i}.jpg`;
                        const binary = atob(compressed.split(',')[1] || compressed);
                        const bytes = new Uint8Array(binary.length);
                        for (let j = 0; j < binary.length; j++) bytes[j] = binary.charCodeAt(j);
                        zip.file(entryName, bytes);
                    }
                } catch (e) { console.warn('Photo skip:', e.message); }
            }
        }
        return await zip.generateAsync({ type: 'blob' });
    }

    async compressPhoto(dataUrl, quality = 40, maxWidth = 800, maxHeight = 800) {
        if (!dataUrl || typeof dataUrl !== 'string') return null;
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                let w = img.width, h = img.height;
                if (w > maxWidth || h > maxHeight) {
                    const ratio = Math.min(maxWidth / w, maxHeight / h);
                    w = Math.round(w * ratio);
                    h = Math.round(h * ratio);
                }
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, w, h);
                const compressed = canvas.toDataURL('image/jpeg', quality / 100);
                resolve(compressed);
            };
            img.onerror = () => resolve(null);
            img.src = dataUrl;
        });
    }

    // ===== EXPORT PERFECT JSON (1:1 Fidelidad) — RAW BackupData, no wrapper =====
    async exportPerfectJson() {
        app.progress.show('Exportando 1:1 (Fidelidad Absoluta)');
        try {
            app.progress.update(10, 'Recopilando datos completos...');
            const data = await this.getBackupData();
            app.progress.update(50, 'Generando JSON...');
            const json = JSON.stringify(data, null, 2);
            app.progress.update(80, 'Preparando descarga...');
            this.downloadFile(json, `reparapp_full_1_1_${Date.now()}.json`, 'application/json');
            app.progress.update(100, 'Completado');
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({ type: 'success', title: 'Exportación 1:1', message: 'Archivo JSON de fidelidad absoluta generado. Contiene TODOS los datos sin transformación.' });
            }, 500);
        } catch (e) {
            app.progress.hide();
            console.error(e);
            app.showInfoModal({ type: 'error', title: 'Error', message: e.message });
        }
    }

    // ===== EXPORT INVOICES & TICKETS =====
    async exportInvoicesZip() {
        app.progress.show('Exportando Facturas y Tickets');
        try {
            const zip = new JSZip();

            app.progress.update(10, 'Recopilando datos financieros...');
            const facturas = await this.getAllFacturasAndroid();
            const gastos = await db.getAllGastos().catch(() => []);
            const ingresos = await db.getAllIngresosExtra().catch(() => []);

            app.progress.update(30, 'Generando CSVs...');
            this.addCsvToZip(zip, 'facturas.csv', facturas.map(f => ({ ...f, itemsJson: undefined })));
            this.addCsvToZip(zip, 'factura_items.csv', this.flattenInvoiceItems(facturas));
            this.addCsvToZip(zip, 'gastos.csv', gastos);
            this.addCsvToZip(zip, 'ingresos.csv', ingresos);

            app.progress.update(40, 'Procesando PDFs...');
            const pdfFolder = zip.folder('Facturas');
            let pdfCount = 0;
            if (facturas.length > 0 && typeof html2pdf !== 'undefined') {
                const hiddenContainer = document.createElement('div');
                hiddenContainer.style.cssText = 'position:absolute;left:-9999px;top:-9999px';
                document.body.appendChild(hiddenContainer);
                for (const f of facturas) {
                    try {
                        const fullInvoice = await db.getFactura(f.id).catch(() => null);
                        if (fullInvoice) {
                            const html = await window.settingsUI?.getInvoiceHTML(fullInvoice);
                            if (html) {
                                hiddenContainer.innerHTML = html;
                                const opt = { margin: 0, filename: `Factura_${f.numero}.pdf`, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2 }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } };
                                const pdfBlob = await html2pdf().set(opt).from(hiddenContainer).output('blob');
                                pdfFolder.file(`Factura_${f.numero}.pdf`, pdfBlob);
                                pdfCount++;
                            }
                        }
                    } catch (e) { console.warn('PDF skip:', f.numero); }
                }
                document.body.removeChild(hiddenContainer);
            }

            app.progress.update(80, 'Comprimiendo...');
            const content = await zip.generateAsync({ type: 'blob' });
            this.downloadFile(content, `facturacion_respaldo_${Date.now()}.zip`, 'application/zip');

            app.progress.update(100, 'Completado');
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({ type: 'success', title: 'Facturas y Tickets', message: `${facturas.length} facturas exportadas con ${pdfCount} PDFs.`, stats: { 'Facturas': facturas.length, 'PDFs': pdfCount, 'Gastos': gastos.length, 'Ingresos': ingresos.length } });
            }, 500);
        } catch (e) {
            app.progress.hide();
            console.error(e);
            app.showInfoModal({ type: 'error', title: 'Error', message: e.message });
        }
    }

    flattenInvoiceItems(facturas) {
        const items = [];
        for (const f of facturas) {
            let parsed = [];
            try { parsed = JSON.parse(f.itemsJson || '[]'); } catch (e) { }
            for (const item of parsed) {
                items.push({ facturaNumero: f.numero, facturaId: f.id, description: item.description, quantity: item.quantity, unitPrice: item.unitPrice });
            }
        }
        return items;
    }

    // ===== EXPORT GESTORIA (Accounting) =====
    formatDate(d) {
        const date = new Date(d);
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
    }

    formatDec(val) {
        if (val === null || val === undefined) return '0,00';
        const n = Number(val);
        if (isNaN(n)) return '0,00';
        return n.toFixed(2).replace('.', ',');
    }

    cleanClientName(nombre) {
        if (!nombre) return '';
        return nombre.replace(/\s*\(DNI:.*?\)/g, '').trim();
    }

    async exportGestoriaZip() {
        app.progress.show('Exportando Datos Contables');
        try {
            const zip = new JSZip();

            app.progress.update(10, 'Recopilando datos...');
            const facturas = await this.getAllFacturasAndroid();
            const gastosRaw = await db.getAllGastos().catch(() => []);
            const ingresosRaw = await db.getAllIngresosExtra().catch(() => []);
            const clientes = await db.getAllClientes().catch(() => []);
            const clientMap = new Map();
            for (const c of clientes) clientMap.set(c.id, c);

            app.progress.update(30, 'Generando CSVs con formato español...');

            const esc = (s) => {
                const str = String(s || '');
                if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes(';')) {
                    return '"' + str.replace(/"/g, '""') + '"';
                }
                return str;
            };

            // Build gestoria data with Spanish format
            const buildFacturaRow = (f) => {
                const cli = f.clienteId ? clientMap.get(f.clienteId) : null;
                const nombreCli = cli ? this.cleanClientName(cli.nombre) : 'Consumidor Final';
                const nif = cli ? (cli.dni || cli.nif || '') : '';
                const total = Number(f.total || 0);
                const base = Number(f.base || (total / 1.21));
                const iva = Number(f.iva || (total - base));
                const tipoIva = total > 0 ? `${Math.round((iva / base) * 100)}%` : '0%';
                return `${esc(f.numero || '')},${this.formatDate(f.fecha)},${esc(nombreCli)},${esc(nif)},${this.formatDec(base)},${tipoIva},${this.formatDec(iva)},${this.formatDec(total)}`;
            };

            const buildGastoRow = (g) => {
                const total = Number(g.total || 0);
                const base = Number(g.baseImponible || g.base || (total / 1.21));
                const iva = Number(g.iva || (total - base));
                const tipoIva = total > 0 ? `${Math.round((iva / (base || 1)) * 100)}%` : '0%';
                return `${esc(g.numeroFactura || g.numero || '')},${this.formatDate(g.fecha || g.fecha_creacion || Date.now())},${esc(g.proveedor || '')},${esc(g.concepto || '')},${esc(g.categoria || '')},${this.formatDec(base)},${tipoIva},${this.formatDec(iva)},${this.formatDec(total)}`;
            };

            const buildIngresoRow = (i) => {
                const total = Number(i.total || 0);
                const base = Number(i.baseImponible || i.base || (total / 1.21));
                const iva = Number(i.iva || (total - base));
                return `${this.formatDate(i.fecha || i.fecha_creacion || Date.now())},${esc(i.origen || '')},${esc(i.concepto || '')},${this.formatDec(base)},${this.formatDec(iva)},${this.formatDec(total)}`;
            };

            // Headers matching Android gestoria format
            const facHeader = 'Numero_Factura,Fecha,Cliente,NIF_CIF,Base_Imponible,Tipo_IVA,Cuota_IVA,Total';
            const gastoHeader = 'Numero_Factura,Fecha,Proveedor,Concepto,Categoria,Base_Imponible,Tipo_IVA,Cuota_IVA,Total';
            const ingresoHeader = 'Fecha,Origen,Concepto,Base_Imponible,IVA,Total';

            const writeCsvToZip = (folder, name, header, rows) => {
                folder.file(name, header + '\n' + rows.join('\n'), {});
            };

            const globalFolder = zip.folder('global');
            const facRows = facturas.map(buildFacturaRow);
            const gastoRows = gastosRaw.map(buildGastoRow);
            const ingRows = ingresosRaw.map(buildIngresoRow);
            writeCsvToZip(globalFolder, 'facturas_emitidas.csv', facHeader, facRows);
            writeCsvToZip(globalFolder, 'gastos.csv', gastoHeader, gastoRows);
            writeCsvToZip(globalFolder, 'otros_ingresos.csv', ingresoHeader, ingRows);

            app.progress.update(50, 'Organizando por periodos fiscales...');
            const periods = new Set();
            for (const f of facturas) {
                const d = new Date(f.fecha);
                periods.add(`${d.getFullYear()}/Q${Math.floor(d.getMonth() / 3) + 1}`);
            }
            for (const g of gastosRaw) {
                const d = new Date(g.fecha || g.fecha_creacion || Date.now());
                periods.add(`${d.getFullYear()}/Q${Math.floor(d.getMonth() / 3) + 1}`);
            }
            for (const i of ingresosRaw) {
                const d = new Date(i.fecha || i.fecha_creacion || Date.now());
                periods.add(`${d.getFullYear()}/Q${Math.floor(d.getMonth() / 3) + 1}`);
            }

            for (const period of periods) {
                const [year, q] = period.split('/Q');
                const qNum = parseInt(q);
                const pf = zip.folder(period);
                const pFacturas = facturas.filter(f => { const d = new Date(f.fecha); return d.getFullYear() === parseInt(year) && Math.floor(d.getMonth() / 3) + 1 === qNum; });
                const pGastos = gastosRaw.filter(g => { const d = new Date(g.fecha || g.fecha_creacion || Date.now()); return d.getFullYear() === parseInt(year) && Math.floor(d.getMonth() / 3) + 1 === qNum; });
                const pIngresos = ingresosRaw.filter(i => { const d = new Date(i.fecha || i.fecha_creacion || Date.now()); return d.getFullYear() === parseInt(year) && Math.floor(d.getMonth() / 3) + 1 === qNum; });
                writeCsvToZip(pf, 'facturas_emitidas.csv', facHeader, pFacturas.map(buildFacturaRow));
                writeCsvToZip(pf, 'gastos.csv', gastoHeader, pGastos.map(buildGastoRow));
                writeCsvToZip(pf, 'otros_ingresos.csv', ingresoHeader, pIngresos.map(buildIngresoRow));
            }

            app.progress.update(80, 'Comprimiendo...');
            const content = await zip.generateAsync({ type: 'blob' });
            this.downloadFile(content, `datos_contables_${Date.now()}.zip`, 'application/zip');

            app.progress.update(100, 'Completado');
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({ type: 'success', title: 'Datos Contables', message: `Exportadas ${facturas.length} facturas, ${gastosRaw.length} gastos, ${ingresosRaw.length} ingresos en formato gestoría español.` });
            }, 500);
        } catch (e) {
            app.progress.hide();
            console.error(e);
            app.showInfoModal({ type: 'error', title: 'Error', message: e.message });
        }
    }

    // ===== EXPORT INVENTORY =====
    async exportInventoryJson() {
        app.progress.show('Exportando Inventario');
        try {
            app.progress.update(20, 'Recopilando stock...');
            const stockItems = await this.getAllStockItemsAndroid();
            const proveedores = await db.getAllProveedores().catch(() => []);

            const data = {
                version: BackupManager.VERSION,
                timestamp: Date.now(),
                data: { stockItems, stockMovements: [], proveedores }
            };

            app.progress.update(60, 'Generando JSON...');
            const json = JSON.stringify(data, null, 2);
            app.progress.update(80, 'Descargando...');
            this.downloadFile(json, `inventario_backup_${Date.now()}.json`, 'application/json');

            app.progress.update(100, 'Completado');
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({ type: 'success', title: 'Inventario Exportado', message: `${stockItems.length} productos y ${proveedores.length} proveedores exportados.` });
            }, 500);
        } catch (e) {
            app.progress.hide();
            console.error(e);
            app.showInfoModal({ type: 'error', title: 'Error', message: e.message });
        }
    }

    addCsvToZip(zip, name, data) {
        if (!data || data.length === 0) {
            zip.file(name, '');
            return;
        }
        const headers = Object.keys(data[0]);
        const csv = [headers.join(',')];
        for (const row of data) {
            const vals = headers.map(h => {
                const v = row[h];
                if (v === null || v === undefined) return '';
                const s = String(v);
                if (s.includes(',') || s.includes('"') || s.includes('\n')) {
                    return '"' + s.replace(/"/g, '""') + '"';
                }
                return s;
            });
            csv.push(vals.join(','));
        }
        zip.file(name, csv.join('\n'));
    }

    // ===== IMPORT FROM FILE (auto-detect) =====
    async importFromFile(file) {
        if (!file) return;
        if (file.name.endsWith('.zip')) {
            return this.importZipFile(file);
        }
        if (file.name.endsWith('.csv')) {
            // CSV import handled by UniversalImportUI
            document.getElementById('btn-trigger-import-csv')?.click();
            return;
        }
        return this.importJsonFile(file);
    }

    async importFromBlob(blob, fileName) {
        if (fileName.endsWith('.zip')) {
            return this.importZipFile(blob);
        }
        const text = await blob.text();
        let json;
        try { json = JSON.parse(text); } catch (e) { throw new Error('JSON inválido: ' + e.message); }
        return this.importJson(json);
    }

    async importJsonFile(file) {
        const text = await file.text();
        let json;
        try { json = JSON.parse(text); } catch (e) { throw new Error('JSON inválido: ' + e.message); }
        return this.importJson(json);
    }

    async importZipFile(file) {
        console.log('[BACKUP IMPORT] importZipFile start, blob size:', file.size);
        const zip = new JSZip();
        await zip.loadAsync(file);

        const filesInZip = [];
        zip.forEach((path) => filesInZip.push(path));
        console.log('[BACKUP IMPORT] Files in ZIP:', filesInZip);

        const backupDataFile = zip.file('backup_data.json');
        const metadataFile = zip.file('metadata.json');
        const rootClientesCsv = zip.file('clientes.csv');

        console.log('[BACKUP IMPORT] backup_data.json:', !!backupDataFile, 'metadata.json:', !!metadataFile, 'clientes.csv:', !!rootClientesCsv);

        if (backupDataFile) {
            console.log('[BACKUP IMPORT] Using importJsonZipBackup path');
            return this.importJsonZipBackup(zip);
        }
        if (metadataFile && rootClientesCsv) {
            console.log('[BACKUP IMPORT] Using importHybridZip path');
            return this.importHybridZip(zip);
        }
        console.log('[BACKUP IMPORT] Using importAdvancedBackup path');
        return this.importAdvancedBackup(zip);
    }

    // ===== IMPORT JSON (multi-format) =====
    async importJson(json) {
        if (!json) throw new Error('No data');

        // Try to extract from wrapper
        let data = json;
        if (json.data) data = json.data;

        // Detect format by checking top-level keys
        const topKeys = Object.keys(data);

        // Format 1: Has clientes/reparaciones/facturas arrays (Android BackupData)
        if (Array.isArray(data.clientes) || Array.isArray(data.reparaciones) || Array.isArray(data.facturas)) {
            return this.importBackupData(data);
        }

        // Format 2: Has stockItems (inventory-only)
        if (Array.isArray(data.stockItems)) {
            return this.importInventoryData(data);
        }

        throw new Error('Formato de archivo no reconocido. Keys: ' + topKeys.join(', '));
    }

    // ===== IMPORT BACKUP DATA (Android format) =====
    async importBackupData(data) {
        app.progress.show('Restaurando datos...');
        console.log('[BACKUP IMPORT] importBackupData START. Entity counts before normalize:', {
            clientes: data.clientes?.length || 0,
            reparaciones: data.reparaciones?.length || 0,
            facturas: data.facturas?.length || 0,
            sucursales: data.sucursales?.length || 0,
            stockItems: data.stockItems?.length || 0
        });

        // Normalize field names (Windows snake_case + Android Kotlin → Android camelCase)
        data = this.normalizeWindowsToAndroid(data);

        console.log('[BACKUP IMPORT] Entity counts AFTER normalize:', {
            clientes: data.clientes?.length || 0,
            reparaciones: data.reparaciones?.length || 0,
            facturas: data.facturas?.length || 0,
            sucursales: data.sucursales?.length || 0,
            stockItems: data.stockItems?.length || 0
        });

        try {
            // 1. Sucursales
            if (Array.isArray(data.sucursales)) {
                app.progress.update(5, 'Importando sucursales...');
                for (const s of data.sucursales) {
                    try { await db.saveSucursal(s); } catch (e) { console.warn('Sucursal skip:', e.message); }
                }
            }

            // 2. Clientes (with ID mapping)
            app.progress.update(15, 'Importando clientes...');
            const clientMap = new Map();
            if (Array.isArray(data.clientes)) {
                for (const c of data.clientes) {
                    const oldId = c.id;
                    const newClient = {
                        id: db.generateUUID(),
                        nombre: (c.nombre || '') + (c.apellido ? ' ' + c.apellido : ''),
                        telefono: c.telefono || '',
                        email: c.email || '',
                        dni: c.dni || '',
                        direccion: c.direccion || '',
                        fecha_creacion: this.parseAndroidDate(c.fechaRegistro),
                        ultima_modificacion: Date.now()
                    };
                    clientMap.set(oldId, newClient.id);
                    try { await db.saveCliente(newClient); } catch (e) { console.warn('Cliente skip:', e.message); }
                }
            }

            // 3. Reparaciones
            app.progress.update(35, 'Importando reparaciones...');
            const repairMap = new Map();
            if (Array.isArray(data.reparaciones)) {
                for (const r of data.reparaciones) {
                    const clientId = r.clienteId ? (clientMap.get(r.clienteId) || r.clienteId) : null;

                    // Extract photo data URLs from ZIP (injected by importJsonZipBackup)
                    const photos = r._photos || [];

                    console.log('[DEBUG IMPORT] Repair', r.id?.substring(0,8), 'firmaEntrada len:', r.firmaEntrada?.length, 'firmaRecogida len:', r.firmaRecogida?.length, 'photos len:', photos.length);
                    // Ensure signature data URLs have proper prefix
                    const fe = this._ensureDataUrl(r.firmaEntrada || '');
                    const fr = this._ensureDataUrl(r.firmaRecogida || '');
                    const fs = this._ensureDataUrl(r.signature || '');

                    const _d3 = JSON.parse(localStorage.getItem('_debug_sig') || '{}');
                    _d3.lastRepairId = r.id?.substring(0,8);
                    _d3.impFirmaEntradaLen = r.firmaEntrada?.length ?? 0;
                    _d3.impFirmaRecogidaLen = r.firmaRecogida?.length ?? 0;
                    _d3.impFirmaEntradaSample = r.firmaEntrada?.substring(0,100) || 'MISSING';
                    _d3.impFirmaRecogidaSample = r.firmaRecogida?.substring(0,100) || 'MISSING';
                    _d3.impFirmaEntradaProcessed = fe?.substring(0,120) || 'MISSING';
                    _d3.impFirmaRecogidaProcessed = fr?.substring(0,120) || 'MISSING';
                    _d3.impPhotosLen = photos.length;
                    localStorage.setItem('_debug_sig', JSON.stringify(_d3));

                    // Append signature images as virtual photos so they appear in the gallery
                    if (fe) photos.push(fe);
                    if (fr) photos.push(fr);

                    const newRepair = {
                        id: db.generateUUID(),
                        cliente_id: clientId,
                        dispositivo: this.deviceTypeToLocal(r.tipoDispositivo),
                        marca: r.marca || '',
                        modelo: r.modelo || '',
                        problema: r.descripcionProblema || '',
                        solucion: r.descripcionSolucion || '',
                        pin: r.codigoPin || '',
                        precio: Number(r.costoEstimado || 0),
                        precio_final: Number(r.costoFinal || r.costoEstimado || 0),
                        estado: this.androidStatusToLocal(r.estado),
                        fecha_creacion: this.parseAndroidDate(r.fechaAdmision),
                        fecha_entrega: r.fechaEntrega ? this.parseAndroidDate(r.fechaEntrega) : undefined,
                        fecha_estimada: r.fechaEstimada ? this.parseAndroidDate(r.fechaEstimada) : undefined,
                        garantia_meses: r.garantiaMeses !== undefined ? Number(r.garantiaMeses) : undefined,
                        sucursal_id: r.sucursalId || '',
                        notas: r.notas || '',
                        imei: r.imei || '',
                        photos: photos.length > 0 ? photos : undefined,
                        signature: fr || fe || fs,
                        firmaEntrada: fe,
                        firmaRecogida: fr,
                        ultima_modificacion: Date.now()
                    };
                    repairMap.set(r.id, newRepair.id);
                    try { await db.saveReparacion(newRepair); } catch (e) { console.warn('Reparacion skip:', e.message); }
                }
            }

            // 3b. ReparacionItems (attach to parent repair)
            app.progress.update(40, 'Importando items de reparaciones...');
            if (Array.isArray(data.reparacionItems)) {
                const itemsByRepair = {};
                for (const item of data.reparacionItems) {
                    const newRepairId = repairMap.get(item.reparacionId);
                    if (!newRepairId) continue;
                    if (!itemsByRepair[newRepairId]) itemsByRepair[newRepairId] = [];
                    itemsByRepair[newRepairId].push({
                        descripcion: item.descripcion || '',
                        cantidad: Number(item.cantidad || 1),
                        precio: Number(item.precioUnitario || 0)
                    });
                }
                for (const [repairId, items] of Object.entries(itemsByRepair)) {
                    try {
                        const repair = await db.get('reparaciones', repairId);
                        if (repair) {
                            repair.items = items;
                            repair.ultima_modificacion = Date.now();
                            await db.saveReparacion(repair);
                        }
                    } catch (e) { console.warn('ReparacionItems skip:', e.message); }
                }
            }

            // 4. Facturas
            app.progress.update(55, 'Importando facturas...');
            const facturaMap = new Map();
            if (Array.isArray(data.facturas)) {
                for (const f of data.facturas) {
                    const clientId = f.clienteId ? (clientMap.get(f.clienteId) || f.clienteId) : null;
                    let items = [];
                    if (f.itemsJson) {
                        try { items = JSON.parse(typeof f.itemsJson === 'string' ? f.itemsJson : JSON.stringify(f.itemsJson)); } catch (e) { }
                    }
                    const taxRate = 21;
                    const total = Number(f.total || 0);
                    const base = Number(f.base || (total / (1 + taxRate / 100)));
                    const iva = Number(f.iva || (total - base));
                    const newInvoice = {
                        id: db.generateUUID(),
                        cliente_id: clientId,
                        numero: f.numero || `FAC-${Date.now()}`,
                        fecha: this.parseAndroidDate(f.fecha),
                        lineas: (items || []).map(item => ({
                            concepto: item.description || item.concepto || 'Item',
                            cantidad: Number(item.quantity || 1),
                            precio: Number(item.unitPrice || item.precio || 0),
                            total: Number(item.quantity || 1) * Number(item.unitPrice || item.precio || 0)
                        })),
                        base,
                        iva,
                        total,
                        sucursal_id: f.sucursalId || '',
                        notas: f.notes || '',
                        archivo_url: f.filePath || '',
                        fecha_creacion: this.parseAndroidDate(f.fecha),
                        ultima_modificacion: Date.now()
                    };
                    facturaMap.set(f.id || f.numero, newInvoice.id);
                    try { await db.saveFactura(newInvoice); } catch (e) { console.warn('Factura skip:', e.message); }
                }
            }

            // 5. Products/Stock
            app.progress.update(70, 'Importando stock...');
            if (Array.isArray(data.stockItems)) {
                for (const p of data.stockItems) {
                    try {
                        await db.saveProduct({
                            id: db.generateUUID(),
                            nombre: p.nombre || '',
                            descripcion: p.descripcion || '',
                            precio: Number(p.precio || 0),
                            precioCompra: Number(p.precioCompra || 0),
                            stock: Number(p.stock || 0),
                            stock_minimo: Number(p.stockMinimo || 0),
                            categoria: p.categoria || '',
                            proveedor_id: p.proveedorId || '',
                            codigo_barras: p.codigoBarras || ''
                        });
                    } catch (e) { console.warn('Stock skip:', e.message); }
                }
            }

            // 6. Gastos
            app.progress.update(80, 'Importando gastos...');
            if (Array.isArray(data.gastos)) {
                for (const g of data.gastos) {
                    try { await db.addGasto(g); } catch (e) { console.warn('Gasto skip:', e.message); }
                }
            }

            // 7. Ingresos
            if (Array.isArray(data.ingresos)) {
                for (const i of data.ingresos) {
                    try { await db.addIngresoExtra(i); } catch (e) { console.warn('Ingreso skip:', e.message); }
                }
            }

            // 8. Proveedores
            app.progress.update(85, 'Importando proveedores...');
            if (Array.isArray(data.proveedores)) {
                for (const p of data.proveedores) {
                    try { await db.saveProveedor(p); } catch (e) { console.warn('Proveedor skip:', e.message); }
                }
            }

            // 9. Recordatorios
            app.progress.update(88, 'Importando recordatorios...');
            if (Array.isArray(data.recordatorios)) {
                for (const r of data.recordatorios) {
                    try { await db.saveRecordatorio(r); } catch (e) { console.warn('Recordatorio skip:', e.message); }
                }
            }

            // 10. Caja Sessions
            app.progress.update(92, 'Importando sesiones de caja...');
            if (Array.isArray(data.cajaSessions)) {
                for (const s of data.cajaSessions) {
                    try {
                        if (!s.id) s.id = db.generateUUID();
                        await db.addToStore('caja_sessions', s);
                    } catch (e) { console.warn('CajaSession skip:', e.message); }
                }
            }

            // 11. Caja Movimientos
            app.progress.update(97, 'Importando movimientos de caja...');
            if (Array.isArray(data.cajaMovimientos)) {
                for (const m of data.cajaMovimientos) {
                    try {
                        if (!m.id) m.id = db.generateUUID();
                        await db.addToStore('caja_movimientos', m);
                    } catch (e) { console.warn('CajaMovimiento skip:', e.message); }
                }
            }

            // Import stock movements
            if (Array.isArray(data.stockMovements)) {
                for (const sm of data.stockMovements) {
                    try { await db.addStockMovement(sm); } catch (e) { console.warn('StockMovement skip:', e.message); }
                }
            }

            // Import presupuestos
            if (Array.isArray(data.presupuestos)) {
                for (const p of data.presupuestos) {
                    try { await db.savePresupuesto(p); } catch (e) { console.warn('Presupuesto skip:', e.message); }
                }
            }

            // Import citas
            if (Array.isArray(data.citas)) {
                for (const c of data.citas) {
                    try {
                        // Normalize Android camelCase → Windows snake_case
                        if (c.clienteId && !c.cliente_id) c.cliente_id = c.clienteId;
                        await db.saveCita(c);
                    } catch (e) { console.warn('Cita skip:', e.message); }
                }
            }

            // 16. Users
            if (Array.isArray(data.users)) {
                for (const u of data.users) {
                    try { await db.saveUser(u); } catch (e) { console.warn('User skip:', e.message); }
                }
            }

            // 17. Config
            if (data.config && typeof data.config === 'object') {
                for (const [key, value] of Object.entries(data.config)) {
                    try { await db.setConfig(key, value); } catch (e) { console.warn('Config skip:', e.message); }
                }
            }

            // 18. Handles
            if (Array.isArray(data.handles)) {
                for (const h of data.handles) {
                    try { await db.saveDirectoryHandle(h.handle, h.id); } catch (e) { console.warn('Handle skip:', e.message); }
                }
            }

            // 19. Fiscal Periods (Modelo 303/130 carry-forward)
            if (Array.isArray(data.fiscalPeriods)) {
                for (const fp of data.fiscalPeriods) {
                    try { await db.saveFiscalPeriod(fp); } catch (e) { console.warn('FiscalPeriod skip:', e.message); }
                }
            }

            // Report skipped entity types
            const skipped = [];

            let msg = 'Datos importados correctamente.';
            if (skipped.length > 0) {
                msg += `<br><small style="color: var(--warning);">⚠️ Entidades no soportadas en Windows omitidas: ${skipped.join(', ')}</small>`;
            }

            app.progress.update(100, 'Completado');
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({ type: 'success', title: 'Restauración Completa',
                    message: msg,
                    stats: {
                        'Clientes': (data.clientes || []).length,
                        'Reparaciones': (data.reparaciones || []).length,
                        'Facturas': (data.facturas || []).length,
                        'Stock': (data.stockItems || []).length,
                        'Recordatorios': (data.recordatorios || []).length,
                        'Citas': (data.citas || []).length,
                        'Sesiones Caja': (data.cajaSessions || []).length,
                        'Mov. Caja': (data.cajaMovimientos || []).length,
                        'Períodos Fiscales': (data.fiscalPeriods || []).length
                    }
                });
                window.location.reload();
            }, 1000);
        } catch (e) {
            app.progress.hide();
            console.error(e);
            app.showInfoModal({ type: 'error', title: 'Error al Importar', message: e.message });
        }
    }

    // ===== FIELD NORMALIZATION (Windows snake_case → Android camelCase) =====
    normalizeWindowsToAndroid(data) {
        if (!data) return data;
        // Clientes
        if (Array.isArray(data.clientes)) {
            data.clientes = data.clientes.map(c => ({
                ...c,
                apellido: c.apellido || c.apellidos || '',
                fechaRegistro: c.fechaRegistro || c.fecha_creacion || Date.now()
            }));
        }
        // Reparaciones
        if (Array.isArray(data.reparaciones)) {
            data.reparaciones = data.reparaciones.map(r => ({
                ...r,
                id: r.id,
                clienteId: r.clienteId || r.cliente_id || '',
                tipoDispositivo: this.deviceTypeToAndroid(r.tipoDispositivo || r.dispositivo),
                marca: r.marca || '',
                modelo: r.modelo || '',
                descripcionProblema: r.descripcionProblema || r.problema || '',
                descripcionSolucion: r.descripcionSolucion || r.solucion || '',
                codigoPin: r.codigoPin || r.contrasena || r.pin || '',
                costoEstimado: Number(r.costoEstimado || r.manoObra || r.precio || 0),
                costoFinal: Number(r.costoFinal || r.precioTotal || r.precio_final || r.precio || 0),
                estado: r.estado || 'PENDIENTE',
                fechaAdmision: r.fechaAdmision || r.fechaEntrada || r.fecha_creacion || Date.now(),
                fechaEntrega: r.fechaEntrega || r.fecha_entrega || '',
                fechaEstimada: r.fechaEstimada || r.fecha_estimada || '',
                garantiaMeses: r.garantiaMeses || r.garantia_meses || 0,
                notas: r.notas || '',
                sucursalId: r.sucursalId || r.sucursal_id || '',
                imei: r.imei || r.imeiSerial || '',
                fotosIniciales: (r.fotosIniciales || r.photos || []).map((_, i) =>
                    typeof _ === 'string' && _.startsWith('fotos/') ? _ : `fotos/rep_${r.id?.substring(0, 8) || '00000000'}_${i}.jpg`
                ),
                firmaEntrada: this._ensureDataUrl(r.firmaEntrada || r.firma_entrada || ''),
                firmaRecogida: this._ensureDataUrl(r.firmaRecogida || r.firma_recogida || ''),
                signature: this._ensureDataUrl(r.signature || ''),
                items: r.items || r.componentes || r.piezas || [],
                ultima_modificacion: r.ultima_modificacion || Date.now()
            }));
            console.log('[DEBUG NORMALIZE] firmaEntrada:', data.reparaciones?.[0]?.firmaEntrada?.substring(0,80), '| firmaRecogida:', data.reparaciones?.[0]?.firmaRecogida?.substring(0,80));
            const _d2 = JSON.parse(localStorage.getItem('_debug_sig') || '{}');
            _d2.normFirmaEntrada = data.reparaciones?.[0]?.firmaEntrada?.substring(0,100) || 'MISSING';
            _d2.normFirmaRecogida = data.reparaciones?.[0]?.firmaRecogida?.substring(0,100) || 'MISSING';
            localStorage.setItem('_debug_sig', JSON.stringify(_d2));
        }
        // Facturas
        if (Array.isArray(data.facturas)) {
            data.facturas = data.facturas.map(f => ({
                ...f,
                id: f.id,
                clienteId: f.clienteId || f.cliente_id || '',
                numero: f.numero || f.numeroFactura || '',
                fecha: f.fecha || Date.now(),
                total: Number(f.total || f.precioTotal || 0),
                base: Number(f.base || f.baseImponible || 0),
                iva: Number(f.iva || 0),
                notes: f.notes || f.notas || '',
                itemsJson: f.itemsJson || JSON.stringify((f.lineas || []).map(l => ({
                    description: l.concepto || l.descripcion || l.nombre || '',
                    quantity: Number(l.cantidad || 1),
                    unitPrice: Number(l.precio || 0)
                }))),
                filePath: f.filePath || f.archivo_url || '',
                sucursalId: f.sucursalId || f.sucursal_id || '',
                monedaSimbolo: f.monedaSimbolo || f.moneda_simbolo || '€',
                monedaCodigo: f.monedaCodigo || f.moneda_codigo || 'EUR',
                costeTotalRepuestos: Number(f.costeTotalRepuestos || f.coste_total_repuestos || 0),
                margenNeto: Number(f.margenNeto || f.margen_neto || 0),
                ultima_modificacion: f.ultima_modificacion || Date.now()
            }));
        }
        // StockItems
        if (Array.isArray(data.stockItems)) {
            data.stockItems = data.stockItems.map(p => ({
                ...p,
                id: p.id,
                nombre: p.nombre || p.name || '',
                descripcion: p.descripcion || p.description || '',
                precio: Number(p.precio || p.precioVenta || p.price || 0),
                precioCompra: Number(p.precioCompra || p.purchase_price || p.precio_compra || 0),
                stock: Number(p.stock || p.cantidad || 0),
                stockMinimo: Number(p.stockMinimo || p.minStock || p.stock_minimo || 0),
                categoria: p.categoria || p.category || '',
                proveedorId: p.proveedorId || p.proveedor_id || '',
                codigoBarras: p.codigoBarras || p.barcode || p.codigo_barras || ''
            }));
        }
        // Merge facturaItems into each invoice's itemsJson
        if (Array.isArray(data.facturaItems) && Array.isArray(data.facturas)) {
            const itemsByFactura = new Map();
            for (const fi of data.facturaItems) {
                const fid = fi.facturaId;
                if (!itemsByFactura.has(fid)) itemsByFactura.set(fid, []);
                itemsByFactura.get(fid).push(fi);
            }
            for (const f of data.facturas) {
                const matchKey = f.id || f.numero;
                const items = matchKey ? itemsByFactura.get(matchKey) : null;
                if (items && items.length > 0) {
                    try {
                        const parsed = JSON.parse(f.itemsJson || '[]');
                        if (parsed.length === 0) {
                            f.itemsJson = JSON.stringify(items.map(i => ({
                                description: i.descripcion || '',
                                quantity: Number(i.cantidad || 1),
                                unitPrice: Number(i.precioUnitario || 0)
                            })));
                        }
                    } catch (e) {
                        f.itemsJson = JSON.stringify(items.map(i => ({
                            description: i.descripcion || '',
                            quantity: Number(i.cantidad || 1),
                            unitPrice: Number(i.precioUnitario || 0)
                        })));
                    }
                }
            }
        }
        return data;
    }

    // ===== INVENTORY IMPORT =====
    async importInventoryData(data) {
        app.progress.show('Importando Inventario');
        try {
            app.progress.update(20, 'Importando productos...');
            if (Array.isArray(data.stockItems)) {
                for (const p of data.stockItems) {
                    try {
                        await db.saveProduct({
                            id: db.generateUUID(),
                            nombre: p.nombre || '',
                            descripcion: p.descripcion || '',
                            precio: Number(p.precio || 0),
                            precioCompra: Number(p.precioCompra || 0),
                            stock: Number(p.stock || 0),
                            stock_minimo: Number(p.stockMinimo || 0),
                            categoria: p.categoria || '',
                            proveedor_id: p.proveedorId || '',
                            codigo_barras: p.codigoBarras || ''
                        });
                    } catch (e) { console.warn('Stock skip:', e.message); }
                }
            }
            if (Array.isArray(data.proveedores)) {
                for (const p of data.proveedores) {
                    try { await db.saveProveedor(p); } catch (e) { console.warn('Proveedor skip:', e.message); }
                }
            }
            app.progress.update(100, 'Completado');
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({ type: 'success', title: 'Inventario Importado', message: `${(data.stockItems || []).length} productos y ${(data.proveedores || []).length} proveedores.` });
                window.location.reload();
            }, 500);
        } catch (e) {
            app.progress.hide();
            console.error(e);
            app.showInfoModal({ type: 'error', title: 'Error', message: e.message });
        }
    }

    // ===== RESTORE 1:1 (delete all + import) =====
    async importPerfectJson(file) {
        const text = await file.text();
        let json;
        try { json = JSON.parse(text); } catch (e) { throw new Error('JSON inválido'); }

        let data = json;
        if (json.data) data = json.data;

        app.showConfirm(
            '⚠️ Restauración 1:1 (Fidelidad Absoluta)',
            'Se BORRARÁN TODOS los datos actuales y se reemplazarán con los del archivo.\n\nEsta acción es irreversible. ¿Continuar?',
            async () => {
                app.progress.show('Restauración 1:1');
                try {
                    app.progress.update(10, 'Limpiando base de datos...');
                    await db.wipeDatabase();
                    app.progress.update(20, 'Importando datos...');
                    await this.importBackupData(data);
                } catch (e) {
                    app.progress.hide();
                    console.error(e);
                    app.showInfoModal({ type: 'error', title: 'Error', message: e.message });
                }
            }
        );
    }

    // ===== FUZZY CSV PARSER (multi-language, Android-compatible) =====
    fuzzyCsvHeadersToFields(headers) {
        const map = {
            // Clientes
            'id': 'id', 'clientid': 'id', 'idcliente': 'id', 'kundenid': 'id',
            'nombre': 'nombre', 'name': 'nombre', 'firstname': 'nombre', 'first_name': 'nombre', 'vorname': 'nombre', 'prenom': 'nombre',
            'apellidos': 'apellido', 'apellido': 'apellido', 'lastname': 'apellido', 'last_name': 'apellido', 'surname': 'apellido', 'nachname': 'apellido', 'nom': 'apellido',
            'dni': 'dni', 'nif': 'dni', 'cif': 'dni', 'id_number': 'dni', 'documento': 'dni',
            'direccion': 'direccion', 'dirección': 'direccion', 'address': 'direccion', 'calle': 'direccion', 'adresse': 'direccion', 'strasse': 'direccion',
            'telefono': 'telefono', 'tel': 'telefono', 'phone': 'telefono', 'mobile': 'telefono', 'telefon': 'telefono', 'telf': 'telefono',
            'email': 'email', 'mail': 'email', 'correo': 'email', 'e-mail': 'email',
            'notas': 'notas', 'notes': 'notas', 'observaciones': 'notas', 'description': 'notas',
            // Reparaciones
            'clienteid': 'clienteId', 'idcliente': 'clienteId', 'clientid': 'clienteId',
            'estado': 'estado', 'status': 'estado', 'zustand': 'estado', 'etat': 'estado',
            'tipodispositivo': 'tipoDispositivo', 'tipo': 'tipoDispositivo', 'device': 'tipoDispositivo', 'type': 'tipoDispositivo', 'geraet': 'tipoDispositivo',
            'marca': 'marca', 'brand': 'marca', 'marke': 'marca', 'marque': 'marca',
            'modelo': 'modelo', 'model': 'modelo', 'modell': 'modelo', 'modele': 'modelo',
            'problema': 'descripcionProblema', 'problem': 'descripcionProblema', 'descripcionproblema': 'descripcionProblema',
            'solucion': 'descripcionSolucion', 'solution': 'descripcionSolucion', 'descripcionsolucion': 'descripcionSolucion',
            'imei': 'imei', 'serial': 'imei',
            'contrasena': 'codigoPin', 'pin': 'codigoPin', 'codigopin': 'codigoPin', 'passwort': 'codigoPin',
            'manoobra': 'costoEstimado', 'costoestimado': 'costoEstimado', 'estimado': 'costoEstimado', 'arbeitskosten': 'costoEstimado',
            'preciototal': 'costoFinal', 'costofinal': 'costoFinal', 'total': 'costoFinal', 'price': 'costoFinal', 'gesamtpreis': 'costoFinal',
            'fechaentrada': 'fechaAdmision', 'admissiondate': 'fechaAdmision', 'entrydate': 'fechaAdmision', 'fecha': 'fechaAdmision', 'eingangsdatum': 'fechaAdmision',
            'fechaentrega': 'fechaEntrega', 'deliverydate': 'fechaEntrega', 'lieferdatum': 'fechaEntrega',
            // Facturas
            'numerofactura': 'numero', 'numero': 'numero', 'factura': 'numero', 'invoicenumber': 'numero', 'rechnungsnummer': 'numero',
            'baseimponible': 'base', 'base': 'base', 'subtotal': 'base', 'netto': 'base',
            'iva': 'iva', 'tax': 'iva', 'vat': 'iva', 'tva': 'iva', 'steuer': 'iva',
            'cantidad': 'cantidad', 'qty': 'cantidad', 'quantity': 'cantidad', 'units': 'cantidad',
            'preciounitario': 'precioUnitario', 'unitario': 'precioUnitario', 'unitprice': 'precioUnitario',
            'concepto': 'concepto', 'item': 'concepto', 'producto': 'concepto', 'articulo': 'concepto',
            // Stock
            'preciocompra': 'precioCompra', 'purchaseprice': 'precioCompra', 'costprice': 'precioCompra', 'cost': 'precioCompra', 'einkaufspreis': 'precioCompra',
            'precioventa': 'precioVenta', 'saleprice': 'precioVenta', 'sellingprice': 'precioVenta', 'verkaufspreis': 'precioVenta', 'prixvente': 'precioVenta',
            'stockminimo': 'stockMinimo', 'minstock': 'stockMinimo', 'minimumstock': 'stockMinimo', 'mindestbestand': 'stockMinimo',
            'categoria': 'categoria', 'category': 'categoria', 'categorie': 'categoria', 'kategorie': 'categoria',
            'barcode': 'barcode', 'ean': 'barcode', 'upc': 'barcode', 'codigobarras': 'barcode', 'codebarre': 'barcode', 'strichcode': 'barcode',
            // Gastos
            'proveedor': 'proveedor', 'supplier': 'proveedor', 'vendor': 'proveedor', 'provider': 'proveedor',
            // Ingresos
            'origen': 'origen', 'origin': 'origen', 'source': 'origen', 'quelle': 'origen',
            // Proveedores
            'contacto': 'contacto', 'contact': 'contacto'
        };
        const result = {};
        for (const h of headers) {
            const key = h.toLowerCase().replace(/[^a-z0-9]/g, '');
            const field = map[key];
            if (field) {
                result[field] = h;
            }
        }
        return result;
    }

    parseFuzzyCsv(csvText) {
        if (!csvText || !csvText.trim()) return [];
        const lines = csvText.trim().split('\n');
        if (lines.length < 1) return [];
        const rawHeaders = this.parseCsvLine(lines[0]);
        const headerMap = this.fuzzyCsvHeadersToFields(rawHeaders);
        const result = [];
        for (let i = 1; i < lines.length; i++) {
            const vals = this.parseCsvLine(lines[i]);
            if (vals.length === 0) continue;
            const row = {};
            for (let j = 0; j < rawHeaders.length; j++) {
                const rawHeader = rawHeaders[j];
                const field = headerMap[rawHeader] || this.normalizeCsvHeader(rawHeader);
                row[field] = vals[j] || '';
            }
            result.push(row);
        }
        return result;
    }

    normalizeCsvHeader(header) {
        return header.toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    // ===== ZIP IMPORT HELPERS =====
    async importJsonZipBackup(zip) {
        const jsonFile = zip.file('backup_data.json');
        if (!jsonFile) throw new Error('No se encontró backup_data.json');

        const jsonStr = await jsonFile.async('string');
        console.log('[BACKUP IMPORT] Raw JSON length:', jsonStr.length, 'first 200 chars:', jsonStr.substring(0, 200));
        const json = JSON.parse(jsonStr);

        console.log('[DEBUG ZIP] reparaciones sample keys:', Object.keys(json.reparaciones?.[0] || {}).join(','));
        console.log('[DEBUG ZIP] First repair firmaEntrada:', json.reparaciones?.[0]?.firmaEntrada?.substring(0,80), '| firmaRecogida:', json.reparaciones?.[0]?.firmaRecogida?.substring(0,80));
        if (json.data) console.log('[DEBUG ZIP] wrapped.data reparaciones sample firmaEntrada:', json.data.reparaciones?.[0]?.firmaEntrada?.substring(0,80));
        const _d = JSON.parse(localStorage.getItem('_debug_sig') || '{}');
        _d.zipSampleKeys = Object.keys(json.reparaciones?.[0] || {}).join(',');
        _d.zipFirmaEntrada = json.reparaciones?.[0]?.firmaEntrada?.substring(0,100) || 'MISSING';
        _d.zipFirmaRecogida = json.reparaciones?.[0]?.firmaRecogida?.substring(0,100) || 'MISSING';
        if (json.data) _d.zipWrappedFirmaEntrada = json.data.reparaciones?.[0]?.firmaEntrada?.substring(0,100) || 'MISSING';
        localStorage.setItem('_debug_sig', JSON.stringify(_d));

        let data = json;
        if (json.data) {
            console.log('[BACKUP IMPORT] Found data wrapper, unwrapping');
            data = json.data;
        }
        console.log('[BACKUP IMPORT] Top-level keys:', Object.keys(data));
        console.log('[BACKUP IMPORT] Entity counts:', {
            clientes: data.clientes?.length || 0,
            reparaciones: data.reparaciones?.length || 0,
            facturas: data.facturas?.length || 0,
            stockItems: data.stockItems?.length || 0,
            gastos: data.gastos?.length || 0,
            ingresos: data.ingresos?.length || 0,
            proveedores: data.proveedores?.length || 0,
            recordatorios: data.recordatorios?.length || 0,
            citas: data.citas?.length || 0,
            cajaSessions: data.cajaSessions?.length || 0
        });

        // Extract PDFs from ZIP
        if (Array.isArray(data.facturas)) {
            for (const f of data.facturas) {
                if (f.filePath && !f.pdf_data) {
                    try {
                        const pdfFile = zip.file(f.filePath);
                        if (pdfFile) {
                            f.pdf_data = 'data:application/pdf;base64,' + await pdfFile.async('base64');
                        }
                    } catch (e) { console.warn('PDF extract skip:', f.filePath); }
                }
            }
        }

        // Extract photos from ZIP and attach to reparaciones
        if (Array.isArray(data.reparaciones)) {
            // Build a map of repair ID (first 8 chars) → array of {index, dataUrl}
            const fotoMap = new Map();
            zip.forEach((relativePath, entry) => {
                if (!relativePath.startsWith('fotos/')) return;
                const match = relativePath.match(/^fotos\/rep_([a-f0-9]+)_(\d+)\.jpg$/i);
                if (!match) return;
                const repIdPrefix = match[1].toLowerCase();
                const idx = parseInt(match[2]);
                if (!fotoMap.has(repIdPrefix)) fotoMap.set(repIdPrefix, []);
                fotoMap.get(repIdPrefix).push({ idx, entry });
            });

            for (const r of data.reparaciones) {
                const repIdPrefix = (r.id || '').substring(0, 8).toLowerCase();
                const entries = fotoMap.get(repIdPrefix);
                if (entries && entries.length > 0) {
                    entries.sort((a, b) => a.idx - b.idx);
                    const dataUrls = [];
                    for (const { entry } of entries) {
                        try {
                            const base64 = await entry.async('base64');
                            dataUrls.push('data:image/jpeg;base64,' + base64);
                        } catch (e) { console.warn('Photo extract skip:', relativePath, e.message); }
                    }
                    if (dataUrls.length > 0) {
                        r._photos = dataUrls;
                    }
                }
            }
        }

        await this.importBackupData(data);
    }

    async importHybridZip(zip) {
        // Android hybrid ZIP with CSVs at root and backup_data.json
        const backupDataFile = zip.file('backup_data.json');
        if (backupDataFile) {
            return this.importJsonZipBackup(zip);
        }

        // Fallback: parse CSVs at root (using fuzzy multi-language parser)
        const clientesCsv = zip.file('clientes.csv');
        const reparacionesCsv = zip.file('reparaciones.csv');
        const facturasCsv = zip.file('facturas.csv');

        app.progress.show('Importando desde CSVs...');
        try {
            const data = {};
            if (clientesCsv) {
                const csv = await clientesCsv.async('string');
                data.clientes = this.parseFuzzyCsv(csv);
            }
            if (reparacionesCsv) {
                const csv = await reparacionesCsv.async('string');
                data.reparaciones = this.parseFuzzyCsv(csv);
            }
            if (facturasCsv) {
                const csv = await facturasCsv.async('string');
                data.facturas = this.parseFuzzyCsv(csv);
            }
            await this.importBackupData(data);
        } catch (e) {
            app.progress.hide();
            console.error(e);
            app.showInfoModal({ type: 'error', title: 'Error', message: e.message });
        }
    }

    async importAdvancedBackup(zip) {
        const clientesCsv = zip.file('data/clientes.csv');
        const reparacionesCsv = zip.file('data/reparaciones.csv');
        const facturasCsv = zip.file('data/facturas.csv');
        if (!clientesCsv || !reparacionesCsv || !facturasCsv) {
            throw new Error('Formato ZIP no reconocido. Falta backup_data.json o data/clientes.csv');
        }
        const data = {
            clientes: this.parseFuzzyCsv(await clientesCsv.async('string')),
            reparaciones: this.parseFuzzyCsv(await reparacionesCsv.async('string')),
            facturas: this.parseFuzzyCsv(await facturasCsv.async('string'))
        };
        await this.importBackupData(data);
    }

    parseSimpleCsv(csvText) {
        if (!csvText || !csvText.trim()) return [];
        const lines = csvText.trim().split('\n');
        if (lines.length < 1) return [];
        const headers = this.parseCsvLine(lines[0]);
        const result = [];
        for (let i = 1; i < lines.length; i++) {
            const vals = this.parseCsvLine(lines[i]);
            if (vals.length === 0) continue;
            const row = {};
            for (let j = 0; j < headers.length; j++) {
                row[headers[j]] = vals[j] || '';
            }
            result.push(row);
        }
        return result;
    }

    parseCsvLine(line) {
        const result = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
                if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
                else { inQuotes = !inQuotes; }
            } else if (ch === ',' && !inQuotes) {
                result.push(current);
                current = '';
            } else {
                current += ch;
            }
        }
        result.push(current);
        return result;
    }
}

const backupManager = new BackupManager();
window.backupManager = backupManager;
