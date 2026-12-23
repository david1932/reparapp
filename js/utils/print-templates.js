/**
 * AndroidPrintTemplates
 * Plantillas de impresión equivalentes a la app Android (InvoicePdfGenerator + LabelGenerator):
 *  - Factura A4 con modelos MODERN / COMPACT / MINIMAL / BAND / TECH
 *  - Recibo 80 mm (Ticket de venta)
 *  - Reparación: Ticket 80 mm, Adhesivo 60x40, Mini 58 mm, A4, Resguardo A5
 *  - Etiqueta de stock 60x40 mm
 */
class AndroidPrintTemplates {
    constructor() {
        this._styleId = 'ap-global-style';
    }

    esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    money(n, symbol = '€') {
        const num = Number(n || 0);
        return `${num.toFixed(2)} ${symbol}`;
    }

    parseDate(v) {
        if (!v) return new Date();
        if (typeof v === 'number') return new Date(v);
        if (/^\d+$/.test(String(v))) return new Date(Number(v));
        const d = new Date(v);
        return isNaN(d.getTime()) ? new Date() : d;
    }

    fmtDate(v) {
        const d = this.parseDate(v);
        return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
    }

    fmtDateTime(v) {
        const d = this.parseDate(v);
        return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' +
            d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    }

    async qr(text, size = 160) {
        try {
            if (typeof QRCode === 'undefined') return '';
            const holder = document.createElement('div');
            holder.style.cssText = 'position:fixed;left:-9999px;top:-9999px;';
            document.body.appendChild(holder);
            new QRCode(holder, {
                text: String(text || 'REPARAPP'),
                width: size, height: size,
                colorDark: '#000000', colorLight: '#ffffff',
                correctLevel: QRCode.CorrectLevel.M
            });
            await new Promise(r => setTimeout(r, 35));
            const canvas = holder.querySelector('canvas');
            const img = holder.querySelector('img');
            const url = canvas ? canvas.toDataURL('image/png') : (img ? img.src : '');
            holder.remove();
            return url || '';
        } catch (e) {
            console.warn('QR generation error:', e);
            return '';
        }
    }

    /**
     * Bloque QR tributario AEAT (v0.5.0): QR 32 mm nivel M, "QR tributario:" encima y,
     * solo en modalidad VERI*FACTU, leyenda "Factura verificable en la sede electrónica de la AEAT".
     */
    async getVerifactuBlock(factura, company, opts = {}) {
        try {
            if (!factura || !window.VerifactuAeat) return null;
            if (!VerifactuAeat.esTipoFiscal(factura)) return null;
            if (factura.excluido_fiscal || factura.excluidoFiscal) return null;
            const cfg = await VerifactuAeat.loadConfig(factura.sucursal_id || factura.sucursalId || null);
            if (company) {
                if (!cfg.emisorNif) cfg.emisorNif = company.cif || company.dni || '';
                if (!cfg.emisorNombre) cfg.emisorNombre = company.titular || company.empresa || '';
            }
            const meta = VerifactuAeat.parseMeta(factura.desglose_iva ?? factura.desgloseIva);
            if (!meta && !factura.hashVerifactu && !factura.hash_evento_id && !opts.force) {
                // Factura antigua sin registro AEAT: no se inventa leyenda VERI*FACTU,
                // pero sí se muestra el QR tributario con los datos reales de la factura.
            }
            const info = VerifactuAeat.getQrInfo(factura, cfg, meta);
            if (!info.nif) return null;
            const dataUrl = await this.qr(info.url, 360);
            return { ...info, dataUrl, sizeMm: 32 };
        } catch (e) {
            console.warn('VeriFactu QR block error:', e);
            return null;
        }
    }

    verifactuBlockHtml(vf, opts = {}) {
        if (!vf || !vf.dataUrl) return '';
        const legend = vf.leyenda
            ? `<div style="font-size:${opts.legendPt || 6.2}pt;font-weight:700;color:#111;text-align:center;line-height:1.15;margin-top:1mm;">${this.esc(vf.leyenda)}</div>`
            : '';
        const label = vf.etiqueta ? `<div style="font-size:${opts.prefixPt || 6.2}pt;font-weight:700;color:#111;text-align:center;margin-top:.5mm;">${this.esc(vf.etiqueta)}</div>` : '';
        return `<div class="ap-verifactu-qr" style="display:flex;flex-direction:column;align-items:center;justify-content:center;margin:${opts.margin || '0 0 3mm 0'};">
            <div style="font-size:${opts.prefixPt || 6.2}pt;font-weight:700;color:#111;text-align:center;line-height:1.15;">QR tributario:</div>
            <div style="background:#fff;padding:2mm;display:inline-block;line-height:0;">
                <img src="${vf.dataUrl}" alt="QR tributario" style="width:${opts.sizeMm || 32}mm;height:${opts.sizeMm || 32}mm;display:block;">
            </div>
            ${label}
            ${legend}
        </div>`;
    }

    async loadCompanyData() {
        const g = async (k) => (await db.getConfig(k)) || '';
        let empresa = await g('company_name') || 'ReparApp Premium';
        const titular = await g('company_legal_name');
        const direccion = await g('company_address');
        const cp = await g('company_cp');
        const telefono = await g('company_phone');
        const cif = await g('company_dni') || await g('company_tax_id');
        const iae = await g('company_iae_codes') || await g('company_iae');
        const logo = await g('invoice_logo') || await g('app_logo');
        const logoSize = await g('invoice_logo_size') || 'small';
        const currencySymbol = await g('currency_symbol') || '€';
        const taxName1 = await g('tax_name_1') || await g('tax_name1') || 'IVA';
        const taxName2 = await g('tax_name_2') || await g('tax_name2') || 'IRPF';
        const gdprText = await g('legal_gdpr_text') || '';
        const warrantyText = await g('legal_warranty_text') || '';
        const visualModel = await g('invoice_visual_model') || 'MODERN';
        return {
            empresa, titular, direccion, cp, telefono, cif, iae,
            logo, logoSize, currencySymbol, taxName1, taxName2,
            gdprText, warrantyText, visualModel,
            addressFull: [direccion, cp].filter(Boolean).join(', ')
        };
    }

    normalizeItems(factura) {
        const raw = factura.items || factura.lineas || [];
        let items = raw.map(l => {
            const cantidad = Number(l.cantidad ?? l.qty ?? 1) || 1;
            const precio = Number(l.precioUnitario ?? l.precio_unitario ?? l.precio ?? l.price ?? 0) || 0;
            let total = Number(l.total ?? l.subtotal ?? l.importe ?? (cantidad * precio)) || 0;
            return {
                concepto: l.concepto || l.descripcion || l.nombre || l.name || 'Servicio',
                cantidad,
                precio,
                total
            };
        });
        if (!items.length) {
            items = [{
                concepto: factura.concepto || factura.notas || 'Servicio técnico',
                cantidad: 1,
                precio: Number(factura.subtotal ?? factura.baseImponible ?? factura.total ?? 0),
                total: Number(factura.total ?? factura.subtotal ?? 0)
            }];
        }
        return items;
    }

    clientName(cliente) {
        if (!cliente) return 'Cliente';
        return `${cliente.nombre || ''} ${cliente.apellidos || cliente.apellido || ''}`.trim() || 'Cliente';
    }

    baseCss() {
        return `
            .ap-doc, .ap-doc * { box-sizing: border-box; }
            .ap-doc { background: #fff; color: #111; font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .ap-doc img { max-width: 100%; }
            .ap-muted { color: #6b7280; }
            .ap-right { text-align: right; }
            .ap-center { text-align: center; }
            .ap-bold { font-weight: 700; }
            .ap-row { display: flex; justify-content: space-between; gap: 8px; }
            .ap-line { border-top: 1px solid #111; margin: 4px 0; }
            .ap-dline { border-top: 2px solid #111; margin: 4px 0; }
            .ap-raw-script { display: none !important; }
            @media print {
                html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
                body > *:not(#ap-print-root):not(#ap-pdf-host) { display: none !important; }
                #ap-print-root { display: block !important; position: static !important; background: #fff !important; padding: 0 !important; margin: 0 !important; overflow: visible !important; }
                #ap-print-root .ap-preview-chrome { display: none !important; }
                #ap-print-root .ap-sheet-wrap { box-shadow: none !important; margin: 0 !important; padding: 0 !important; }
                .ap-doc { box-shadow: none !important; margin: 0 !important; }
            }
        `;
    }

