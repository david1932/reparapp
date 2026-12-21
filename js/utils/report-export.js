/**
 * ReportExporter — Paridad con Android ReportsScreen / ReportsViewModel / ReportsDao
 * y exportadores ReportPdfGenerator, ExcelExporter y CajaPdfGenerator.
 *
 * Calcula los mismos resúmenes sobre IndexedDB local (sucursal activa):
 *  - Ingresos facturas: SUM(baseImponible) de facturas del rango, no excluidas, (no anuladas o rectificadas)
 *  - Ingresos varios: SUM(baseImponible) de ingresos extra del rango, no excluidos
 *  - Gastos: SUM(baseImponible) de gastos del rango, no excluidos
 *  - Beneficio por técnico: SUM(manoObra) de reparaciones ENTREGADO agrupadas por técnico
 *  - Top reparaciones: marca+modelo por nº de reparaciones (límite 5)
 *  - Top productos: concepto+cantidad de líneas de factura (límite 5)
 *  - Reparaciones por estado
 *
 * Exportaciones:
 *  - PDF informe de rendimiento (A4, vía html2pdf)
 *  - XLSX con 5 hojas (Resumen, Técnicos, Reparaciones, Productos, Estados)
 *  - PDF Informe Z / Arqueo de Caja
 */
(function () {
    'use strict';

    const num = (v, def = 0) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : def;
    };
    const int = (v, def = 0) => Math.trunc(num(v, def));
    const esc = (v) => String(v == null ? '' : v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    const xmlEsc = (v) => String(v == null ? '' : v)
        // Caracteres no permitidos en XML 1.0
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
    const toMs = (v) => {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return Number.isFinite(v) ? v : null;
        if (v instanceof Date) return v.getTime();
        const n = Number(v);
        if (String(v).trim() !== '' && Number.isFinite(n) && !/[-T: ]/.test(String(v))) return n;
        const t = new Date(v).getTime();
        return Number.isFinite(t) ? t : null;
    };
    const round2 = (n) => Math.round((num(n) + Number.EPSILON) * 100) / 100;
    const fmtMoney = (n) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(num(n));
    const fmtNum = (n) => new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num(n));
    const fmtDateTime = (ms) => new Date(ms || Date.now()).toLocaleString('es-ES');
    const fmtDate = (ms) => { const n = toMs(ms); return n == null ? '---' : new Date(n).toLocaleDateString('es-ES'); };
    const fmtTime = (ms) => new Date(ms || Date.now()).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    const pad = (n) => String(n).padStart(2, '0');
    const dateInputValue = (ms) => {
        const d = new Date(ms);
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };

    function safeFileName(name) {
        return String(name || 'informe').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_');
    }

    function triggerDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            try { a.remove(); } catch (e) { /* noop */ }
            URL.revokeObjectURL(url);
        }, 1500);
    }

    function getLocalDateRange(range, customStart, customEnd) {
        const now = new Date();
        const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
        const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
        switch (String(range || 'MONTH').toUpperCase()) {
            case 'DAY':
                return { start: startOfDay(now), end: endOfDay(now), label: 'Hoy' };
            case 'WEEK': {
                // Lunes como primer día (Calendar firstDayOfWeek en España)
                const day = now.getDay();
                const diffToMonday = (day === 0 ? -6 : 1 - day);
                const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
                const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
                return { start: startOfDay(monday), end: endOfDay(sunday), label: 'Esta Semana' };
            }
            case 'YEAR':
                return {
                    start: new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0).getTime(),
                    end: new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999).getTime(),
                    label: 'Este Año'
                };
            case 'CUSTOM': {
                const s = new Date(customStart || dateInputValue(Date.now()));
                const e = new Date(customEnd || customStart || dateInputValue(Date.now()));
                let start = isNaN(s.getTime()) ? startOfDay(now) : startOfDay(s);
                let end = isNaN(e.getTime()) ? endOfDay(now) : endOfDay(e);
                if (start > end) { const tmp = start; start = new Date(end).setHours(0, 0, 0, 0); end = new Date(tmp).setHours(23, 59, 59, 999); }
                return { start, end, label: 'Personalizado' };
            }
            case 'MONTH':
            default:
                return {
                    start: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime(),
                    end: new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime(),
                    label: 'Este Mes'
                };
        }
    }

    function branchFilter(list) {
        if (!Array.isArray(list)) return [];
        try {
            if (window.sucursalesUI && typeof window.sucursalesUI.filterByBranch === 'function') {
                return window.sucursalesUI.filterByBranch(list) || [];
            }
        } catch (e) { /* noop */ }
        return list;
    }

    function isFacturaAnulada(f) {
        if (!f) return false;
        if (f.anulada === true || f.anulada === 1 || f.anulada === '1' || f.anulada === 'true') return true;
        const est = String(f.estado || '').toLowerCase();
        return est === 'anulada' || est === 'anulado';
    }
    function isFacturaRectificada(f) {
        if (!f) return false;
        if (f.rectificada === true || f.rectificada === 1 || f.rectificada === '1' || f.rectificada === 'true') return true;
        const tipo = String(f.tipo_documento || f.tipoDocumento || f.tipo || '').toUpperCase();
        return tipo === 'FR' || tipo === 'RECTIFICATIVA';
    }
    function isFacturaExcluida(f) {
        if (!f) return false;
        if (typeof f.excluido_fiscal !== 'undefined') return !!f.excluido_fiscal;
        if (typeof f.excluidoFiscal !== 'undefined') return !!f.excluidoFiscal;
        if (typeof f.excluded_from_accounting !== 'undefined') return !!f.excluded_from_accounting;
        return false;
    }
    function isFacturaPresupuesto(f) {
        const tipo = String(f.tipo_documento || f.tipoDocumento || f.tipo || '').toUpperCase();
        return tipo === 'PRE' || tipo === 'PRESUPUESTO';
    }
    function getFacturaLineas(f) {
        let lineas = Array.isArray(f.lineas) ? f.lineas : (Array.isArray(f.items) ? f.items : []);
        if ((!lineas || lineas.length === 0) && typeof f.itemsJson === 'string' && f.itemsJson.trim()) {
            try {
                const parsed = JSON.parse(f.itemsJson);
                if (Array.isArray(parsed)) lineas = parsed;
            } catch (e) { /* noop */ }
        }
        return Array.isArray(lineas) ? lineas : [];
    }
    function getFacturaBase(f) {
        return num(f.base_imponible ?? f.baseImponible ?? f.subtotal ?? f.base, 0);
    }
    function getExtraBase(x) {
        return num(x.base_imponible ?? x.baseImponible ?? x.base, 0);
    }
    function isExcludedDoc(x) {
        if (!x) return false;
        if (typeof x.excluido_fiscal !== 'undefined') return !!x.excluido_fiscal;
        if (typeof x.excluidoFiscal !== 'undefined') return !!x.excluidoFiscal;
        if (typeof x.excluded_from_accounting !== 'undefined') return !!x.excluded_from_accounting;
        return false;
    }
    function repairDateMs(r) {
        return toMs(r.fecha_creacion ?? r.fechaCreacion ?? r.fechaEntrada ?? r.fecha_entrada ?? r.fecha) || 0;
    }
    function normalizeEstadoKey(e) {
        const s = String(e || '').trim().toUpperCase();
        if (!s) return 'SIN_ESTADO';
        return s.replace(/\s+/g, '_');
    }
    function estadoLabel(e) {
        const labels = {
            RECIBIDO: 'Recibido', EN_DIAGNOSTICO: 'En diagnóstico', EN_PROCESO: 'En proceso',
            REPARANDO: 'Reparando', LISTO: 'Listo', ENTREGADO: 'Entregado',
            GARANTIA: 'Garantía', CANCELADO: 'Cancelado',
            pendiente: 'Pendiente', recibido: 'Recibido', en_diagnostico: 'En diagnóstico',
            en_proceso: 'En proceso', reparando: 'Reparando', listo: 'Listo',
            entregado: 'Entregado', garantia: 'Garantía', cancelado: 'Cancelado',
            presupuesto: 'Presupuesto', esperando_piezas: 'Esperando piezas'
        };
        const raw = String(e || '').trim();
        if (labels[raw]) return labels[raw];
        const up = raw.toUpperCase();
        if (labels[up]) return labels[up];
        const low = raw.toLowerCase();
        if (labels[low]) return labels[low];
        return raw || 'Sin estado';
    }
    function isEntregadoEstado(e) {
        const s = String(e || '').trim().toLowerCase();
        return s === 'entregado' || s === 'entregada';
    }

    class ReportExporter {
        getDateRange(range, customStart, customEnd) {
            return getLocalDateRange(range, customStart, customEnd);
        }

        /**
         * Obtiene el resumen equivalente a ReportsViewModel.ReportSummary
         * @param {{start:number,end:number,sucursalId?:string,users?:Array}} opts
         */
        async computeSummary(opts = {}) {
            const start = num(opts.start, 0);
            const end = num(opts.end, Date.now());
            if (typeof db === 'undefined') throw new Error('Base de datos no disponible');

            const [allReps, allFacturas, allIngresos, allGastos, allUsers] = await Promise.all([
                db.getAllReparaciones ? db.getAllReparaciones() : [],
                db.getAllFacturas ? db.getAllFacturas() : [],
                db.getAllIngresosExtra ? db.getAllIngresosExtra() : [],
                db.getAllGastos ? db.getAllGastos() : [],
                db.getAllUsers ? db.getAllUsers().catch(() => []) : []
            ]);

            const reparaciones = branchFilter(allReps);
            const facturasAll = branchFilter(allFacturas);
            const ingresosAll = branchFilter(allIngresos);
            const gastosAll = branchFilter(allGastos);
            const users = opts.users || allUsers || [];

            const userNames = {};
            for (const u of users) {
                if (u && u.id != null) userNames[String(u.id)] = u.nombre || u.name || '';
            }

            const inRange = (ms) => ms != null && ms >= start && ms <= end;

            // Facturas válidas: rango, no excluidas, no presupuesto, (no anulada o rectificada)
            const facturasRango = facturasAll.filter(f => {
                if (isFacturaPresupuesto(f)) return false;
                if (!inRange(toMs(f.fecha ?? f.fecha_creacion ?? f.fechaCreacion))) return false;
                if (isFacturaExcluida(f)) return false;
                if (isFacturaAnulada(f) && !isFacturaRectificada(f)) return false;
                return true;
            });

            const ingresosFacturas = round2(facturasRango.reduce((s, f) => s + getFacturaBase(f), 0));

            const ingresosRango = ingresosAll.filter(i =>
                inRange(toMs(i.fecha ?? i.fecha_creacion ?? i.fechaCreacion ?? i.created_at)) && !isExcludedDoc(i)
            );
            const ingresosVarios = round2(ingresosRango.reduce((s, i) => s + getExtraBase(i), 0));

            const gastosRango = gastosAll.filter(g =>
                inRange(toMs(g.fecha ?? g.fecha_creacion ?? g.fechaCreacion ?? g.created_at)) && !isExcludedDoc(g)
            );
            const gastos = round2(gastosRango.reduce((s, g) => s + getExtraBase(g), 0));

            const ingresosTotales = round2(ingresosFacturas + ingresosVarios);
            const beneficioNeto = round2(ingresosTotales - gastos);

            // Reparaciones del rango por fecha de entrada/creación
            const reparacionesRango = reparaciones.filter(r => inRange(repairDateMs(r)));

            // Beneficio por técnico: solo ENTREGADO con técnico
            const techMap = new Map();
            for (const r of reparacionesRango) {
                if (!isEntregadoEstado(r.estado)) continue;
                const techId = r.tecnico_id ?? r.tecnicoId ?? r.assigned_to_id ?? r.tecnico_asignado ?? null;
                if (techId === null || techId === undefined || techId === '') continue;
                const key = String(techId);
                const labor = num(r.precio ?? r.mano_obra ?? r.manoObra ?? 0, 0);
                if (!techMap.has(key)) techMap.set(key, { tecnicoId: key, tecnicoNombre: userNames[key] || '', totalBeneficio: 0 });
                techMap.get(key).totalBeneficio += labor;
            }
            const tecnicoStats = [...techMap.values()]
                .map(t => ({ tecnicoId: t.tecnicoId, tecnicoNombre: t.tecnicoNombre, totalBeneficio: round2(t.totalBeneficio) }))
                .sort((a, b) => b.totalBeneficio - a.totalBeneficio);

            // Top reparaciones (marca + modelo) límite 5
            const repMap = new Map();
            for (const r of reparacionesRango) {
                const marca = String(r.marca || '').trim();
                const modelo = String(r.modelo || '').trim();
                if (!marca && !modelo) continue;
                const key = `${marca}|${modelo}`;
                if (!repMap.has(key)) repMap.set(key, { marca, modelo, count: 0 });
                repMap.get(key).count += 1;
            }
            const reparacionStats = [...repMap.values()]
                .sort((a, b) => b.count - a.count)
                .slice(0, 5);

            // Top productos: líneas de facturas del rango (anulada=0 OR rectificada=1), límite 5
            const prodMap = new Map();
            for (const f of facturasRango) {
                for (const l of getFacturaLineas(f)) {
                    const concepto = String(l.concepto ?? l.descripcion ?? l.nombre ?? '').trim();
                    if (!concepto) continue;
                    const cant = num(l.cantidad ?? l.quantity, 1);
                    if (!prodMap.has(concepto)) prodMap.set(concepto, { concepto, totalSold: 0 });
                    prodMap.get(concepto).totalSold += cant;
                }
            }
            const productoStats = [...prodMap.values()]
                .map(p => ({ concepto: p.concepto, totalSold: round2(p.totalSold) }))
                .sort((a, b) => b.totalSold - a.totalSold)
                .slice(0, 5);

            // Reparaciones por estado (rango)
            const estadoMap = new Map();
            for (const r of reparacionesRango) {
                const key = normalizeEstadoKey(r.estado);
                if (!estadoMap.has(key)) estadoMap.set(key, { estado: key, label: estadoLabel(r.estado), count: 0 });
                estadoMap.get(key).count += 1;
            }
            const estadoStats = [...estadoMap.values()].sort((a, b) => b.count - a.count);

            return {
                start, end,
                ingresosFacturas,
                ingresosVarios,
                ingresosTotales,
                gastos,
                beneficioNeto,
                tecnicoStats,
                reparacionStats,
                productoStats,
                estadoStats,
                // Datos auxiliares para PDF/depuración
                counts: {
                    facturas: facturasRango.length,
                    ingresosVarios: ingresosRango.length,
                    gastos: gastosRango.length,
                    reparaciones: reparacionesRango.length
                }
            };
        }

        async getCompanyName() {
            try {
                if (typeof db !== 'undefined' && db.getConfig) {
                    const n = await db.getConfig('company_name');
                    if (n) return n;
                }
            } catch (e) { /* noop */ }
            return 'ReparApp Premium';
        }

        // ───────────────────────── XLSX (OOXML mínimo, 5 hojas) ─────────────────────────

        _xlsxCell(ref, value, style) {
            if (value === null || value === undefined || value === '') {
                return style ? `<c r="${ref}" s="${style}"/>` : '';
            }
            if (typeof value === 'number' && Number.isFinite(value)) {
                return `<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${value}</v></c>`;
            }
            return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${xmlEsc(value)}</t></is></c>`;
        }

        _colLetter(idx) {
            let s = '';
            let n = idx + 1;
            while (n > 0) {
                const rem = (n - 1) % 26;
                s = String.fromCharCode(65 + rem) + s;
                n = Math.floor((n - 1) / 26);
            }
            return s;
        }

        _buildSheet(rows, colWidths) {
            // rows: array de arrays de {value, style} o valores simples
            let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
            xml += '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
            if (colWidths && colWidths.length) {
                xml += '<cols>';
                colWidths.forEach((w, i) => {
                    xml += `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`;
                });
                xml += '</cols>';
            }
            xml += '<sheetData>';
            rows.forEach((row, rIdx) => {
                const rowNum = rIdx + 1;
                xml += `<row r="${rowNum}">`;
                (row || []).forEach((cell, cIdx) => {
                    if (cell === null || cell === undefined) return;
                    const ref = `${this._colLetter(cIdx)}${rowNum}`;
                    if (typeof cell === 'object' && !(cell instanceof Date)) {
                        xml += this._xlsxCell(ref, cell.value, cell.style);
                    } else {
                        xml += this._xlsxCell(ref, cell, 0);
                    }
                });
                xml += '</row>';
            });
            xml += '</sheetData></worksheet>';
            return xml;
        }

        _buildStyles() {
            return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
                '<fonts count="3">' +
                '<font><sz val="11"/><name val="Calibri"/></font>' +
                '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
                '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
                '</fonts>' +
                '<fills count="3">' +
                '<fill><patternFill patternType="none"/></fill>' +
                '<fill><patternFill patternType="gray125"/></fill>' +
                '<fill><patternFill patternType="solid"><fgColor rgb="FF192A56"/><bgColor indexed="64"/></patternFill></fill>' +
                '</fills>' +
                '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
                '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
                '<cellXfs count="3">' +
                '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
                '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
                '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
                '</cellXfs>' +
                '</styleSheet>';
        }

        /**
         * Construye y descarga el XLSX con las 5 hojas de ExcelExporter (Android):
         * Resumen, Técnicos, Reparaciones, Productos, Estados.
         * @returns {Promise<{blob: Blob, filename: string, sheets: string[]}>}
         */
        async exportXlsx(summary, periodLabel) {
            const label = periodLabel || 'Personalizado';
            const generated = new Date().toLocaleString('es-ES');
            const S_HEADER = 1;
            const S_BOLD = 2;

            const resumenRows = [
                [{ value: 'INFORME DE RENDIMIENTO', style: S_BOLD }],
                ['Período', label],
                ['Generado', generated],
                [],
                [{ value: 'RESUMEN ECONÓMICO', style: S_BOLD }],
                ['Ingresos Facturas', num(summary.ingresosFacturas)],
                ['Ingresos Varios', num(summary.ingresosVarios)],
                ['Ingresos Totales', num(summary.ingresosTotales)],
                ['Gastos', num(summary.gastos)],
                ['Beneficio Neto', num(summary.beneficioNeto)]
            ];
            const tecRows = [[
                { value: 'Técnico', style: S_HEADER },
                { value: 'Beneficio', style: S_HEADER }
            ]];
            for (const t of (summary.tecnicoStats || [])) {
                const name = t.tecnicoNombre ? `${t.tecnicoNombre} (#${t.tecnicoId})` : `Técnico #${t.tecnicoId}`;
                tecRows.push([name, num(t.totalBeneficio)]);
            }
            const repRows = [[
                { value: 'Marca', style: S_HEADER },
                { value: 'Modelo', style: S_HEADER },
                { value: 'Cantidad', style: S_HEADER }
            ]];
            for (const r of (summary.reparacionStats || [])) {
                repRows.push([r.marca || '', r.modelo || '', int(r.count)]);
            }
            const prodRows = [[
                { value: 'Producto', style: S_HEADER },
                { value: 'Total Vendido', style: S_HEADER }
            ]];
            for (const p of (summary.productoStats || [])) {
                prodRows.push([p.concepto || '', num(p.totalSold)]);
            }
            const estRows = [[
                { value: 'Estado', style: S_HEADER },
                { value: 'Cantidad', style: S_HEADER }
            ]];
            for (const e of (summary.estadoStats || [])) {
                estRows.push([e.label || estadoLabel(e.estado), int(e.count)]);
            }

            const sheets = [
                { name: 'Resumen', rows: resumenRows, cols: [28, 22] },
                { name: 'Técnicos', rows: tecRows, cols: [28, 16] },
                { name: 'Reparaciones', rows: repRows, cols: [22, 22, 12] },
                { name: 'Productos', rows: prodRows, cols: [32, 18] },
                { name: 'Estados', rows: estRows, cols: [22, 14] }
            ];

            const timestamp = Date.now();
            const filename = `Informe_Rendimiento_${timestamp}.xlsx`;

            if (typeof JSZip === 'undefined') {
                // Fallback CSV si JSZip no está disponible
                const csvLines = [];
                csvLines.push('INFORME DE RENDIMIENTO;' + label);
                csvLines.push('Generado;' + generated);
                csvLines.push('');
                csvLines.push('RESUMEN ECONÓMICO');
                csvLines.push('Ingresos Facturas;' + num(summary.ingresosFacturas).toFixed(2));
                csvLines.push('Ingresos Varios;' + num(summary.ingresosVarios).toFixed(2));
                csvLines.push('Ingresos Totales;' + num(summary.ingresosTotales).toFixed(2));
                csvLines.push('Gastos;' + num(summary.gastos).toFixed(2));
                csvLines.push('Beneficio Neto;' + num(summary.beneficioNeto).toFixed(2));
                csvLines.push('');
                csvLines.push('TÉCNICOS');
                csvLines.push('Técnico;Beneficio');
                (summary.tecnicoStats || []).forEach(t => csvLines.push(`${t.tecnicoNombre || ('Técnico #' + t.tecnicoId)};${num(t.totalBeneficio).toFixed(2)}`));
                csvLines.push('');
                csvLines.push('REPARACIONES');
                csvLines.push('Marca;Modelo;Cantidad');
                (summary.reparacionStats || []).forEach(r => csvLines.push(`${r.marca || ''};${r.modelo || ''};${r.count}`));
                csvLines.push('');
                csvLines.push('PRODUCTOS');
                csvLines.push('Producto;Total Vendido');
                (summary.productoStats || []).forEach(p => csvLines.push(`${p.concepto || ''};${num(p.totalSold).toFixed(2)}`));
                csvLines.push('');
                csvLines.push('ESTADOS');
                csvLines.push('Estado;Cantidad');
                (summary.estadoStats || []).forEach(e => csvLines.push(`${e.label || e.estado};${e.count}`));
                const csvName = `Informe_Rendimiento_${timestamp}.csv`;
                const csvBlob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
                triggerDownload(csvBlob, csvName);
                return { blob: csvBlob, filename: csvName, sheets: sheets.map(s => s.name), fallbackCsv: true };
            }

            const zip = new JSZip();
            const sheetOverrides = [];
            for (let i = 0; i < sheets.length; i++) {
                const s = sheets[i];
                zip.file(`xl/worksheets/sheet${i + 1}.xml`, this._buildSheet(s.rows, s.cols));
                sheetOverrides.push(`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
            }
            zip.file('xl/styles.xml', this._buildStyles());

            const workbookXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
                '<sheets>' +
                sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
                '</sheets></workbook>';
            zip.file('xl/workbook.xml', workbookXml);

            const workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
                `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
                '</Relationships>';
            zip.file('xl/_rels/workbook.xml.rels', workbookRels);

            zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
                '</Relationships>');

            zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
                '<Default Extension="xml" ContentType="application/xml"/>' +
                '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
                sheetOverrides.join('') +
                '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
                '</Types>');

            const blob = await zip.generateAsync({
                type: 'blob',
                mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                compression: 'DEFLATE'
            });
            triggerDownload(blob, filename);
            return { blob, filename, sheets: sheets.map(s => s.name) };
        }

        // ───────────────────────── PDF rendimiento ─────────────────────────

        async _renderPdfFromHtml(html, filename, optOverrides) {
            const holderId = 'report-pdf-holder';
            let holder = document.getElementById(holderId);
            if (holder) holder.remove();
            holder = document.createElement('div');
            holder.id = holderId;
            // Debe estar en un punto válido (0,0) detrás de la app: html2canvas devuelve altura 0 si está en -9999px.
            // html2canvas devuelve 0x0 si el nodo está fuera de flujo/oculto: debe estar en flujo normal.
            holder.style.cssText = 'display:block;width:794px;background:#ffffff;color:#111827;';
            holder.innerHTML = html;
            document.body.appendChild(holder);

            try {
                if (typeof html2pdf !== 'undefined') {
                    const opt = Object.assign({
                        margin: [8, 8, 10, 8],
                        filename,
                        image: { type: 'jpeg', quality: 0.98 },
                        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', windowWidth: 794 },
                        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
                        pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }
                    }, optOverrides || {});
                    // Esperar a que el DOM pinte y calcule layout antes de capturar (evita canvas 0x0 / PDF en blanco)
                    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 80)));
                    let blob = null;
                    try {
                        const worker = html2pdf().set(opt).from(holder).toContainer();
                        await worker.get('container');
                        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 50)));
                        const pdf = await worker.toPdf().get('pdf');
                        blob = pdf.output('blob');
                    } catch (chainErr) {
                        console.warn('PDF chain fallback:', chainErr && chainErr.message);
                        await new Promise(r => setTimeout(r, 80));
                        blob = await html2pdf().set(opt).from(holder).outputPdf('blob');
                    }
                    if (!blob || (blob.size && blob.size < 3500)) {
                        // Segundo intento con contenedor temporal visible-behind si salió vacío
                        await new Promise(r => setTimeout(r, 80));
                        const b2 = await html2pdf().set(opt).from(holder).output('blob');
                        if (b2 && (!blob || b2.size > blob.size)) blob = b2;
                    }
                    triggerDownload(blob, filename);
                    return true;
                }
                // Fallback: ventana de impresión
                const w = window.open('', '_blank');
                if (!w) throw new Error('No se pudo abrir ventana de impresión');
                w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(filename)}</title><style>@page{size:A4;margin:12mm;}body{margin:0;}</style></head><body>${html}</body></html>`);
                w.document.close();
                setTimeout(() => w.print(), 400);
                return true;
            } finally {
                setTimeout(() => {
                    const el = document.getElementById(holderId);
                    if (el) el.remove();
                }, 1500);
            }
        }

        _buildPerformanceHtml(summary, periodLabel, companyName) {
            const label = periodLabel || 'Personalizado';
            const generated = fmtDateTime(Date.now());
            const techRows = (summary.tecnicoStats || []).length
                ? summary.tecnicoStats.map(t => `<tr>
                    <td>${esc(t.tecnicoNombre ? `${t.tecnicoNombre} (#${t.tecnicoId})` : `Técnico #${t.tecnicoId}`)}</td>
                    <td style="text-align:right;font-weight:600;">${esc(fmtNum(t.totalBeneficio))} EUR</td>
                </tr>`).join('')
                : '<tr><td colspan="2" style="color:#6b7280;">Sin datos en el período</td></tr>';
            const repRows = (summary.reparacionStats || []).length
                ? summary.reparacionStats.map(r => `<tr>
                    <td>${esc(`${r.marca || ''} ${r.modelo || ''}`.trim() || 'Sin modelo')}</td>
                    <td style="text-align:right;font-weight:600;">${int(r.count)} reparaciones</td>
                </tr>`).join('')
                : '<tr><td colspan="2" style="color:#6b7280;">Sin datos en el período</td></tr>';
            const prodRows = (summary.productoStats || []).length
                ? summary.productoStats.map(p => `<tr>
                    <td>${esc(p.concepto || 'Sin nombre')}</td>
                    <td style="text-align:right;font-weight:600;">${int(p.totalSold)} uds</td>
                </tr>`).join('')
                : '<tr><td colspan="2" style="color:#6b7280;">Sin datos en el período</td></tr>';
            const estRows = (summary.estadoStats || []).length
                ? summary.estadoStats.map(e => `<tr>
                    <td>${esc(e.label || estadoLabel(e.estado))}</td>
                    <td style="text-align:right;font-weight:600;">${int(e.count)}</td>
                </tr>`).join('')
                : '<tr><td colspan="2" style="color:#6b7280;">Sin datos en el período</td></tr>';

            return `
            <div style="font-family:Arial,Helvetica,sans-serif;color:#111827;padding:26px 30px 20px;background:#ffffff;width:794px;box-sizing:border-box;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #192a56;padding-bottom:14px;margin-bottom:20px;">
                    <div>
                        <div style="font-size:13px;font-weight:700;color:#192a56;letter-spacing:0.5px;">${esc(companyName || 'ReparApp Premium')}</div>
                        <div style="font-size:26px;font-weight:800;color:#192a56;margin-top:4px;">INFORME DE RENDIMIENTO</div>
                    </div>
                    <div style="text-align:right;font-size:11px;color:#374151;line-height:1.6;">
                        <div><strong>Período:</strong> ${esc(label)}</div>
                        <div><strong>Desde:</strong> ${esc(fmtDateTime(summary.start))}</div>
                        <div><strong>Hasta:</strong> ${esc(fmtDateTime(summary.end))}</div>
                    </div>
                </div>

                <div style="font-size:13px;font-weight:700;color:#192a56;margin:0 0 10px;">RESUMEN FINANCIERO</div>
                <div style="display:flex;gap:12px;margin-bottom:22px;">
                    <div style="flex:1;border:1px solid #e5e7eb;border-left:5px solid #00c853;border-radius:6px;padding:10px 12px;background:#fafafa;">
                        <div style="font-size:9px;color:#6b7280;text-transform:uppercase;">Ingresos totales</div>
                        <div style="font-size:17px;font-weight:700;color:#111827;margin-top:4px;">${esc(fmtMoney(summary.ingresosTotales))}</div>
                        <div style="font-size:8px;color:#6b7280;margin-top:3px;">Facturas ${esc(fmtMoney(summary.ingresosFacturas))} · Varios ${esc(fmtMoney(summary.ingresosVarios))}</div>
                    </div>
                    <div style="flex:1;border:1px solid #e5e7eb;border-left:5px solid #d50000;border-radius:6px;padding:10px 12px;background:#fafafa;">
                        <div style="font-size:9px;color:#6b7280;text-transform:uppercase;">Gastos</div>
                        <div style="font-size:17px;font-weight:700;color:#111827;margin-top:4px;">${esc(fmtMoney(summary.gastos))}</div>
                        <div style="font-size:8px;color:#6b7280;margin-top:3px;">Base imponible</div>
                    </div>
                    <div style="flex:1;border:1px solid #e5e7eb;border-left:5px solid #192a56;border-radius:6px;padding:10px 12px;background:#fafafa;">
                        <div style="font-size:9px;color:#6b7280;text-transform:uppercase;">Beneficio neto</div>
                        <div style="font-size:17px;font-weight:700;color:${summary.beneficioNeto >= 0 ? '#111827' : '#d50000'};margin-top:4px;">${esc(fmtMoney(summary.beneficioNeto))}</div>
                        <div style="font-size:8px;color:#6b7280;margin-top:3px;">Ingresos - Gastos</div>
                    </div>
                </div>

                <div style="font-size:13px;font-weight:700;color:#192a56;margin:0 0 8px;">RENDIMIENTO POR TÉCNICO</div>
                <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:20px;">
                    <thead><tr style="background:#f3f4f6;color:#192a56;">
                        <th style="text-align:left;padding:6px 8px;border-bottom:1px solid #d1d5db;">TÉCNICO</th>
                        <th style="text-align:right;padding:6px 8px;border-bottom:1px solid #d1d5db;">BENEFICIO GENERADO</th>
                    </tr></thead>
                    <tbody>${techRows}</tbody>
                </table>

                <div style="font-size:13px;font-weight:700;color:#192a56;margin:0 0 8px;">TENDENCIAS DE REPARACIÓN</div>
                <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:20px;">
                    <thead><tr style="background:#f3f4f6;color:#192a56;">
                        <th style="text-align:left;padding:6px 8px;border-bottom:1px solid #d1d5db;">DISPOSITIVO (MARCA / MODELO)</th>
                        <th style="text-align:right;padding:6px 8px;border-bottom:1px solid #d1d5db;">VOLUMEN</th>
                    </tr></thead>
                    <tbody>${repRows}</tbody>
                </table>

                <div style="font-size:13px;font-weight:700;color:#192a56;margin:0 0 8px;">PRODUCTOS MÁS VENDIDOS (TOP)</div>
                <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:20px;">
                    <thead><tr style="background:#f3f4f6;color:#192a56;">
                        <th style="text-align:left;padding:6px 8px;border-bottom:1px solid #d1d5db;">PRODUCTO / CONCEPTO</th>
                        <th style="text-align:right;padding:6px 8px;border-bottom:1px solid #d1d5db;">CANTIDAD</th>
                    </tr></thead>
                    <tbody>${prodRows}</tbody>
                </table>

                <div style="font-size:13px;font-weight:700;color:#192a56;margin:0 0 8px;">REPARACIONES POR ESTADO</div>
                <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:20px;">
                    <thead><tr style="background:#f3f4f6;color:#192a56;">
                        <th style="text-align:left;padding:6px 8px;border-bottom:1px solid #d1d5db;">ESTADO</th>
                        <th style="text-align:right;padding:6px 8px;border-bottom:1px solid #d1d5db;">CANTIDAD</th>
                    </tr></thead>
                    <tbody>${estRows}</tbody>
                </table>

                <div style="border-top:1px solid #d1d5db;padding-top:8px;font-size:9px;color:#6b7280;text-align:center;">
                    Informe generado automáticamente por ReparApp Premium el ${esc(generated)}
                </div>
            </div>`;
        }

        async exportPdf(summary, periodLabel) {
            const companyName = await this.getCompanyName();
            const filename = `Informe_Rendimiento_${Date.now()}.pdf`;
            const html = this._buildPerformanceHtml(summary, periodLabel, companyName);
            await this._renderPdfFromHtml(html, filename);
            return filename;
        }

        // ───────────────────────── PDF Caja (Informe Z / Arqueo) ─────────────────────────

        _buildCajaHtml(session, movements) {
            const s = session || {};
            const movs = Array.isArray(movements) ? movements : [];
            let vEfectivo = 0, vTarjeta = 0, vTransferencia = 0, vBizum = 0, manualIngresos = 0, manualRetiros = 0, ajustes = 0;
            for (const m of movs) {
                const c = num(m.cantidad, 0);
                switch (String(m.tipo || '').toUpperCase()) {
                    case 'VENTA_EFECTIVO': vEfectivo += c; break;
                    case 'VENTA_TARJETA': vTarjeta += c; break;
                    case 'VENTA_TRANSFERENCIA': vTransferencia += c; break;
                    case 'VENTA_BIZUM': vBizum += c; break;
                    case 'INGRESO': manualIngresos += c; break;
                    case 'RETIRO': manualRetiros += c; break;
                    case 'AJUSTE': ajustes += c; break;
                    default: break;
                }
            }
            const ventasNoEfectivo = vTarjeta + vTransferencia + vBizum;
            const facturacionTotal = vEfectivo + ventasNoEfectivo;
            const saldoInicial = num(s.saldoInicial ?? s.saldo_inicial, 0);
            const saldoTeoricoEfectivo = round2(saldoInicial + manualIngresos + vEfectivo - manualRetiros);
            const realFinal = num(s.saldoFinalReal ?? s.saldo_final_real, 0);
            const diferencia = (s.diferencia !== undefined && s.diferencia !== null) ? num(s.diferencia, 0) : round2(realFinal - saldoTeoricoEfectivo);
            const diffSign = diferencia >= 0 ? '+' : '';
            const diffColor = diferencia >= 0 ? '#388e3c' : '#c62828';
            const box = (label, value, color) => `
                <div style="flex:1;background:#fafafa;border:1px solid #e5e7eb;border-left:4px solid ${color};border-radius:6px;padding:8px 10px;">
                    <div style="font-size:8px;color:#6b7280;text-transform:uppercase;">${esc(label)}</div>
                    <div style="font-size:13px;font-weight:700;color:#111827;margin-top:3px;">${esc(value)}</div>
                </div>`;
            const medioRow = (label, value) => `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px dashed #e5e7eb;font-size:11px;">
                <span>${esc(label)}</span><span style="font-weight:600;">+${esc(fmtNum(value))} EUR</span></div>`;
            const typeLabels = {
                INGRESO: 'Ingreso', RETIRO: 'Retiro', VENTA_EFECTIVO: 'Venta Ef.',
                VENTA_TARJETA: 'Venta Tarj.', VENTA_TRANSFERENCIA: 'Transfer.', VENTA_BIZUM: 'Bizum', AJUSTE: 'Ajuste'
            };
            const movRows = movs.length
                ? movs.map(m => {
                    const tipo = String(m.tipo || '').toUpperCase();
                    const prefix = tipo === 'RETIRO' ? '-' : '+';
                    return `<tr>
                        <td style="padding:3px 6px;border-bottom:1px solid #f1f5f9;">${esc(fmtTime(toMs(m.fecha) || Date.now()))}</td>
                        <td style="padding:3px 6px;border-bottom:1px solid #f1f5f9;">${esc(String(m.concepto || '').slice(0, 40))}</td>
                        <td style="padding:3px 6px;border-bottom:1px solid #f1f5f9;">${esc(typeLabels[tipo] || tipo)}</td>
                        <td style="padding:3px 6px;border-bottom:1px solid #f1f5f9;text-align:right;">${esc(prefix + fmtNum(m.cantidad))} EUR</td>
                    </tr>`;
                }).join('')
                : '<tr><td colspan="4" style="padding:8px;text-align:center;color:#6b7280;">Sin movimientos</td></tr>';

            return `
            <div style="font-family:Arial,Helvetica,sans-serif;color:#111827;padding:24px 30px 20px;background:#ffffff;width:794px;box-sizing:border-box;">
                <div style="border-bottom:3px solid #192a56;padding-bottom:12px;margin-bottom:16px;">
                    <div style="font-size:22px;font-weight:800;color:#192a56;">INFORME Z - ARQUEO DE CAJA</div>
                    <div style="font-size:10px;color:#4b5563;margin-top:5px;">
                        ${s.fechaCierre ? `Cierre: ${esc(fmtDateTime(s.fechaCierre))}` : 'Sesión abierta'} ·
                        Apertura: ${esc(fmtDateTime(s.fechaApertura))} ·
                        Estado: ${esc(s.estado || '—')}
                    </div>
                </div>

                <div style="font-size:13px;font-weight:700;color:#192a56;margin:0 0 8px;">1. ARQUEO DE EFECTIVO</div>
                <div style="display:flex;gap:10px;margin-bottom:8px;">
                    ${box('Saldo inicial', fmtNum(saldoInicial) + ' EUR', '#192a56')}
                    ${box('+ Ventas efectivo', fmtNum(vEfectivo) + ' EUR', '#388e3c')}
                </div>
                <div style="display:flex;gap:10px;margin-bottom:8px;">
                    ${box('+ Ingresos manuales', fmtNum(manualIngresos) + ' EUR', '#1976d2')}
                    ${box('- Retiros', fmtNum(manualRetiros) + ' EUR', '#c62828')}
                </div>
                <div style="display:flex;gap:10px;margin-bottom:8px;">
                    ${box('= Saldo teórico efectivo', fmtNum(saldoTeoricoEfectivo) + ' EUR', '#192a56')}
                    ${box('Contado físico', fmtNum(realFinal) + ' EUR', '#009688')}
                </div>
                <div style="margin-bottom:16px;">
                    ${box('Diferencia (Físico - Teórico)', `${diffSign}${fmtNum(diferencia)} EUR`, diffColor)}
                </div>

                <div style="font-size:13px;font-weight:700;color:#192a56;margin:0 0 8px;">2. DESGLOSE MEDIOS DE PAGO</div>
                <div style="margin-bottom:12px;">
                    ${vEfectivo !== 0 ? medioRow('Efectivo', vEfectivo) : ''}
                    ${vTarjeta !== 0 ? medioRow('Tarjeta', vTarjeta) : ''}
                    ${vBizum !== 0 ? medioRow('Bizum', vBizum) : ''}
                    ${vTransferencia !== 0 ? medioRow('Transferencia', vTransferencia) : ''}
                    <div style="display:flex;justify-content:space-between;padding-top:8px;font-size:13px;font-weight:700;color:#192a56;border-top:2px solid #192a56;margin-top:6px;">
                        <span>FACTURACIÓN TOTAL</span><span>${esc(fmtNum(facturacionTotal))} EUR</span>
                    </div>
                </div>

                <div style="font-size:13px;font-weight:700;color:#192a56;margin:0 0 8px;">3. DETALLE DE MOVIMIENTOS</div>
                <table style="width:100%;border-collapse:collapse;font-size:10px;">
                    <thead><tr style="background:#f3f4f6;color:#192a56;">
                        <th style="text-align:left;padding:5px 6px;">HORA</th>
                        <th style="text-align:left;padding:5px 6px;">CONCEPTO</th>
                        <th style="text-align:left;padding:5px 6px;">TIPO</th>
                        <th style="text-align:right;padding:5px 6px;">CANTIDAD</th>
                    </tr></thead>
                    <tbody>${movRows}</tbody>
                </table>

                <div style="border-top:1px solid #d1d5db;padding-top:8px;margin-top:14px;font-size:9px;color:#6b7280;text-align:center;">
                    ReparApp Premium - Informe Z / Arqueo de Caja
                </div>
            </div>`;
        }

        async exportCajaPdf(session, movements) {
            const filename = `Informe_Z_Caja_${Date.now()}.pdf`;
            const html = this._buildCajaHtml(session, movements);
            await this._renderPdfFromHtml(html, filename);
            return filename;
        }

        // ───────────────────────── Libro de Facturas (FiscalPdfGenerator) ─────────────────────────
        async _loadBranchBusinessData() {
            const [allFacturas, allGastos, allIngresos, allClientes, allReparaciones] = await Promise.all([
                db.getAllFacturas ? db.getAllFacturas().catch(() => []) : [],
                db.getAllGastos ? db.getAllGastos().catch(() => []) : [],
                db.getAllIngresosExtra ? db.getAllIngresosExtra().catch(() => []) : [],
                db.getAllClientes ? db.getAllClientes().catch(() => []) : [],
                db.getAllReparaciones ? db.getAllReparaciones().catch(() => []) : []
            ]);
            return {
                facturas: branchFilter(allFacturas),
                gastos: branchFilter(allGastos),
                ingresos: branchFilter(allIngresos),
                clientes: branchFilter(allClientes),
                reparaciones: branchFilter(allReparaciones)
            };
        }

        async _companyData() {
            const g = async (k, d = '') => { try { return (await db.getConfig(k)) || d; } catch (e) { return d; } };
            const companyName = await g('company_name', 'ReparApp Premium');
            const legal = await g('company_legal_name');
            const taxEntity = await g('tax_entity', 'autonomo');
            const isIntl = (await g('accounting_mode', 'spain')) === 'international';
            return {
                nombre: (taxEntity === 'autonomo' && legal) ? legal : companyName,
                titular: await g('company_legal_name'),
                direccion: await g('company_address'),
                telefono: await g('company_phone'),
                email: await g('company_email'),
                cif: await g('company_dni'),
                iae: await g('company_iae'),
                fiscalModeLabel: isIntl ? 'INTERNACIONAL' : (taxEntity === 'sociedad' ? 'SOCIEDAD' : 'AUTÓNOMO'),
                currencySymbol: (await g('currency_symbol')) || ((await g('app_currency', 'EUR')) === 'USD' ? '$' : (await g('app_currency', 'EUR')) === 'GBP' ? '£' : '€')
            };
        }

        _buildFiscalHtml(year, periodLabel, data, company) {
            const yr = Number(year) || new Date().getFullYear();
            const inYear = (ms) => ms != null && new Date(ms).getFullYear() === yr;
            const validFacturas = (data.facturas || []).filter(f => {
                if (!f || f.deleted) return false;
                const tipo = String(f.tipo_documento || f.tipoDocumento || 'FAC').toUpperCase();
                if (tipo === 'PRE' || tipo === 'PRESUPUESTO') return false;
                if (f.excluido_fiscal || f.excluidoFiscal) return false;
                return inYear(toMs(f.fecha ?? f.fecha_creacion));
            });
            const validIngresos = (data.ingresos || []).filter(i => !i.deleted && !isExcludedDoc(i) && inYear(toMs(i.fecha ?? i.fecha_creacion)));
            const validGastos = (data.gastos || []).filter(g => !g.deleted && !isExcludedDoc(g) && inYear(toMs(g.fecha ?? g.fecha_creacion)));
            const fmt = (n) => fmtNum(n) + ' ' + (company.currencySymbol || '€');
            const baseF = (f) => num(f.base_imponible ?? f.baseImponible ?? f.subtotal ?? f.base, 0);
            const ivaF = (f) => num(f.iva, 0);
            const totalF = (f) => num(f.total, baseF(f) + ivaF(f));
            const totalIncome = round2(validFacturas.reduce((s, f) => s + totalF(f), 0) + validIngresos.reduce((s, i) => s + num(i.total, num(i.base_imponible ?? i.base, 0)), 0));
            const totalExpenses = round2(validGastos.reduce((s, g) => s + num(g.total, num(g.base_imponible ?? g.base, 0)), 0));
            const netResult = round2(totalIncome - totalExpenses);
            const clientMap = new Map((data.clientes || []).map(c => [String(c.id), c]));
            const clientName = (id) => { const c = clientMap.get(String(id)); return c ? `${c.nombre || ''} ${c.apellidos || c.apellido || ''}`.trim() : ''; };

            const factRows = validFacturas.map(f => {
                const c = clientMap.get(String(f.cliente_id || f.clienteId));
                return `<tr>
                    <td>${esc(f.numero || f.numeroFactura || String(f.id || '').slice(0, 8))}</td>
                    <td>${esc(fmtDate(f.fecha ?? f.fecha_creacion))}</td>
                    <td>${esc(clientName(f.cliente_id || f.clienteId).slice(0, 24))}</td>
                    <td>${esc(c?.dni || '-')}</td>
                    <td style="text-align:right;">${esc(fmtNum(baseF(f)))}</td>
                    <td style="text-align:right;">${esc(fmtNum(ivaF(f)))}</td>
                    <td style="text-align:right;font-weight:700;">${esc(fmtNum(totalF(f)))}</td>
                </tr>`;
            }).join('') || '<tr><td colspan="7" style="color:#6b7280;padding:8px;">Sin facturas en el período</td></tr>';

            // Desglose IVA a partir del desglose guardado o tipos de IVA de las líneas
            const ivaMap = new Map();
            for (const f of validFacturas) {
                let parsed = null;
                const raw = f.desglose_iva || f.desgloseIva;
                if (raw) {
                    try {
                        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
                        if (Array.isArray(obj)) parsed = obj;
                        else if (obj && Array.isArray(obj.entries)) parsed = obj.entries;
                    } catch (e) { /* noop */ }
                }
                if (!parsed && window.VerifactuAeat) {
                    try { parsed = window.VerifactuAeat.calcularDesgloseAeat(f); } catch (e) { parsed = null; }
                } else if (!parsed && window.VerifactuHasher && typeof VerifactuHasher.calcularDesgloseIva === 'function') {
                    try { parsed = VerifactuHasher.calcularDesgloseIva(f); } catch (e) { parsed = null; }
                }
                if (!Array.isArray(parsed)) {
                    const pct = num(f.porcentaje_iva ?? f.porcentajeIVA ?? f.impuestos, 21);
                    parsed = [{ tipo: num(ivaF(f)) === 0 ? 'EX' : String(Number(pct.toFixed(2))), base: String(baseF(f)), cuota: String(ivaF(f)) }];
                }
                for (const e of parsed) {
                    const tipo = String(e.tipo ?? e.tipoIva ?? '').toUpperCase() || 'EX';
                    const cur = ivaMap.get(tipo) || { base: 0, cuota: 0 };
                    cur.base += num(e.base, 0); cur.cuota += num(e.cuota, 0);
                    ivaMap.set(tipo, cur);
                }
            }
            const ivaRows = [...ivaMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([tipo, v]) => `<tr>
                <td>${esc(tipo === 'EX' ? 'EXENTO' : tipo + '%')}</td>
                <td style="text-align:right;">${esc(fmtNum(v.base))}</td>
                <td style="text-align:right;">${esc(fmtNum(v.cuota))}</td>
            </tr>`).join('') || '<tr><td colspan="3" style="color:#6b7280;padding:8px;">Sin desglose</td></tr>';

            const ingRows = validIngresos.map(i => `<tr>
                <td>${esc(fmtDate(i.fecha ?? i.fecha_creacion))}</td>
                <td>${esc(String(i.origen || i.cliente || 'Manual').slice(0, 28))}</td>
                <td style="text-align:right;">${esc(fmtNum(num(i.base_imponible ?? i.base, 0)))}</td>
                <td style="text-align:right;">${esc(fmtNum(i.iva || 0))}</td>
                <td style="text-align:right;">${esc(num(i.irpf, 0) > 0 ? fmtNum(i.irpf) : '-')}</td>
                <td style="text-align:right;font-weight:700;">${esc(fmtNum(i.total || 0))}</td>
            </tr>`).join('') || '<tr><td colspan="6" style="color:#6b7280;padding:8px;">Sin otros ingresos</td></tr>';

            const gasRows = validGastos.map(g => `<tr>
                <td>${esc(String(g.numero_factura || g.numeroFactura || '-').slice(0, 14))}</td>
                <td>${esc(fmtDate(g.fecha ?? g.fecha_creacion))}</td>
                <td>${esc(String(g.proveedor || '-').slice(0, 30))}</td>
                <td style="text-align:right;">${esc(fmtNum(num(g.base_imponible ?? g.base, 0)))}</td>
                <td style="text-align:right;">${esc(fmtNum(g.iva || 0))}</td>
                <td style="text-align:right;font-weight:700;">${esc(fmtNum(g.total || 0))}</td>
            </tr>`).join('') || '<tr><td colspan="6" style="color:#6b7280;padding:8px;">Sin gastos en el período</td></tr>';

            return `
            <div style="font-family:Arial,Helvetica,sans-serif;color:#111827;padding:24px 30px;background:#ffffff;width:794px;box-sizing:border-box;">
                <div style="border-top:5px solid #192a56;padding-top:14px;display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #d1d5db;padding-bottom:12px;margin-bottom:16px;">
                    <div>
                        <div style="font-size:18px;font-weight:800;color:#192a56;">${esc(String(company.nombre || 'ReparApp Premium').toUpperCase())}</div>
                        <div style="font-size:8px;font-weight:700;color:#c29d41;">${esc(company.fiscalModeLabel || '')}</div>
                        <div style="font-size:8px;color:#475569;margin-top:4px;line-height:1.5;">
                            ${company.direccion ? esc(company.direccion) + '<br>' : ''}
                            CIF/NIF: ${esc(company.cif || '-')} · Tel: ${esc(company.telefono || '-')}
                            ${company.email ? '<br>' + esc(company.email) : ''}${company.iae ? ' · IAE: ' + esc(company.iae) : ''}
                        </div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-size:22px;font-weight:800;color:#192a56;">LIBRO DE FACTURAS</div>
                        <div style="font-size:10px;color:#c29d41;margin-top:3px;">Período: ${esc(periodLabel || String(yr))}</div>
                    </div>
                </div>

                <div style="display:flex;gap:12px;margin-bottom:18px;">
                    <div style="flex:1;background:#e8f5e9;border-radius:8px;padding:10px;text-align:center;">
                        <div style="font-size:8px;font-weight:700;color:#2e7d32;">INGRESOS</div>
                        <div style="font-size:14px;font-weight:800;margin-top:6px;">${esc(fmt(totalIncome))}</div>
                    </div>
                    <div style="flex:1;background:#ffebee;border-radius:8px;padding:10px;text-align:center;">
                        <div style="font-size:8px;font-weight:700;color:#c62828;">GASTOS</div>
                        <div style="font-size:14px;font-weight:800;margin-top:6px;">${esc(fmt(totalExpenses))}</div>
                    </div>
                    <div style="flex:1;background:#e8f0fe;border-radius:8px;padding:10px;text-align:center;">
                        <div style="font-size:8px;font-weight:700;color:${netResult >= 0 ? '#1565c0' : '#c62828'};">RESULTADO</div>
                        <div style="font-size:14px;font-weight:800;margin-top:6px;color:${netResult >= 0 ? '#1565c0' : '#c62828'};">${esc(fmt(netResult))}</div>
                    </div>
                </div>

                <div style="font-size:11px;font-weight:800;color:#192a56;margin:0 0 6px;">FACTURAS EMITIDAS</div>
                <table style="width:100%;border-collapse:collapse;font-size:9px;margin-bottom:14px;">
                    <thead><tr style="background:#f3f4f6;color:#192a56;"><th style="text-align:left;padding:4px 5px;">Nº FACTURA</th><th style="text-align:left;padding:4px 5px;">FECHA</th><th style="text-align:left;padding:4px 5px;">CLIENTE</th><th style="text-align:left;padding:4px 5px;">NIF/CIF</th><th style="text-align:right;padding:4px 5px;">BASE</th><th style="text-align:right;padding:4px 5px;">IVA</th><th style="text-align:right;padding:4px 5px;">TOTAL</th></tr></thead>
                    <tbody>${factRows}</tbody>
                </table>

                <div style="font-size:11px;font-weight:800;color:#192a56;margin:0 0 6px;">DESGLOSE IVA</div>
                <table style="width:65%;border-collapse:collapse;font-size:9px;margin-bottom:14px;">
                    <thead><tr style="background:#f3f4f6;color:#192a56;"><th style="text-align:left;padding:4px 5px;">TIPO</th><th style="text-align:right;padding:4px 5px;">BASE</th><th style="text-align:right;padding:4px 5px;">CUOTA</th></tr></thead>
                    <tbody>${ivaRows}</tbody>
                </table>

                <div style="font-size:11px;font-weight:800;color:#192a56;margin:0 0 6px;">OTROS INGRESOS</div>
                <table style="width:100%;border-collapse:collapse;font-size:9px;margin-bottom:14px;">
                    <thead><tr style="background:#f3f4f6;color:#192a56;"><th style="text-align:left;padding:4px 5px;">FECHA</th><th style="text-align:left;padding:4px 5px;">ORIGEN</th><th style="text-align:right;padding:4px 5px;">BASE</th><th style="text-align:right;padding:4px 5px;">IVA</th><th style="text-align:right;padding:4px 5px;">IRPF</th><th style="text-align:right;padding:4px 5px;">TOTAL</th></tr></thead>
                    <tbody>${ingRows}</tbody>
                </table>

                <div style="font-size:11px;font-weight:800;color:#192a56;margin:0 0 6px;">GASTOS RECIBIDOS</div>
                <table style="width:100%;border-collapse:collapse;font-size:9px;margin-bottom:14px;">
                    <thead><tr style="background:#f3f4f6;color:#192a56;"><th style="text-align:left;padding:4px 5px;">Nº FACTURA</th><th style="text-align:left;padding:4px 5px;">FECHA</th><th style="text-align:left;padding:4px 5px;">PROVEEDOR</th><th style="text-align:right;padding:4px 5px;">BASE</th><th style="text-align:right;padding:4px 5px;">IVA</th><th style="text-align:right;padding:4px 5px;">TOTAL</th></tr></thead>
                    <tbody>${gasRows}</tbody>
                </table>

                <div style="border-top:1px solid #d1d5db;padding-top:8px;margin-top:10px;font-size:8px;color:#475569;text-align:center;">
                    Generado el ${esc(fmtDateTime(Date.now()))} · ReparApp Premium
                </div>
            </div>`;
        }

        async exportFiscalPdf(year, periodLabel) {
            const data = await this._loadBranchBusinessData();
            const company = await this._companyData();
            const yr = Number(year) || new Date().getFullYear();
            const html = this._buildFiscalHtml(yr, periodLabel || ('Año ' + yr), data, company);
            const filename = `Libro_Facturas_${yr}_${Date.now()}.pdf`;
            await this._renderPdfFromHtml(html, filename);
            return filename;
        }

        // ───────────────────────── Informe Empresarial (BusinessReportGenerator) ─────────────────────────
        async computeBusinessReport() {
            const data = await this._loadBranchBusinessData();
            const facturas = (data.facturas || []).filter(f => {
                if (!f || f.deleted) return false;
                const tipo = String(f.tipo_documento || f.tipoDocumento || 'FAC').toUpperCase();
                if (tipo === 'PRE' || tipo === 'PRESUPUESTO') return false;
                return !isFacturaAnulada(f);
            });
            const gastos = (data.gastos || []).filter(g => !g.deleted && !isExcludedDoc(g));
            const ingresos = (data.ingresos || []).filter(i => !i.deleted && !isExcludedDoc(i));
            const repairs = (data.reparaciones || []).filter(r => !r.deleted);
            const tpvKeywords = ['protector', 'funda', 'cristal templado', 'cargador', 'cable', 'auricular', 'soporte', 'altavoz bluetooth', 'tarjeta', 'memoria', 'pendrive', 'raton', 'teclado'];
            let servicesRevenue = 0, salesRevenue = 0, totalGross = 0;
            for (const inv of facturas) {
                totalGross += num(inv.total, 0);
                const base = num(inv.base_imponible ?? inv.baseImponible ?? inv.subtotal ?? inv.base, 0);
                const items = getFacturaLineas(inv);
                if (!items.length) {
                    const notes = String(inv.notas || '').toLowerCase();
                    if (tpvKeywords.some(k => notes.includes(k))) salesRevenue += base; else servicesRevenue += base;
                } else {
                    const totalItems = items.reduce((s, it) => s + num(it.total, 0), 0);
                    for (const it of items) {
                        const concept = String(it.concepto ?? it.descripcion ?? it.nombre ?? '').toLowerCase();
                        const itemBase = totalItems > 0 ? (num(it.total, 0) / totalItems) * base : 0;
                        if (tpvKeywords.some(k => concept.includes(k))) salesRevenue += itemBase; else servicesRevenue += itemBase;
                    }
                }
            }
            for (const inc of ingresos) {
                const base = num(inc.base_imponible ?? inc.base, 0);
                totalGross += num(inc.total, base);
                const concept = String(inc.concepto || '').toLowerCase();
                if (tpvKeywords.some(k => concept.includes(k))) salesRevenue += base; else servicesRevenue += base;
            }
            const totalNet = servicesRevenue + salesRevenue;
            const expensesBase = gastos.reduce((s, g) => s + num(g.base_imponible ?? g.base, 0), 0);
            const netProfit = totalNet - expensesBase;
            const profitMargin = totalNet > 0 ? (netProfit / totalNet) * 100 : 0;

            const now = Date.now();
            const delivered = repairs.filter(r => String(r.estado || '').toLowerCase() === 'entregado' || String(r.estado || '').toLowerCase() === 'entregada');
            const activeWarranties = delivered.filter(r => {
                const end = toMs(r.fecha_fin_garantia ?? r.fechaFinGarantia);
                return end && end > now;
            }).length;
            const warrantyRepairs = repairs.filter(r => String(r.estado || '').toLowerCase() === 'garantia').length;
            const warrantyRatio = delivered.length > 0 ? warrantyRepairs / delivered.length : 0;

            const repairIdsWithParts = new Set();
            let totalParts = 0;
            for (const r of repairs) {
                const parts = Array.isArray(r.parts) ? r.parts : (Array.isArray(r.piezas) ? r.piezas : []);
                if (parts.length) { repairIdsWithParts.add(r.id); totalParts += parts.reduce((s, p) => s + int(p.cantidad ?? p.qty, 1), 0); }
            }
            const repairClients = new Set(repairs.map(r => String(r.cliente_id || r.clienteId || '')).filter(Boolean));
            const directSaleClients = new Set(facturas.filter(f => !(f.reparacion_id || f.reparacionId)).map(f => String(f.cliente_id || f.clienteId || '')).filter(Boolean));
            let crossClients = 0;
            for (const c of repairClients) if (directSaleClients.has(c)) crossClients++;
            const crossRatio = repairClients.size ? crossClients / repairClients.size : 0;
            const avgTicket = facturas.length ? facturas.reduce((s, f) => s + num(f.total, 0), 0) / facturas.length : 0;

            const techMap = new Map();
            for (const r of repairs) {
                if (!r.tecnico_id && !r.tecnicoId && !r.assigned_to_id) continue;
                if (String(r.estado || '').toLowerCase() !== 'listo' && String(r.estado || '').toLowerCase() !== 'entregado') continue;
                const id = String(r.tecnico_id ?? r.tecnicoId ?? r.assigned_to_id);
                if (!techMap.has(id)) techMap.set(id, { name: (window.backupManager && null) || ('Téc. #' + id), totalLabor: 0, count: 0 });
                const t = techMap.get(id);
                t.totalLabor += num(r.precio ?? r.mano_obra ?? r.manoObra, 0);
                t.count++;
            }
            const techPerformance = [...techMap.values()].sort((a, b) => b.totalLabor - a.totalLabor);

            return {
                metrics: {
                    totalRevenue: round2(totalNet), totalGrossRevenue: round2(totalGross),
                    partsCost: round2(expensesBase), netProfit: round2(netProfit),
                    profitMargin: round2(profitMargin), servicesRevenue: round2(servicesRevenue), salesRevenue: round2(salesRevenue)
                },
                warranty: { activeWarranties, warrantyRepairsCount: warrantyRepairs, warrantyRatio },
                crossData: { repairsWithPartsCount: repairIdsWithParts.size, averagePartsPerRepair: repairs.length ? totalParts / repairs.length : 0, crossSalesRatio: crossRatio, averageTicket: round2(avgTicket) },
                techPerformance
            };
        }

        _buildBusinessHtml(report, periodLabel, company) {
            const m = report.metrics, w = report.warranty, c = report.crossData;
            const cur = company.currencySymbol || '€';
            const fmt = (n) => fmtNum(n) + ' ' + cur;
            const techRows = report.techPerformance.length
                ? report.techPerformance.map(t => `<tr><td>${esc(t.name.toUpperCase())}</td><td style="text-align:right;">${esc(fmt(t.totalLabor))}</td><td style="text-align:right;">${int(t.count)}</td></tr>`).join('')
                : '<tr><td colspan="3" style="color:#6b7280;">Sin datos</td></tr>';
            const card = (label, value, color) => `<div style="flex:1;background:#f3f4f6;border-left:5px solid ${color};border-radius:6px;padding:10px 12px;">
                <div style="font-size:8px;color:#6b7280;font-weight:700;">${esc(label)}</div>
                <div style="font-size:15px;font-weight:800;margin-top:4px;color:#111827;">${esc(value)}</div>
            </div>`;
            return `
            <div style="font-family:Arial,Helvetica,sans-serif;color:#111827;padding:24px 30px;background:#ffffff;width:794px;box-sizing:border-box;">
                <div style="background:#192a56;color:#ffffff;padding:16px 20px;border-radius:4px 4px 0 0;display:flex;justify-content:space-between;align-items:center;">
                    <div>
                        <div style="font-size:19px;font-weight:800;">${esc(String(company.nombre || 'ReparApp Premium').toUpperCase())}</div>
                        <div style="font-size:10px;margin-top:3px;">INFORME DE RENDIMIENTO EMPRESARIAL</div>
                    </div>
                    <div style="font-size:10px;text-align:right;">Periodo: ${esc(periodLabel || 'General')}</div>
                </div>
                <div style="padding:18px 4px;">
                    <div style="font-size:12px;font-weight:800;color:#192a56;margin-bottom:8px;">RESUMEN FINANCIERO</div>
                    <div style="display:flex;gap:12px;margin-bottom:10px;">
                        ${card('INGRESOS TOTALES', fmt(m.totalRevenue), '#192a56')}
                        ${card('COSTE DE REPUESTOS / GASTOS', fmt(m.partsCost), '#d63031')}
                    </div>
                    <div style="display:flex;gap:12px;margin-bottom:18px;">
                        ${card('BENEFICIO NETO', fmt(m.netProfit), '#00b894')}
                        ${card('MARGEN OPERATIVO', fmtNum(m.profitMargin) + '%', '#192a56')}
                    </div>

                    <div style="font-size:12px;font-weight:800;color:#192a56;margin-bottom:8px;">DISTRIBUCIÓN DE INGRESOS</div>
                    <div style="display:flex;gap:12px;margin-bottom:18px;">
                        ${card('SERVICIOS TALLER', fmt(m.servicesRevenue), '#007aff')}
                        ${card('VENTAS DIRECTA / TPV', fmt(m.salesRevenue), '#ff9500')}
                    </div>

                    <div style="font-size:12px;font-weight:800;color:#192a56;margin-bottom:8px;">CALIDAD Y EFICIENCIA DEL SAT</div>
                    <div style="display:flex;gap:12px;margin-bottom:18px;">
                        ${card('GARANTÍAS ACTIVAS', int(w.activeWarranties) + ' UNID.', '#192a56')}
                        ${card('TASA DE RE-ENTRADA', fmtNum(w.warrantyRatio * 100) + '%', w.warrantyRatio > 0.05 ? '#d63031' : '#00b894')}
                    </div>

                    <div style="font-size:12px;font-weight:800;color:#192a56;margin-bottom:8px;">RENDIMIENTO DEL EQUIPO</div>
                    <table style="width:100%;border-collapse:collapse;font-size:10px;margin-bottom:18px;">
                        <thead><tr style="background:#f3f4f6;color:#192a56;"><th style="text-align:left;padding:5px;">TÉCNICO</th><th style="text-align:right;padding:5px;">M. OBRA</th><th style="text-align:right;padding:5px;">REP. ACTIVAS</th></tr></thead>
                        <tbody>${techRows}</tbody>
                    </table>

                    <div style="font-size:12px;font-weight:800;color:#192a56;margin-bottom:8px;">INDICADORES COMERCIALES</div>
                    <div style="display:flex;gap:12px;margin-bottom:18px;">
                        ${card('TICKET MEDIO', fmt(c.averageTicket), '#192a56')}
                        ${card('VENTA CRUZADA', fmtNum(c.crossSalesRatio * 100) + '%', '#192a56')}
                    </div>

                    <div style="border-top:1px solid #d1d5db;padding-top:10px;font-size:8px;color:#6b7280;text-align:center;">
                        Informe generado automáticamente por ReparApp Premium el ${esc(fmtDateTime(Date.now()))}
                    </div>
                </div>
            </div>`;
        }

        async exportBusinessPdf(periodLabel) {
            const report = await this.computeBusinessReport();
            const company = await this._companyData();
            const html = this._buildBusinessHtml(report, periodLabel || 'Histórico', company);
            const filename = `Informe_Empresarial_${Date.now()}.pdf`;
            await this._renderPdfFromHtml(html, filename);
            return filename;
        }

        // ───────────────────────── PDF de fotos de reparación (RepairPhotosPdfGenerator) ─────────────────────────
        async exportRepairPhotosPdf(repair, client, images, title) {
            const company = await this._companyData();
            const list = Array.isArray(images) ? images.filter(x => typeof x === 'string' && (x.startsWith('data:image') || x.startsWith('blob:') || x.startsWith('http'))) : [];
            const chunks = [];
            for (let i = 0; i < list.length; i += 2) chunks.push(list.slice(i, i + 2));
            if (chunks.length === 0) chunks.push([]);
            const repTitle = title || 'INFORME FOTOGRÁFICO DE REPARACIÓN';
            const cliName = client ? `${client.nombre || ''} ${client.apellidos || client.apellido || ''}`.trim() : '---';
            const device = `${repair?.marca || ''} ${repair?.modelo || ''}`.trim() || '---';
            const pages = chunks.map((pair, pIdx) => {
                const imgs = pair.map((src, idx) => `<div style="margin:0 0 14px;">
                    <div style="width:100%;height:300px;border:1px solid #e5e7eb;border-radius:6px;display:flex;align-items:center;justify-content:center;background:#fafafa;overflow:hidden;">
                        <img src="${src}" style="max-width:100%;max-height:300px;object-fit:contain;">
                    </div>
                    <div style="font-size:8px;color:#6b7280;font-style:italic;margin-top:3px;">Foto #${pIdx * 2 + idx + 1}</div>
                </div>`).join('');
                return `<div style="page-break-after:${pIdx < chunks.length - 1 ? 'always' : 'auto'};font-family:Arial,Helvetica,sans-serif;color:#111827;padding:22px 26px;background:#ffffff;width:794px;box-sizing:border-box;min-height:1040px;">
                    <div style="border-bottom:3px solid #192a56;padding-bottom:8px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:flex-start;">
                        <div>
                            <div style="font-size:15px;font-weight:800;color:#192a56;">${esc(String(repTitle).toUpperCase())}</div>
                            <div style="font-size:8.5px;color:#475569;margin-top:4px;">${esc(String(company.nombre || 'ReparApp Premium'))}${company.direccion ? ' · ' + esc(company.direccion) : ''}${company.telefono ? ' · Tel: ' + esc(company.telefono) : ''}${company.cif ? ' · CIF: ' + esc(company.cif) : ''}</div>
                        </div>
                        <div style="font-size:9px;color:#192a56;text-align:right;">Página ${pIdx + 1} / ${chunks.length}</div>
                    </div>
                    <div style="background:#f5f6fa;border-radius:6px;padding:8px 10px;font-size:9px;color:#334155;margin-bottom:12px;">
                        <strong>Cliente:</strong> ${esc(cliName)} &nbsp;·&nbsp; <strong>Equipo:</strong> ${esc(device)} &nbsp;·&nbsp; <strong>ID:</strong> ${esc(String(repair?.id || '').slice(0, 8))}
                        ${repair?.imei || repair?.imei_serial ? ' &nbsp;·&nbsp; <strong>IMEI/SN:</strong> ' + esc(repair.imei || repair.imei_serial) : ''}
                    </div>
                    ${imgs || '<div style="color:#6b7280;font-size:11px;padding:20px 0;">Sin fotos disponibles para esta reparación</div>'}
                </div>`;
            }).join('');
            const filename = `Fotos_Reparacion_${String(repair?.numero_reparacion || repair?.id || Date.now()).slice(0, 8)}_${Date.now()}.pdf`;
            await this._renderPdfFromHtml(pages, filename);
            return filename;
        }

    }

    window.ReportExporter = new ReportExporter();
})();
