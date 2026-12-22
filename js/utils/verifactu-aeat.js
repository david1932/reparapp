/**
 * VerifactuAeat — motor AEAT (RD 1007/2023, Orden HAC/1177/2024)
 * Especificaciones oficiales usadas:
 *  - Huella/hash v0.1.2 (27/08/2024): SHA-256 hex MAYÚSCULAS.
 *    Alta:      IDEmisorFactura&NumSerieFactura&FechaExpedicionFactura&TipoFactura&
 *               CuotaTotal&ImporteTotal&Huella(anterior)&FechaHoraHusoGenRegistro
 *    Anulación: IDEmisorFacturaAnulada&NumSerieFacturaAnulada&
 *               FechaExpedicionFacturaAnulada&Huella(anterior)&FechaHoraHusoGenRegistro
 *  - QR v0.5.0 (10/12/2025): ValidarQR (VERI*FACTU) / ValidarQRNoVerifactu (NO VERI*FACTU),
 *    ？”
QR tributario:” encima y, en VERI*FACTU, leyenda “Factura verificable en la sede electrónica de la AEAT”.
 *  - XML: esquemas oficiales SuministroLR.xsd / SuministroInformacion.xsd (Tike v1.0).
 *
 * El registro generado es INMUTABLE: se guarda dentro de factura.desglose_iva en un
 * sobre JSON {version:2, entries:[...], aeat:{...}} (compatible con Android y sync).
 */
class VerifactuAeat {
    static get SCHEMA() { return 'AEAT-VERIFACTU-1.0'; }
    static get NS_LR() { return 'https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroLR.xsd'; }
    static get NS_SF() { return 'https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd'; }
    static get NS_EVENTO() { return 'https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/EventosSIF.xsd'; }

    static get DEFAULT_CONFIG() {
        return {
            modo: 'NO_VERIFACTU',
            entorno: 'produccion',
            productorNombre: '',
            productorNif: '',
            sistemaNombre: 'ReparApp Premium',
            sistemaId: 'RP',
            sistemaVersion: '1.1.0',
            numeroInstalacion: 'REPARAPP',
            tipoUsoSoloVerifactu: 'N',
            tipoUsoMultiOT: 'N',
            indicadorMultiplesOT: 'N'
        };
    }

    static money(v) {
        const n = Number(v);
        const safe = Number.isFinite(n) ? n : 0;
        // Redondeo HALF_UP robusto frente a binario (1.005 -> 1.01; 12.345 -> 12.35)
        const bump = Math.sign(safe) * Number.EPSILON * Math.max(1, Math.abs(safe));
        const r = Math.round((safe + bump) * 100) / 100;
        if (Object.is(r, -0) || r === 0) return '0.00';
        return r.toFixed(2);
    }