    // ============================================================
    // FACTURA A4 — modelos Android: MODERN / COMPACT / MINIMAL / BAND / TECH
    // ============================================================
    async invoiceA4(factura, cliente, company, opts = {}) {
        const model = (opts.visualModel || company.visualModel || 'MODERN').toUpperCase();
        const sym = factura.monedaSimbolo || factura.moneda_simbolo || company.currencySymbol || '€';
        const items = this.normalizeItems(factura);
        const total = Number(factura.total ?? 0);
        let base = Number(factura.baseImponible ?? factura.subtotal ?? factura.base_imponible ?? 0);
        const iva = Number(factura.iva ?? 0);
        const irpf = Number(factura.irpf ?? factura.retencion_importe ?? 0);
        const pctIva = Number(factura.porcentajeIVA ?? factura.impuestos ?? factura.porcentaje_iva ?? 21);
        if (!base && total) base = total - iva + irpf;
        const numero = factura.numero || factura.numeroFactura || factura.numero_factura || '';
        const fecha = factura.fecha || factura.fecha_emision || factura.fecha_creacion;
        const isBudget = (factura.tipo_documento || '').toUpperCase() === 'P' || factura.es_presupuesto;
        const title = isBudget ? 'PRESUPUESTO' : 'FACTURA';
        const taxName1 = factura.tax_label || company.taxName1 || 'IVA';
        const taxName2 = factura.ret_label || company.taxName2 || 'IRPF';
        const notas = factura.notas || '';
        const logo = company.logo || '';
        const logoH = company.logoSize === 'large' ? '30mm' : (company.logoSize === 'medium' ? '22mm' : '17mm');
        const cName = this.clientName(cliente);
        const clientDir = [cliente?.direccion, cliente?.cp].filter(Boolean).join(', ');
        const vfBlock = await this.getVerifactuBlock(factura, company, opts);
        const vfTopHtml = this.verifactuBlockHtml(vfBlock, { sizeMm: 32, prefixPt: 7, legendPt: 6.6, margin: '0 0 3mm 0' });
        const emisorIae = company.iae ? `<div>IAE: ${this.esc(company.iae)}</div>` : '';

        const colors = {
            MODERN: { primary: '#192A56', accent: '#C29D41', soft: '#F5F6FA', client: '#F0F5FF', rowAlt: '#FAFBFD', summary: '#F0F0F5', headerText: '#fff', border: '#E5E7EB' },
            COMPACT: { primary: '#2D3436', accent: '#636E72', soft: '#F5F6FA', client: '#F0F5FF', rowAlt: '#FAFBFD', summary: '#F0F0F5', headerText: '#fff', border: '#E5E7EB' },
            MINIMAL: { primary: '#464646', accent: '#464646', soft: '#ffffff', client: '#ffffff', rowAlt: '#ffffff', summary: 'transparent', headerText: '#464646', border: '#D0D0D0' },
            BAND: { primary: '#0E5659', accent: '#0E5659', soft: '#F2F5F5', client: '#F2F5F5', rowAlt: '#F2F5F5', summary: '#F0F0F5', headerText: '#fff', border: '#D9E3E3' },
            TECH: { primary: '#12161E', accent: '#00C8E6', soft: '#1A1F2A', client: '#1A1F2A', rowAlt: '#F5F7FA', summary: '#1A1F2A', headerText: '#fff', border: '#E5E7EB' }
        };
        const c = colors[model] || colors.MODERN;
        const isTech = model === 'TECH';
        const isMinimal = model === 'MINIMAL';
        const isBand = model === 'BAND';
        const isCompact = model === 'COMPACT';
        const baseFont = isCompact ? 8.2 : 9.6;
        const padCard = isCompact ? '2.2mm' : '3.4mm';

        const itemsRows = items.map((it, idx) => {
            const unitVat = Number(it.precio || 0);
            const lineTotal = Number(it.total || 0);
            const bg = model === 'TECH'
                ? (idx % 2 === 0 ? c.rowAlt : '#fff')
                : (isMinimal ? '#fff' : (idx % 2 === 1 ? c.rowAlt : '#fff'));
            const color = isTech ? '#12161E' : '#111';
            return `<tr style="background:${bg};color:${color};">
                <td style="padding:${isCompact ? '1.6mm 1.5mm' : '2.3mm 2mm'};border-bottom:1px solid ${c.border};">${this.esc(it.concepto)}</td>
                <td style="padding:${isCompact ? '1.6mm 1.5mm' : '2.3mm 2mm'};border-bottom:1px solid ${c.border};text-align:center;width:14mm;">${it.cantidad}</td>
                <td style="padding:${isCompact ? '1.6mm 1.5mm' : '2.3mm 2mm'};border-bottom:1px solid ${c.border};text-align:right;width:27mm;">${this.money(unitVat, sym)}</td>
                <td style="padding:${isCompact ? '1.6mm 1.5mm' : '2.3mm 2mm'};border-bottom:1px solid ${c.border};text-align:right;width:28mm;">${this.money(lineTotal, sym)}</td>
            </tr>`;
        }).join('');

        const totalsHtml = `
            <div class="ap-totals" style="display:flex;justify-content:flex-end;margin-top:5mm;">
                <div style="width:78mm;padding:${padCard};border-radius:${isMinimal ? '0' : (isCompact ? '1.5mm' : '2.5mm')};background:${model === 'TECH' ? c.summary : (isMinimal ? 'transparent' : (isBand ? c.summary : c.summary))};color:${isTech ? '#fff' : '#111'};">
                    <div class="ap-row" style="padding:1.2mm 0;font-size:${isCompact ? 7.8 : 9}pt;color:${isTech ? '#B0B7C3' : '#555'};"><span>Base Imponible:</span><span style="color:${isTech ? '#fff' : '#111'};">${this.money(base, sym)}</span></div>
                    <div class="ap-row" style="padding:1.2mm 0;font-size:${isCompact ? 7.8 : 9}pt;color:${isTech ? '#B0B7C3' : '#555'};"><span>${this.esc(taxName1)} (${String(pctIva).replace(/\.0+$/, '')}%):</span><span style="color:${isTech ? '#fff' : '#111'};">${this.money(iva, sym)}</span></div>
                    ${irpf > 0 ? `<div class="ap-row" style="padding:1.2mm 0;font-size:${isCompact ? 7.8 : 9}pt;color:${isTech ? '#B0B7C3' : '#555'};"><span>${this.esc(taxName2)}:</span><span style="color:${isTech ? '#fff' : '#111'};">-${this.money(irpf, sym)}</span></div>` : ''}
                    <div style="border-top:1px solid ${isMinimal ? '#D0D0D0' : c.primary};margin:1.5mm 0;"></div>
                    <div class="ap-row" style="padding-top:1mm;font-size:${isCompact ? 10 : 12}pt;font-weight:700;color:${isTech ? '#00E5FF' : (isMinimal ? c.primary : (isBand ? c.primary : c.primary))};"><span>TOTAL:</span><span>${this.money(total, sym)}</span></div>
                </div>
            </div>`;

        const legalFooter = `
            <div class="ap-legal" style="margin-top:6mm;border-top:1px solid #D1D5DB;padding-top:2.5mm;font-size:6.8pt;color:#6B7280;line-height:1.45;">
                ${company.gdprText ? `<div style="margin-bottom:1.5mm;"><b>PROTECCIÓN DE DATOS:</b> ${this.esc(company.gdprText)}</div>` : ''}
                ${company.warrantyText ? `<div style="margin-bottom:1.5mm;"><b>GARANTÍA:</b> ${this.esc(company.warrantyText)}</div>` : ''}
                <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:4mm;margin-top:2mm;">
                    <div style="flex:1;color:${isTech ? '#B0B7C3' : '#6B7280'};">
                        ReparApp Premium · Documento validado digitalmente · ¡Gracias por su visita!
                    </div>
                </div>
            </div>`;

        let headerHtml = '';
        if (model === 'MODERN' || model === 'COMPACT') {
            const companyBlock = `
                <div class="ap-issuer-head">
                    ${logo ? `<img src="${logo}" style="height:${logoH};max-width:55mm;object-fit:contain;margin-bottom:1.5mm;">` : `<div style="font-size:${isCompact ? 13 : 17}pt;font-weight:800;color:${c.primary};letter-spacing:.3mm;">${this.esc(company.empresa)}</div><div style="font-size:7pt;color:${c.accent};font-weight:700;letter-spacing:.7mm;margin-top:.8mm;">SERVICE &amp; TECHNOLOGY</div>`}
                </div>`;
            headerHtml = `
                <div style="height:1.6mm;background:${c.primary};margin:-12mm -12mm 4mm -12mm;"></div>
                <div style="display:flex;justify-content:space-between;align-items:flex-start;">
                    <div>${companyBlock}</div>
                    <div style="text-align:right;">
                        <div style="font-size:${isCompact ? 17 : 21}pt;font-weight:800;color:${c.primary};letter-spacing:.6mm;">${title}</div>
                        <div style="font-size:${isCompact ? 8 : 9}pt;color:#4B5563;margin-top:1mm;">Nº ${isBudget ? 'Presupuesto' : 'Factura'}: <b>${this.esc(numero || '-')}</b></div>
                        <div style="font-size:${isCompact ? 8 : 9}pt;color:#4B5563;">Fecha: ${this.esc(this.fmtDate(fecha))}</div>
                    </div>
                </div>`;
        } else if (isMinimal) {
            headerHtml = `
                <div style="display:flex;justify-content:space-between;align-items:center;">
                    <div>${logo ? `<img src="${logo}" style="height:${logoH};max-width:50mm;object-fit:contain;">` : `<div style="font-size:13pt;font-weight:800;color:${c.primary};">${this.esc(company.empresa)}</div>`}</div>
                    <div style="text-align:right;">
                        <div style="font-size:16pt;font-weight:800;color:${c.primary};letter-spacing:.4mm;">${title}</div>
                        <div style="font-size:8.5pt;font-weight:700;color:${c.primary};">Nº ${isBudget ? 'Presupuesto' : 'Factura'}: ${this.esc(numero || '-')}</div>
                        <div style="font-size:7.5pt;color:#777;">Fecha: ${this.esc(this.fmtDate(fecha))}</div>
                    </div>
                </div>
                <div style="border-top:1px solid ${c.border};margin:3mm 0;"></div>`;
        } else {
            const bandBg = isTech ? '#12161E' : '#0E5659';
            const subColor = isTech ? '#00C8E6' : '#D8EAEA';
            headerHtml = `
                <div style="background:${bandBg};color:#fff;margin:-12mm -12mm 4mm -12mm;padding:4mm 12mm;display:flex;justify-content:space-between;align-items:center;">
                    <div style="display:flex;align-items:center;gap:3mm;">
                        ${logo ? `<img src="${logo}" style="height:14mm;max-width:42mm;object-fit:contain;background:#fff;border-radius:1mm;padding:.5mm;">` : ''}
                        <div style="font-size:11.5pt;font-weight:800;letter-spacing:.2mm;">${this.esc(company.empresa)}</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-size:15pt;font-weight:800;letter-spacing:.5mm;">${title}</div>
                        <div style="font-size:7.5pt;font-weight:700;color:${subColor};">Nº ${isBudget ? 'Presupuesto' : 'Factura'}: ${this.esc(numero || '-')}</div>
                        <div style="font-size:7pt;color:${subColor};">Fecha: ${this.esc(this.fmtDate(fecha))}</div>
                    </div>
                </div>`;
        }

        const cardStyle = `background:${model === 'TECH' ? c.soft : (isMinimal ? 'transparent' : c.soft)};color:${isTech ? '#fff' : '#111'};padding:${padCard};border-radius:${isMinimal ? '0' : (isCompact ? '1.2mm' : '2.4mm')};`;
        const cardStyleClient = `background:${model === 'TECH' ? c.soft : (isMinimal ? 'transparent' : c.client)};color:${isTech ? '#fff' : '#111'};padding:${padCard};border-radius:${isMinimal ? '0' : (isCompact ? '1.2mm' : '2.4mm')};`;
        const labelColor = isMinimal ? c.primary : (isTech ? '#00E5FF' : (isBand ? c.primary : c.primary));
        const mutedColor = isTech ? '#B0B7C3' : '#4B5563';

        const infoHtml = `
            <div style="display:flex;gap:4mm;margin-bottom:4mm;">
                <div style="flex:1;${cardStyle};${isMinimal ? 'border-top:1px solid #D0D0D0;padding-left:0;' : ''}">
                    <div style="font-size:${isCompact ? 7.5 : 8.5}pt;font-weight:800;color:${labelColor};text-transform:uppercase;margin-bottom:1.2mm;">${isMinimal ? 'EMISOR' : 'EMISOR'}</div>
                    ${isMinimal ? '<div style="border-top:1px solid #D0D0D0;margin-bottom:1.5mm;"></div>' : ''}
                    <div style="font-size:${isCompact ? 8.5 : 10}pt;font-weight:800;margin-bottom:1mm;color:${isTech ? '#fff' : '#111'};">${this.esc(company.titular || company.empresa)}</div>
                    ${company.titular && company.titular !== company.empresa && model !== 'COMPACT' && model !== 'MINIMAL' ? `<div style="font-size:8pt;color:${mutedColor};">Titular: ${this.esc(company.titular)}</div>` : ''}
                    <div style="font-size:8pt;color:${mutedColor};line-height:1.45;">${this.esc(company.addressFull || company.direccion || '-')}</div>
                    <div style="font-size:8pt;color:${mutedColor};">NIF/CIF: ${this.esc(company.cif || '-')}</div>
                    ${emisorIae ? `<div style="font-size:8pt;color:${mutedColor};">${emisorIae.replace(/<[^>]+>/g, '')}</div>` : ''}
                    <div style="font-size:8pt;color:${mutedColor};">Tel: ${this.esc(company.telefono || '-')}</div>
                </div>
                <div style="flex:1;${cardStyleClient};${isMinimal ? 'border-top:1px solid #D0D0D0;padding-left:0;' : ''}">
                    <div style="font-size:${isCompact ? 7.5 : 8.5}pt;font-weight:800;color:${labelColor};text-transform:uppercase;margin-bottom:1.2mm;">CLIENTE</div>
                    ${isMinimal ? '<div style="border-top:1px solid #D0D0D0;margin-bottom:1.5mm;"></div>' : ''}
                    <div style="font-size:${isCompact ? 8.5 : 10}pt;font-weight:800;margin-bottom:1mm;color:${isTech ? '#fff' : '#111'};">${this.esc(cName)}</div>
                    <div style="font-size:8pt;color:${isTech ? '#B0B7C3' : mutedColor};">DNI/NIF: ${this.esc(cliente?.dni || '---')}</div>
                    <div style="font-size:8pt;color:${isTech ? '#B0B7C3' : mutedColor};">Dirección: ${this.esc(clientDir || '---')}</div>
                    <div style="font-size:8pt;color:${isTech ? '#B0B7C3' : mutedColor};">Tel: ${this.esc(cliente?.telefono || '---')}</div>
                    ${cliente?.email ? `<div style="font-size:8pt;color:${isTech ? '#B0B7C3' : mutedColor};">Email: ${this.esc(cliente.email)}</div>` : ''}
                </div>
            </div>`;

        const tableHtml = `
            <table style="width:100%;border-collapse:collapse;font-size:${baseFont}pt;margin-bottom:2mm;">
                <thead>
                    <tr style="background:${model === 'TECH' ? '#12161E' : (isMinimal ? '#fff' : c.primary)};color:${model === 'TECH' ? '#fff' : (isMinimal ? c.primary : (isBand || model === 'MODERN' || isCompact ? '#fff' : c.headerText))};">
                        <th style="text-align:left;padding:${isCompact ? '1.7mm 1.5mm' : '2.4mm 2mm'};border-top:${isMinimal ? `1px solid ${c.border}` : 'none'};border-bottom:${isMinimal ? `1px solid ${c.border}` : 'none'};">CONCEPTO</th>
                        <th style="width:14mm;text-align:center;padding:${isCompact ? '1.7mm 1.5mm' : '2.4mm 2mm'};border-top:${isMinimal ? `1px solid ${c.border}` : 'none'};border-bottom:${isMinimal ? `1px solid ${c.border}` : 'none'};">CANT.</th>
                        <th style="width:27mm;text-align:right;padding:${isCompact ? '1.7mm 1.5mm' : '2.4mm 2mm'};border-top:${isMinimal ? `1px solid ${c.border}` : 'none'};border-bottom:${isMinimal ? `1px solid ${c.border}` : 'none'};">PRECIO UND.</th>
                        <th style="width:28mm;text-align:right;padding:${isCompact ? '1.7mm 1.5mm' : '2.4mm 2mm'};border-top:${isMinimal ? `1px solid ${c.border}` : 'none'};border-bottom:${isMinimal ? `1px solid ${c.border}` : 'none'};">TOTAL</th>
                    </tr>
                </thead>
                <tbody>${itemsRows}</tbody>
            </table>`;

        const notesHtml = notas ? `
            <div style="margin-top:4mm;padding:${isMinimal ? '0' : padCard};background:${isMinimal ? 'transparent' : (isTech ? '#1A1F2A' : c.soft)};border-radius:${isMinimal ? '0' : '2mm'};color:${isTech ? '#fff' : '#111'};">
                <div style="font-size:${isCompact ? 7.5 : 8.5}pt;font-weight:800;color:${labelColor};">NOTAS</div>
                <div style="font-size:8.2pt;white-space:pre-wrap;margin-top:1mm;color:${mutedColor};">${this.esc(notas)}</div>
            </div>` : '';

        const style = `
            <style>
                ${this.baseCss()}
                .ap-invoice { width:210mm; min-height:297mm; padding:12mm; font-size:9.5pt; position:relative; }
                .ap-invoice .ap-footer-thanks { text-align:center; margin-top:4mm; color:${isTech ? '#B0B7C3' : '#9CA3AF'}; font-size:8pt; }
            </style>`;

        return `${style}
        <div class="ap-doc ap-invoice ap-model-${model}">
            ${headerHtml}
            ${vfTopHtml}
            ${infoHtml}
            ${tableHtml}
            ${totalsHtml}
            ${notesHtml}
            ${legalFooter}
            <div class="ap-footer-thanks">¡Gracias por su visita!</div>
        </div>`;
    }

    // ============================================================
    // RECIBO / TICKET 80 mm — equivalente InvoicePdfGenerator.generateTicket
    // ============================================================
    async invoiceReceipt(factura, cliente, company, opts = {}) {
        const sym = factura.monedaSimbolo || factura.moneda_simbolo || company.currencySymbol || '€';
        const items = this.normalizeItems(factura);
        const total = Number(factura.total ?? 0);
        let base = Number(factura.baseImponible ?? factura.subtotal ?? factura.base_imponible ?? 0);
        const iva = Number(factura.iva ?? 0);
        const pctIva = Number(factura.porcentajeIVA ?? factura.impuestos ?? factura.porcentaje_iva ?? 21);
        if (!base && total) base = total - iva;
        const numero = factura.numero || factura.numeroFactura || factura.numero_factura || '';
        const fecha = factura.fecha || factura.fecha_emision || factura.fecha_creacion;
        const displayNumero = numero || `TKT-${String(new Date().getFullYear()).slice(-2)}-${String(factura.id || '0000').slice(0, 4).toUpperCase()}`;
        const taxName1 = factura.tax_label || company.taxName1 || 'IVA';
        const vfBlock = await this.getVerifactuBlock(factura, company, opts);
        const vfReceiptHtml = this.verifactuBlockHtml(vfBlock, { sizeMm: 32, prefixPt: 7, legendPt: 6.4, margin: '2mm 0 2mm 0' });
        const logo = company.logo || '';
        const logoH = company.logoSize === 'large' ? '18mm' : (company.logoSize === 'medium' ? '14mm' : '11mm');
        const pagosHtml = (() => {
            const entries = [];
            if (factura.metodo_pago && Number(total) !== 0) {
                const labelMap = { efectivo: 'Efectivo', cash: 'Efectivo', tarjeta: 'Tarjeta', card: 'Tarjeta', bizum: 'Bizum', transferencia: 'Transferencia' };
                entries.push([labelMap[String(factura.metodo_pago).toLowerCase()] || factura.metodo_pago, total]);
            }
            if (!entries.length) return '';
            return `<div style="margin-top:4mm;border-top:1px solid #d1d5db;padding-top:2mm;">
                <div style="font-size:8pt;font-weight:700;margin-bottom:1.5mm;">MÉTODOS DE PAGO</div>
                ${entries.map(([k, v]) => `<div class="ap-row" style="font-size:8pt;margin:1mm 0;"><span>${this.esc(k)}</span><span>${this.money(v, sym)}</span></div>`).join('')}
            </div>`;
        })();

        const itemsHtml = items.map(it => `
            <tr>
                <td style="text-align:left;padding:1.6mm 0;font-size:8.5pt;vertical-align:top;">${it.cantidad > 1 ? `${it.cantidad}x ` : ''}${this.esc(String(it.concepto).slice(0, 35))}</td>
                <td style="text-align:right;padding:1.6mm 0;font-size:8.5pt;vertical-align:top;white-space:nowrap;">${this.money(it.total, sym)}</td>
            </tr>`).join('');

        const rawLines = [];
        rawLines.push(company.empresa.toUpperCase());
        if (company.titular && company.titular !== company.empresa) rawLines.push(`Titular: ${company.titular}`);
        if (company.addressFull) rawLines.push(company.addressFull);
        if (company.telefono) rawLines.push(`Tel: ${company.telefono}`);
        if (company.cif) rawLines.push(`NIF/CIF: ${company.cif}`);
        rawLines.push('--------------------------------');
        rawLines.push('TICKET DE VENTA');
        rawLines.push(`Nº: ${displayNumero}`);
        rawLines.push(`Fecha: ${this.fmtDateTime(fecha)}`);
        rawLines.push('--------------------------------');
        rawLines.push('CONCEPTO                 TOTAL');
        items.forEach(it => {
            rawLines.push(`${it.cantidad > 1 ? it.cantidad + 'x ' : ''}${String(it.concepto).slice(0, 24)}`);
            rawLines.push(`  ${this.money(it.total, sym)}`);
        });
        rawLines.push('--------------------------------');
        rawLines.push(`Base Imponible: ${this.money(base, sym)}`);
        rawLines.push(`${taxName1} (${String(pctIva).replace(/\.0+$/, '')}%): ${this.money(iva, sym)}`);
        rawLines.push('================================');
        rawLines.push(`TOTAL: ${this.money(total, sym)}`);
        rawLines.push('================================');
        if (factura.metodo_pago) rawLines.push(`Pago: ${factura.metodo_pago}`);
        if (vfBlock) {
            rawLines.push('QR tributario:');
            rawLines.push(vfBlock.url);
            if (vfBlock.leyenda) rawLines.push(vfBlock.leyenda);
        }
        rawLines.push('¡Gracias por su visita!');

        return `
        <style>${this.baseCss()}</style>
        <div class="ap-doc ap-receipt android-print" style="width:80mm;padding:3mm;font-size:8.5pt;">
            <div class="ap-center" style="margin-bottom:2mm;">
                ${logo ? `<img src="${logo}" style="height:${logoH};max-width:45mm;object-fit:contain;display:block;margin:0 auto 1.5mm;">` : `<div style="font-size:11pt;font-weight:800;">${this.esc(company.empresa.toUpperCase())}</div>`}
                ${company.titular && company.titular !== company.empresa ? `<div style="font-size:7.5pt;font-weight:700;">Titular: ${this.esc(company.titular)}</div>` : ''}
                ${company.addressFull ? `<div style="font-size:7.5pt;">${this.esc(company.addressFull)}</div>` : ''}
                ${company.telefono ? `<div style="font-size:7.5pt;">Tel: ${this.esc(company.telefono)}</div>` : ''}
                ${company.cif ? `<div style="font-size:7.5pt;">NIF/CIF: ${this.esc(company.cif)}</div>` : ''}
            </div>
            <div class="ap-line"></div>
            ${vfReceiptHtml}
            <div style="font-size:8.5pt;font-weight:700;margin:1.5mm 0 1mm;">TICKET DE VENTA</div>
            <div style="font-size:7.5pt;">Nº: ${this.esc(displayNumero)}</div>
            <div style="font-size:7.5pt;margin-bottom:2mm;">Fecha: ${this.esc(this.fmtDateTime(fecha))}</div>
            <div class="ap-line"></div>
            <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
                <thead><tr><th style="text-align:left;font-size:7.5pt;padding-bottom:1mm;">CONCEPTO</th><th style="text-align:right;font-size:7.5pt;padding-bottom:1mm;width:24mm;">TOTAL</th></tr></thead>
                <tbody>${itemsHtml}</tbody>
            </table>
            <div class="ap-line" style="margin-top:2mm;"></div>
            <div class="ap-row" style="font-size:7.5pt;margin:1mm 0;"><span>Base Imponible:</span><span>${this.money(base, sym)}</span></div>
            <div class="ap-row" style="font-size:7.5pt;margin:1mm 0;"><span>${this.esc(taxName1)} (${String(pctIva).replace(/\.0+$/, '')}%):</span><span>${this.money(iva, sym)}</span></div>
            <div class="ap-dline"></div>
            <div class="ap-row" style="font-size:11pt;font-weight:800;margin:1.5mm 0;"><span>TOTAL:</span><span>${this.money(total, sym)}</span></div>
            <div class="ap-dline"></div>
            ${pagosHtml}
            <div class="ap-center" style="font-size:8pt;margin-top:3mm;">¡Gracias por su visita!</div>
            <script type="text/plain" class="raw-ticket">${this.esc(rawLines.join('\n'))}</script>
        </div>`;
    }