    static num(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
    static str(v) { return String(v == null ? '' : v); }
    static trim(v) { return this.str(v).trim(); }
    static xmlEsc(v) {
        return this.str(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    }

    static sha256Hex(text) {
        const bytes = new TextEncoder().encode(String(text));
        if (globalThis.crypto && globalThis.crypto.subtle) {
            return globalThis.crypto.subtle.digest('SHA-256', bytes).then(buf =>
                Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase());
        }
        // Entorno Node (tests) sin WebCrypto global
        try {
            const nodeCrypto = require('crypto');
            return Promise.resolve(nodeCrypto.createHash('sha256').update(bytes).digest('hex').toUpperCase());
        } catch (e) {
            return Promise.reject(new Error('SHA-256 no disponible'));
        }
    }

    static fechaDMY(ms) {
        const d = new Date(Number(ms));
        const ok = isNaN(d.getTime()) ? new Date() : d;
        const p = n => String(n).padStart(2, '0');
        return `${p(ok.getDate())}-${p(ok.getMonth() + 1)}-${ok.getFullYear()}`;
    }

    static fechaHoraHuso(ms) {
        const d = new Date(Number(ms));
        const ok = isNaN(d.getTime()) ? new Date() : d;
        const p = n => String(n).padStart(2, '0');
        const off = -ok.getTimezoneOffset();
        const sign = off >= 0 ? '+' : '-';
        const abs = Math.abs(off);
        const hh = p(Math.floor(abs / 60)), mm = p(abs % 60);
        // Formato exacto xs:dateTime con huso: YYYY-MM-DDThh:mm:ss+hh:mm
        return `${ok.getFullYear()}-${p(ok.getMonth() + 1)}-${p(ok.getDate())}T${p(ok.getHours())}:${p(ok.getMinutes())}:${p(ok.getSeconds())}${sign}${hh}:${mm}`;
    }

    static normalizeTipoDocumento(factura) {
        const raw = this.trim(factura && (factura.tipo_documento ?? factura.tipoDocumento ?? factura.tipo)).toUpperCase();
        if (['FAC', 'FACTURA', 'INVOICE'].includes(raw)) return 'FAC';
        if (['T', 'TICKET', 'VENTA'].includes(raw)) return 'T';
        if (['FR', 'RECTIFICATIVA', 'RECTIFICACION', 'R'].includes(raw)) return 'FR';
        if (['PRE', 'PRESUPUESTO', 'BUDGET', 'PRO'].includes(raw)) return 'PRE';
        return raw;
    }

    static esTipoFiscal(factura) {
        return ['FAC', 'T', 'FR'].includes(this.normalizeTipoDocumento(factura));
    }

    static nifValido(nif) {
        const s = this.trim(nif).toUpperCase().replace(/[\s.-]/g, '');
        return /^[A-Z0-9]{9}$/.test(s) ? s : '';
    }

    static parseMeta(raw) {
        if (!raw) return null;
        let obj = raw;
        if (typeof raw === 'string') {
            try { obj = JSON.parse(raw); } catch (e) { return null; }
        }
        const meta = obj && !Array.isArray(obj) && obj.aeat ? obj.aeat : null;
        return meta && meta.schema === this.SCHEMA ? meta : null;
    }

    /** Devuelve el array de entradas IVA, tanto si el JSON es legacy (array) como sobre v2. */
    static parseEntries(raw) {
        if (!raw) return [];
        let obj = raw;
        if (typeof raw === 'string') {
            try { obj = JSON.parse(raw); } catch (e) { return []; }
        }
        if (Array.isArray(obj)) return obj;
        if (obj && Array.isArray(obj.entries)) return obj.entries;
        return [];
    }

    static serializeEnvelope(entries, meta) {
        const list = Array.isArray(entries) ? entries : [];
        return JSON.stringify({ version: 2, entries: list, aeat: meta || null });
    }

    /**
     * Desglose AEAT monorrate (la app trabaja un único % IVA por factura).
     * tipo: "21", "10", "4", "EX" (exenta). Base y cuota en valor absoluto/positivo.
     */
    static calcularDesgloseAeat(factura) {
        const f = factura || {};
        let base = this.num(f.base_imponible ?? f.baseImponible ?? f.subtotal ?? f.base ?? 0);
        let cuota = this.num(f.iva ?? 0);
        const pct = this.num(f.porcentaje_iva ?? f.porcentajeIVA ?? f.impuestos ?? 21);
        // Rectificativas: se conservan los signos (base y cuota negativas)
        // Exento solo si el tipo es 0 (no por cuota redondeada a 0,00 en importes de céntimos)
        const exento = pct === 0 && Math.abs(cuota) < 0.005;
        const tipo = exento ? 'EX' : String(Number(pct.toFixed(2)));
        return [{ tipo, base: this.money(base), cuota: this.money(cuota) }];
    }

    static cuotaTotal(factura, entries) {
        const list = Array.isArray(entries) && entries.length ? entries : this.calcularDesgloseAeat(factura);
        return this.money(list.reduce((s, e) => s + this.num(e.cuota), 0));
    }

    static baseTotal(factura, entries) {
        const list = Array.isArray(entries) && entries.length ? entries : this.calcularDesgloseAeat(factura);
        return this.money(list.reduce((s, e) => s + this.num(e.base), 0));
    }

    /** ImporteTotal AEAT = base + cuota (NO incluye retención IRPF; FAQ AEAT 19). */
    static importeTotalAeat(factura, entries) {
        return this.money(this.num(this.baseTotal(factura, entries)) + this.num(this.cuotaTotal(factura, entries)));
    }

    static tipoFacturaAeat(factura, opts = {}) {
        const doc = this.normalizeTipoDocumento(factura);
        const meta = opts.meta || this.parseMeta(factura && (factura.desglose_iva ?? factura.desgloseIva));
        if (meta && meta.tipoFactura) return meta.tipoFactura;
        if (doc === 'FR') {
            const origDoc = this.normalizeTipoDocumento(opts.originalFactura || {});
            // R5: rectificativa de factura simplificada (ticket)
            if (origDoc === 'T' || opts.origenSimplificada) return 'R5';
            return 'R1';
        }
        if (doc === 'T') return 'F2';
        if (doc === 'FAC') {
            const nif = this.nifValido(opts.clienteNif ?? factura?.cliente_dni ?? factura?.clienteNif);
            return nif ? 'F1' : 'F2';
        }
        return 'F2';
    }

    static motivoLegacyToTipo(factura, originalFactura) {
        // Los motivos S1/S2/I1..I4 de la app no son el TipoFactura AEAT; se mapea a R1/R5.
        return this.tipoFacturaAeat(factura, { originalFactura });
    }

    static async loadConfig(sucursalId) {
        const cfg = { ...this.DEFAULT_CONFIG };
        try {
            if (typeof db === 'undefined' || !db || !db.getConfig) return cfg;
            const g = async (k) => (await db.getConfig(k).catch(() => null));
            const empresa = await g('company_name') || 'ReparApp Premium';
            const titular = await g('company_legal_name') || empresa;
            const cif = await g('company_dni') || await g('company_tax_id') || '';
            const modoRaw = this.trim(await g('verifactu_mode')).toUpperCase();
            const enabled = await g('verifactu_enabled');
            const mode = modoRaw === 'VERIFACTU' ? 'VERIFACTU' : (modoRaw === 'NO_VERIFACTU' ? 'NO_VERIFACTU' : ((enabled === true || enabled === 'true') ? 'VERIFACTU' : 'NO_VERIFACTU'));
            cfg.modo = mode;
            cfg.entorno = (this.trim(await g('verifactu_environment')).toLowerCase() === 'pruebas') ? 'pruebas' : 'produccion';
            cfg.emisorNombre = titular || empresa;
            cfg.emisorNif = this.trim(cif).toUpperCase();
            cfg.productorNombre = this.trim(await g('verifactu_productor_nombre')) || cfg.emisorNombre || 'ReparApp Premium';
            cfg.productorNif = this.nifValido(await g('verifactu_productor_nif')) || this.nifValido(cfg.emisorNif);
            cfg.sistemaNombre = this.trim(await g('verifactu_sistema_nombre')) || 'ReparApp Premium';
            cfg.sistemaId = (this.trim(await g('verifactu_sistema_id')) || 'RP').slice(0, 2);
            cfg.sistemaVersion = this.trim(await g('verifactu_sistema_version')) || '1.1.0';
            cfg.numeroInstalacion = this.trim(await g('verifactu_numero_instalacion')) || ('REPARAPP-' + (sucursalId || 'default')).slice(0, 100);
            // El sistema es DUAL (puede emitir VERI*FACTU o NO VERI*FACTU): no es "SOLO VERI*FACTU".
            cfg.tipoUsoSoloVerifactu = 'N';
        } catch (e) { /* usa defaults */ }
        return cfg;
    }

    static async loadClienteData(factura) {
        try {
            const cid = factura?.cliente_id || factura?.clienteId;
            if (!cid || typeof db === 'undefined' || !db || !db.getCliente) return null;
            if (String(cid) === '00000000-0000-0000-0000-000000000000' || cid === 'CLIENTE_GENERAL') return null;
            const c = await db.getCliente(cid);
            if (!c) return null;
            const nombre = [c.nombre, c.apellidos || c.apellido].filter(Boolean).join(' ').trim() || c.razon_social || 'Cliente';
            return { nif: this.nifValido(c.dni || c.nif || c.cif), nombre: nombre.slice(0, 120) };
        } catch (e) { return null; }
    }

    static normalizeFacturaData(factura, opts = {}) {
        const f = factura || {};
        const entries = (Array.isArray(opts.entries) && opts.entries.length) ? opts.entries : this.calcularDesgloseAeat(f);
        const base = this.baseTotal(f, entries);
        const cuota = this.cuotaTotal(f, entries);
        const importe = this.importeTotalAeat(f, entries);
        const fechaMs = Number(f.fecha ?? f.fecha_creacion ?? Date.now());
        const numSerie = this.trim(f.numero || f.numeroFactura || f.numero_factura || '').slice(0, 60);
        const fechaDMY = this.fechaDMY(fechaMs);
        return {
            numSerieFactura: numSerie,
            numSerie: numSerie,
            fechaExpedicionFactura: fechaDMY,
            fechaExpedicion: fechaDMY,
            baseTotal: base,
            cuotaTotal: cuota,
            importeTotal: importe,
            entries,
            descripcionOperacion: this.trim(f.descripcion || f.concepto || f.notas || (Array.isArray(f.lineas) && f.lineas[0] && (f.lineas[0].concepto || f.lineas[0].descripcion)) || 'Prestación de servicios / venta de bienes').slice(0, 500),
            tipoDocumento: this.normalizeTipoDocumento(f),
            fechaMs: Number.isFinite(fechaMs) ? fechaMs : Date.now()
        };
    }

    static buildSystemXml(cfg) {
        const nombre = this.xmlEsc((cfg.productorNombre || 'ReparApp Premium').slice(0, 120));
        const nif = this.nifValido(cfg.productorNif);
        const idOtro = nif ? '' : `<sf:IDOtro><sf:IDType>07</sf:IDType><sf:ID>${this.xmlEsc((cfg.productorNif || 'NOINFORMADO').slice(0,20))}</sf:ID></sf:IDOtro>`;
        const idNode = nif ? `<sf:NIF>${this.xmlEsc(nif)}</sf:NIF>` : idOtro;
        const sn = this.xmlEsc((cfg.sistemaId || 'RP').slice(0, 2).toUpperCase());
        return `<sf:SistemaInformatico>` +
            `<sf:NombreRazon>${nombre}</sf:NombreRazon>${idNode}` +
            `<sf:NombreSistemaInformatico>${this.xmlEsc((cfg.sistemaNombre || 'ReparApp Premium').slice(0,30))}</sf:NombreSistemaInformatico>` +
            `<sf:IdSistemaInformatico>${sn}</sf:IdSistemaInformatico>` +
            `<sf:Version>${this.xmlEsc((cfg.sistemaVersion || '1.1.0').slice(0,50))}</sf:Version>` +
            `<sf:NumeroInstalacion>${this.xmlEsc((cfg.numeroInstalacion || 'REPARAPP').slice(0,100))}</sf:NumeroInstalacion>` +
            `<sf:TipoUsoPosibleSoloVerifactu>${cfg.tipoUsoSoloVerifactu === 'S' ? 'S' : 'N'}</sf:TipoUsoPosibleSoloVerifactu>` +
            `<sf:TipoUsoPosibleMultiOT>${cfg.tipoUsoMultiOT === 'S' ? 'S' : 'N'}</sf:TipoUsoPosibleMultiOT>` +
            `<sf:IndicadorMultiplesOT>${cfg.indicadorMultiplesOT === 'S' ? 'S' : 'N'}</sf:IndicadorMultiplesOT>` +
            `</sf:SistemaInformatico>`;
    }

    static encadenamientoXml(prev) {
        if (!prev || !prev.huella) return `<sf:Encadenamiento><sf:PrimerRegistro>S</sf:PrimerRegistro></sf:Encadenamiento>`;
        return `<sf:Encadenamiento><sf:RegistroAnterior>` +
            `<sf:IDEmisorFactura>${this.xmlEsc(prev.nif)}</sf:IDEmisorFactura>` +
            `<sf:NumSerieFactura>${this.xmlEsc(prev.numSerie)}</sf:NumSerieFactura>` +
            `<sf:FechaExpedicionFactura>${this.xmlEsc(prev.fechaExpedicion)}</sf:FechaExpedicionFactura>` +
            `<sf:Huella>${this.xmlEsc(prev.huella)}</sf:Huella>` +
            `</sf:RegistroAnterior></sf:Encadenamiento>`;
    }

    static cadenaHuellaAlta(d) {
        return `IDEmisorFactura=${this.trim(d.nif)}` +
            `&NumSerieFactura=${this.trim(d.numSerie)}` +
            `&FechaExpedicionFactura=${this.trim(d.fechaExpedicion)}` +
            `&TipoFactura=${this.trim(d.tipoFactura)}` +
            `&CuotaTotal=${this.money(d.cuotaTotal)}` +
            `&ImporteTotal=${this.money(d.importeTotal)}` +
            `&Huella=${this.trim(d.huellaAnterior || '')}` +
            `&FechaHoraHusoGenRegistro=${this.trim(d.fechaHoraHuso)}`;
    }

    static cadenaHuellaAnulacion(d) {
        return `IDEmisorFacturaAnulada=${this.trim(d.nif)}` +
            `&NumSerieFacturaAnulada=${this.trim(d.numSerie)}` +
            `&FechaExpedicionFacturaAnulada=${this.trim(d.fechaExpedicion)}` +
            `&Huella=${this.trim(d.huellaAnterior || '')}` +
            `&FechaHoraHusoGenRegistro=${this.trim(d.fechaHoraHuso)}`;
    }

    static async huellaAlta(d) { return this.sha256Hex(this.cadenaHuellaAlta(d)); }
    static async huellaAnulacion(d) { return this.sha256Hex(this.cadenaHuellaAnulacion(d)); }

    static buildAltaXml(reg) {
        const d = reg.data;
        const entries = d.entries.map(e => {
            const exento = String(e.tipo).toUpperCase() === 'EX';
            const base = this.money(e.base);
            const cuota = this.money(e.cuota);
            const tipoImp = exento ? '' : `<sf:TipoImpositivo>${this.xmlEsc(String(e.tipo).replace(',', '.'))}</sf:TipoImpositivo>`;
            const calif = exento ? `<sf:OperacionExenta>E1</sf:OperacionExenta>` : `<sf:CalificacionOperacion>S1</sf:CalificacionOperacion>`;
            const cuotaNode = exento ? '' : `<sf:CuotaRepercutida>${cuota}</sf:CuotaRepercutida>`;
            return `<sf:DetalleDesglose><sf:Impuesto>01</sf:Impuesto><sf:ClaveRegimen>01</sf:ClaveRegimen>${calif}${tipoImp}<sf:BaseImponibleOimporteNoSujeto>${base}</sf:BaseImponibleOimporteNoSujeto>${cuotaNode}</sf:DetalleDesglose>`;
        }).join('');

        const tipo = d.tipoFactura;
        const rect = tipo.startsWith('R');
        let rectXml = '';
        if (rect) {
            const tipoRect = reg.tipoRectificativa || 'I';
            rectXml += `<sf:TipoRectificativa>${tipoRect}</sf:TipoRectificativa>`;
            if (d.original) {
                rectXml += `<sf:FacturasRectificadas><sf:IDFacturaRectificada>` +
                    `<sf:IDEmisorFactura>${this.xmlEsc(d.original.nif)}</sf:IDEmisorFactura>` +
                    `<sf:NumSerieFactura>${this.xmlEsc(d.original.numSerie)}</sf:NumSerieFactura>` +
                    `<sf:FechaExpedicionFactura>${this.xmlEsc(d.original.fechaExpedicion)}</sf:FechaExpedicionFactura>` +
                    `</sf:IDFacturaRectificada></sf:FacturasRectificadas>`;
                if (tipoRect === 'S') {
                    rectXml += `<sf:ImporteRectificacion>` +
                        `<sf:BaseRectificada>${this.money(d.original.base)}</sf:BaseRectificada>` +
                        `<sf:CuotaRectificada>${this.money(d.original.cuota)}</sf:CuotaRectificada>` +
                        `</sf:ImporteRectificacion>`;
                }
            }
        }
        // F2/R5 (simplificadas) NO pueden llevar bloque Destinatarios (validación AEAT)
        const permiteDestinatarios = /^(F1|F3|R[1-4])$/.test(tipo);
        let destXml = '';
        if (d.clienteNif && permiteDestinatarios) {
            destXml = `<sf:Destinatarios><sf:IDDestinatario><sf:NombreRazon>${this.xmlEsc((d.clienteNombre || 'Cliente').slice(0,120))}</sf:NombreRazon><sf:NIF>${this.xmlEsc(d.clienteNif)}</sf:NIF></sf:IDDestinatario></sf:Destinatarios>`;
        }
        return `<sf:RegistroAlta xmlns:sf="${this.NS_SF}">` +
            `<sf:IDVersion>1.0</sf:IDVersion>` +
            `<sf:IDFactura><sf:IDEmisorFactura>${this.xmlEsc(d.nif)}</sf:IDEmisorFactura><sf:NumSerieFactura>${this.xmlEsc(d.numSerie)}</sf:NumSerieFactura><sf:FechaExpedicionFactura>${this.xmlEsc(d.fechaExpedicion)}</sf:FechaExpedicionFactura></sf:IDFactura>` +
            (reg.refExterna ? `<sf:RefExterna>${this.xmlEsc(String(reg.refExterna).slice(0,60))}</sf:RefExterna>` : '') +
            `<sf:NombreRazonEmisor>${this.xmlEsc((d.nombreEmisor || d.nif).slice(0,120))}</sf:NombreRazonEmisor>` +
            `<sf:TipoFactura>${this.xmlEsc(tipo)}</sf:TipoFactura>` +
            rectXml +
            `<sf:DescripcionOperacion>${this.xmlEsc(d.descripcionOperacion)}</sf:DescripcionOperacion>` +
            destXml +
            `<sf:Desglose>${entries}</sf:Desglose>` +
            `<sf:CuotaTotal>${this.money(d.cuotaTotal)}</sf:CuotaTotal>` +
            `<sf:ImporteTotal>${this.money(d.importeTotal)}</sf:ImporteTotal>` +
            this.encadenamientoXml(reg.prev) +
            this.buildSystemXml(reg.cfg) +
            `<sf:FechaHoraHusoGenRegistro>${this.xmlEsc(d.fechaHoraHuso)}</sf:FechaHoraHusoGenRegistro>` +
            `<sf:TipoHuella>01</sf:TipoHuella>` +
            `<sf:Huella>${this.xmlEsc(reg.huella)}</sf:Huella>` +
            `</sf:RegistroAlta>`;
    }

    static buildAnulacionXml(reg) {
        const d = reg.data;
        return `<sf:RegistroAnulacion xmlns:sf="${this.NS_SF}">` +
            `<sf:IDVersion>1.0</sf:IDVersion>` +
            `<sf:IDFactura><sf:IDEmisorFacturaAnulada>${this.xmlEsc(d.nif)}</sf:IDEmisorFacturaAnulada><sf:NumSerieFacturaAnulada>${this.xmlEsc(d.numSerie)}</sf:NumSerieFacturaAnulada><sf:FechaExpedicionFacturaAnulada>${this.xmlEsc(d.fechaExpedicion)}</sf:FechaExpedicionFacturaAnulada></sf:IDFactura>` +
            this.encadenamientoXml(reg.prev) +
            this.buildSystemXml(reg.cfg) +
            `<sf:FechaHoraHusoGenRegistro>${this.xmlEsc(d.fechaHoraHuso)}</sf:FechaHoraHusoGenRegistro>` +
            `<sf:TipoHuella>01</sf:TipoHuella>` +
            `<sf:Huella>${this.xmlEsc(reg.huella)}</sf:Huella>` +
            `</sf:RegistroAnulacion>`;
    }

    /** Construye el sobre SOAP/XML de remisión con hasta 1000 registros. */
    static buildEnvelopeXml(records, cfg) {
        const list = Array.isArray(records) ? records.slice(0, 1000) : [];
        if (!list.length) throw new Error('Sin registros AEAT para el envío');
        const emit = cfg || list[0].cfg || {};
        const nombre = this.xmlEsc((emit.emisorNombre || emit.productorNombre || 'Empresa').slice(0, 120));
        const nif = this.nifValido(emit.emisorNif || emit.productorNif);
        if (!nif) throw new Error('NIF del obligado emisor no válido (9 caracteres)');
        const body = list.map(r => {
            const el = r.xml || (r.tipoRegistro === 'ANULACION' ? this.buildAnulacionXml(r) : this.buildAltaXml(r));
            return `<sfLR:RegistroFactura>${el}</sfLR:RegistroFactura>`;
        }).join('');
        return `<?xml version="1.0" encoding="UTF-8"?>` +
            `<sfLR:RegFactuSistemaFacturacion xmlns:sfLR="${this.NS_LR}" xmlns:sf="${this.NS_SF}">` +
            `<sfLR:Cabecera><sf:ObligadoEmision><sf:NombreRazon>${nombre}</sf:NombreRazon><sf:NIF>${nif}</sf:NIF></sf:ObligadoEmision></sfLR:Cabecera>` +
            body +
            `</sfLR:RegFactuSistemaFacturacion>`;
    }

    static parsePrevInfo(prevEvento) {
        if (!prevEvento) return null;
        const meta = prevEvento.aeatMeta || this.parseMeta(prevEvento.desgloseIva || prevEvento.desglose_iva);
        const huella = this.trim(prevEvento.hashEvento || prevEvento.hash_evento || (meta && meta.huella) || '');
        if (!huella) return null;
        const nif = this.nifValido(prevEvento.nifEmisor || (meta && meta.idEmisorFactura) || '');
        const numSerie = this.trim(prevEvento.numeroFactura || prevEvento.facturaNumero || (meta && meta.numSerieFactura) || '');
        const fecha = meta && meta.fechaExpedicionFactura ? meta.fechaExpedicionFactura : this.fechaDMY(prevEvento.fechaEvento || Date.now());
        return { huella, nif, numSerie, fechaExpedicion: fecha };
    }

    /**
     * Genera el registro AEAT (evento + sobre de factura) para una factura.
     * @returns {Promise<{event:Object, meta:Object, xml:string, envelope:string}>}
     */
    static async generar(factura, opts = {}) {
        const f = factura || {};
        const cfg = opts.cfg || await this.loadConfig(f.sucursal_id || f.sucursalId || null);
        const nif = this.nifValido(cfg.emisorNif || f.nifEmisor);
        if (!nif) throw new Error('Falta NIF/CIF de la empresa emisora para generar el registro VeriFactu');
        const tipoEvento = String(opts.tipoEvento || 'EMISION').toUpperCase();
        let prev = opts.prevInfo || this.parsePrevInfo(opts.prevEvento);
        if (prev && (!prev.nif || !prev.numSerie || !prev.fechaExpedicion)) prev = null;
        if (opts.prevEvento && !prev && typeof db !== 'undefined' && db && db.getFactura) {
            try {
                const pf = await db.getFactura(opts.prevEvento.facturaId || opts.prevEvento.factura_id);
                if (pf) {
                    const pm = this.parseMeta(pf.desglose_iva ?? pf.desgloseIva);
                    prev = {
                        huella: opts.prevEvento.hashEvento || opts.prevEvento.hash_evento,
                        nif: (pm && pm.idEmisorFactura) || this.nifValido(pf.nifEmisor) || nif,
                        numSerie: (pm && pm.numSerieFactura) || this.trim(pf.numero || pf.numeroFactura || ''),
                        fechaExpedicion: (pm && pm.fechaExpedicionFactura) || this.fechaDMY(pf.fecha || pf.fecha_creacion || Date.now())
                    };
                }
            } catch (e) { /* noop */ }
        }
        if (prev && (!prev.nif || !prev.numSerie)) {
            // No se puede construir RegistroAnterior completo: se corta cadena de forma explícita
            prev = null;
        }
        const existingMeta = opts.meta || this.parseMeta(f.desglose_iva ?? f.desgloseIva);
        const entries = Array.isArray(opts.entries) && opts.entries.length ? opts.entries : (existingMeta && existingMeta.entries) || this.parseEntries(f.desglose_iva ?? f.desgloseIva);
        const cliente = opts.cliente || await this.loadClienteData(f);
        const originalFactura = opts.originalFactura || (async () => {
            try {
                const oid = f.factura_original_id || f.facturaOriginalId;
                if (oid && typeof db !== 'undefined' && db && db.getFactura) return await db.getFactura(oid);
            } catch (e) {}
            return null;
        })();
        const orig = originalFactura && typeof originalFactura.then === 'function' ? await originalFactura : originalFactura;
        const origMeta = orig ? this.parseMeta(orig.desglose_iva ?? orig.desgloseIva) : null;

        const fechaGeneracion = Number(opts.now || Date.now());
        const data = this.normalizeFacturaData(f, { entries });
        data.nif = nif;
        data.nombreEmisor = (cfg.emisorNombre || f.nombreEmisor || f.emisorNombre || cfg.productorNombre || 'ReparApp Premium').slice(0, 120);
        data.fechaHoraHuso = opts.fechaHoraHuso || this.fechaHoraHuso(fechaGeneracion);
        data.clienteNif = cliente ? cliente.nif : this.nifValido(f.cliente_dni || f.clienteNif || '');
        data.clienteNombre = cliente ? cliente.nombre : (f.cliente_nombre || f.clienteNombre || 'Cliente');

        const isAnulacion = tipoEvento === 'ANULACION';
        let xml, huella, tipoRegistro, tipoFactura;
        if (isAnulacion) {
            tipoRegistro = 'ANULACION';
            tipoFactura = (origMeta && origMeta.tipoFactura) || this.tipoFacturaAeat(orig || f, { originalFactura: null, clienteNif: data.clienteNif });
            data.tipoFactura = tipoFactura;
            huella = await this.huellaAnulacion({ ...data, huellaAnterior: prev ? prev.huella : '' });
            const reg = { data, cfg, prev, huella, tipoRegistro };
            xml = this.buildAnulacionXml(reg);
        } else {
            tipoRegistro = 'ALTA';
            tipoFactura = this.tipoFacturaAeat(f, { originalFactura: orig, clienteNif: data.clienteNif, meta: null });
            data.tipoFactura = tipoFactura;
            const tipoRectificativa = (tipoFactura.startsWith('R')) ? (this.trim(f.tipo_rectificativa || f.tipoRectificativa).toUpperCase() === 'S' ? 'S' : 'I') : null;
            const original = orig ? {
                nif: (origMeta && origMeta.idEmisorFactura) || nif,
                numSerie: (origMeta && origMeta.numSerieFactura) || this.trim(orig.numero || orig.numeroFactura || ''),
                fechaExpedicion: (origMeta && origMeta.fechaExpedicionFactura) || this.fechaDMY(orig.fecha || orig.fecha_creacion || Date.now()),
                base: this.baseTotal(orig, this.parseEntries(orig.desglose_iva ?? orig.desgloseIva)),
                cuota: this.cuotaTotal(orig, this.parseEntries(orig.desglose_iva ?? orig.desgloseIva))
            } : null;
            data.original = original;
            if (tipoFactura.startsWith('R') && !original) {
                throw new Error('Factura rectificativa sin factura original localizable: no se puede generar el registro AEAT');
            }
            huella = await this.huellaAlta({ ...data, huellaAnterior: prev ? prev.huella : '' });
            const reg = { data, cfg, prev, huella, tipoRegistro, tipoRectificativa, refExterna: f.id || '' };
            xml = this.buildAltaXml(reg);
        }

        const meta = {
            schema: this.SCHEMA,
            modo: cfg.modo,
            tipoRegistro,
            tipoFactura,
            idEmisorFactura: data.nif,
            nombreRazonEmisor: data.nombreEmisor,
            numSerieFactura: data.numSerieFactura,
            fechaExpedicionFactura: data.fechaExpedicionFactura,
            fechaHoraHusoGenRegistro: data.fechaHoraHuso,
            baseTotal: data.baseTotal,
            cuotaTotal: data.cuotaTotal,
            importeTotal: data.importeTotal,
            desglose: data.entries,
            huella,
            huellaAnterior: prev ? prev.huella : null,
            primerRegistro: !prev,
            tipoRectificativa: data.tipoFactura && data.tipoFactura.startsWith('R') ? (this.trim(f.tipo_rectificativa || f.tipoRectificativa).toUpperCase() === 'S' ? 'S' : 'I') : null,
            facturaOriginal: data.original || null,
            sistema: {
                nombre: cfg.sistemaNombre, id: cfg.sistemaId, version: cfg.sistemaVersion,
                numeroInstalacion: cfg.numeroInstalacion, productorNif: cfg.productorNif || data.nif,
                productorNombre: cfg.productorNombre || data.nombreEmisor
            },
            xml
        };
        // Persistimos los datos AEAT dentro del sobre desglose_iva (compatible Android)
        const envelope = this.serializeEnvelope(data.entries, meta);
        const event = {
            id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : ('vf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 11)),
            tipo: isAnulacion ? 'ANULACION' : (tipoEvento === 'RECTIFICACION' ? 'RECTIFICACION' : 'EMISION'),
            motivo: opts.motivo || null,
            facturaId: f.id || null,
            factura_id: f.id || null,
            facturaNumero: data.numSerieFactura,
            numeroFactura: data.numSerieFactura,
            fechaEvento: fechaGeneracion,
            secuencia: 0,
            base: this.num(data.baseTotal),
            iva: this.num(data.cuotaTotal),
            total: this.num(data.importeTotal),
            desgloseIva: data.entries,
            nifEmisor: data.nif,
            nombreEmisor: data.nombreEmisor,
            tipoFacturaAeat: tipoFactura,
            importeTotalAeat: this.num(data.importeTotal),
            cuotaTotalAeat: this.num(data.cuotaTotal),
            fechaHoraHuso: data.fechaHoraHuso,
            huellaAeat: huella,
            xmlAeat: xml,
            aeatMeta: meta,
            hashRegistroAnterior: prev ? prev.huella : null,
            hash_registro_anterior: prev ? prev.huella : null,
            hashEvento: huella,
            hash_evento: huella,
            sucursalId: f.sucursal_id || f.sucursalId || 'default',
            sucursal_id: f.sucursal_id || f.sucursalId || 'default',
            aeatVersion: this.SCHEMA,
            aeatEstado: cfg.modo === 'VERIFACTU' ? 'PENDIENTE_ENVIO' : 'CONSERVADO',
            ultima_modificacion: fechaGeneracion
        };
        return { event, meta, xml, envelope, cfg };
    }

    static getQrInfo(factura, cfg, metaOverride) {
        const meta = metaOverride || this.parseMeta(factura && (factura.desglose_iva ?? factura.desgloseIva));
        const modo = ((meta && meta.modo) || (cfg && cfg.modo) || 'NO_VERIFACTU').toUpperCase();
        const entorno = ((cfg && cfg.entorno) || 'produccion').toLowerCase();
        const nif = this.nifValido((meta && meta.idEmisorFactura) || (cfg && cfg.emisorNif) || (factura && (factura.nifEmisor || factura.emisor_nif)) || '');
        const numserie = (meta && meta.numSerieFactura) || this.trim(factura && (factura.numero || factura.numeroFactura || factura.numero_factura || ''));
        const fecha = (meta && meta.fechaExpedicionFactura) || this.fechaDMY(factura && (factura.fecha || factura.fecha_creacion) || Date.now());
        const importe = (meta && meta.importeTotal) || this.importeTotalAeat(factura || {});
        const url = VerifactuAeat.buildQrUrl({ nif, numserie, fecha, importe, modo, entorno });
        const esVerifactu = modo === 'VERIFACTU';
        return {
            url, nif, numserie, fecha, importe, modo, esVerifactu,
            prefijo: 'QR tributario:',
            leyenda: esVerifactu ? 'Factura verificable en la sede electrónica de la AEAT' : '',
            etiqueta: esVerifactu ? 'VERI*FACTU' : ''
        };
    }

    static buildQrUrl({ nif, numserie, fecha, importe, modo = 'NO_VERIFACTU', entorno = 'produccion' }) {
        const verifactu = String(modo).toUpperCase() === 'VERIFACTU';
        const pruebas = String(entorno).toLowerCase() === 'pruebas';
        const base = verifactu
            ? (pruebas ? 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR' : 'https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQR')
            : (pruebas ? 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu' : 'https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu');
        const enc = (v) => encodeURIComponent(String(v == null ? '' : v).trim()).replace(/\+/g, '%20');
        return `${base}?nif=${enc(nif)}&numserie=${enc(numserie)}&fecha=${enc(fecha)}&importe=${this.money(importe)}`;
    }

    static async verifyChain(events) {
        const list = (events || []).slice().sort((a, b) => Number(a.secuencia || 0) - Number(b.secuencia || 0));
        const issues = [];
        let prevHuella = null;
        for (let i = 0; i < list.length; i++) {
            const ev = list[i];
            const k = Number(ev.secuencia || 0);
            if (i > 0 && k <= Number(list[i - 1].secuencia || 0)) issues.push(`Evento ${ev.id}: secuencia no creciente`);
            if (!/^[0-9A-F]{64}$/.test(String(ev.hashEvento || ev.hash_evento || ''))) issues.push(`Evento ${ev.id}: huella no es SHA-256 hex mayúsculas`);
            const ant = (ev.hashRegistroAnterior || ev.hash_registro_anterior || null);
            if (i > 0 && (ant || '') !== (prevHuella || '')) issues.push(`Evento ${ev.id}: huella anterior no encadena`);
            prevHuella = ev.hashEvento || ev.hash_evento;
        }
        return { valido: issues.length === 0, issues };
    }
}

if (typeof window !== 'undefined') window.VerifactuAeat = VerifactuAeat;
if (typeof module !== 'undefined' && module.exports) module.exports = VerifactuAeat;