    // ============================================================
    // ETIQUETA DE STOCK 60x40 mm — equivalente LabelGenerator.generateStockLabel
    // ============================================================
    async stockLabel(item, branchName = 'ReparApp', currencySymbol = '€') {
        const barcode = item.sku || item.barcode || item.id || '';
        const qrUrl = await this.qr(barcode, 150);
        const price = Number(item.price ?? item.precioVenta ?? item.precio_venta ?? 0);
        const priceText = `${price.toFixed(2)}${currencySymbol}`;
        const raw = [
            String(item.name || item.nombre || '').slice(0, 28),
            item.category ? String(item.category).toUpperCase() : '',
            `SKU: ${barcode}`,
            `PRECIO: ${priceText}`,
            branchName
        ].filter(Boolean).join('\n');
        return `
        <style>${this.baseCss()}</style>
        <div class="ap-doc ap-stock-label android-print" style="width:60mm;height:40mm;padding:2mm;display:flex;gap:2mm;overflow:hidden;">
            <div style="width:22mm;height:22mm;margin-top:5mm;flex-shrink:0;">
                ${qrUrl ? `<img src="${qrUrl}" style="width:22mm;height:22mm;display:block;">` : ''}
            </div>
            <div style="flex:1;min-width:0;display:flex;flex-direction:column;justify-content:space-between;padding:1mm 0;">
                <div>
                    <div style="font-size:9pt;font-weight:800;line-height:1.15;max-height:8.5mm;overflow:hidden;">${this.esc(item.name || item.nombre || '')}</div>
                    ${item.category ? `<div style="font-size:5.5pt;color:#666;margin-top:.6mm;text-transform:uppercase;">${this.esc(String(item.category).slice(0, 22))}</div>` : ''}
                    <div style="font-size:6.2pt;margin-top:.8mm;color:#111;">SKU: ${this.esc(String(barcode).slice(0, 20))}</div>
                </div>
                <div style="text-align:right;font-size:12pt;font-weight:800;line-height:1;">${this.esc(priceText)}</div>
                <div style="font-size:5.5pt;color:#777;font-weight:700;">${this.esc(String(branchName || '').slice(0, 24))}</div>
            </div>
            <script type="text/plain" class="raw-ticket">${this.esc(raw)}</script>
        </div>`;
    }

    // ============================================================
    // REPARACIONES — equivalentes LabelGenerator
    // ============================================================
    async repairData(rep, cliente, company) {
        const cName = this.clientName(cliente);
        const repId = rep.id || '';
        const shortId = repId.length > 8 ? repId.slice(0, 8).toUpperCase() : repId.toUpperCase();
        const deviceModel = `${rep.marca || ''} ${rep.modelo || ''}`.trim() || rep.dispositivo || rep.tipoDispositivo || 'Dispositivo';
        const dateStr = this.fmtDateTime(rep.fecha_creacion || rep.fechaEntrada || rep.fecha_entrada || Date.now());
        const fechaPrevista = rep.fecha_entrega || rep.fechaPrevista ? this.fmtDate(rep.fecha_entrega || rep.fechaPrevista) : '';
        const price = Number(rep.precio ?? rep.precioTotal ?? rep.presupuesto ?? 0) || null;
        const trackingBase = window.TrackingLink ? window.TrackingLink.resolve(await db.getConfig('tracking_url')) : ((await db.getConfig('tracking_url')) || 'https://reparapp-track.pages.dev/track.html');
        const trackingLink = rep.trackingLink || (trackingBase.includes('{id}') ? trackingBase.replace('{id}', repId) : `${trackingBase.replace(/\/+$/, '')}?id=${repId}`);
        const problem = `${rep.problema || rep.descripcion || ''}${rep.solucion ? `\nSOLUCIÓN: ${rep.solucion}` : ''}`;
        const password = rep.contrasena || rep.pin || rep.password || rep.patron || '';
        const imei = rep.imei || rep.imeiSerial || rep.imei_serial || rep.serial || '';
        const qrUrl = await this.qr(trackingLink || `REP:${repId}`, 160);
        const accessories = (() => {
            const a = rep.accesoriosEntregados || rep.accesorios_entregados || rep.accesorios;
            if (!a) return '';
            if (typeof a === 'string') {
                try {
                    const obj = JSON.parse(a);
                    const keys = Object.keys(obj).filter(k => k !== 'otros' && obj[k]).map(k => k.charAt(0).toUpperCase() + k.slice(1));
                    const otros = obj.otros ? ` Otros: ${obj.otros}` : '';
                    return (keys.length ? `✅ ${keys.join(', ')}` : '') + otros;
                } catch (_) { return a; }
            }
            if (Array.isArray(a)) return a.join(', ');
            if (typeof a === 'object') {
                const keys = Object.keys(a).filter(k => k !== 'otros' && a[k]).map(k => k.charAt(0).toUpperCase() + k.slice(1));
                const otros = a.otros ? ` Otros: ${a.otros}` : '';
                return (keys.length ? `✅ ${keys.join(', ')}` : '') + otros;
            }
            return '';
        })();
        return { cName, shortId, deviceModel, dateStr, fechaPrevista, price, trackingLink, qrUrl, problem, password, imei, accessories, number: rep.numero_reparacion || rep.numeroReparacion || shortId, repId };
    }

    async repairReceipt(rep, cliente, company) {
        const d = await this.repairData(rep, cliente, company);
        const sym = company.currencySymbol || '€';
        const priceText = d.price && d.price > 0 ? this.money(d.price, sym) : 'A Consultar';
        const raw = [
            company.empresa.toUpperCase(),
            company.addressFull || '', company.telefono ? `Tel: ${company.telefono}` : '',
            company.cif ? `NIF/CIF: ${company.cif}` : '',
            '--------------------------------',
            `RESGUARDO: ${d.shortId}`,
            `Fecha: ${d.dateStr}`,
            `Cliente: ${d.cName}`,
            cliente?.dni ? `DNI: ${cliente.dni}` : '',
            cliente?.telefono ? `Tel: ${cliente.telefono}` : '',
            '--------------------------------',
            'DISPOSITIVO',
            d.deviceModel,
            d.imei ? `IMEI: ${d.imei}` : '',
            '--------------------------------',
            'PROBLEMA REPORTADO',
            d.problem,
            '--------------------------------',
            'PRESUPUESTO ESTIMADO',
            priceText,
            d.fechaPrevista ? `Fecha Prevista: ${d.fechaPrevista}` : '',
            '--------------------------------',
            'ESCANEE PARA CONSULTAR ESTADO',
            d.trackingLink,
            'IMPORTANTE: Presente este resguardo para retirar el equipo.',
            'Garantía de 3 meses. Gastos de almacenaje tras 30 días (1€/día).'
        ].filter(Boolean).join('\n');
        return `
        <style>${this.baseCss()}</style>
        <div class="ap-doc ap-repair-receipt android-print" style="width:80mm;padding:3mm;font-size:8.3pt;">
            <div class="ap-center">
                <div style="font-size:12pt;font-weight:800;">${this.esc(company.empresa.toUpperCase().slice(0, 25))}</div>
                <div style="font-size:7.5pt;color:#444;margin-top:1mm;">${this.esc((company.addressFull || '').slice(0, 40))}</div>
                <div style="font-size:7.5pt;color:#444;">${this.esc((company.telefono || '').slice(0, 40))}</div>
                ${company.cif ? `<div style="font-size:7.5pt;color:#444;">NIF/CIF: ${this.esc(company.cif)}</div>` : ''}
            </div>
            <div class="ap-dline"></div>
            <div class="ap-center" style="background:#f0f0f0;border-radius:1mm;padding:2mm;margin:2mm 0;font-size:10.5pt;font-weight:800;">RESGUARDO: ${this.esc(d.shortId)}</div>
            <div class="ap-row" style="font-size:7.8pt;margin:1mm 0;"><span style="font-weight:700;color:#374151;">Fecha:</span><span>${this.esc(d.dateStr)}</span></div>
            <div class="ap-row" style="font-size:7.8pt;margin:1mm 0;"><span style="font-weight:700;color:#374151;">Cliente:</span><span style="text-align:right;max-width:48mm;">${this.esc(d.cName)}</span></div>
            <div class="ap-row" style="font-size:7.8pt;margin:1mm 0;"><span style="font-weight:700;color:#374151;">DNI:</span><span>${this.esc(cliente?.dni || '-')}</span></div>
            ${cliente?.telefono ? `<div class="ap-row" style="font-size:7.8pt;margin:1mm 0;"><span style="font-weight:700;color:#374151;">Tel:</span><span>${this.esc(cliente.telefono)}</span></div>` : ''}
            ${cliente?.direccion ? `<div class="ap-row" style="font-size:7.8pt;margin:1mm 0;"><span style="font-weight:700;color:#374151;">Dirección:</span><span style="text-align:right;max-width:42mm;">${this.esc(String(cliente.direccion).slice(0, 30))}</span></div>` : ''}
            <div style="margin-top:2.5mm;font-size:7.5pt;font-weight:800;color:#6b7280;text-transform:uppercase;">DISPOSITIVO</div>
            <div style="border-top:1px solid #e5e7eb;margin:1mm 0 1.5mm;"></div>
            <div style="font-size:10pt;font-weight:700;">${this.esc(d.deviceModel)}</div>
            ${d.imei ? `<div style="font-size:7.5pt;margin-top:1mm;">IMEI: ${this.esc(d.imei)}</div>` : ''}
            <div style="margin-top:2.5mm;font-size:7.5pt;font-weight:800;color:#6b7280;text-transform:uppercase;">PROBLEMA REPORTADO</div>
            <div style="border-top:1px solid #e5e7eb;margin:1mm 0 1.5mm;"></div>
            <div style="font-size:8.5pt;white-space:pre-wrap;">${this.esc(d.problem)}</div>
            <div class="ap-dline" style="margin-top:3mm;"></div>
            <div style="text-align:right;font-size:7.5pt;color:#374151;">PRESUPUESTO ESTIMADO</div>
            <div style="text-align:right;font-size:14pt;font-weight:800;">${this.esc(priceText)}</div>
            ${d.fechaPrevista ? `<div style="text-align:right;font-size:7.5pt;color:#374151;margin-top:1mm;">Fecha Prevista: ${this.esc(d.fechaPrevista)}</div>` : ''}
            <div class="ap-center" style="margin-top:3mm;font-size:8pt;">ESCANEE PARA CONSULTAR ESTADO</div>
            ${d.qrUrl ? `<div class="ap-center" style="margin-top:1.5mm;"><img src="${d.qrUrl}" style="width:38mm;height:38mm;"></div>` : ''}
            <div style="font-size:6.5pt;color:#4b5563;margin-top:3mm;line-height:1.4;">IMPORTANTE: Presente este resguardo para retirar el equipo. Garantía de 3 meses en la reparación. Gastos de almacenaje tras 30 días (1€/día).</div>
            <script type="text/plain" class="raw-ticket">${this.esc(raw)}</script>
        </div>`;
    }

    async repairSticker(rep, cliente, company) {
        const d = await this.repairData(rep, cliente, company);
        const sym = company.currencySymbol || '€';
        const problemParts = String(d.problem || '').split('\n');
        const clientProblem = problemParts[0] || '';
        const hwFailure = problemParts.slice(1).join(' ').replace(/FALLO:?/g, '').trim();
        const raw = [
            `${d.shortId}  ${d.cName}`,
            cliente?.telefono || '',
            d.deviceModel,
            clientProblem ? `PROBLEMA: ${clientProblem}` : '',
            hwFailure ? `FALLO: ${hwFailure}` : '',
            d.password ? `PIN/PATRÓN: ${d.password}` : '',
            d.price ? `PRECIO: ${this.money(d.price, sym)}` : ''
        ].filter(Boolean).join('\n');
        return `
        <style>${this.baseCss()}</style>
        <div class="ap-doc ap-repair-sticker android-print" style="width:60mm;height:40mm;padding:2mm;display:flex;gap:2mm;overflow:hidden;">
            <div style="width:19mm;height:19mm;margin-top:8mm;flex-shrink:0;">
                ${d.qrUrl ? `<img src="${d.qrUrl}" style="width:19mm;height:19mm;display:block;">` : ''}
            </div>
            <div style="flex:1;min-width:0;font-size:6.8pt;line-height:1.25;">
                <div style="font-size:10pt;font-weight:800;">Nº: ${this.esc(d.shortId)}</div>
                <div style="font-size:8pt;font-weight:800;margin-top:.5mm;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;">${this.esc(d.cName)}</div>
                ${cliente?.telefono ? `<div style="font-size:7.5pt;font-weight:700;">${this.esc(cliente.telefono)}</div>` : ''}
                <div style="font-size:8pt;font-weight:800;margin-top:.5mm;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;">${this.esc(d.deviceModel)}</div>
                ${clientProblem ? `<div style="margin-top:.8mm;font-size:6.2pt;"><span style="color:#4b5563;">PROBLEMA:</span> <b>${this.esc(clientProblem.slice(0, 42))}</b></div>` : ''}
                ${hwFailure ? `<div style="margin-top:.6mm;font-size:6.2pt;"><span style="color:#4b5563;">FALLO:</span> <b>${this.esc(hwFailure.slice(0, 42))}</b></div>` : ''}
                ${d.password ? `<div style="margin-top:.6mm;font-size:6.5pt;"><span style="color:#4b5563;">PIN/PATRÓN:</span> <b>${this.esc(String(d.password).slice(0, 36))}</b></div>` : ''}
            </div>
            <script type="text/plain" class="raw-ticket">${this.esc(raw)}</script>
        </div>`;
    }

    async repairMini(rep, cliente, company) {
        const d = await this.repairData(rep, cliente, company);
        const sym = company.currencySymbol || '€';
        const priceText = d.price && d.price > 0 ? this.money(d.price, sym) : 'A Consultar';
        const raw = [
            `RESGUARDO: ${d.shortId}`,
            `Fecha: ${d.dateStr}`,
            `Cliente: ${d.cName}`,
            cliente?.dni ? `DNI: ${cliente.dni}` : '',
            cliente?.telefono ? `Tel: ${cliente.telefono}` : '',
            '--------------------------------',
            'DISPOSITIVO',
            d.deviceModel,
            'PROBLEMA REPORTADO',
            d.problem,
            d.password ? `PIN/Patrón: ${d.password}` : '',
            '--------------------------------',
            `TOTAL: ${priceText}`,
            '--------------------------------',
            d.trackingLink
        ].filter(Boolean).join('\n');
        return `
        <style>${this.baseCss()}</style>
        <div class="ap-doc ap-repair-mini android-print" style="width:58mm;padding:2.5mm;font-size:7.2pt;">
            <div style="border:1.2px solid #111;border-radius:1mm;padding:1.5mm;text-align:center;font-size:8.5pt;font-weight:800;margin-bottom:2.5mm;">RESGUARDO: ${this.esc(d.shortId)}</div>
            <div class="ap-row" style="margin:1mm 0;"><b>Fecha:</b><span>${this.esc(d.dateStr)}</span></div>
            <div class="ap-row" style="margin:1mm 0;"><b>Cliente:</b><span style="text-align:right;max-width:33mm;">${this.esc(String(d.cName).slice(0, 22))}</span></div>
            ${cliente?.dni ? `<div class="ap-row" style="margin:1mm 0;"><b>DNI:</b><span>${this.esc(cliente.dni)}</span></div>` : ''}
            ${cliente?.telefono ? `<div class="ap-row" style="margin:1mm 0;"><b>Tel:</b><span>${this.esc(cliente.telefono)}</span></div>` : ''}
            <div style="border-top:1px solid #111;margin:2mm 0 1.5mm;"></div>
            <div style="font-weight:800;font-size:7.5pt;">DISPOSITIVO</div>
            <div style="font-weight:700;margin:.5mm 0 2mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${this.esc(d.deviceModel)}</div>
            <div style="font-weight:800;font-size:7.5pt;">PROBLEMA REPORTADO</div>
            <div style="margin:.5mm 0 2mm;white-space:pre-wrap;">${this.esc(d.problem)}</div>
            ${d.password ? `<div style="font-weight:800;">PIN / Patrón: <span style="font-weight:700;">${this.esc(String(d.password).slice(0, 25))}</span></div>` : ''}
            <div style="border-top:1px solid #111;margin:2mm 0 1.5mm;"></div>
            <div style="font-weight:800;">TOTAL</div>
            <div style="font-size:11pt;font-weight:800;margin-bottom:2mm;">${this.esc(priceText)}</div>
            ${d.qrUrl ? `<div style="display:flex;justify-content:flex-end;"><img src="${d.qrUrl}" style="width:16mm;height:16mm;"></div>` : ''}
            <script type="text/plain" class="raw-ticket">${this.esc(raw)}</script>
        </div>`;
    }

    async repairA4(rep, cliente, company) {
        const d = await this.repairData(rep, cliente, company);
        const sym = company.currencySymbol || '€';
        const priceText = d.price && d.price > 0 ? this.money(d.price, sym) : 'A Consultar';
        const raw = `ORDEN DE REPARACIÓN Nº: ${d.shortId}\nCliente: ${d.cName}\nDispositivo: ${d.deviceModel}\nFecha: ${d.dateStr}\n${d.problem}\nPresupuesto: ${priceText}`;
        return `
        <style>${this.baseCss()}</style>
        <div class="ap-doc ap-repair-a4 android-print" style="width:210mm;min-height:297mm;padding:17.5mm 17.5mm 14mm;font-size:9.5pt;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;">
                <div>
                    ${company.logo ? `<img src="${company.logo}" style="height:${company.logoSize === 'large' ? 26 : (company.logoSize === 'medium' ? 20 : 15)}mm;max-width:55mm;object-fit:contain;margin-bottom:2mm;display:block;">` : ''}
                    <div style="font-size:17pt;font-weight:800;">${this.esc(company.empresa)}</div>
                    <div style="font-size:8.5pt;color:#374151;margin-top:2mm;">${this.esc(company.addressFull || '')}</div>
                    <div style="font-size:8.5pt;color:#374151;">${this.esc(company.telefono || '')}</div>
                    ${company.cif ? `<div style="font-size:8.5pt;color:#374151;">NIF/CIF: ${this.esc(company.cif)}</div>` : ''}
                </div>
                <div style="text-align:right;">
                    <div style="font-size:15pt;font-weight:800;">ORDEN DE REPARACIÓN</div>
                    <div style="font-size:9pt;margin-top:1.5mm;">Nº: <b>${this.esc(d.shortId)}</b></div>
                    <div style="font-size:9pt;">Fecha: ${this.esc(d.dateStr)}</div>
                </div>
            </div>
            <div style="border-top:1px solid #D1D5DB;margin:7mm 0 5mm;"></div>
            <div style="display:grid;grid-template-columns:36mm 1fr;row-gap:2.5mm;font-size:9pt;">
                <div style="font-weight:700;color:#374151;">CLIENTE</div><div>${this.esc(d.cName)}</div>
                <div style="font-weight:700;color:#374151;">DNI:</div><div>${this.esc(cliente?.dni || 'No disponible')}</div>
                ${cliente?.telefono ? `<div style="font-weight:700;color:#374151;">Tel:</div><div>${this.esc(cliente.telefono)}</div>` : ''}
                ${cliente?.direccion ? `<div style="font-weight:700;color:#374151;">Dirección:</div><div>${this.esc(cliente.direccion)}</div>` : ''}
            </div>
            <div style="border-top:1px solid #D1D5DB;margin:5mm 0;"></div>
            <div style="font-weight:700;color:#374151;font-size:9pt;margin-bottom:2mm;">DISPOSITIVO</div>
            <div style="font-size:11pt;font-weight:700;">${this.esc(d.deviceModel)}</div>
            ${d.imei ? `<div style="font-size:8.5pt;color:#374151;margin-top:1.5mm;">IMEI: ${this.esc(d.imei)}</div>` : ''}
            <div style="font-weight:700;color:#374151;margin-top:8mm;margin-bottom:2mm;">PROBLEMA REPORTADO</div>
            <div style="font-size:10pt;white-space:pre-wrap;line-height:1.5;">${this.esc(d.problem)}</div>
            <div style="margin-top:10mm;display:flex;justify-content:space-between;align-items:flex-start;">
                <div>
                    <div style="font-weight:700;color:#374151;">PRESUPUESTO ESTIMADO</div>
                    <div style="font-size:18pt;font-weight:800;margin-top:2mm;">${this.esc(priceText)}</div>
                    ${d.fechaPrevista ? `<div style="font-size:8.5pt;color:#374151;margin-top:2mm;">Fecha Prevista: ${this.esc(d.fechaPrevista)}</div>` : ''}
                </div>
                ${d.qrUrl ? `<div style="text-align:center;"><img src="${d.qrUrl}" style="width:35mm;height:35mm;"><div style="font-size:7pt;color:#374151;margin-top:1mm;">ESCANEE PARA CONSULTAR ESTADO</div></div>` : ''}
            </div>
            <div style="border-top:1px solid #D1D5DB;margin-top:10mm;padding-top:4mm;font-size:7.5pt;color:#6B7280;line-height:1.5;">IMPORTANTE: Presente este resguardo para retirar el equipo. Garantía de 3 meses en la reparación. Gastos de almacenaje tras 30 días (1€/día).</div>
            <script type="text/plain" class="raw-ticket">${this.esc(raw)}</script>
        </div>`;
    }

    async repairA5(rep, cliente, company) {
        const d = await this.repairData(rep, cliente, company);
        const sym = company.currencySymbol || '€';
        const estStr = d.price && d.price > 0 ? this.money(d.price, sym) : 'A Consultar';
        const maxBudget = Number(rep.presupuesto_maximo_autorizado ?? rep.presupuestoMaximoAutorizado ?? 0);
        const maxStr = maxBudget > 0 ? this.money(maxBudget, sym) : '-';
        const firmaCliente = rep.firmaEntrada || rep.firma_entrada || rep.firmaCliente || rep.firma_cliente || '';
        const firmaTecnico = rep.firmaTecnico || rep.firma_tecnico || '';
        const fotos = [];
        const rawFotos = rep.fotosIniciales || rep.fotos_iniciales || [];
        if (Array.isArray(rawFotos)) {
            rawFotos.slice(0, 3).forEach(f => {
                const src = typeof f === 'string' ? f : (f.dataUrl || f.data || f.url || '');
                if (src && (src.startsWith('data:') || src.startsWith('http') || src.startsWith('blob:'))) fotos.push(src);
            });
        }
        const marcas = [rep.marca, rep.color || rep.colorDispositivo].filter(Boolean).join(' | ');
        const raw = [
            `${company.empresa}  ${d.number}`,
            `Fecha: ${d.dateStr}`,
            `Cliente: ${d.cName}  DNI: ${cliente?.dni || '-'}`,
            cliente?.telefono ? `Tel: ${cliente.telefono}` : '',
            `Dispositivo: ${d.deviceModel} ${d.imei ? 'IMEI: ' + d.imei : ''}`,
            `Problema: ${d.problem}`,
            d.accessories ? `Accesorios: ${d.accessories}` : '',
            `Presupuesto Estimado: ${estStr} | Presupuesto Máximo: ${maxStr}`,
            d.fechaPrevista ? `Fecha Prevista: ${d.fechaPrevista}` : '',
            'Firma Cliente: ______________  Firma Técnico: ______________'
        ].filter(Boolean).join('\n');
        return `
        <style>${this.baseCss()}</style>
        <div class="ap-doc ap-repair-a5 android-print" style="width:210mm;height:148mm;padding:8mm;font-size:7.8pt;overflow:hidden;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;">
                <div>
                    <div style="font-size:11pt;font-weight:800;">${this.esc(company.empresa)}</div>
                    <div style="font-size:6.5pt;color:#374151;">${this.esc(company.addressFull || '')}</div>
                    <div style="font-size:6.5pt;color:#374151;">${this.esc(company.telefono || '')}</div>
                    ${company.cif ? `<div style="font-size:6.5pt;color:#374151;">NIF/CIF: ${this.esc(company.cif)}</div>` : ''}
                </div>
                <div style="text-align:right;">
                    <div style="font-size:13pt;font-weight:800;">${this.esc(d.number)}</div>
                    <div style="font-size:6.5pt;color:#374151;">${this.esc(d.dateStr)}</div>
                </div>
            </div>
            <div style="border-top:1px solid #D1D5DB;margin:3mm 0;"></div>
            <div style="display:flex;gap:6mm;">
                <div style="flex:1;">
                    <div style="font-size:7.5pt;font-weight:800;color:#374151;">CLIENTE</div>
                    <div style="margin:.7mm 0;font-size:7.5pt;">${this.esc(d.cName)}</div>
                    <div style="font-weight:700;color:#374151;">DNI: ${this.esc(cliente?.dni || '-')}</div>
                    ${cliente?.telefono ? `<div style="margin:.5mm 0;">Tel: ${this.esc(cliente.telefono)}</div>` : ''}
                    ${cliente?.direccion ? `<div style="margin:.5mm 0;">Dirección: ${this.esc(String(cliente.direccion).slice(0, 45))}</div>` : ''}
                    <div style="font-size:7.5pt;font-weight:800;color:#374151;margin-top:2mm;">DISPOSITIVO</div>
                    <div style="margin:.5mm 0;">${this.esc(d.deviceModel)}</div>
                    ${marcas ? `<div style="color:#374151;">${this.esc(marcas)}</div>` : ''}
                    ${d.imei ? `<div style="color:#374151;">IMEI: ${this.esc(d.imei)}</div>` : ''}
                </div>
                <div style="flex:1;">
                    <div style="font-size:7.5pt;font-weight:800;color:#374151;">PROBLEMA REPORTADO</div>
                    <div style="font-size:6.5pt;white-space:pre-wrap;margin:.7mm 0;line-height:1.35;">${this.esc(d.problem)}</div>
                    ${d.accessories ? `<div style="font-size:7pt;font-weight:800;color:#374151;margin-top:1mm;">Accesorios</div><div style="font-size:6.5pt;margin-top:.3mm;">${this.esc(d.accessories)}</div>` : ''}
                </div>
            </div>
            <div style="border-top:1px solid #D1D5DB;margin:3mm 0 2mm;"></div>
            <div style="display:flex;gap:6mm;font-size:6.8pt;color:#374151;">
                <div style="flex:1;">PRESUPUESTO ESTIMADO: <b style="color:#111;">${this.esc(estStr)}</b></div>
                <div style="flex:1;">Presupuesto Máximo: <b style="color:#111;">${this.esc(maxStr)}</b></div>
            </div>
            ${d.fechaPrevista ? `<div style="font-size:6.8pt;color:#374151;margin-top:1mm;">Fecha Prevista: <b style="color:#111;">${this.esc(d.fechaPrevista)}</b></div>` : ''}
            <div style="border-top:1px solid #D1D5DB;margin:3mm 0 2mm;"></div>
            <div style="display:flex;gap:6mm;">
                <div style="flex:1;">
                    <div style="font-size:6.5pt;font-weight:700;color:#374151;">Firma del Cliente</div>
                    <div style="height:13mm;border:1px solid #D1D5DB;display:flex;align-items:center;justify-content:center;overflow:hidden;">${firmaCliente ? `<img src="${this.esc(firmaCliente)}" style="max-height:13mm;max-width:100%;">` : ''}</div>
                </div>
                <div style="flex:1;">
                    <div style="font-size:6.5pt;font-weight:700;color:#374151;">Firma del Técnico</div>
                    <div style="height:13mm;border:1px solid #D1D5DB;display:flex;align-items:center;justify-content:center;overflow:hidden;">${firmaTecnico ? `<img src="${this.esc(firmaTecnico)}" style="max-height:13mm;max-width:100%;">` : ''}</div>
                </div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-top:3mm;">
                <div style="display:flex;gap:2mm;">
                    ${fotos.map(src => `<img src="${this.esc(src)}" style="width:12mm;height:12mm;object-fit:cover;border:1px solid #D1D5DB;">`).join('')}
                </div>
                ${d.qrUrl ? `<div style="text-align:center;"><img src="${d.qrUrl}" style="width:14mm;height:14mm;"><div style="font-size:5pt;color:#4b5563;">ESCANEE PARA CONSULTAR ESTADO</div></div>` : ''}
            </div>
            <div style="border-top:1px solid #D1D5DB;margin-top:2.5mm;padding-top:1.5mm;font-size:5.5pt;color:#6B7280;">Garantia 3 meses (pieza/mano obra). No cubre liquidos/impactos/terceros. No responsables de datos. Retencion dominio hasta pago. Abandono 3 meses.</div>
            <script type="text/plain" class="raw-ticket">${this.esc(raw)}</script>
        </div>`;
    }

    // ============================================================
    // VISOR / PDF / IMPRESIÓN
    // ============================================================
    ensurePrintRoot() {
        let root = document.getElementById('ap-print-root');
        if (!root) {
            root = document.createElement('div');
            root.id = 'ap-print-root';
            root.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.82);display:none;overflow:auto;padding:20px;';
            document.body.appendChild(root);
        }
        return root;
    }

    async showPreview(html, title, opts = {}) {
        const root = this.ensurePrintRoot();
        root.innerHTML = `
            <div class="ap-preview-chrome" style="position:sticky;top:0;z-index:5;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 14px;margin-bottom:14px;background:#111827;color:#fff;border-radius:8px;">
                <div style="font-weight:700;font-size:.95rem;">${this.esc(title || 'Vista previa')}</div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button id="ap-btn-print" style="padding:7px 12px;border-radius:6px;border:none;background:#2563eb;color:#fff;cursor:pointer;font-weight:600;">🖨️ Imprimir</button>
                    <button id="ap-btn-pdf" style="padding:7px 12px;border-radius:6px;border:none;background:#059669;color:#fff;cursor:pointer;font-weight:600;">📄 Guardar PDF</button>
                    <button id="ap-btn-close" style="padding:7px 12px;border-radius:6px;border:1px solid #4b5563;background:transparent;color:#fff;cursor:pointer;font-weight:600;">✕ Cerrar</button>
                </div>
            </div>
            <div class="ap-sheet-wrap" style="display:flex;justify-content:center;padding-bottom:30px;">
                <div style="box-shadow:0 8px 35px rgba(0,0,0,.5);background:#fff;max-width:100%;">${html}</div>
            </div>`;
        root.style.display = 'block';
        root.querySelector('#ap-btn-close').onclick = () => this.closePreview();
        root.querySelector('#ap-btn-print').onclick = () => window.print();
        root.querySelector('#ap-btn-pdf').onclick = () => this.savePdfFromHtml(html, opts.filename || 'documento.pdf', opts);
        root.addEventListener('click', (e) => { if (e.target === root) this.closePreview(); }, { once: true });
    }

    closePreview() {
        const root = document.getElementById('ap-print-root');
        if (root) { root.style.display = 'none'; root.innerHTML = ''; }
    }

    async buildPdfBlobFromHtml(html, filename, opts = {}) {
        if (typeof html2pdf === 'undefined') throw new Error('html2pdf no disponible');
        let host = document.getElementById('ap-pdf-host');
        if (!host) {
            host = document.createElement('div');
            host.id = 'ap-pdf-host';
            host.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff;z-index:-1;';
            document.body.appendChild(host);
        }
        host.innerHTML = `<div id="ap-pdf-content">${html}</div>`;
        const doc = host.querySelector('.ap-doc');
        await new Promise(r => setTimeout(r, 180));
        let widthMm = opts.widthMm || 210;
        let heightMm = opts.heightMm || 297;
        let formatName = opts.formatName || 'a4';
        if (!opts.widthMm) {
            if (doc && doc.classList.contains('ap-receipt')) {
                widthMm = 80; heightMm = null; formatName = [80, Math.max(120, Math.ceil(doc.scrollHeight * 0.2646))];
            } else if (doc && doc.classList.contains('ap-repair-receipt')) {
                widthMm = 80; formatName = [80, Math.max(120, Math.ceil(doc.scrollHeight * 0.2646))];
            }
        }
        if (Array.isArray(formatName)) { widthMm = formatName[0]; heightMm = formatName[1]; }
        const opt = {
            margin: 0,
            filename: filename || 'documento.pdf',
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false },
            jsPDF: {
                unit: 'mm',
                format: Array.isArray(formatName) ? formatName : [widthMm, heightMm],
                orientation: Array.isArray(formatName) ? (formatName[0] > formatName[1] ? 'landscape' : 'portrait') : (opts.orientation || 'portrait')
            },
            pagebreak: { mode: ['css', 'legacy'] }
        };
        try {
            let blob = null;
            try {
                const worker = html2pdf().set(opt).from(host.querySelector('#ap-pdf-content')).toContainer();
                await worker.get('container');
                await new Promise(r => setTimeout(r, 50));
                const pdf = await worker.toPdf().get('pdf');
                blob = pdf.output('blob');
            } catch (_) {
                blob = await html2pdf().set(opt).from(host.querySelector('#ap-pdf-content')).outputPdf('blob');
            }
            return blob;
        } finally {
            host.innerHTML = '';
        }
    }

    async savePdfFromHtml(html, filename, opts = {}) {
        if (typeof html2pdf === 'undefined') {
            app.showToast('html2pdf no disponible', 'error');
            return;
        }
        try {
            app.showToast('Generando PDF...', 'info');
            let host = document.getElementById('ap-pdf-host');
            if (!host) {
                host = document.createElement('div');
                host.id = 'ap-pdf-host';
                host.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff;z-index:-1;';
                document.body.appendChild(host);
            }
            host.innerHTML = `<div id="ap-pdf-content">${html}</div>`;
            const doc = host.querySelector('.ap-doc');
            await new Promise(r => setTimeout(r, 150));
            let widthMm = opts.widthMm || 210;
            let heightMm = opts.heightMm || 297;
            let formatName = opts.formatName || 'a4';
            if (!opts.widthMm) {
                if (doc && doc.classList.contains('ap-receipt')) {
                    widthMm = 80; heightMm = null; formatName = [80, Math.max(120, Math.ceil(doc.scrollHeight * 0.2646))];
                } else if (doc && doc.classList.contains('ap-stock-label')) {
                    widthMm = 60; heightMm = 40; formatName = [60, 40];
                } else if (doc && doc.classList.contains('ap-repair-sticker')) {
                    widthMm = 60; heightMm = 40; formatName = [60, 40];
                } else if (doc && doc.classList.contains('ap-repair-mini')) {
                    widthMm = 58; formatName = [58, Math.max(90, Math.ceil(doc.scrollHeight * 0.2646))];
                } else if (doc && doc.classList.contains('ap-repair-receipt')) {
                    widthMm = 80; formatName = [80, Math.max(120, Math.ceil(doc.scrollHeight * 0.2646))];
                } else if (doc && doc.classList.contains('ap-repair-a5')) {
                    widthMm = 210; heightMm = 148; formatName = [210, 148];
                }
            }
            if (Array.isArray(formatName)) {
                widthMm = formatName[0]; heightMm = formatName[1];
            }
            const opt = {
                margin: 0,
                filename: filename,
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false },
                jsPDF: {
                    unit: 'mm',
                    format: Array.isArray(formatName) ? formatName : [widthMm, heightMm],
                    orientation: Array.isArray(formatName) ? (formatName[0] > formatName[1] ? 'landscape' : 'portrait') : (opts.orientation || 'portrait')
                },
                pagebreak: { mode: ['css', 'legacy'] }
            };
            await html2pdf().set(opt).from(host.querySelector('#ap-pdf-content')).save();
            host.innerHTML = '';
            app.showToast('PDF guardado', 'success');
        } catch (e) {
            console.error('Error PDF:', e);
            app.showToast('Error al generar PDF: ' + (e.message || e), 'error');
        }
    }

    // ============================================================
    // DIÁLOGOS DE FORMATO (equivalentes Android)
    // ============================================================
    createModal(id, title, bodyHtml) {
        document.getElementById(id)?.remove();
        const modal = document.createElement('div');
        modal.id = id;
        modal.style.cssText = 'position:fixed;inset:0;z-index:99998;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:18px;';
        modal.innerHTML = `
            <div style="background:var(--bg-card,#1c1c1e);color:var(--text-primary,#fff);border:1px solid var(--border-color,#374151);border-radius:12px;max-width:560px;width:100%;max-height:88vh;overflow:auto;box-shadow:0 20px 60px rgba(0,0,0,.6);">
                <div style="display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid var(--border-color,#374151);">
                    <h3 style="margin:0;font-size:1.05rem;font-weight:700;">${this.esc(title)}</h3>
                    <button type="button" data-ap-close style="background:transparent;border:none;color:var(--text-secondary,#9ca3af);font-size:1.4rem;cursor:pointer;line-height:1;">×</button>
                </div>
                <div style="padding:16px 18px;">${bodyHtml}</div>
            </div>`;
        modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('[data-ap-close]')) modal.remove(); });
        document.body.appendChild(modal);
        return modal;
    }

    _formatRow(label, desc, actionsHtml) {
        return `
            <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border-color,#374151);border-radius:10px;margin-bottom:10px;background:rgba(255,255,255,.02);">
                <div style="flex:1;min-width:0;">
                    <div style="font-weight:700;font-size:.92rem;">${this.esc(label)}</div>
                    <div style="font-size:.75rem;color:var(--text-secondary,#9ca3af);margin-top:2px;">${this.esc(desc)}</div>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">${actionsHtml}</div>
            </div>`;
    }

    async getDocumentPrinterSetting() {
        const raw = String(await db.getConfig('doc_printer_name') ?? '').trim();
        if (raw === '__pdf__') return { mode: 'pdf', printer: '', label: 'PDF' };
        return { mode: 'system', printer: raw, label: raw || 'Predeterminada de Windows' };
    }

    async printDocument(html, opts = {}) {
        const cfg = await this.getDocumentPrinterSetting();
        const widthMm = Number(opts.widthMm) || 210;
        const heightMm = Number(opts.heightMm) || 297;
        const cssPageSize = opts.cssPageSize || `${widthMm}mm ${heightMm}mm`;
        const landscape = opts.landscape != null ? !!opts.landscape : widthMm > heightMm;
        const route = { mode: cfg.mode, printer: cfg.printer || null, label: cfg.label, widthMm, heightMm, cssPageSize, landscape };
        if (opts.dryRun) return { success: true, dryRun: true, route };
        if (cfg.mode === 'pdf') {
            await this.savePdfFromHtml(html, opts.filename || 'Documento.pdf', { ...opts, widthMm, heightMm, formatName: opts.formatName || [widthMm, heightMm] });
            return { success: true, mode: 'pdf', route };
        }
        if (window.api?.printer?.printSystemHtml) {
            const res = await window.api.printer.printSystemHtml(cfg.printer, html, {
                pageSize: { widthMm, heightMm }, cssPageSize, landscape, copies: opts.copies || 1
            });
            if (res && res.success) {
                app.showToast('Documento enviado a ' + cfg.label, 'success');
                return { success: true, mode: 'system', printer: cfg.printer || '', route, result: res };
            }
            app.showToast('No se pudo imprimir en ' + cfg.label + '. ' + ((res && res.error) || 'Revisa la impresora.'), 'warning');
            await this.showPreview(html, 'Vista previa de impresión', opts);
            setTimeout(() => window.print(), 350);
            return { success: false, mode: 'system', printer: cfg.printer || '', route, error: (res && res.error) || 'Error de impresión', fallbackPreview: true };
        }
        await this.showPreview(html, 'Vista previa de impresión', opts);
        setTimeout(() => window.print(), 350);
        return { success: false, error: 'API de impresión no disponible', fallbackPreview: true };
    }

    async openInvoiceDialog(facturaId) {
        const factura = await db.getFactura(facturaId);
        if (!factura) return app.showToast('Factura no encontrada', 'error');
        const cliente = factura.cliente_id ? await db.getCliente(factura.cliente_id) : null;
        const company = await this.loadCompanyData();
        const isTicket = (factura.tipo_documento || '').toUpperCase() === 'T' || String(factura.numero || '').startsWith('T-') || String(factura.numero || '').startsWith('TKT');
        const formats = isTicket
            ? [{ key: 'RECEIPT', label: 'Recibo', desc: '80 x 297 mm' }]
            : [
                { key: 'FACTURA_A4', label: 'Doc A4', desc: '210 x 297 mm' },
                { key: 'RECEIPT', label: 'Recibo', desc: '80 x 297 mm' }
            ];
        const makeRow = (fmt) => {
            const actions = [];
            actions.push(`<button type="button" data-ap-act="preview" data-fmt="${fmt.key}" style="padding:7px 10px;border-radius:6px;border:1px solid #4b5563;background:transparent;color:inherit;cursor:pointer;" title="Ver">👁️</button>`);
            actions.push(`<button type="button" data-ap-act="pdf" data-fmt="${fmt.key}" style="padding:7px 10px;border-radius:6px;border:1px solid #4b5563;background:transparent;color:inherit;cursor:pointer;" title="Guardar PDF">📄</button>`);
            actions.push(`<button type="button" data-ap-act="print" data-fmt="${fmt.key}" style="padding:7px 10px;border-radius:6px;border:none;background:#2563eb;color:#fff;cursor:pointer;" title="Imprimir">🖨️</button>`);
            return this._formatRow(fmt.label, fmt.desc, actions.join(''));
        };
        const modal = this.createModal('ap-invoice-format-modal', 'Imprimir factura', formats.map(makeRow).join('') + `<div style="text-align:center;margin-top:6px;"><button type="button" data-ap-close style="padding:7px 14px;border-radius:6px;border:1px solid #4b5563;background:transparent;color:inherit;cursor:pointer;">Cancelar</button></div>`);
        const build = async (fmtKey) => {
            if (fmtKey === 'RECEIPT') return { html: await this.invoiceReceipt(factura, cliente, company), filename: `Recibo_${factura.numero || factura.id}.pdf`, opts: { widthMm: 80, formatName: [80, 160] } };
            return { html: await this.invoiceA4(factura, cliente, company), filename: `Factura_${factura.numero || factura.id}.pdf`, opts: { widthMm: 210, heightMm: 297, formatName: 'a4' } };
        };
        modal.querySelectorAll('[data-ap-act]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const fmtKey = btn.dataset.fmt;
                const act = btn.dataset.apAct;
                modal.remove();
                try {
                    const doc = await build(fmtKey);
                    if (act === 'preview') await this.showPreview(doc.html, 'Vista previa - ' + doc.filename.replace('.pdf', ''), doc.opts);
                    else if (act === 'pdf') await this.savePdfFromHtml(doc.html, doc.filename, doc.opts);
                    else if (act === 'print') {
                        if (fmtKey === 'RECEIPT') await this.printDirect(doc.html);
                        else await this.printDocument(doc.html, { ...doc.opts, filename: doc.filename });
                    }
                } catch (e) { console.error(e); app.showToast('Error: ' + (e.message || e), 'error'); }
            });
        });
    }

    async openRepairDialog(repId) {
        const rep = (await db.getReparacion(repId)) || (await db.getAllReparaciones())?.find(r => r.id === repId);
        if (!rep) return app.showToast('Reparación no encontrada', 'error');
        const clienteId = rep.cliente_id || rep.clienteId;
        const cliente = clienteId ? await db.getCliente(clienteId) : null;
        const company = await this.loadCompanyData();
        const formats = [
            { key: 'RECEIPT', label: 'Ticket 80 mm', desc: 'Resguardo térmico 80 mm' },
            { key: 'STICKER', label: 'Adhesivo 60 x 40 mm', desc: 'Etiqueta adhesiva de taller' },
            { key: 'MINI_57', label: 'Mini 58 mm', desc: 'Etiqueta térmica 58 mm' },
            { key: 'A4', label: 'A4 210 x 297 mm', desc: 'Orden de reparación A4' },
            { key: 'RESGUARDO_A5', label: 'Resguardo A5 148 x 210 mm', desc: 'Resguardo con firmas y condiciones' }
        ];
        const makeRow = (fmt) => {
            const actions = [
                `<button type="button" data-ap-act="preview" data-fmt="${fmt.key}" style="padding:7px 10px;border-radius:6px;border:1px solid #4b5563;background:transparent;color:inherit;cursor:pointer;" title="Ver PDF">👁️</button>`,
                `<button type="button" data-ap-act="pdf" data-fmt="${fmt.key}" style="padding:7px 10px;border-radius:6px;border:1px solid #4b5563;background:transparent;color:inherit;cursor:pointer;" title="Guardar PDF">📄</button>`,
                `<button type="button" data-ap-act="print" data-fmt="${fmt.key}" style="padding:7px 10px;border-radius:6px;border:none;background:#1b5e20;color:#fff;cursor:pointer;" title="Impresión directa">🖨️</button>`
            ].join('');
            return this._formatRow(fmt.label, fmt.desc, actions);
        };
        const modal = this.createModal('ap-repair-format-modal', 'Formato de Etiqueta', formats.map(makeRow).join('') + `<div style="text-align:center;margin-top:6px;"><button type="button" data-ap-close style="padding:7px 14px;border-radius:6px;border:1px solid #4b5563;background:transparent;color:inherit;cursor:pointer;">Cancelar</button></div>`);
        const build = async (fmtKey) => {
            const short = String(rep.id).slice(0, 8).toUpperCase();
            if (fmtKey === 'STICKER') return { html: await this.repairSticker(rep, cliente, company), filename: `Adhesivo_${short}.pdf`, opts: { widthMm: 60, heightMm: 40, formatName: [60, 40] } };
            if (fmtKey === 'MINI_57') return { html: await this.repairMini(rep, cliente, company), filename: `Mini58_${short}.pdf`, opts: { widthMm: 58, formatName: [58, 130] } };
            if (fmtKey === 'A4') return { html: await this.repairA4(rep, cliente, company), filename: `Orden_${short}.pdf`, opts: { widthMm: 210, heightMm: 297, formatName: 'a4' } };
            if (fmtKey === 'RESGUARDO_A5') return { html: await this.repairA5(rep, cliente, company), filename: `Resguardo_${short}.pdf`, opts: { widthMm: 210, heightMm: 148, formatName: [210, 148] } };
            return { html: await this.repairReceipt(rep, cliente, company), filename: `Resguardo80_${short}.pdf`, opts: { widthMm: 80, formatName: [80, 240] } };
        };
        modal.querySelectorAll('[data-ap-act]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const fmtKey = btn.dataset.fmt;
                const act = btn.dataset.apAct;
                modal.remove();
                try {
                    const doc = await build(fmtKey);
                    if (act === 'preview') await this.showPreview(doc.html, 'Vista previa - ' + doc.filename.replace('.pdf', ''), doc.opts);
                    else if (act === 'pdf') await this.savePdfFromHtml(doc.html, doc.filename, doc.opts);
                    else if (act === 'print') {
                        if (['RECEIPT', 'STICKER', 'MINI_57'].includes(fmtKey)) await this.printDirect(doc.html);
                        else await this.printDocument(doc.html, { ...doc.opts, filename: doc.filename });
                    }
                } catch (e) { console.error(e); app.showToast('Error: ' + (e.message || e), 'error'); }
            });
        });
    }

    async rasterizeToEscPos(html, opts = {}) {
        if (typeof html2canvas === 'undefined') throw new Error('html2canvas no disponible');
        const widthPx = opts.widthPx || 384; // 384 = 58mm, 576 = 80mm (igual que Android)
        let host = document.getElementById('ap-raster-host');
        if (!host) {
            host = document.createElement('div');
            host.id = 'ap-raster-host';
            host.style.cssText = 'position:fixed;left:-10000px;top:0;background:#ffffff;z-index:-1;margin:0;padding:0;';
            document.body.appendChild(host);
        }
        host.innerHTML = html;
        await new Promise(r => setTimeout(r, 120));
        const el = host.querySelector('.ap-doc') || host.firstElementChild;
        if (!el) throw new Error('Documento vacío');
        const naturalW = Math.max(1, el.offsetWidth || el.scrollWidth || 300);
        const scale = widthPx / naturalW;
        const canvas = await html2canvas(el, {
            scale: scale,
            backgroundColor: '#ffffff',
            useCORS: true,
            allowTaint: true,
            logging: false,
            width: naturalW,
            height: Math.max(1, el.scrollHeight),
            windowWidth: Math.max(document.documentElement.clientWidth, naturalW + 50),
            windowHeight: Math.max(document.documentElement.clientHeight, el.scrollHeight + 50)
        });
        const outW = canvas.width;
        const outH = canvas.height;
        const ctx = canvas.getContext('2d');
        const imageData = ctx.getImageData(0, 0, outW, outH).data;
        const bytesPerRow = Math.ceil(outW / 8);
        const bitmap = new Uint8Array(bytesPerRow * outH);
        for (let y = 0; y < outH; y++) {
            for (let x = 0; x < outW; x++) {
                const idx = (y * outW + x) * 4;
                const r = imageData[idx], g = imageData[idx + 1], b = imageData[idx + 2], a = imageData[idx + 3];
                const gray = (r * 0.299 + g * 0.587 + b * 0.114) * (a / 255) + 255 * (1 - a / 255);
                if (gray < 200) {
                    bitmap[y * bytesPerRow + (x >> 3)] |= (0x80 >> (x & 7));
                }
            }
        }
        const out = [];
        // ESC @ (init) + ESC a 0 (left)
        out.push(0x1B, 0x40, 0x1B, 0x61, 0x00);
        // GS v 0 m xL xH yL yH data (raster bit image)
        out.push(0x1D, 0x76, 0x30, 0x00,
            bytesPerRow & 0xFF, (bytesPerRow >> 8) & 0xFF,
            outH & 0xFF, (outH >> 8) & 0xFF);
        for (let i = 0; i < bitmap.length; i++) out.push(bitmap[i]);
        // Feed lines (58mm no cutter)
        for (let i = 0; i < 5; i++) out.push(0x0A);
        const bytes = new Uint8Array(out);
        let binary = '';
        const CHUNK = 0x8000;
        for (let i = 0; i < bytes.length; i += CHUNK) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
        }
        host.innerHTML = '';
        return { base64: btoa(binary), width: outW, height: outH, bytes: bytes.length, bytesPerRow };
    }

    async testPage() {
        const company = await this.loadCompanyData();
        const qrUrl = await this.qr('https://reparapp.es', 140);
        return `
        <style>${this.baseCss()}</style>
        <div class="ap-doc ap-test-page android-print" style="width:80mm;padding:4mm;text-align:center;font-family:Arial;">
            <div style="font-size:13pt;font-weight:800;">${this.esc(company.empresa || 'REPARAPP PREMIUM')}</div>
            <div style="border-top:2px solid #111;margin:2mm 0;"></div>
            <div style="font-size:12pt;font-weight:800;margin:2mm 0;">TEST DE IMPRESIÓN</div>
            <div style="font-size:9pt;margin:1mm 0;">Conexión exitosa!</div>
            <div style="font-size:8.5pt;margin:1mm 0;">Impresora: YHK-1128</div>
            <div style="font-size:8.5pt;margin:1mm 0;">Tipo: Térmica 58mm · Ancho 32 caracteres</div>
            <div style="font-size:8.5pt;margin:1mm 0;">ReparApp Premium · Windows</div>
            <div style="border-top:1px solid #111;margin:2mm 0;"></div>
            ${qrUrl ? `<img src="${qrUrl}" style="width:22mm;height:22mm;">` : ''}
            <div style="font-size:8pt;margin-top:2mm;">¡Impresora funcionando correctamente!</div>
        </div>`;
    }

    async directPrintViaConfig(html, opts = {}) {
        if (window.universalPrinter) {
            const res = await window.universalPrinter.print(html, opts);
            return { handled: true, ...res };
        }
        try {
            const rawConn = await db.getConfig('pos_connection_type') || 'system';
            const conn = window.printer?.normalizeConnectionType ? window.printer.normalizeConnectionType(rawConn) : String(rawConn).toLowerCase();
            const paperType = window.printer?.normalizePaperType ? window.printer.normalizePaperType(await db.getConfig('pos_printer_type') || '58mm') : '58mm';
            const widthPx = paperType === '80mm' ? 576 : 384;
            if (conn === 'bluetooth') {
                let com = window.printer?.normalizeComPort ? window.printer.normalizeComPort(await db.getConfig('pos_printer_com') || '') : String(await db.getConfig('pos_printer_com') || '').toUpperCase();
                if (!com && window.api?.printer?.listComPorts) {
                    const det = await window.api.printer.listComPorts();
                    const bt = (det?.ports || []).find(p => p.bluetooth && p.outgoing) || (det?.ports || []).find(p => p.bluetooth) || (det?.ports || [])[0];
                    if (bt?.port) {
                        com = bt.port;
                        await db.saveConfig('pos_printer_com', com);
                    }
                }
                if (!com) {
                    app.showToast('No hay puerto COM Bluetooth. Empareja la impresora en Windows.', 'error');
                    return { handled: true, success: false, error: 'Sin puerto COM' };
                }
                const baud = parseInt(await db.getConfig('pos_printer_baud') || '9600', 10) || 9600;
                const esc = await this.rasterizeToEscPos(html, { widthPx });
                const res = await window.api.printer.printComBytes(com, esc.base64, baud);
                if (res.success) {
                    console.log('Raster ESC/POS enviado:', { com, baud, width: esc.width, height: esc.height, bytes: esc.bytes });
                    app.showToast(`Ticket enviado a impresora Bluetooth (${com})`, 'success');
                } else {
                    app.showToast('Error de impresión ' + com + ': ' + res.error, 'error');
                }
                return { handled: true, ...res, meta: esc };
            }
            if (conn === 'wifi') {
                const ip = await db.getConfig('pos_printer_ip');
                const port = parseInt(await db.getConfig('pos_printer_port') || '9100', 10) || 9100;
                if (!ip) {
                    app.showToast('Configura la IP de la impresora WiFi', 'error');
                    return { handled: true, success: false, error: 'Sin IP' };
                }
                const esc = await this.rasterizeToEscPos(html, { widthPx });
                const res = await window.api.printer.printWifiBytes(ip, port, esc.base64);
                if (res.success) app.showToast('Ticket enviado a impresora WiFi', 'success');
                else app.showToast('Error WiFi: ' + res.error, 'error');
                return { handled: true, ...res, meta: esc };
            }
            return { handled: false };
        } catch (e) {
            console.error('directPrintViaConfig error:', e);
            app.showToast('Error de impresión: ' + (e.message || e), 'error');
            return { handled: true, success: false, error: e.message };
        }
    }

    async printDirect(html, opts = {}) {
        if (window.universalPrinter) {
            const res = await window.universalPrinter.print(html, opts);
            return !!res.success;
        }
        try {
            const res = await this.directPrintViaConfig(html);
            if (res && res.handled) return res.success;
            // Sistema: usar impresión del navegador/Electron con vista previa
            await this.showPreview(html, 'Vista previa de impresión', {});
            setTimeout(() => window.print(), 300);
            return true;
        } catch (e) {
            app.showToast('Error de impresión: ' + (e.message || e), 'error');
            return false;
        }
    }

    async openStockLabelDialog(itemId) {
        const p = await db.getProduct(itemId) || await db.get('products', itemId);
        if (!p) return app.showToast('Producto no encontrado', 'error');
        let branchName = (await db.getConfig('company_name')) || 'ReparApp';
        try {
            const selectedId = window.sucursalesUI?.getSelectedId ? window.sucursalesUI.getSelectedId() : await db.getConfig('selected_sucursal_id');
            const list = await db.getAllSucursales?.() || [];
            const branch = list.find(s => s.id === selectedId);
            if (branch && branch.nombre) branchName = branch.nombre;
        } catch (_) {}
        const currencySymbol = (await db.getConfig('currency_symbol')) || '€';
        const html = await this.stockLabel(p, branchName, currencySymbol);
        await this.showPreview(html, 'Etiqueta de producto', { widthMm: 60, heightMm: 40, formatName: [60, 40], filename: `Etiqueta_${String(p.name || p.nombre || 'producto').replace(/\s+/g, '_')}.pdf` });
    }
}

window.AndroidPrintTemplates = new AndroidPrintTemplates();
