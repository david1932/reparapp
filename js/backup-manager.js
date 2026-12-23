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

    androidClientId(id) {
        const s = String(id ?? '');
        if (s === 'CLIENTE_GENERAL' || s === '00000000-0000-0000-0000-000000000000') return 'public_client';
        return s;
    }

    // ===== BACKUP DATA (raw BackupData — no wrapper, no version/timestamp) =====
    async getBackupData(options = {}) {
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
        const config = await db.getAllConfig().catch(() => ({}));
        if (config && typeof config === 'object') {
            const SENSITIVE = ['undo_restore_snapshot','google_drive_token','google_client_secret','google_drive_tokens','supabase_access_token','supabase_session','license_key'];
            for (const k of Object.keys(config)) {
                if (SENSITIVE.includes(k) || /token|secret|password/i.test(k)) delete config[k];
            }
        }
        const handles = await db.getAllFromStore('handles').catch(() => []);
        const fiscalPeriods = await db.getAllFromStore('fiscal_periods').catch(() => []);
        const stockReservationsRaw = await db.getAllFromStore('stock_reservations').catch(() => []);
        const verifactuEventos = await db.getVerifactuEventos().catch(() => []);
        const reclamacionesRma = await db.getAllReclamacionesRma().catch(() => []);
        const fiscalClosingsRaw = await db.getAllFiscalClosings().catch(() => []);
        const fixedAssetsRaw = await db.getAllFixedAssets().catch(() => []);

        // ── Paridad Android BackupData (camelCase para interoperabilidad) ──
        const stockReservations = (stockReservationsRaw || []).map(r => ({
            id: r.id,
            itemId: r.itemId || r.item_id || '',
            reparacionId: r.reparacionId || r.reparacion_id || '',
            cantidad: Number(r.cantidad || 0),
            sucursalId: r.sucursalId || r.sucursal_id || 'default',
            fechaReserva: Number(r.fechaReserva ?? r.fecha_reserva ?? Date.now()),
            synced: !!r.synced,
            syncedAt: Number(r.syncedAt || 0)
        }));
        const eventosFacturacion = (verifactuEventos || []).map(e => ({
            id: e.id,
            tipo: String(e.tipo || 'EMISION').toUpperCase(),
            motivo: e.motivo || null,
            facturaId: e.facturaId || e.factura_id || '',
            facturaNumero: e.facturaNumero || e.numeroFactura || e.factura_numero || null,
            fechaEvento: Number(e.fechaEvento ?? e.fecha_evento ?? Date.now()),
            secuencia: Number(e.secuencia || 0),
            hashEvento: e.hashEvento || e.hash_evento || '',
            hashRegistroAnterior: e.hashRegistroAnterior ?? e.hash_registro_anterior ?? null,
            sucursalId: e.sucursalId || e.sucursal_id || 'default',
            synced: !!e.synced,
            syncedAt: Number(e.syncedAt || 0)
        }));
        const reclamaciones = (reclamacionesRma || []).map(c => {
            const numId = (v) => {
                if (v === null || v === undefined || v === '') return null;
                const s = String(v).trim();
                return /^\d+$/.test(s) ? Number(s) : null;
            };
            return {
                id: c.id,
                reparacionOriginalId: c.reparacion_original_id || c.reparacionOriginalId || '',
                tipoOrigen: String(c.tipo_origen || c.tipoOrigen || 'REPARACION').toUpperCase(),
                estado: String(c.estado || 'ABIERTA').toUpperCase(),
                motivo: c.motivo || null,
                fechaApertura: Number(c.fecha_apertura ?? c.fechaApertura ?? Date.now()),
                tecnicoId: numId(c.tecnico_id ?? c.tecnicoId),
                adminAprobacion: numId(c.admin_aprobacion ?? c.adminAprobacion),
                descripcion: c.descripcion || null,
                fechaResolucion: (c.fecha_resolucion ?? c.fechaResolucion) ?? null,
                nuevaReparacionId: c.nueva_reparacion_id || c.nuevaReparacionId || null,
                pdfPath: c.pdf_path || c.pdfPath || null,
                sucursalId: c.sucursal_id || c.sucursalId || 'default',
                synced: false,
                syncedAt: 0
            };
        });
        const fixedAssets = (fixedAssetsRaw || []).map(a => ({
            id: a.id,
            sucursalId: a.sucursalId || a.sucursal_id || 'default',
            nombre: a.nombre || '',
            categoria: a.categoria || 'INFORMATICA',
            fechaAdquisicion: Number(a.fechaAdquisicion || Date.now()),
            valorAdquisicion: Number(a.valorAdquisicion || 0),
            ivaSoportado: Number(a.ivaSoportado || 0),
            valorResidual: Number(a.valorResidual || 0),
            porcentajeAnual: Number(a.porcentajeAnual ?? 25),
            activo: a.activo !== false,
            synced: !!a.synced,
            syncedAt: Number(a.syncedAt || 0)
        }));
        const fiscalClosings = (fiscalClosingsRaw || []).map(c => ({
            id: c.id,
            sucursalId: c.sucursalId || c.sucursal_id || 'default',
            year: Number(c.year),
            quarter: Number(c.quarter),
            tipo: String(c.tipo || ''),
            baseImponible: Number(c.baseImponible ?? c.base_imponible ?? 0),
            ivaDevengado: Number(c.ivaDevengado ?? c.iva_devengado ?? 0),
            ivaDeducible: Number(c.ivaDeducible ?? c.iva_deducible ?? 0),
            cuota: Number(c.cuota ?? c.cuota_diferencial ?? 0),
            importePresentado: Number(c.importePresentado ?? c.importe_presentado ?? 0),
            fechaPresentacion: Number(c.fechaPresentacion ?? c.fecha_presentacion ?? 0),
            referencia: c.referencia || null,
            snapshotJson: c.snapshotJson || c.snapshot_json || null,
            createdAt: Number(c.createdAt || Date.now()),
            reopenedAt: Number(c.reopenedAt || 0),
            reopenReason: c.reopenReason || null,
            synced: !!c.synced,
            syncedAt: Number(c.syncedAt || 0)
        }));
        const preferences = await this.getAndroidPreferencesMap().catch(() => ({}));
        const fpList = Array.isArray(fiscalPeriods) ? fiscalPeriods : [];
        const fpType = (p) => String(p.type || p.tipo || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
        const modelo130Payments = fpList.filter(p => ['modelo130', 'modelo_130'].includes(fpType(p))).map(p => ({
            id: p.id || p.period || `${p.year}-${p.quarter}T`,
            year: Number(p.year),
            quarter: Number(String(p.quarter || p.trimestre || '').replace(/[^0-9]/g, '')) || 0,
            amount: Number(p.cuotaDiferencial ?? p.cuota_diferencial ?? p.amount ?? p.cuota ?? 0),
            sucursalId: p.sucursalId || p.sucursal_id || 'default',
            synced: !!p.synced,
            syncedAt: Number(p.syncedAt || 0)
        }));
        const ivaCarryForwards = fpList.filter(p => ['iva_carry_forward', 'iva_carryforward', 'modelo303'].includes(fpType(p))).map(p => ({
            id: p.id || p.period || `${p.year}-${p.quarter}T`,
            year: Number(p.year),
            quarter: Number(String(p.quarter || p.trimestre || '').replace(/[^0-9]/g, '')) || 1,
            amount: Math.abs(Number(p.amount ?? p.iva_pendiente ?? p.ivaPendiente ?? 0)),
            sucursalId: p.sucursalId || p.sucursal_id || 'default',
            synced: !!p.synced,
            syncedAt: Number(p.syncedAt || 0)
        }));

        const toMs = (v, fb = Date.now()) => {
            if (v === null || v === undefined || v === '') return fb;
            if (typeof v === 'number') return v;
            const t = Date.parse(String(v));
            return isNaN(t) ? fb : t;
        };
        const trimInt = (v, ms) => {
            if (typeof v === 'number' && v >= 1 && v <= 4) return v;
            const s = String(v ?? '').trim().toUpperCase();
            const m = s.match(/^([1-4])T?$/);
            if (m) return parseInt(m[1], 10);
            return Math.floor(new Date(ms).getMonth() / 3) + 1;
        };
        const numVal = (v, fb = 0) => {
            if (v === null || v === undefined || v === '') return fb;
            const n = Number(String(v).trim().replace(',', '.'));
            return Number.isFinite(n) ? n : fb;
        };
        const idLong = (v) => {
            if (v === null || v === undefined || v === '') return null;
            const s = String(v).trim();
            return /^\d+$/.test(s) ? Number(s) : null;
        };
        const mapClient = (id) => this.androidClientId(id);
        const validReminderTypes = new Set(['FOLLOWUP_REPAIR', 'WARRANTY_EXPIRY', 'MAINTENANCE', 'CUSTOM', 'REVIEW_REQUEST']);
        const validCitaEstados = new Set(['PENDIENTE', 'CONFIRMADA', 'COMPLETADA', 'CANCELADA']);
        const baseClientesAndroid = (clientes || []).map(c => ({
            ...c,
            id: mapClient(c.id),
            nombre: c.nombre || c.name || '',
            apellidos: c.apellidos || c.apellido || '',
            dni: c.dni || c.nif || '',
            direccion: c.direccion || '',
            tipoVia: c.tipoVia || c.tipo_via || '',
            cp: c.cp || '',
            telefono: c.telefono || '',
            email: c.email || '',
            notas: c.notas || '',
            sucursalId: c.sucursalId || c.sucursal_id || '',
            fechaRegistro: Number(c.fechaRegistro || c.fecha_creacion || Date.now()),
            synced: !!c.synced,
            syncedAt: Number(c.syncedAt || 0)
        }));
        if (!baseClientesAndroid.some(c => c.id === 'public_client')) {
            const usesTpv = [...(reparaciones || []), ...(facturas || []), ...(citas || []), ...(recordatorios || [])]
                .some(x => x && ['CLIENTE_GENERAL', 'public_client', '00000000-0000-0000-0000-000000000000'].includes(String(x.clienteId || x.cliente_id || x.cliente_id || '')));
            if (usesTpv) {
                baseClientesAndroid.push({
                    id: 'public_client', nombre: 'Cliente', apellidos: 'TPV', dni: 'TPV',
                    direccion: 'Venta en Mostrador', telefono: '', email: '', notas: '',
                    tipoVia: '', cp: '', sucursalId: (facturas || [])[0]?.sucursalId || '',
                    fechaRegistro: Date.now(), synced: false, syncedAt: 0
                });
            }
        }
        const clientesAndroid = baseClientesAndroid;
        const sucursalesAndroid = (sucursales || []).map(s => ({
            ...s,
            id: s.id,
            nombre: s.nombre || s.name || 'Sucursal',
            direccion: s.direccion || '',
            tipoVia: s.tipoVia || s.tipo_via || '',
            cp: s.cp || '',
            telefono: s.telefono || '',
            esCentral: !!(s.esCentral),
            verifactuEnabled: !!(s.verifactuEnabled ?? s.verifactu_enabled),
            titular: s.titular || '',
            cif: s.cif || '',
            iae: s.iae || '',
            email: s.email || '',
            appLogoUri: s.appLogoUri || s.app_logo_uri || '',
            invoiceLogoUri: s.invoiceLogoUri || s.invoice_logo_uri || '',
            synced: !!s.synced,
            syncedAt: Number(s.syncedAt || 0)
        }));
        const gastosAndroid = (gastos || []).map(g => {
            const ms = toMs(g.fecha_creacion ?? g.fecha, Date.now());
            return {
                id: g.id,
                fecha: ms,
                proveedor: g.proveedor || '',
                numeroFactura: g.numeroFactura || g.numero_factura || g.nfactura || '',
                concepto: g.concepto || '',
                baseImponible: numVal(g.baseImponible ?? g.base_imponible ?? g.base, 0),
                iva: numVal(g.iva ?? g.iva_cuota, 0),
                total: numVal(g.total, 0),
                categoria: g.categoria || '',
                fotoUri: g.fotoUri || g.foto_uri || '',
                trimestre: trimInt(g.trimestre, ms),
                excluidoFiscal: !!(g.excluidoFiscal ?? g.excluido_fiscal),
                porcentajeDeducible: numVal(g.porcentajeDeducible ?? g.porcentaje_deducible, 100),
                sucursalId: g.sucursalId || g.sucursal_id || '',
                synced: !!g.synced,
                syncedAt: Number(g.syncedAt || 0)
            };
        });
        const ingresosAndroid = (ingresos || []).map(i => {
            const ms = toMs(i.fecha_creacion ?? i.fecha, Date.now());
            return {
                id: i.id,
                fecha: ms,
                origen: i.origen || i.cliente || '',
                concepto: i.concepto || '',
                baseImponible: numVal(i.baseImponible ?? i.base_imponible ?? i.base, 0),
                iva: numVal(i.iva ?? i.iva_cuota, 0),
                irpf: numVal(i.irpf ?? i.irpf_cuota, 0),
                porcentajeIRPF: numVal(i.porcentajeIRPF ?? i.porcentaje_irpf ?? i.irpf_rate, 0),
                total: numVal(i.total, 0),
                documentoUri: i.documentoUri || i.documento_uri || '',
                trimestre: trimInt(i.trimestre, ms),
                excluidoFiscal: !!(i.excluidoFiscal ?? i.excluido_fiscal),
                sucursalId: i.sucursalId || i.sucursal_id || '',
                synced: !!i.synced,
                syncedAt: Number(i.syncedAt || 0)
            };
        });
        const proveedoresAndroid = (proveedores || []).map(p => ({
            ...p,
            id: p.id,
            nombre: p.nombre || p.name || '',
            contacto: p.contacto || p.contact || '',
            telefono: p.telefono || '',
            email: p.email || '',
            direccion: p.direccion || '',
            notas: p.notas || '',
            cif: p.cif || p.nif || '',
            web: p.web || '',
            plazoPagoDias: p.plazoPagoDias ?? p.plazo_pago_dias ?? null,
            formaPago: p.formaPago || p.forma_pago || '',
            activo: p.activo !== false,
            sucursalId: p.sucursalId || p.sucursal_id || '',
            synced: !!p.synced,
            syncedAt: Number(p.syncedAt || 0)
        }));
        const cajaSessionsAndroid = (cajaSessions || []).map(s => ({
            ...s,
            id: s.id,
            fechaApertura: Number(s.fechaApertura ?? s.fecha_apertura ?? Date.now()),
            fechaCierre: (s.fechaCierre ?? s.fecha_cierre) ? Number(s.fechaCierre ?? s.fecha_cierre) : null,
            saldoInicial: numVal(s.saldoInicial ?? s.saldo_inicial, 0),
            saldoFinalEsperado: numVal(s.saldoFinalEsperado ?? s.saldo_final_esperado, 0),
            saldoFinalReal: (s.saldoFinalReal ?? s.saldo_final_real) != null ? numVal(s.saldoFinalReal ?? s.saldo_final_real, 0) : null,
            diferencia: s.diferencia != null ? numVal(s.diferencia, 0) : null,
            usuarioId: idLong(s.usuarioId ?? s.usuario_id),
            estado: String(s.estado || 'ABIERTA').toUpperCase(),
            notas: s.notas || '',
            sucursalId: s.sucursalId || s.sucursal_id || '',
            synced: !!s.synced,
            syncedAt: Number(s.syncedAt || 0)
        }));
        const cajaMovimientosAndroid = (cajaMovimientos || []).map(m => ({
            ...m,
            id: m.id,
            sesionId: m.sesionId || m.sesion_id || '',
            fecha: Number(m.fecha ?? Date.now()),
            tipo: String(m.tipo || 'AJUSTE').toUpperCase(),
            cantidad: numVal(m.cantidad, 0),
            concepto: m.concepto || '',
            referenciaId: m.referenciaId || m.referencia_id || null,
            usuarioId: idLong(m.usuarioId ?? m.usuario_id),
            sucursalId: m.sucursalId || m.sucursal_id || '',
            synced: !!m.synced,
            syncedAt: Number(m.syncedAt || 0)
        }));
        const recordatoriosAndroid = (recordatorios || []).map(r => {
            const rawType = String(r.type || r.tipo || 'CUSTOM').trim().toUpperCase();
            return {
                ...r,
                id: r.id,
                clienteId: mapClient(r.clienteId || r.cliente_id || ''),
                reparacionId: r.reparacionId || r.reparacion_id || null,
                type: validReminderTypes.has(rawType) ? rawType : 'CUSTOM',
                title: r.title || r.titulo || 'Recordatorio',
                message: r.message || r.descripcion || '',
                triggerDate: Number(r.triggerDate ?? r.trigger_date ?? r.fecha ?? Date.now()),
                sentDate: r.sentDate ?? r.sent_date ?? null,
                completed: !!(r.completed ?? r.completado),
                dismissed: !!r.dismissed,
                sucursalId: r.sucursalId || r.sucursal_id || '',
                synced: !!r.synced,
                syncedAt: Number(r.syncedAt || 0)
            };
        });
        const stockMovementsAndroid = (stockMovements || []).map(m => {
            const tipoRaw = String(m.tipo || 'ADJUSTMENT').trim().toUpperCase();
            const tipoMap = { ENTRADA: 'IN', IN: 'IN', COMPRA: 'IN', DEVOLUCION: 'IN', SALIDA: 'OUT', OUT: 'OUT', VENTA: 'OUT', PERDIDA: 'OUT', TRASPASO: 'OUT', AJUSTE: 'ADJUSTMENT', ADJUSTMENT: 'ADJUSTMENT', REPARACION: 'REPAIR', REPARACIÓN: 'REPAIR', REPAIR: 'REPAIR' };
            const validMotivos = new Set(['VENTA', 'REPARACION', 'COMPRA', 'PERDIDA', 'AJUSTE', 'TRASPASO', 'DEVOLUCION']);
            let motivo = String(m.motivo || 'AJUSTE').trim().toUpperCase().replace(/Ó/g, 'O');
            if (!validMotivos.has(motivo)) motivo = 'AJUSTE';
            return {
                ...m,
                id: m.id,
                itemId: m.itemId || m.item_id || m.productId || '',
                cantidad: Math.abs(numVal(m.cantidad, 0)),
                tipo: tipoMap[tipoRaw] || 'ADJUSTMENT',
                motivo,
                fecha: Number(m.fecha ?? Date.now()),
                reparacionId: m.reparacionId || m.reparacion_id || null,
                notas: m.notas || m.motivo || '',
                sucursalId: m.sucursalId || m.sucursal_id || '',
                proveedorId: m.proveedorId || m.proveedor_id || null,
                synced: !!m.synced,
                syncedAt: Number(m.syncedAt || 0)
            };
        });
        const citasAndroid = (citas || []).map(c => {
            const inicio = Number(c.fechaInicio ?? c.fecha_inicio ?? toMs(c.fecha, Date.now()));
            const dur = Number(c.duracionMinutos ?? c.duracion_minutos ?? c.duracion ?? 60) || 60;
            const estadoRaw = String(c.estado || 'PENDIENTE').toUpperCase();
            return {
                ...c,
                id: c.id,
                clienteId: mapClient(c.clienteId || c.cliente_id || ''),
                clienteNombre: c.clienteNombre || c.cliente_nombre || '',
                fechaInicio: inicio,
                fechaFin: Number(c.fechaFin ?? c.fecha_fin ?? (inicio + dur * 60000)),
                duracionMinutos: dur,
                estado: validCitaEstados.has(estadoRaw) ? estadoRaw : 'PENDIENTE',
                servicio: c.servicio || c.motivo || '',
                notas: c.notas || '',
                telefono: c.telefono || '',
                googleEventId: c.googleEventId || c.google_event_id || null,
                sucursalId: c.sucursalId || c.sucursal_id || '',
                createdAt: Number(c.createdAt || c.created_at || c.fecha_creacion || inicio),
                synced: !!c.synced,
                syncedAt: Number(c.syncedAt || 0)
            };
        });
        const usuarios = (users || []).filter(u => /^\d+$/.test(String(u.cloud_id ?? u.id ?? '').trim())).map(u => ({
            ...u,
            id: Number(String(u.cloud_id ?? u.id).trim()),
            nombre: u.nombre || 'Usuario',
            pin: String(u.pin || '0000'),
            role: String(u.role || u.rol || 'TECHNICIAN').toUpperCase() === 'ADMIN' ? 'ADMIN' : (String(u.role || u.rol || '').toUpperCase() === 'GLOBAL_TECHNICIAN' ? 'GLOBAL_TECHNICIAN' : 'TECHNICIAN'),
            activo: u.activo !== false,
            sucursalId: u.sucursalId || u.sucursal_id || 'default',
            synced: !!u.synced,
            syncedAt: Number(u.syncedAt || 0)
        }));

        let fotosEmbedded = {};
        let originSucursalId = options.originSucursalId;
        if (originSucursalId === undefined) {
            let candidate = (window.sucursalesUI && window.sucursalesUI.selectedSucursalId) || '';
            if (!candidate || candidate === 'default' || candidate === 'all') {
                candidate = await db.getConfig('selected_sucursal_id').catch(() => null) || '';
            }
            if (!candidate || candidate === 'default' || candidate === 'all') {
                candidate = await db.getConfig('sucursal_id').catch(() => null) || '';
            }
            originSucursalId = candidate;
        }
        originSucursalId = (originSucursalId && originSucursalId !== 'all' && originSucursalId !== 'default') ? String(originSucursalId) : null;
        const originSucursalNombre = originSucursalId
            ? ((sucursales || []).find(s => String(s.id) === String(originSucursalId))?.nombre || originSucursalId)
            : null;
        if (options.embedPhotos) {
            try {
                const rawReps = await db.getAllReparaciones().catch(() => []);
                let totalBytes = 0;
                const MAX_EMBEDDED = 20 * 1024 * 1024;
                for (const rr of rawReps) {
                    const arr = [];
                    for (const ph of (rr.photos || [])) {
                        if (typeof ph !== 'string' || !ph.startsWith('data:image/')) continue;
                        const b64 = ph.slice(ph.indexOf(',') + 1);
                        const approx = Math.floor(b64.length * 0.75);
                        if (totalBytes + approx > MAX_EMBEDDED) break;
                        totalBytes += approx;
                        arr.push(b64);
                    }
                    if (arr.length) fotosEmbedded[rr.id] = arr;
                }
            } catch (e) { console.warn('getBackupData fotosEmbedded:', e.message); }
        }

        return {
            fotosEmbedded,
            logosEmbedded: {},
            sucursales: sucursalesAndroid,
            clientes: clientesAndroid,
            reparaciones,
            reparacionItems,
            facturas,
            facturaItems,
            eventosFacturacion,
            gastos: gastosAndroid,
            ingresos: ingresosAndroid,
            stockItems,
            stockMovements: stockMovementsAndroid,
            stockReservations,
            proveedores: proveedoresAndroid,
            recordatorios: recordatoriosAndroid,
            citas: citasAndroid,
            cajaSessions: cajaSessionsAndroid,
            cajaMovimientos: cajaMovimientosAndroid,
            users,
            usuarios,
            config,
            handles,
            fiscalPeriods,
            modelo130Payments,
            ivaCarryForwards,
            preferences,
            reclamaciones,
            fixedAssets,
            fiscalClosings,
            originSucursalId,
            originSucursalNombre,
            backupTimestamp: Date.now()
        };
    }

    async _getActiveBranchInfo() {
        let id = (window.sucursalesUI && window.sucursalesUI.selectedSucursalId) || '';
        if (!id) {
            try { id = await db.getConfig('selected_sucursal_id'); } catch (_) {}
        }
        if (!id) id = 'default';
        let nombre = '';
        try {
            const sucursales = await db.getAllSucursales();
            const s = (sucursales || []).find(x => String(x.id) === String(id));
            if (s) nombre = s.nombre || id;
        } catch (_) {}
        return { id: String(id), nombre: nombre || String(id), isAll: String(id) === 'all', isDefault: !id || String(id) === 'default' };
    }

    resolveBackupBranch(data) {
        if (!data || typeof data !== 'object') return { id: null, nombre: null };
        const explicitIdRaw = data.originSucursalId || data.origin_sucursal_id || null;
        const explicitId = explicitIdRaw && explicitIdRaw !== 'all' && explicitIdRaw !== 'default' ? String(explicitIdRaw) : null;
        if (explicitId) {
            const explicitName = data.originSucursalNombre || data.origin_sucursal_nombre
                || (data.sucursales || []).find(s => String(s.id) === explicitId)?.nombre || explicitId;
            return { id: explicitId, nombre: String(explicitName) };
        }
        const scores = {};
        const bump = (arr, weight) => {
            for (const x of (arr || [])) {
                const sid = x && (x.sucursalId || x.sucursal_id);
                if (sid && sid !== 'default' && sid !== 'all') scores[sid] = (scores[sid] || 0) + weight;
            }
        };
        bump(data.reparaciones, 5);
        bump(data.facturas, 3);
        bump(data.clientes, 1);
        bump(data.stockItems, 1);
        bump(data.gastos, 1);
        bump(data.ingresos, 1);
        bump(data.cajaSessions, 1);
        bump(data.citas, 1);
        bump(data.fixedAssets, 1);
        bump(data.fiscalClosings, 1);
        let best = null, bestScore = 0;
        for (const [sid, score] of Object.entries(scores)) {
            if (score > bestScore) { bestScore = score; best = sid; }
        }
        if (!best) return { id: null, nombre: null };
        const nombre = (data.sucursales || []).find(s => String(s.id) === String(best))?.nombre || best;
        return { id: String(best), nombre: String(nombre) };
    }

    async getBackupBranchMismatch(data, activeInfo = null) {
        const active = activeInfo || await this._getActiveBranchInfo();
        if (!active || !active.id || active.isAll || active.isDefault) return null;
        const backup = this.resolveBackupBranch(data);
        if (!backup.id || backup.id === active.id) return null;
        const backupName = backup.nombre || backup.id;
        const activeName = active.nombre || active.id;
        return `Esta copia de seguridad pertenece a la sucursal "${backupName}". Estás en la sucursal "${activeName}". Cambia a la sucursal "${backupName}" antes de restaurar esta copia.`;
    }

    async showBranchMismatchIfAny(data) {
        const mismatch = await this.getBackupBranchMismatch(data);
        if (!mismatch) return false;
        app.showInfoModal({ type: 'warning', title: 'Copia de otra sucursal', message: mismatch });
        return true;
    }

    async inspectBackupBlob(blob, fileName) {
        if (String(fileName || '').toLowerCase().endsWith('.zip')) {
            const zip = await JSZip.loadAsync(blob);
            const jsonFile = zip.file('backup_data.json');
            if (!jsonFile) return null;
            const jsonStr = await jsonFile.async('string');
            let integritySha = null;
            try {
                const integrityFile = zip.file('integrity.json');
                if (integrityFile) {
                    const obj = JSON.parse(await integrityFile.async('string'));
                    integritySha = obj && obj.sha256 ? String(obj.sha256) : null;
                }
            } catch (_) {}
            let json;
            if (window.BackupCrypto && typeof window.BackupCrypto.decryptAndVerify === 'function') {
                const res = await window.BackupCrypto.decryptAndVerify(jsonStr, { expectedSha256: integritySha });
                json = res.data;
            } else {
                json = JSON.parse(jsonStr);
            }
            if (json && json.data && !json.clientes) json = json.data;
            return json;
        }
        return await this._parseJsonBackupPayload(await blob.text());
    }

    async getAndroidPreferencesMap() {
        const map = {};
        try {
            const cfg = await db.getAllConfig();
            const S = (k, v) => { if (v !== undefined && v !== null && v !== '') map[k] = 'S|' + String(v); };
            const B = (k, v) => { map[k] = 'B|' + (v ? 'true' : 'false'); };
            const I = (k, v) => { const n = parseInt(v, 10); if (Number.isFinite(n)) map[k] = 'I|' + n; };
            const F = (k, v) => { const n = parseFloat(v); if (Number.isFinite(n)) map[k] = 'F|' + n; };
            S('company_name', cfg.company_name);
            S('company_titular', cfg.company_legal_name || cfg.company_name);
            S('company_address', cfg.company_address);
            S('company_cif', cfg.company_dni);
            S('company_phone', cfg.company_phone);
            S('company_email', cfg.company_email);
            S('iae_code', cfg.company_iae);
            S('currency_symbol', cfg.currency_symbol || (cfg.app_currency === 'USD' ? '$' : cfg.app_currency === 'GBP' ? '£' : '€'));
            S('currency_code', cfg.app_currency || 'EUR');
            S('tracking_url_base', window.TrackingLink ? window.TrackingLink.resolve(cfg.tracking_url) : cfg.tracking_url);
            S('reception_message_template', cfg.tpl_default_reception);
            S('delivery_message_template', cfg.tpl_default_delivery);
            S('gdpr_text', cfg.legal_gdpr_text);
            S('warranty_text', cfg.legal_warranty_text);
            S('notification_scope', cfg.notification_scope || cfg.reminder_notification_scope || 'all');
            S('app_language', cfg.app_language || (typeof i18n !== 'undefined' && i18n.currentLang) || 'es');
            S('fiscal_mode', cfg.accounting_mode === 'international' ? 'INTERNATIONAL' : (cfg.tax_entity === 'sociedad' ? 'SPAIN_COMPANY' : 'SPAIN_AUTONOMO'));
            F('default_irpf_rate', cfg.tax_irpf || cfg.company_tax_irpf || 0);
            B('verifactu_enabled', cfg.verifactu_enabled === true || cfg.verifactu_enabled === 'true');
            B('sounds_enabled', cfg.sounds_enabled === true || cfg.sounds_enabled === 'true' || cfg.system_sounds_enabled === true || cfg.system_sounds_enabled === 'true');
            B('is_iva_enabled', cfg.tax_iva !== '0' && cfg.tax_iva !== 0);
            I('printer_port', cfg.pos_printer_port || 9100);
            S('printer_name', cfg.pos_printer_name);
            const expPrinterType = String(cfg.pos_printer_type || '58mm').toLowerCase();
            S('printer_type', expPrinterType === 'a4' ? 'A4' : (expPrinterType.includes('80') ? 'THERMAL_80' : 'THERMAL_58'));
            const expConn = String(cfg.pos_connection_type || 'system').toLowerCase();
            S('printer_connection_type', expConn === 'bluetooth' ? 'BLUETOOTH' : (expConn === 'wifi' ? 'WIFI' : 'SYSTEM'));
            S('printer_address', cfg.pos_printer_ip);
            S('invoice_prefix', cfg.invoice_prefix);
            S('ticket_prefix', cfg.ticket_prefix);
            S('budget_prefix', cfg.budget_prefix);
            S('invoice_digits', cfg.invoice_digits);
            S('invoice_numbering_pattern', cfg.numbering_model);
            S('invoice_visual_model', cfg.invoice_visual_model);
            S('whatsapp_app', cfg.whatsapp_app);
            S('verifactu_environment', cfg.verifactu_environment);
            F('text_scale', cfg.app_text_scale);
            S('printer_encoding', cfg.pos_printer_encoding);
            S('printer_char_width', cfg.pos_printer_char_width);
            for (const [k, v] of Object.entries(cfg || {})) {
                if (map[k] !== undefined || v === null || v === undefined) continue;
                if (k === 'undo_restore_snapshot' || /token|secret|password|license_key/i.test(k)) continue;
                if (typeof v === 'string') map['win_' + k] = 'S|' + v;
                else if (typeof v === 'boolean') map['win_' + k] = 'B|' + v;
                else if (typeof v === 'number') map['win_' + k] = (Number.isInteger(v) ? 'I|' : 'F|') + v;
            }
        } catch (e) { /* noop */ }
        return map;
    }

    async importAndroidPreferencesMap(prefs) {
        if (!prefs || typeof prefs !== 'object') return;
        try {
            const rawVal = (v) => {
                const s = String(v == null ? '' : v);
                const idx = s.indexOf('|');
                return idx > 0 ? s.slice(idx + 1) : s;
            };
            const keyMap = {
                company_name: 'company_name', company_titular: 'company_legal_name', company_address: 'company_address',
                company_cif: 'company_dni', company_phone: 'company_phone', company_email: 'company_email',
                iae_code: 'company_iae', currency_symbol: 'currency_symbol', currency_code: 'app_currency',
                tracking_url_base: 'tracking_url',
                reception_message_template: 'tpl_default_reception', delivery_message_template: 'tpl_default_delivery',
                gdpr_text: 'legal_gdpr_text', warranty_text: 'legal_warranty_text',
                notification_scope: 'notification_scope', app_language: 'app_language',
                default_irpf_rate: 'tax_irpf', printer_port: 'pos_printer_port', printer_name: 'pos_printer_name',
                printer_type: 'pos_printer_type', printer_connection_type: 'pos_connection_type',
                invoice_prefix: 'invoice_prefix', ticket_prefix: 'ticket_prefix',
                budget_prefix: 'budget_prefix', invoice_digits: 'invoice_digits', invoice_numbering_pattern: 'numbering_model',
                invoice_visual_model: 'invoice_visual_model', whatsapp_app: 'whatsapp_app',
                verifactu_environment: 'verifactu_environment', text_scale: 'app_text_scale',
                verifactu_enabled: 'verifactu_enabled', sounds_enabled: 'system_sounds_enabled'
            };
            for (const [k, v] of Object.entries(prefs)) {
                const val = rawVal(v);
                if (k === 'fiscal_mode') {
                    await db.saveConfig('accounting_mode', val === 'INTERNATIONAL' ? 'international' : 'spain');
                    await db.saveConfig('tax_entity', val === 'SPAIN_COMPANY' ? 'sociedad' : 'autonomo');
                } else if (k === 'verifactu_cert_alias' || k === 'app_theme' || k === 'printer_address') {
                    // No transferir alias de certificado Android, tema Android ni MAC Bluetooth a Windows.
                    continue;
                } else if (keyMap[k]) {
                    let out = val;
                    if (k === 'default_irpf_rate' || k === 'text_scale') out = Number(val) || 0;
                    else if (k === 'printer_port') out = parseInt(val, 10) || 9100;
                    else if (k === 'verifactu_enabled' || k === 'sounds_enabled') out = val === 'true';
                    else if (k === 'printer_type') {
                        const s = String(val || '').toLowerCase();
                        out = s === 'a4' ? 'a4' : (s.includes('80') ? '80mm' : (s.includes('57') ? '57mm' : '58mm'));
                    } else if (k === 'printer_connection_type') {
                        const s = String(val || '').toLowerCase();
                        out = s.includes('wifi') || s.includes('network') ? 'wifi' : (s.includes('bluetooth') ? 'bluetooth' : 'system');
                    } else if (k === 'verifactu_environment') {
                        out = String(val || '').toLowerCase() === 'pruebas' ? 'pruebas' : 'produccion';
                    }
                    await db.saveConfig(keyMap[k], out);
                } else if (k.startsWith('win_')) {
                    await db.saveConfig(k.slice(4), val);
                }
            }
        } catch (e) { console.warn('importAndroidPreferencesMap:', e); }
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
        const numOr = (v, fb = 0) => {
            if (v === null || v === undefined || v === '') return fb;
            const n = Number(String(v).trim().replace(',', '.'));
            return Number.isFinite(n) ? n : fb;
        };
        const idLong = (v) => {
            if (v === null || v === undefined || v === '') return null;
            const s = String(v).trim();
            return /^\d+$/.test(s) ? Number(s) : null;
        };
        return reparaciones.map(r => {
            const items = r.items || r.componentes || r.piezas || [];
            if (Array.isArray(items)) {
                items.forEach((item, idx) => {
                    this._reparacionItems.push({
                        id: item.id || `${r.id}_item_${idx}`,
                        reparacionId: r.id,
                        stockItemId: item.stockItemId || item.stock_item_id || null,
                        concepto: item.concepto || item.descripcion || item.nombre || item.name || '',
                        precio: numOr(item.precio ?? item.precioUnitario ?? item.price, 0),
                        cantidad: Number(item.cantidad ?? item.qty ?? 1) || 1,
                        synced: !!item.synced,
                        syncedAt: Number(item.syncedAt || 0)
                    });
                });
            }
            return {
                id: r.id,
                clienteId: this.androidClientId(r.cliente_id || r.clienteId || ''),
                tipoDispositivo: r.tipoDispositivo || this.deviceTypeToAndroid(r.dispositivo),
                marca: r.marca || '',
                modelo: r.modelo || '',
                imeiSerial: r.imei || r.imei_serial || r.imeiSerial || '',
                problema: r.problema || r.descripcion || r.descripcionProblema || '',
                solucion: r.solucion || r.descripcionSolucion || '',
                notas: r.notas || '',
                fotosIniciales: (r.photos || []).map((_, i) => `fotos/rep_${String(r.id).substring(0, 8)}_${i}.jpg`),
                contrasena: r.pin || r.contrasena || r.codigoPin || '',
                estado: this.localStatusToAndroid(r.estado),
                manoObra: numOr(r.mano_obra ?? r.precio ?? r.costoEstimado, 0),
                precioTotal: numOr(r.precio_final ?? r.precioFinal ?? r.precio ?? r.costoFinal, 0),
                fechaEntrada: r.fecha_creacion || r.fechaEntrada || r.fechaAdmision || Date.now(),
                fechaEntrega: r.fecha_entrega || r.fechaEntrega || null,
                firmaRecogida: r.firmaRecogida || r.firma_recogida || null,
                firmaEntrada: r.firmaEntrada || r.firma_entrada || null,
                diagnosticoHw: r.diagnostico_hw || r.diagnosticoHw || (r.checklist ? JSON.stringify(r.checklist) : null),
                tecnicoId: idLong(r.tecnico_id ?? r.tecnicoId),
                sucursalId: r.sucursal_id || r.sucursalId || '',
                garantiaMeses: r.garantia_meses ?? r.garantiaMeses ?? null,
                fechaFinGarantia: r.fecha_fin_garantia ?? r.fechaFinGarantia ?? null,
                reparacionOriginalId: r.reparacion_original_id || r.reparacionOriginalId || null,
                numeroPresupuesto: r.numero_presupuesto || r.numeroPresupuesto || null,
                porcentajeIVA: numOr(r.porcentaje_iva ?? r.porcentajeIVA, 21),
                porcentajeIRPF: numOr(r.porcentaje_irpf ?? r.porcentajeIRPF, 0),
                driveFolderId: r.drive_folder_id || r.driveFolderId || null,
                fotosDriveIds: Array.isArray(r.fotosDriveIds) ? r.fotosDriveIds : (() => { try { const p = JSON.parse(r.fotos_drive_ids || '[]'); return Array.isArray(p) ? p : []; } catch (_) { return []; } })(),
                firmaEntradaDriveId: r.firma_entrada_drive_id || r.firmaEntradaDriveId || null,
                firmaRecogidaDriveId: r.firma_recogida_drive_id || r.firmaRecogidaDriveId || null,
                driveSyncStatus: r.drive_sync_status || r.driveSyncStatus || 'pending',
                color: r.color || null,
                accesoriosEntregados: r.accesorios_entregados || r.accesoriosEntregados || null,
                presupuestoMaximoAutorizado: r.presupuesto_maximo_autorizado ?? r.presupuestoMaximoAutorizado ?? null,
                firmaTecnico: r.firma_tecnico || r.firmaTecnico || null,
                numeroReparacion: r.numero_reparacion || r.numeroReparacion || null,
                synced: !!r.synced,
                syncedAt: Number(r.syncedAt || 0)
            };
        });
    }

    async getAllFacturasAndroid() {
        const facturas = await db.getAllFacturas().catch(() => []);
        const numOr = (v, fb = 0) => {
            if (v === null || v === undefined || v === '') return fb;
            const n = Number(String(v).trim().replace(',', '.'));
            return Number.isFinite(n) ? n : fb;
        };
        const idLong = (v) => {
            if (v === null || v === undefined || v === '') return null;
            const s = String(v).trim();
            return /^\d+$/.test(s) ? Number(s) : null;
        };
        return facturas.map(f => {
            const lineas = f.lineas || f.items || [];
            let desglose = f.desgloseIva ?? f.desglose_iva ?? null;
            if (desglose && typeof desglose !== 'string') {
                try { desglose = JSON.stringify(desglose); } catch (_) {}
            }
            const tipoDoc = f.tipoDocumento || f.tipo_documento || (f.tipo === 'presupuesto' ? 'PRE' : 'FAC');
            return {
                id: f.id,
                clienteId: this.androidClientId(f.cliente_id || f.clienteId || 'CLIENTE_GENERAL'),
                reparacionId: f.reparacion_id || f.reparacionId || null,
                numeroFactura: f.numero || f.numeroFactura || '',
                fecha: Number(f.fecha || f.fecha_creacion || Date.now()),
                baseImponible: numOr(f.base_imponible ?? f.base ?? f.baseImponible ?? f.subtotal, 0),
                iva: numOr(f.iva, 0),
                porcentajeIVA: numOr(f.porcentaje_iva ?? f.porcentajeIVA ?? f.impuestos, 21),
                irpf: numOr(f.irpf, 0),
                porcentajeIRPF: numOr(f.porcentaje_irpf ?? f.porcentajeIRPF ?? f.retencion, 0),
                total: numOr(f.total, 0),
                costeTotalRepuestos: numOr(f.costeTotalRepuestos ?? f.coste_total_repuestos, 0),
                margenNeto: numOr(f.margenNeto ?? f.margen_neto, 0),
                tipoDocumento: tipoDoc,
                monedaSimbolo: f.monedaSimbolo || f.moneda_simbolo || '€',
                monedaCodigo: f.monedaCodigo || f.moneda_codigo || 'EUR',
                notas: f.notas ?? f.notes ?? '',
                excluidoFiscal: !!(f.excluidoFiscal || f.excluido_fiscal),
                anulada: !!f.anulada,
                facturaOriginalId: f.facturaOriginalId || f.factura_original_id || null,
                rectificada: !!f.rectificada,
                hashVerifactu: f.hashVerifactu || f.hash_verifactu || null,
                hashEventoId: f.hashEventoId || f.hash_evento_id || null,
                desgloseIva: desglose,
                vendedorId: idLong(f.vendedorId ?? f.vendedor_id),
                sucursalId: f.sucursal_id || f.sucursalId || '',
                itemsJson: JSON.stringify((lineas || []).map(l => ({
                    description: l.concepto || l.descripcion || '',
                    quantity: Number(l.cantidad || 1),
                    unitPrice: Number(l.precio ?? l.precio_unitario ?? 0)
                }))),
                filePath: f.archivo_url || f.filePath || '',
                archivo_url: f.archivo_url || '',
                synced: !!f.synced,
                syncedAt: Number(f.syncedAt || 0)
            };
        });
    }

    async getAllStockItemsAndroid() {
        const products = await db.getAllProducts().catch(() => []);
        const numOr = (v, fb = 0) => {
            if (v === null || v === undefined || v === '') return fb;
            const n = Number(String(v).trim().replace(',', '.'));
            return Number.isFinite(n) ? n : fb;
        };
        return products.map(p => {
            const rawTipo = String(p.tipo || '').trim().toUpperCase();
            const validTipos = ['PRODUCTO', 'REPUESTO', 'SERVICIO', 'HERRAMIENTA', 'CONSUMIBLE'];
            const esServicio = !!(p.esServicio ?? p.es_servicio ?? p.type === 'service');
            const tipo = validTipos.includes(rawTipo) ? rawTipo : (esServicio ? 'SERVICIO' : 'PRODUCTO');
            return {
                id: p.id,
                nombre: p.name || p.nombre || '',
                descripcion: p.descripcion || p.description || '',
                cantidad: Math.round(numOr(p.cantidad ?? p.stock, 0)),
                precioCompra: numOr(p.precioCompra ?? p.precio_compra ?? p.cost ?? p.purchase_price, 0),
                precioVenta: numOr(p.precioVenta ?? p.precio_venta ?? p.precio ?? p.price, 0),
                stockMinimo: Math.round(numOr(p.stockMinimo ?? p.stock_minimo ?? p.minStock, 0)),
                categoria: p.categoria || p.category || '',
                subcategoria: p.subcategoria || p.subCategory || '',
                dispositivo: p.dispositivo || null,
                barcode: p.barcode || p.codigo_barras || p.sku || '',
                fotoUri: p.fotoUri || p.foto_uri || '',
                sucursalId: p.sucursal_id || p.sucursalId || '',
                esServicio,
                tipo,
                marca: p.marca || null,
                modelo: p.modelo || null,
                compatibilidad: p.compatibilidad || '',
                proveedorId: p.proveedorId || p.proveedor_id || '',
                tiempoEntregaDias: Math.round(numOr(p.tiempoEntregaDias ?? p.tiempo_entrega_dias, 0)),
                synced: !!p.synced,
                syncedAt: Number(p.syncedAt || 0)
            };
        });
    }

    async getAllFacturaItems(androidFacturas) {
        const items = [];
        const rawFacturas = await db.getAllFacturas().catch(() => []);
        const rawById = new Map();
        const rawByNumero = new Map();
        for (const f of rawFacturas) {
            rawById.set(String(f.id), f);
            if (f.numero) rawByNumero.set(String(f.numero), f);
        }
        let idx = 0;
        for (const af of androidFacturas || []) {
            const raw = rawById.get(String(af.id)) || rawByNumero.get(String(af.numeroFactura || af.numero));
            const lineas = raw?.lineas || raw?.items || [];
            if (Array.isArray(lineas)) {
                for (const linea of lineas) {
                    const cantidad = Number(linea.cantidad ?? 1);
                    const precioUnitario = Number(linea.precio ?? linea.precio_unitario ?? 0);
                    items.push({
                        id: linea.id || `${af.id}-item-${idx}`,
                        facturaId: af.id,
                        stockItemId: linea.stockItemId || linea.stock_item_id || null,
                        concepto: linea.concepto || linea.descripcion || linea.nombre || '',
                        cantidad,
                        precioUnitario,
                        total: Number(linea.total ?? cantidad * precioUnitario),
                        synced: !!linea.synced,
                        syncedAt: Number(linea.syncedAt || 0)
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

            app.progress.update(15, 'Generando backup_data.json (cifrado AES-256-GCM + integridad)...');
            const cryptoApi = window.BackupCrypto || (typeof BackupCrypto !== 'undefined' ? BackupCrypto : null);
            if (cryptoApi) {
                try {
                    const built = await cryptoApi.buildHybridFiles(backupData, backupData.preferences || {});
                    zip.file('backup_data.json', built.encryptedBackup);
                    zip.file('integrity.json', built.integrityJson);
                    zip.file('preferences.json', built.preferencesJson);
                } catch (cryptoErr) {
                    console.warn('BackupCrypto no disponible, escribiendo backup_data.json plano:', cryptoErr);
                    zip.file('backup_data.json', JSON.stringify(backupData, null, 2));
                    zip.file('preferences.json', JSON.stringify(backupData.preferences || {}, null, 2));
                }
            } else {
                zip.file('backup_data.json', JSON.stringify(backupData, null, 2));
                zip.file('preferences.json', JSON.stringify(backupData.preferences || {}, null, 2));
            }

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
                hiddenContainer.style.cssText = 'display:block;width:794px;background:#fff;';
                document.body.appendChild(hiddenContainer);
                for (const f of facturas) {
                    try {
                        const html = await window.settingsUI?.getInvoiceHTML(f);
                        if (html) {
                            hiddenContainer.innerHTML = html;
                            const opt = { margin: 0, filename: `Factura_${f.numero}.pdf`, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2 }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } };
                            await new Promise(r => requestAnimationFrame(() => setTimeout(r, 80)));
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
        const cryptoApi = window.BackupCrypto || (typeof BackupCrypto !== 'undefined' ? BackupCrypto : null);
        if (cryptoApi) {
            try {
                const built = await cryptoApi.buildHybridFiles(backupData, backupData.preferences || {});
                zip.file('backup_data.json', built.encryptedBackup);
                zip.file('integrity.json', built.integrityJson);
                zip.file('preferences.json', built.preferencesJson);
            } catch (cryptoErr) {
                console.warn('BackupCrypto no disponible en blob, escribiendo plano:', cryptoErr);
                zip.file('backup_data.json', JSON.stringify(backupData, null, 2));
            }
        } else {
            zip.file('backup_data.json', JSON.stringify(backupData, null, 2));
        }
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
            hiddenContainer.style.cssText = 'display:block;width:794px;background:#fff;';
            document.body.appendChild(hiddenContainer);
            for (const f of facturas) {
                try {
                    const html = await window.settingsUI?.getInvoiceHTML(f);
                    if (html) {
                        hiddenContainer.innerHTML = html;
                        const opt = { margin: 0, filename: `Factura_${f.numero}.pdf`, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2 }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } };
                        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 80)));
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
            const data = await this.getBackupData({ embedPhotos: true });
            app.progress.update(50, 'Generando JSON...');
            let json;
            try {
                if (window.BackupCrypto && typeof window.BackupCrypto.buildPortablePlainWrapper === 'function') {
                    json = window.BackupCrypto.buildPortablePlainWrapper(data);
                } else json = JSON.stringify({ data });
            } catch (e) { json = JSON.stringify({ data }); }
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

    // ===== EXPORT SOLO FOTOS DE REPARACIONES =====
    async exportPhotosZip() {
        app.progress.show('Exportando Fotos de Reparaciones');
        try {
            const zip = new JSZip();
            const fotosFolder = zip.folder('fotos');
            const reparaciones = await db.getAllReparaciones().catch(() => []);
            let count = 0;
            app.progress.update(10, 'Recopilando fotos...');
            for (const r of reparaciones || []) {
                const photos = Array.isArray(r.photos) ? r.photos : [];
                for (let i = 0; i < photos.length; i++) {
                    const p = photos[i];
                    if (!p || typeof p !== 'string' || !p.startsWith('data:image/')) continue;
                    try {
                        const compressed = p.length > 250000 ? await this.compressPhoto(p, 40, 800, 800) : p;
                        const m = compressed.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.*)$/s);
                        if (!m) continue;
                        const ext = m[1].toLowerCase().includes('png') ? 'png' : 'jpg';
                        const safeId = String(r.id || 'rep').replace(/[^a-zA-Z0-9_-]/g, '_');
                        fotosFolder.file(`${safeId}_${i + 1}.${ext}`, m[2], { base64: true });
                        count++;
                    } catch (e) { console.warn('Foto skip:', e.message); }
                }
            }
            if (count === 0) {
                app.progress.hide();
                app.showInfoModal({ type: 'info', title: 'Sin fotos', message: 'No hay fotos de reparaciones para exportar.' });
                return;
            }
            app.progress.update(70, 'Generando ZIP...');
            const content = await zip.generateAsync({ type: 'blob' });
            this.downloadFile(content, `reparapp_fotos_${new Date().toISOString().slice(0, 10)}.zip`, 'application/zip');
            app.progress.update(100, 'Completado');
            setTimeout(() => { app.progress.hide(); app.showToast(`Fotos exportadas: ${count}`, 'success'); }, 400);
        } catch (e) {
            app.progress.hide();
            console.error('exportPhotosZip error:', e);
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
                hiddenContainer.style.cssText = 'display:block;width:794px;background:#fff;';
                document.body.appendChild(hiddenContainer);
                for (const f of facturas) {
                    try {
                        const fullInvoice = await db.getFactura(f.id).catch(() => null);
                        if (fullInvoice) {
                            const html = await window.settingsUI?.getInvoiceHTML(fullInvoice);
                            if (html) {
                                hiddenContainer.innerHTML = html;
                                const opt = { margin: 0, filename: `Factura_${f.numero}.pdf`, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2 }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } };
                                await new Promise(r => requestAnimationFrame(() => setTimeout(r, 80)));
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

    async _parseJsonBackupPayload(text) {
        const trimmed = String(text || '').trim();
        let parsed;
        try { parsed = JSON.parse(trimmed); } catch (e) { throw new Error('JSON inválido: ' + e.message); }
        const cryptoApi = window.BackupCrypto || (typeof BackupCrypto !== 'undefined' ? BackupCrypto : null);
        const needsVerify = parsed && (parsed.encrypted === true || (parsed.integrity && parsed.data));
        if (needsVerify) {
            if (!cryptoApi || typeof cryptoApi.decryptAndVerify !== 'function') {
                throw new Error('Backup cifrado/firmado pero BackupCrypto no está disponible');
            }
            const res = await cryptoApi.decryptAndVerify(trimmed);
            parsed = res.data;
        }
        if (parsed && parsed.data && !parsed.clientes && !parsed.reparaciones) parsed = parsed.data;
        return parsed;
    }

    async importFromBlob(blob, fileName) {
        if (fileName.endsWith('.zip')) {
            return this.importZipFile(blob);
        }
        const text = await blob.text();
        const json = await this._parseJsonBackupPayload(text);
        return this.importJson(json);
    }

    async importJsonFile(file) {
        const text = await file.text();
        const json = await this._parseJsonBackupPayload(text);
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

    // ===== IMPORT BACKUP DATA (Android / Windows canonical) =====
    async importBackupData(data, opts = {}) {
        if (!data || typeof data !== 'object') throw new Error('Backup sin datos');
        if (!opts.skipBranchCheck) {
            const blocked = await this.showBranchMismatchIfAny(data);
            if (blocked) return false;
        }
        app.progress.show('Restaurando datos...');

        const backupTs = Number(data.backupTimestamp) || Date.now();
        const num = (v, fb = 0) => {
            if (v === null || v === undefined || v === '') return fb;
            if (typeof v === 'number') return Number.isFinite(v) ? v : fb;
            const n = Number(String(v).trim().replace(',', '.'));
            return Number.isFinite(n) ? n : fb;
        };
        const nullableNum = (v) => {
            if (v === null || v === undefined || v === '') return null;
            const n = num(v, NaN);
            return Number.isNaN(n) ? null : n;
        };
        const bool = (v) => v === true || v === 1 || v === '1' || v === 'true';
        const dateMs = (v, fb = backupTs) => {
            if (v === null || v === undefined || v === '') return fb;
            if (typeof v === 'number') return Number.isFinite(v) ? v : fb;
            const s = String(v).trim();
            if (/^\d+$/.test(s)) {
                const n = Number(s);
                return n > 0 && n < 100000000000 ? n * 1000 : n;
            }
            const parsed = Date.parse(s);
            if (!isNaN(parsed)) return parsed;
            return fb;
        };
        const dateOnlyStr = (ms) => {
            const d = new Date(ms);
            if (isNaN(d.getTime())) return '';
            const p = (n) => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        };
        const quarterStr = (ms) => ['1T', '2T', '3T', '4T'][Math.floor(new Date(ms).getMonth() / 3)] || '1T';
        const modOf = (x) => {
            const raw = x && (x.ultima_modificacion ?? x.ultimaModificacion);
            const n = num(raw, 0);
            return n || backupTs;
        };
        const ensuredPhoto = (v) => {
            if (!v || typeof v !== 'string') return '';
            if (v.startsWith('data:') || v.startsWith('http') || v.startsWith('blob:')) return v;
            return 'data:image/jpeg;base64,' + v;
        };
        const localClientId = (id) => {
            const s = String(id ?? '');
            if (s === 'public_client' || s === '00000000-0000-0000-0000-000000000000') return 'CLIENTE_GENERAL';
            return s;
        };

        const counts = {
            sucursales: 0, clientes: 0, reparaciones: 0, facturas: 0, stockItems: 0,
            gastos: 0, ingresos: 0, proveedores: 0, cajaSessions: 0, cajaMovimientos: 0,
            eventosFacturacion: 0, fiscalClosings: 0, fixedAssets: 0, citas: 0
        };

        try {
            // 1. Sucursales
            app.progress.update(5, 'Importando sucursales...');
            if (Array.isArray(data.sucursales)) {
                for (const s of data.sucursales) {
                    try {
                        const id = s.id || db.generateUUID();
                        const rec = {
                            ...s,
                            id,
                            nombre: s.nombre || s.name || 'Sucursal',
                            direccion: s.direccion || s.address || '',
                            tipoVia: s.tipoVia || s.tipo_via || '',
                            tipo_via: s.tipoVia || s.tipo_via || '',
                            cp: s.cp || s.codigoPostal || s.codigo_postal || '',
                            telefono: s.telefono || '',
                            titular: s.titular || '',
                            cif: s.cif || '',
                            iae: s.iae || '',
                            email: s.email || '',
                            appLogoUri: s.appLogoUri || s.app_logo_uri || '',
                            app_logo_uri: s.appLogoUri || s.app_logo_uri || '',
                            invoiceLogoUri: s.invoiceLogoUri || s.invoice_logo_uri || '',
                            invoice_logo_uri: s.invoiceLogoUri || s.invoice_logo_uri || '',
                            verifactuEnabled: bool(s.verifactuEnabled ?? s.verifactu_enabled),
                            verifactu_enabled: bool(s.verifactuEnabled ?? s.verifactu_enabled),
                            esCentral: bool(s.esCentral),
                            ultima_modificacion: modOf(s),
                            deleted: 0
                        };
                        await db.addToStore('sucursales', rec);
                        counts.sucursales++;
                    } catch (e) { console.warn('Sucursal skip:', e.message); }
                }
            }

            // 2. Clientes (IDs preservados)
            app.progress.update(12, 'Importando clientes...');
            const clientMap = new Map();
            if (Array.isArray(data.clientes)) {
                for (const c of data.clientes) {
                    try {
                        const oldId = c.id || c._id || c.clienteId;
                        const id = oldId ? localClientId(oldId) : db.generateUUID();
                        const apellidos = c.apellidos ?? c.apellido ?? '';
                        const rec = {
                            ...c,
                            id,
                            nombre: c.nombre ?? c.name ?? '',
                            apellidos,
                            apellido: apellidos,
                            telefono: c.telefono || c.phone || c.movil || '',
                            email: c.email || '',
                            dni: c.dni || c.nif || c.cif || '',
                            direccion: c.direccion || c.address || '',
                            tipoVia: c.tipoVia || c.tipo_via || '',
                            tipo_via: c.tipoVia || c.tipo_via || '',
                            cp: c.cp || c.codigoPostal || '',
                            notas: c.notas || c.notes || '',
                            fecha_creacion: dateMs(c.fechaRegistro ?? c.fecha_creacion ?? c.fechaCreacion ?? c.created_at),
                            sucursalId: c.sucursalId || c.sucursal_id || '',
                            sucursal_id: c.sucursalId || c.sucursal_id || '',
                            synced: bool(c.synced),
                            syncedAt: num(c.syncedAt, 0),
                            ultima_modificacion: modOf(c),
                            deleted: 0
                        };
                        await db.addToStore('clientes', rec);
                        if (oldId) clientMap.set(oldId, id);
                        clientMap.set(id, id);
                        counts.clientes++;
                    } catch (e) { console.warn('Cliente skip:', e.message); }
                }
            }

            // 3. Reparaciones (IDs preservados)
            app.progress.update(28, 'Importando reparaciones...');
            const repairMap = new Map();
            if (Array.isArray(data.reparaciones)) {
                for (const r of data.reparaciones) {
                    try {
                        const oldId = r.id || r._id;
                        const id = oldId || db.generateUUID();
                        const oldCliente = r.clienteId || r.cliente_id || '';
                        const clienteId = clientMap.get(oldCliente) || localClientId(oldCliente) || null;
                        const fe = this._ensureDataUrl(r.firmaEntrada || r.firma_entrada || '');
                        const fr = this._ensureDataUrl(r.firmaRecogida || r.firma_recogida || '');
                        const fs = this._ensureDataUrl(r.signature || '');

                        let photos = [];
                        if (Array.isArray(r._photos)) photos.push(...r._photos);
                        else if (data.fotosEmbedded && Array.isArray(data.fotosEmbedded[id])) {
                            photos.push(...data.fotosEmbedded[id].map(ensuredPhoto).filter(Boolean));
                        }
                        if (fe && !photos.includes(fe)) photos.push(fe);
                        if (fr && !photos.includes(fr)) photos.push(fr);

                        const fechaEntrada = dateMs(r.fechaEntrada ?? r.fechaAdmision ?? r.fecha_creacion ?? r.fechaAdmision);
                        const fechaEntregaRaw = r.fechaEntrega ?? r.fecha_entrega;
                        const fechaEntrega = fechaEntregaRaw ? dateMs(fechaEntregaRaw, null) : null;
                        const fechaFinGarantia = r.fechaFinGarantia || r.fecha_fin_garantia ? dateMs(r.fechaFinGarantia ?? r.fecha_fin_garantia, null) : null;
                        const dispositivo = this.deviceTypeToLocal(r.tipoDispositivo || r.tipo_dispositivo || r.dispositivo);
                        const estado = this.androidStatusToLocal(r.estado || 'RECIBIDO');
                        const problema = r.problema ?? r.descripcionProblema ?? r.descripcion ?? '';
                        const solucion = r.solucion ?? r.descripcionSolucion ?? '';
                        const manoObra = num(r.manoObra ?? r.costoEstimado ?? r.precio, 0);
                        const precioTotal = num(r.precioTotal ?? r.costoFinal ?? r.precio_final ?? r.precio, manoObra);

                        let checklist = r.checklist || null;
                        const diagRaw = r.diagnosticoHw ?? r.diagnostico_hw ?? null;
                        if (!checklist && typeof diagRaw === 'string' && diagRaw.trim().startsWith('{')) {
                            try { checklist = JSON.parse(diagRaw); } catch (_) { checklist = null; }
                        }

                        const rec = {
                            ...r,
                            id,
                            cliente_id: clienteId,
                            clienteId: clienteId,
                            dispositivo,
                            tipoDispositivo: r.tipoDispositivo || r.tipo_dispositivo || null,
                            marca: r.marca || r.brand || '',
                            modelo: r.modelo || r.model || '',
                            problema,
                            descripcion: problema,
                            solucion,
                            estado,
                            precio: manoObra,
                            mano_obra: manoObra,
                            precio_final: precioTotal,
                            precioFinal: precioTotal,
                            fecha_creacion: fechaEntrada,
                            fechaEntrada,
                            fecha_entrega: fechaEntrega || undefined,
                            fechaEntrega,
                            fecha_estimada: r.fechaEstimada || r.fecha_estimada ? dateMs(r.fechaEstimada ?? r.fecha_estimada, null) : undefined,
                            fecha_fin_garantia: fechaFinGarantia,
                            fechaFinGarantia,
                            garantia_meses: r.garantiaMeses ?? r.garantia_meses ?? undefined,
                            garantiaMeses: r.garantiaMeses ?? r.garantia_meses ?? undefined,
                            porcentaje_iva: num(r.porcentajeIVA ?? r.porcentaje_iva, 21),
                            porcentajeIVA: num(r.porcentajeIVA ?? r.porcentaje_iva, 21),
                            porcentaje_irpf: num(r.porcentajeIRPF ?? r.porcentaje_irpf, 0),
                            porcentajeIRPF: num(r.porcentajeIRPF ?? r.porcentaje_irpf, 0),
                            imei: r.imeiSerial || r.imei || r.imei_serial || '',
                            imei_serial: r.imeiSerial || r.imei || r.imei_serial || '',
                            imeiSerial: r.imeiSerial || r.imei || r.imei_serial || '',
                            pin: r.contrasena ?? r.codigoPin ?? r.pin ?? '',
                            contrasena: r.contrasena ?? r.codigoPin ?? r.pin ?? '',
                            notas: r.notas || r.notas || '',
                            color: r.color || null,
                            accesorios_entregados: r.accesoriosEntregados ?? r.accesorios_entregados ?? null,
                            accesoriosEntregados: r.accesoriosEntregados ?? r.accesorios_entregados ?? null,
                            presupuesto_maximo_autorizado: nullableNum(r.presupuestoMaximoAutorizado ?? r.presupuesto_maximo_autorizado),
                            presupuestoMaximoAutorizado: nullableNum(r.presupuestoMaximoAutorizado ?? r.presupuesto_maximo_autorizado),
                            firma_tecnico: this._ensureDataUrl(r.firmaTecnico || r.firma_tecnico || ''),
                            firmaTecnico: this._ensureDataUrl(r.firmaTecnico || r.firma_tecnico || ''),
                            firmaEntrada: fe,
                            firma_entrada: fe,
                            firmaRecogida: fr,
                            firma_recogida: fr,
                            signature: fr || fe || fs || '',
                            numero_reparacion: r.numeroReparacion ?? r.numero_reparacion ?? null,
                            numeroReparacion: r.numeroReparacion ?? r.numero_reparacion ?? null,
                            numero_presupuesto: r.numeroPresupuesto ?? r.numero_presupuesto ?? null,
                            numeroPresupuesto: r.numeroPresupuesto ?? r.numero_presupuesto ?? null,
                            reparacion_original_id: r.reparacionOriginalId || r.reparacion_original_id || null,
                            reparacionOriginalId: r.reparacionOriginalId || r.reparacion_original_id || null,
                            drive_folder_id: r.driveFolderId || r.drive_folder_id || null,
                            driveFolderId: r.driveFolderId || r.drive_folder_id || null,
                            fotos_drive_ids: Array.isArray(r.fotosDriveIds) ? JSON.stringify(r.fotosDriveIds) : (r.fotosDriveIds || r.fotos_drive_ids || '[]'),
                            fotosDriveIds: Array.isArray(r.fotosDriveIds) ? r.fotosDriveIds : (Array.isArray(r.fotos_drive_ids) ? r.fotos_drive_ids : []),
                            firma_entrada_drive_id: r.firmaEntradaDriveId || r.firma_entrada_drive_id || null,
                            firmaEntradaDriveId: r.firmaEntradaDriveId || r.firma_entrada_drive_id || null,
                            firma_recogida_drive_id: r.firmaRecogidaDriveId || r.firma_recogida_drive_id || null,
                            firmaRecogidaDriveId: r.firmaRecogidaDriveId || r.firma_recogida_drive_id || null,
                            drive_sync_status: r.driveSyncStatus || r.drive_sync_status || 'pending',
                            driveSyncStatus: r.driveSyncStatus || r.drive_sync_status || 'pending',
                            tecnico_id: r.tecnicoId ?? r.tecnico_id ?? null,
                            tecnicoId: r.tecnicoId ?? r.tecnico_id ?? null,
                            assigned_to_id: (r.tecnicoId ?? r.tecnico_id) != null ? String(r.tecnicoId ?? r.tecnico_id) : null,
                            diagnostico_hw: typeof diagRaw === 'string' ? diagRaw : (diagRaw ? JSON.stringify(diagRaw) : null),
                            diagnosticoHw: typeof diagRaw === 'string' ? diagRaw : (diagRaw ? JSON.stringify(diagRaw) : null),
                            checklist,
                            items: Array.isArray(r.items) ? r.items : (Array.isArray(r.componentes) ? r.componentes : []),
                            parts: Array.isArray(r.parts) ? r.parts : (Array.isArray(r.items) ? r.items : []),
                            piezas: Array.isArray(r.piezas) ? r.piezas : [],
                            fotos_iniciales: Array.isArray(r.fotosIniciales) ? JSON.stringify(r.fotosIniciales) : (r.fotosIniciales || '[]'),
                            fotosIniciales: Array.isArray(r.fotosIniciales) ? r.fotosIniciales : [],
                            photos: photos.length ? photos : undefined,
                            sucursal_id: r.sucursalId || r.sucursal_id || '',
                            sucursalId: r.sucursalId || r.sucursal_id || '',
                            synced: bool(r.synced),
                            syncedAt: num(r.syncedAt, 0),
                            ultima_modificacion: modOf(r),
                            deleted: 0
                        };
                        await db.addToStore('reparaciones', rec);
                        if (oldId) repairMap.set(oldId, id);
                        counts.reparaciones++;
                    } catch (e) { console.warn('Reparacion skip:', e.message); }
                }
            }

            // 3b. ReparacionItems → inline en reparaciones
            app.progress.update(34, 'Importando items de reparaciones...');
            if (Array.isArray(data.reparacionItems) && data.reparacionItems.length > 0) {
                const itemsByRepair = {};
                for (const item of data.reparacionItems) {
                    try {
                        const repairId = repairMap.get(item.reparacionId || item.reparacion_id) || item.reparacionId || item.reparacion_id;
                        if (!repairId) continue;
                        if (!itemsByRepair[repairId]) itemsByRepair[repairId] = [];
                        itemsByRepair[repairId].push({
                            descripcion: item.descripcion || item.concepto || '',
                            cantidad: num(item.cantidad, 1),
                            precio: num(item.precioUnitario ?? item.precio ?? item.precio_unitario, 0),
                            precioUnitario: num(item.precioUnitario ?? item.precio ?? item.precio_unitario, 0)
                        });
                    } catch (e) { console.warn('ReparacionItem skip:', e.message); }
                }
                for (const [repairId, items] of Object.entries(itemsByRepair)) {
                    try {
                        const repair = await db.getRawFromStore('reparaciones', repairId);
                        if (repair) {
                            repair.items = items;
                            repair.parts = items;
                            repair.piezas = items;
                            repair.ultima_modificacion = modOf(repair);
                            await db.addToStore('reparaciones', repair);
                        }
                    } catch (e) { console.warn('ReparacionItems attach skip:', e.message); }
                }
            }

            // 4. Facturas (IDs preservados)
            app.progress.update(48, 'Importando facturas...');
            const facturaMap = new Map();
            const itemsByFactura = new Map();
            if (Array.isArray(data.facturaItems)) {
                for (const fi of data.facturaItems) {
                    const fid = fi.facturaId || fi.factura_id;
                    if (!fid) continue;
                    if (!itemsByFactura.has(fid)) itemsByFactura.set(fid, []);
                    itemsByFactura.get(fid).push(fi);
                }
            }
            if (Array.isArray(data.facturas)) {
                for (const f of data.facturas) {
                    try {
                        const oldId = f.id || f._id;
                        const id = oldId || db.generateUUID();
                        const oldCliente = f.clienteId || f.cliente_id || '';
                        const clienteId = clientMap.get(oldCliente) || localClientId(oldCliente) || 'CLIENTE_GENERAL';
                        const oldRep = f.reparacionId || f.reparacion_id || null;
                        const reparacionId = oldRep ? (repairMap.get(oldRep) || oldRep) : null;
                        const rawItems = itemsByFactura.get(oldId) || itemsByFactura.get(id) || [];
                        let itemsSrc = rawItems;
                        if (!itemsSrc.length) {
                            if (Array.isArray(f.lineas)) itemsSrc = f.lineas;
                            else if (Array.isArray(f.items)) itemsSrc = f.items;
                            else if (typeof f.itemsJson === 'string' && f.itemsJson.trim()) {
                                try { const parsed = JSON.parse(f.itemsJson); if (Array.isArray(parsed)) itemsSrc = parsed; } catch (_) {}
                            }
                        }
                        const lineas = (itemsSrc || []).map((it) => {
                            const cantidad = num(it.cantidad ?? it.quantity ?? 1, 1);
                            const precio = num(it.precioUnitario ?? it.precio_unitario ?? it.precio ?? it.unitPrice ?? it.price, 0);
                            const totalLinea = num(it.total, cantidad * precio);
                            const concepto = it.descripcion || it.concepto || it.description || it.nombre || '';
                            const sid = it.stockItemId || it.stock_item_id || null;
                            return {
                                ...it,
                                descripcion: concepto,
                                concepto,
                                cantidad,
                                precio,
                                precio_unitario: precio,
                                total: totalLinea,
                                stockItemId: sid,
                                stock_item_id: sid
                            };
                        });

                        const fecha = dateMs(f.fecha ?? f.fecha_creacion, backupTs);
                        const pctIva = num(f.porcentajeIVA ?? f.porcentaje_iva ?? f.impuestos, 21);
                        const pctIrpf = num(f.porcentajeIRPF ?? f.porcentaje_irpf ?? f.retencion, 0);
                        let base = num(f.baseImponible ?? f.base_imponible ?? f.base ?? f.subtotal, NaN);
                        let iva = num(f.iva, NaN);
                        let total = num(f.total, NaN);
                        if (Number.isNaN(total) && lineas.length) total = lineas.reduce((s, l) => s + l.total, 0);
                        if (Number.isNaN(total)) total = 0;
                        if (Number.isNaN(base)) base = total / (1 + pctIva / 100);
                        if (Number.isNaN(iva)) iva = base * pctIva / 100;
                        const irpf = num(f.irpf, 0);
                        const tipoDoc = f.tipoDocumento || f.tipo_documento || 'FAC';
                        const desglose = f.desgloseIva ?? f.desglose_iva ?? null;
                        let hashVerifactu = f.hashVerifactu || f.hash_verifactu || null;
                        if (!hashVerifactu && desglose) {
                            try {
                                const d = typeof desglose === 'string' ? JSON.parse(desglose) : desglose;
                                const meta = d && (d.aeat || d);
                                if (meta && meta.huella) hashVerifactu = String(meta.huella);
                            } catch (_) {}
                        }
                        const rec = {
                            ...f,
                            id,
                            cliente_id: clienteId,
                            clienteId: clienteId,
                            reparacion_id: reparacionId,
                            reparacionId: reparacionId,
                            numero: f.numero || f.numeroFactura || f.numero_factura || '',
                            numeroFactura: f.numero || f.numeroFactura || f.numero_factura || '',
                            fecha,
                            fecha_creacion: dateMs(f.fecha_creacion ?? f.fecha, fecha),
                            anio: num(f.anio, new Date(fecha).getFullYear()),
                            trimestre: typeof f.trimestre === 'string' && /^[1-4]T$/.test(f.trimestre) ? f.trimestre : quarterStr(fecha),
                            lineas,
                            base,
                            base_imponible: base,
                            baseImponible: base,
                            subtotal: base,
                            iva,
                            irpf,
                            porcentaje_iva: pctIva,
                            porcentajeIVA: pctIva,
                            impuestos: pctIva,
                            porcentaje_irpf: pctIrpf,
                            porcentajeIRPF: pctIrpf,
                            retencion: pctIrpf,
                            total,
                            notas: f.notas ?? f.notes ?? '',
                            notes: f.notas ?? f.notes ?? '',
                            pagada: bool(f.pagada ?? f.cobrado_efectivo),
                            cobrado_efectivo: bool(f.pagada ?? f.cobrado_efectivo),
                            sucursal_id: f.sucursalId || f.sucursal_id || '',
                            sucursalId: f.sucursalId || f.sucursal_id || '',
                            monedaSimbolo: f.monedaSimbolo || f.moneda_simbolo || '€',
                            moneda_simbolo: f.monedaSimbolo || f.moneda_simbolo || '€',
                            monedaCodigo: f.monedaCodigo || f.moneda_codigo || 'EUR',
                            moneda_codigo: f.monedaCodigo || f.moneda_codigo || 'EUR',
                            costeTotalRepuestos: num(f.costeTotalRepuestos ?? f.coste_total_repuestos, 0),
                            coste_total_repuestos: num(f.costeTotalRepuestos ?? f.coste_total_repuestos, 0),
                            margenNeto: num(f.margenNeto ?? f.margen_neto, 0),
                            margen_neto: num(f.margenNeto ?? f.margen_neto, 0),
                            tipo: f.tipo || tipoDoc,
                            tipoDocumento: tipoDoc,
                            tipo_documento: tipoDoc,
                            anulada: bool(f.anulada),
                            facturaOriginalId: f.facturaOriginalId || f.factura_original_id || null,
                            factura_original_id: f.facturaOriginalId || f.factura_original_id || null,
                            rectificada: bool(f.rectificada),
                            hashVerifactu,
                            hashEventoId: f.hashEventoId || f.hash_evento_id || null,
                            desgloseIva: desglose && typeof desglose !== 'string' ? JSON.stringify(desglose) : desglose,
                            desglose_iva: desglose && typeof desglose !== 'string' ? JSON.stringify(desglose) : desglose,
                            excluidoFiscal: bool(f.excluidoFiscal ?? f.excluido_fiscal),
                            excluido_fiscal: bool(f.excluidoFiscal ?? f.excluido_fiscal),
                            vendedorId: f.vendedorId ?? f.vendedor_id ?? null,
                            vendedor_id: f.vendedorId ?? f.vendedor_id ?? null,
                            archivo_url: f.archivo_url || f.filePath || '',
                            filePath: f.filePath || f.archivo_url || '',
                            synced: bool(f.synced),
                            syncedAt: num(f.syncedAt, 0),
                            ultima_modificacion: modOf(f),
                            deleted: 0
                        };
                        await db.addToStore('facturas', rec);
                        if (oldId) facturaMap.set(oldId, id);
                        if (rec.numero) facturaMap.set(rec.numero, id);
                        counts.facturas++;
                    } catch (e) { console.warn('Factura skip:', e.message); }
                }
            }

            // 5. Products / Stock (IDs preservados, sin deduplicar por nombre)
            app.progress.update(62, 'Importando stock...');
            if (Array.isArray(data.stockItems)) {
                let stockPolicy = 'smart';
                try { stockPolicy = await db.getConfig('stock_restore_policy') || 'smart'; } catch (_) {}
                if (stockPolicy === 'overwrite') {
                    try {
                        const existing = await db.getAllProducts();
                        for (const old of existing || []) { if (old && old.id) { old.deleted = 1; await db.saveProduct(old); } }
                    } catch (_) {}
                }
                if (stockPolicy !== 'keep') {
                    for (const p of data.stockItems) {
                        try {
                            const id = p.id || db.generateUUID();
                            const nombre = p.nombre || p.name || '';
                            const precioVenta = num(p.precioVenta ?? p.precio_venta ?? p.precio ?? p.price, 0);
                            const precioCompra = num(p.precioCompra ?? p.precio_compra ?? p.cost, 0);
                            const cantidad = num(p.cantidad ?? p.stock, 0);
                            const stockMin = num(p.stockMinimo ?? p.stock_minimo ?? p.minStock, 0);
                            const barcode = p.barcode || p.codigoBarras || p.codigo_barras || p.sku || '';
                            const esServicio = bool(p.esServicio ?? p.es_servicio ?? (p.tipo === 'SERVICIO' || p.tipo === 'HERRAMIENTA'));
                            const rec = {
                                ...p,
                                id,
                                nombre,
                                name: nombre,
                                descripcion: p.descripcion || p.description || '',
                                description: p.descripcion || p.description || '',
                                precio: precioVenta,
                                price: precioVenta,
                                precio_venta: precioVenta,
                                precioVenta,
                                precioCompra,
                                precio_compra: precioCompra,
                                cost: precioCompra,
                                stock: cantidad,
                                cantidad,
                                stock_minimo: stockMin,
                                stockMinimo: stockMin,
                                minStock: stockMin,
                                categoria: p.categoria || p.category || '',
                                category: p.categoria || p.category || '',
                                subcategoria: p.subcategoria || p.subCategory || '',
                                subCategory: p.subcategoria || p.subCategory || '',
                                barcode,
                                sku: barcode,
                                codigo_barras: barcode,
                                proveedor_id: p.proveedorId || p.proveedor_id || p.supplier || '',
                                proveedorId: p.proveedorId || p.proveedor_id || p.supplier || '',
                                provider: p.proveedorId || p.proveedor_id || p.supplier || '',
                                sucursal_id: p.sucursalId || p.sucursal_id || '',
                                sucursalId: p.sucursalId || p.sucursal_id || '',
                                esServicio,
                                es_servicio: esServicio,
                                type: esServicio ? 'service' : 'product',
                                tipo: p.tipo || 'PRODUCTO',
                                marca: p.marca || null,
                                modelo: p.modelo || null,
                                dispositivo: p.dispositivo || null,
                                compatibilidad: p.compatibilidad || '',
                                tiempoEntregaDias: num(p.tiempoEntregaDias ?? p.tiempo_entrega_dias, 0),
                                tiempo_entrega_dias: num(p.tiempoEntregaDias ?? p.tiempo_entrega_dias, 0),
                                fotoUri: p.fotoUri || p.foto_uri || '',
                                foto_uri: p.fotoUri || p.foto_uri || '',
                                synced: bool(p.synced),
                                syncedAt: num(p.syncedAt, 0),
                                ultima_modificacion: modOf(p),
                                deleted: 0
                            };
                            await db.addToStore('products', rec);
                            counts.stockItems++;
                        } catch (e) { console.warn('Stock skip:', e.message); }
                    }
                }
            }

            // 6. Gastos
            app.progress.update(72, 'Importando gastos...');
            if (Array.isArray(data.gastos)) {
                for (const g of data.gastos) {
                    try {
                        const id = g.id || db.generateUUID();
                        const fechaMs = dateMs(g.fecha ?? g.fecha_creacion, backupTs);
                        const base = num(g.baseImponible ?? g.base_imponible ?? g.base, 0);
                        const ivaCuota = num(g.iva, 0);
                        const total = num(g.total, base + ivaCuota);
                        const pctDed = num(g.porcentajeDeducible ?? g.porcentaje_deducible, 100);
                        const ivaRate = base ? (ivaCuota / base) * 100 : 0;
                        const excluido = bool(g.excluidoFiscal ?? g.excluido_fiscal);
                        const rec = {
                            ...g,
                            id,
                            fecha: dateOnlyStr(fechaMs),
                            fecha_creacion: fechaMs,
                            anio: new Date(fechaMs).getFullYear(),
                            trimestre: quarterStr(fechaMs),
                            proveedor: g.proveedor || '',
                            numero_factura: g.numeroFactura || g.numero_factura || g.nfactura || '',
                            nfactura: g.numeroFactura || g.numero_factura || g.nfactura || '',
                            concepto: g.concepto || '',
                            categoria: g.categoria || 'otros',
                            base,
                            base_imponible: base,
                            baseImponible: base,
                            iva_rate: ivaRate,
                            iva_cuota: ivaCuota,
                            iva: ivaCuota,
                            total,
                            porcentajeDeducible: pctDed,
                            porcentaje_deducible: pctDed,
                            deducible_irpf: pctDed > 0 ? 1 : 0,
                            excluidoFiscal: excluido,
                            excluido_fiscal: excluido,
                            fotoUri: g.fotoUri || g.foto_uri || '',
                            foto_uri: g.fotoUri || g.foto_uri || '',
                            sucursal_id: g.sucursalId || g.sucursal_id || '',
                            sucursalId: g.sucursalId || g.sucursal_id || '',
                            synced: bool(g.synced),
                            syncedAt: num(g.syncedAt, 0),
                            ultima_modificacion: modOf(g),
                            deleted: 0
                        };
                        await db.addToStore('gastos', rec);
                        counts.gastos++;
                    } catch (e) { console.warn('Gasto skip:', e.message); }
                }
            }

            // 7. Ingresos extra
            app.progress.update(76, 'Importando ingresos...');
            if (Array.isArray(data.ingresos)) {
                for (const i of data.ingresos) {
                    try {
                        const id = i.id || db.generateUUID();
                        const fechaMs = dateMs(i.fecha ?? i.fecha_creacion, backupTs);
                        const base = num(i.baseImponible ?? i.base_imponible ?? i.base, 0);
                        const ivaCuota = num(i.iva, 0);
                        const irpfCuota = num(i.irpf, 0);
                        const ivaRate = base ? (ivaCuota / base) * 100 : 0;
                        const irpfRate = num(i.porcentajeIRPF ?? i.porcentaje_irpf, base ? (irpfCuota / base) * 100 : 0);
                        const total = num(i.total, base + ivaCuota);
                        const excluido = bool(i.excluidoFiscal ?? i.excluido_fiscal);
                        const rec = {
                            ...i,
                            id,
                            fecha: dateOnlyStr(fechaMs),
                            fecha_creacion: fechaMs,
                            anio: new Date(fechaMs).getFullYear(),
                            trimestre: quarterStr(fechaMs),
                            origen: i.origen || '',
                            cliente: i.origen || '',
                            nfactura: i.nfactura || i.numeroFactura || '',
                            concepto: i.concepto || '',
                            base,
                            base_imponible: base,
                            baseImponible: base,
                            iva_rate: ivaRate,
                            iva_cuota: ivaCuota,
                            iva: ivaCuota,
                            irpf_rate: irpfRate,
                            irpf_cuota: irpfCuota,
                            irpf: irpfCuota,
                            porcentajeIRPF: irpfRate,
                            porcentaje_irpf: irpfRate,
                            total,
                            documentoUri: i.documentoUri || i.documento_uri || '',
                            documento_uri: i.documentoUri || i.documento_uri || '',
                            excluidoFiscal: excluido,
                            excluido_fiscal: excluido,
                            sucursal_id: i.sucursalId || i.sucursal_id || '',
                            sucursalId: i.sucursalId || i.sucursal_id || '',
                            synced: bool(i.synced),
                            syncedAt: num(i.syncedAt, 0),
                            ultima_modificacion: modOf(i),
                            deleted: 0
                        };
                        await db.addToStore('ingresos_extra', rec);
                        counts.ingresos++;
                    } catch (e) { console.warn('Ingreso skip:', e.message); }
                }
            }

            // 8. Proveedores
            app.progress.update(79, 'Importando proveedores...');
            if (Array.isArray(data.proveedores)) {
                for (const p of data.proveedores) {
                    try {
                        const rec = {
                            ...p,
                            id: p.id || db.generateUUID(),
                            nombre: p.nombre || p.name || '',
                            contacto: p.contacto || p.contact || '',
                            telefono: p.telefono || '',
                            email: p.email || '',
                            direccion: p.direccion || '',
                            notas: p.notas || '',
                            cif: p.cif || p.nif || '',
                            web: p.web || '',
                            plazoPagoDias: nullableNum(p.plazoPagoDias ?? p.plazo_pago_dias),
                            plazo_pago_dias: nullableNum(p.plazoPagoDias ?? p.plazo_pago_dias),
                            formaPago: p.formaPago || p.forma_pago || '',
                            forma_pago: p.formaPago || p.forma_pago || '',
                            activo: p.activo === undefined ? true : bool(p.activo),
                            sucursal_id: p.sucursalId || p.sucursal_id || '',
                            sucursalId: p.sucursalId || p.sucursal_id || '',
                            synced: bool(p.synced),
                            syncedAt: num(p.syncedAt, 0),
                            ultima_modificacion: modOf(p),
                            deleted: 0
                        };
                        await db.addToStore('proveedores', rec);
                        counts.proveedores++;
                    } catch (e) { console.warn('Proveedor skip:', e.message); }
                }
            }

            // 9. Recordatorios
            app.progress.update(81, 'Importando recordatorios...');
            if (Array.isArray(data.recordatorios)) {
                for (const r of data.recordatorios) {
                    try {
                        const trigger = dateMs(r.triggerDate ?? r.trigger_date ?? r.fecha, backupTs);
                        const rec = {
                            ...r,
                            id: r.id || db.generateUUID(),
                            clienteId: (() => { const oc = r.clienteId || r.cliente_id || ''; return clientMap.get(oc) || localClientId(oc) || ''; })(),
                            cliente_id: (() => { const oc = r.clienteId || r.cliente_id || ''; return clientMap.get(oc) || localClientId(oc) || ''; })(),
                            reparacionId: r.reparacionId || r.reparacion_id || null,
                            reparacion_id: r.reparacionId || r.reparacion_id || null,
                            type: r.type || r.tipo || 'CUSTOM',
                            titulo: r.title || r.titulo || 'Recordatorio',
                            title: r.title || r.titulo || 'Recordatorio',
                            descripcion: r.message || r.descripcion || '',
                            message: r.message || r.descripcion || '',
                            fecha: trigger,
                            triggerDate: trigger,
                            trigger_date: trigger,
                            sentDate: r.sentDate ?? r.sent_date ?? null,
                            sent_date: r.sentDate ?? r.sent_date ?? null,
                            completed: bool(r.completed),
                            completado: bool(r.completed) ? 1 : 0,
                            dismissed: bool(r.dismissed),
                            sucursalId: r.sucursalId || r.sucursal_id || '',
                            sucursal_id: r.sucursalId || r.sucursal_id || '',
                            synced: bool(r.synced),
                            syncedAt: num(r.syncedAt, 0),
                            ultima_modificacion: modOf(r),
                            deleted: 0
                        };
                        await db.addToStore('recordatorios', rec);
                    } catch (e) { console.warn('Recordatorio skip:', e.message); }
                }
            }

            // 10. Caja sessions
            app.progress.update(84, 'Importando sesiones de caja...');
            if (Array.isArray(data.cajaSessions)) {
                for (const s of data.cajaSessions) {
                    try {
                        const apertura = dateMs(s.fechaApertura ?? s.fecha_apertura, backupTs);
                        const cierre = (s.fechaCierre ?? s.fecha_cierre) ? dateMs(s.fechaCierre ?? s.fecha_cierre, null) : null;
                        const rec = {
                            ...s,
                            id: s.id || db.generateUUID(),
                            fechaApertura: apertura,
                            fecha_apertura: apertura,
                            fechaCierre: cierre,
                            fecha_cierre: cierre,
                            saldoInicial: num(s.saldoInicial ?? s.saldo_inicial, 0),
                            saldo_inicial: num(s.saldoInicial ?? s.saldo_inicial, 0),
                            saldoFinalEsperado: num(s.saldoFinalEsperado ?? s.saldo_final_esperado, 0),
                            saldo_final_esperado: num(s.saldoFinalEsperado ?? s.saldo_final_esperado, 0),
                            saldoFinalReal: nullableNum(s.saldoFinalReal ?? s.saldo_final_real),
                            saldo_final_real: nullableNum(s.saldoFinalReal ?? s.saldo_final_real),
                            diferencia: nullableNum(s.diferencia),
                            usuarioId: s.usuarioId ?? s.usuario_id ?? null,
                            usuario_id: s.usuarioId ?? s.usuario_id ?? null,
                            estado: String(s.estado || 'ABIERTA').toUpperCase(),
                            notas: s.notas || '',
                            notaCierre: s.notas || s.notaCierre || '',
                            sucursalId: s.sucursalId || s.sucursal_id || '',
                            sucursal_id: s.sucursalId || s.sucursal_id || '',
                            synced: bool(s.synced),
                            syncedAt: num(s.syncedAt, 0),
                            ultima_modificacion: modOf(s),
                            deleted: 0
                        };
                        await db.addToStore('caja_sessions', rec);
                        counts.cajaSessions++;
                    } catch (e) { console.warn('CajaSession skip:', e.message); }
                }
            }

            // 11. Caja movimientos
            app.progress.update(87, 'Importando movimientos de caja...');
            if (Array.isArray(data.cajaMovimientos)) {
                for (const m of data.cajaMovimientos) {
                    try {
                        const rec = {
                            ...m,
                            id: m.id || db.generateUUID(),
                            sesionId: m.sesionId || m.sesion_id || '',
                            sesion_id: m.sesionId || m.sesion_id || '',
                            fecha: dateMs(m.fecha, backupTs),
                            tipo: String(m.tipo || 'AJUSTE').toUpperCase(),
                            cantidad: num(m.cantidad, 0),
                            concepto: m.concepto || '',
                            referenciaId: m.referenciaId || m.referencia_id || null,
                            referencia_id: m.referenciaId || m.referencia_id || null,
                            usuarioId: m.usuarioId ?? m.usuario_id ?? null,
                            usuario_id: m.usuarioId ?? m.usuario_id ?? null,
                            sucursalId: m.sucursalId || m.sucursal_id || '',
                            sucursal_id: m.sucursalId || m.sucursal_id || '',
                            synced: bool(m.synced),
                            syncedAt: num(m.syncedAt, 0),
                            ultima_modificacion: modOf(m),
                            deleted: 0
                        };
                        await db.addToStore('caja_movimientos', rec);
                        counts.cajaMovimientos++;
                    } catch (e) { console.warn('CajaMovimiento skip:', e.message); }
                }
            }

            // 12. Stock movements
            if (Array.isArray(data.stockMovements)) {
                const tipoLocalMap = { IN: 'ENTRADA', OUT: 'SALIDA', ADJUSTMENT: 'AJUSTE', REPAIR: 'REPARACION' };
                for (const sm of data.stockMovements) {
                    try {
                        const rawTipo = String(sm.tipo || sm.tipoMovimiento || 'ADJUSTMENT').toUpperCase();
                        const tipoLocal = tipoLocalMap[rawTipo] || rawTipo;
                        const itemId = sm.itemId || sm.item_id || sm.productId || '';
                        const oldRep = sm.reparacionId || sm.reparacion_id || null;
                        const rec = {
                            ...sm,
                            id: sm.id || db.generateUUID(),
                            item_id: itemId,
                            itemId,
                            productId: itemId,
                            cantidad: num(sm.cantidad, 0),
                            tipo: tipoLocal,
                            tipoCanonico: sm.tipo || rawTipo,
                            fecha: dateMs(sm.fecha, backupTs),
                            reparacion_id: oldRep ? (repairMap.get(oldRep) || oldRep) : null,
                            reparacionId: oldRep ? (repairMap.get(oldRep) || oldRep) : null,
                            proveedor_id: sm.proveedorId || sm.proveedor_id || null,
                            proveedorId: sm.proveedorId || sm.proveedor_id || null,
                            motivo: sm.motivo || '',
                            notas: sm.notas || sm.motivo || '',
                            sucursal_id: sm.sucursalId || sm.sucursal_id || '',
                            sucursalId: sm.sucursalId || sm.sucursal_id || '',
                            synced: bool(sm.synced),
                            syncedAt: num(sm.syncedAt, 0),
                            ultima_modificacion: modOf(sm),
                            deleted: 0
                        };
                        await db.addToStore('stock_movements', rec);
                    } catch (e) { console.warn('StockMovement skip:', e.message); }
                }
            }

            // 13. Presupuestos
            if (Array.isArray(data.presupuestos)) {
                for (const p of data.presupuestos) {
                    try {
                        await db.addToStore('presupuestos', {
                            ...p,
                            id: p.id || db.generateUUID(),
                            ultima_modificacion: modOf(p),
                            deleted: 0
                        });
                    } catch (e) { console.warn('Presupuesto skip:', e.message); }
                }
            }

            // 14. Citas
            app.progress.update(89, 'Importando citas...');
            if (Array.isArray(data.citas)) {
                const citaEstadoMap = { PENDIENTE: 'pendiente', CONFIRMADA: 'confirmada', COMPLETADA: 'completada', CANCELADA: 'cancelada' };
                for (const c of data.citas) {
                    try {
                        const inicio = dateMs(c.fechaInicio ?? c.fecha_inicio, backupTs);
                        const dur = num(c.duracionMinutos ?? c.duracion_minutos, 60) || 60;
                        const finRaw = c.fechaFin ?? c.fecha_fin;
                        const fin = finRaw ? dateMs(finRaw, inicio + dur * 60000) : inicio + dur * 60000;
                        const oldCliente = c.clienteId || c.cliente_id || '';
                        const clienteId = clientMap.get(oldCliente) || localClientId(oldCliente) || '';
                        const estadoRaw = String(c.estado || 'pendiente').toUpperCase();
                        const rec = {
                            ...c,
                            id: c.id || db.generateUUID(),
                            cliente_id: clienteId,
                            clienteId,
                            cliente_nombre: c.clienteNombre || c.cliente_nombre || '',
                            clienteNombre: c.clienteNombre || c.cliente_nombre || '',
                            fecha: dateOnlyStr(inicio),
                            hora: new Date(inicio).toTimeString().slice(0, 5),
                            fechaInicio: inicio,
                            fecha_inicio: inicio,
                            fechaFin: fin,
                            fecha_fin: fin,
                            duracionMinutos: dur,
                            duracion_minutos: dur,
                            estado: citaEstadoMap[estadoRaw] || String(c.estado || 'pendiente').toLowerCase(),
                            servicio: c.servicio || c.motivo || '',
                            motivo: c.servicio || c.motivo || '',
                            notas: c.notas || '',
                            telefono: c.telefono || '',
                            googleEventId: c.googleEventId || c.google_event_id || null,
                            google_event_id: c.googleEventId || c.google_event_id || null,
                            sucursal_id: c.sucursalId || c.sucursal_id || '',
                            sucursalId: c.sucursalId || c.sucursal_id || '',
                            fecha_creacion: dateMs(c.createdAt ?? c.created_at ?? c.fecha_creacion, inicio),
                            synced: bool(c.synced),
                            syncedAt: num(c.syncedAt, 0),
                            ultima_modificacion: modOf(c),
                            deleted: 0
                        };
                        await db.addToStore('citas', rec);
                        counts.citas++;
                    } catch (e) { console.warn('Cita skip:', e.message); }
                }
            }

            // 15. Usuarios
            const usersToImport = Array.isArray(data.usuarios) ? data.usuarios : (Array.isArray(data.users) ? data.users : []);
            if (usersToImport.length > 0) {
                for (const u of usersToImport) {
                    try {
                        const role = String(u.role || u.rol || '').toLowerCase() === 'admin' ? 'admin' : 'employee';
                        const rec = {
                            ...u,
                            id: u.id != null ? String(u.id) : db.generateUUID(),
                            nombre: u.nombre || 'Usuario',
                            pin: String(u.pin || '0000'),
                            role,
                            rol: role === 'admin' ? 'ADMIN' : 'TECHNICIAN',
                            activo: u.activo !== false,
                            sucursal_id: u.sucursalId || u.sucursal_id || 'default',
                            sucursalId: u.sucursalId || u.sucursal_id || 'default',
                            ultima_modificacion: modOf(u),
                            deleted: 0
                        };
                        await db.addToStore('users', rec);
                    } catch (e) { console.warn('User skip:', e.message); }
                }
            }

            // 16. Config (backup Windows u otros)
            if (data.config && typeof data.config === 'object') {
                for (const [key, value] of Object.entries(data.config)) {
                    if (key === 'undo_restore_snapshot') continue;
                    if (/license_key|token|secret|password/i.test(key)) continue;
                    try { await db.setConfig(key, value); } catch (e) { console.warn('Config skip:', e.message); }
                }
            }

            // 17. Handles
            if (Array.isArray(data.handles)) {
                for (const h of data.handles) {
                    try { if (h && h.handle && h.id) await db.saveDirectoryHandle(h.handle, h.id); } catch (e) { /* noop */ }
                }
            }

            // 18. Fiscal periods (si vienen de backup Windows)
            if (Array.isArray(data.fiscalPeriods)) {
                for (const fp of data.fiscalPeriods) {
                    try {
                        const type = String(fp.type || fp.tipo || 'modelo130').toLowerCase();
                        if (type === 'fixed_asset' || type === 'fixed_assets') continue;
                        const rec = {
                            ...fp,
                            id: fp.id || fp.period,
                            period: fp.period || `${fp.year}-${String(fp.quarter || '1T').toUpperCase().replace('T', '')}T`,
                            year: num(fp.year, new Date().getFullYear()),
                            quarter: typeof fp.quarter === 'string' ? fp.quarter : `${num(fp.quarter, 1)}T`,
                            type,
                            ultima_modificacion: modOf(fp),
                            deleted: 0
                        };
                        await db.addToStore('fiscal_periods', rec);
                    } catch (e) { console.warn('FiscalPeriod skip:', e.message); }
                }
            }

            // 18b. Modelo 130 payments / IVA carry forward
            if (Array.isArray(data.modelo130Payments)) {
                for (const p of data.modelo130Payments) {
                    try {
                        const q = num(p.quarter ?? p.trimestre, 1);
                        const year = num(p.year, new Date().getFullYear());
                        const amount = num(p.amount ?? p.cuotaDiferencial ?? p.cuota_diferencial, 0);
                        const sid = p.sucursalId || p.sucursal_id || 'default';
                        const period = p.period || `${year}-${q}T`;
                        await db.addToStore('fiscal_periods', {
                            id: period,
                            period,
                            year,
                            quarter: `${q}T`,
                            type: 'modelo130',
                            amount,
                            cuotaDiferencial: amount,
                            cuota_diferencial: amount,
                            sucursalId: sid,
                            sucursal_id: sid,
                            synced: bool(p.synced),
                            syncedAt: num(p.syncedAt, 0),
                            ultima_modificacion: modOf(p),
                            deleted: 0
                        });
                    } catch (e) { console.warn('Modelo130Payment skip:', e.message); }
                }
            }
            if (Array.isArray(data.ivaCarryForwards)) {
                for (const c of data.ivaCarryForwards) {
                    try {
                        const q = num(c.quarter ?? c.trimestre, 1);
                        const year = num(c.year, new Date().getFullYear());
                        const amount = Math.abs(num(c.amount ?? c.iva_pendiente ?? c.ivaPendiente, 0));
                        const sid = c.sucursalId || c.sucursal_id || 'default';
                        const period = c.period || `${year}-${q}T`;
                        await db.addToStore('fiscal_periods', {
                            id: period,
                            period,
                            year,
                            quarter: `${q}T`,
                            type: 'iva_carry_forward',
                            amount,
                            cuotaDiferencial: null,
                            cuota_diferencial: null,
                            iva_pendiente: amount,
                            ivaPendiente: amount,
                            sucursalId: sid,
                            sucursal_id: sid,
                            synced: bool(c.synced),
                            syncedAt: num(c.syncedAt, 0),
                            ultima_modificacion: modOf(c),
                            deleted: 0
                        });
                    } catch (e) { console.warn('IvaCarryForward skip:', e.message); }
                }
            }

            // 19. Eventos de facturación / VeriFactu (IDs preservados para no romper hashes ni cadena)
            app.progress.update(91, 'Importando eventos VeriFactu...');
            if (Array.isArray(data.eventosFacturacion)) {
                for (const e of data.eventosFacturacion) {
                    try {
                        const id = e.id || db.generateUUID();
                        const oldFactura = e.facturaId || e.factura_id || '';
                        const facturaId = facturaMap.get(oldFactura) || oldFactura;
                        const fechaEvento = dateMs(e.fechaEvento ?? e.fecha_evento, backupTs);
                        const rec = {
                            ...e,
                            id,
                            tipo: String(e.tipo || 'EMISION').toUpperCase(),
                            motivo: e.motivo || null,
                            facturaId,
                            factura_id: facturaId,
                            facturaNumero: e.facturaNumero || e.factura_numero || e.numeroFactura || null,
                            factura_numero: e.facturaNumero || e.factura_numero || e.numeroFactura || null,
                            fechaEvento,
                            fecha_evento: fechaEvento,
                            secuencia: num(e.secuencia, 0),
                            hashEvento: e.hashEvento || e.hash_evento || '',
                            hash_evento: e.hashEvento || e.hash_evento || '',
                            hashRegistroAnterior: e.hashRegistroAnterior ?? e.hash_registro_anterior ?? null,
                            hash_registro_anterior: e.hashRegistroAnterior ?? e.hash_registro_anterior ?? null,
                            sucursalId: e.sucursalId || e.sucursal_id || '',
                            sucursal_id: e.sucursalId || e.sucursal_id || '',
                            synced: bool(e.synced),
                            syncedAt: num(e.syncedAt, 0),
                            ultima_modificacion: modOf(e)
                        };
                        await db.addToStore('verifactu_eventos', rec);
                        counts.eventosFacturacion++;
                    } catch (e) { console.warn('EventoFacturacion skip:', e.message); }
                }
            }

            // 19b. Vincular eventos VeriFactu con facturas cuyo hash/id de evento no venía en el backup
            try {
                const allEvents = await db.getAllFromStore('verifactu_eventos');
                const latestByFactura = new Map();
                for (const ev of allEvents) {
                    const fid = ev.facturaId || ev.factura_id;
                    if (!fid) continue;
                    const prev = latestByFactura.get(fid);
                    if (!prev || Number(ev.secuencia || 0) >= Number(prev.secuencia || 0)) latestByFactura.set(fid, ev);
                }
                for (const f of await db.getAllFacturas()) {
                    const ev = latestByFactura.get(f.id);
                    if (!ev) continue;
                    if (!f.hashVerifactu || !f.hashEventoId) {
                        if (!f.hashVerifactu) f.hashVerifactu = ev.hashEvento || ev.hash_evento || null;
                        if (!f.hashEventoId) f.hashEventoId = ev.id;
                        if (!f.verifactuSecuencia) f.verifactuSecuencia = Number(ev.secuencia || 0);
                        await db.addToStore('facturas', f);
                    }
                }
            } catch (e) { console.warn('Vínculo eventos VeriFactu skip:', e.message); }

            // 20. Reservas de stock
            if (Array.isArray(data.stockReservations)) {
                for (const r of data.stockReservations) {
                    try {
                        const itemId = r.itemId || r.item_id || '';
                        const oldRep = r.reparacionId || r.reparacion_id || '';
                        const repId = repairMap.get(oldRep) || oldRep;
                        const fechaReserva = dateMs(r.fechaReserva ?? r.fecha_reserva, backupTs);
                        await db.addToStore('stock_reservations', {
                            ...r,
                            id: r.id || db.generateUUID(),
                            itemId,
                            item_id: itemId,
                            reparacionId: repId,
                            reparacion_id: repId,
                            cantidad: num(r.cantidad, 0),
                            sucursalId: r.sucursalId || r.sucursal_id || '',
                            sucursal_id: r.sucursalId || r.sucursal_id || '',
                            fechaReserva,
                            fecha_reserva: fechaReserva,
                            synced: bool(r.synced),
                            syncedAt: num(r.syncedAt, 0),
                            ultima_modificacion: modOf(r),
                            deleted: 0
                        });
                    } catch (e) { console.warn('StockReservation skip:', e.message); }
                }
            }

            // 21. Reclamaciones RMA
            if (Array.isArray(data.reclamaciones)) {
                for (const c of data.reclamaciones) {
                    try {
                        const oldO = c.reparacionOriginalId || c.reparacion_original_id || '';
                        const oldN = c.nuevaReparacionId || c.nueva_reparacion_id || null;
                        const rec = {
                            ...c,
                            id: c.id || db.generateUUID(),
                            reparacion_original_id: repairMap.get(oldO) || oldO,
                            reparacionOriginalId: repairMap.get(oldO) || oldO,
                            tipo_origen: c.tipoOrigen || c.tipo_origen || 'REPARACION',
                            tipoOrigen: c.tipoOrigen || c.tipo_origen || 'REPARACION',
                            estado: String(c.estado || 'ABIERTA').toUpperCase(),
                            motivo: c.motivo || null,
                            fecha_apertura: dateMs(c.fechaApertura ?? c.fecha_apertura, backupTs),
                            fechaApertura: dateMs(c.fechaApertura ?? c.fecha_apertura, backupTs),
                            tecnico_id: c.tecnicoId ?? c.tecnico_id ?? null,
                            tecnicoId: c.tecnicoId ?? c.tecnico_id ?? null,
                            admin_aprobacion: c.adminAprobacion ?? c.admin_aprobacion ?? null,
                            adminAprobacion: c.adminAprobacion ?? c.admin_aprobacion ?? null,
                            descripcion: c.descripcion || null,
                            fecha_resolucion: c.fechaResolucion ?? c.fecha_resolucion ?? null,
                            fechaResolucion: c.fechaResolucion ?? c.fecha_resolucion ?? null,
                            nueva_reparacion_id: oldN ? (repairMap.get(oldN) || oldN) : null,
                            nuevaReparacionId: oldN ? (repairMap.get(oldN) || oldN) : null,
                            pdf_path: c.pdfPath || c.pdf_path || null,
                            pdfPath: c.pdfPath || c.pdf_path || null,
                            sucursal_id: c.sucursalId || c.sucursal_id || '',
                            sucursalId: c.sucursalId || c.sucursal_id || '',
                            ultima_modificacion: modOf(c),
                            deleted: 0
                        };
                        await db.addToStore('reclamaciones_rma', rec);
                    } catch (e) { console.warn('Reclamacion RMA skip:', e.message); }
                }
            }

            // 22. Inmovilizado / amortizaciones
            app.progress.update(93, 'Importando inmovilizado...');
            if (Array.isArray(data.fixedAssets)) {
                for (const a of data.fixedAssets) {
                    try {
                        const id = a.id || db.generateUUID();
                        const sid = a.sucursalId || a.sucursal_id || '';
                        const rec = {
                            ...a,
                            id,
                            sucursalId: sid,
                            sucursal_id: sid,
                            nombre: a.nombre || a.name || 'Bien',
                            categoria: String(a.categoria || a.category || 'INFORMATICA').toUpperCase(),
                            fechaAdquisicion: dateMs(a.fechaAdquisicion ?? a.fecha_adquisicion, backupTs),
                            valorAdquisicion: num(a.valorAdquisicion ?? a.valor_adquisicion, 0),
                            ivaSoportado: num(a.ivaSoportado ?? a.iva_soportado, 0),
                            valorResidual: num(a.valorResidual ?? a.valor_residual, 0),
                            porcentajeAnual: num(a.porcentajeAnual ?? a.porcentaje_anual, 25),
                            activo: a.activo !== false && a.activo !== 0 && a.activo !== '0',
                            synced: bool(a.synced),
                            syncedAt: num(a.syncedAt, 0),
                            ultima_modificacion: modOf(a),
                            deleted: 0
                        };
                        await db.addToStore('fixed_assets', rec);
                        counts.fixedAssets++;
                    } catch (e) { console.warn('FixedAsset skip:', e.message); }
                }
            }

            // 23. Cierres fiscales presentados
            app.progress.update(95, 'Importando cierres fiscales...');
            if (Array.isArray(data.fiscalClosings)) {
                for (const c of data.fiscalClosings) {
                    try {
                        const sid = c.sucursalId || c.sucursal_id || '';
                        const year = num(c.year, new Date().getFullYear());
                        const quarter = num(c.quarter, 1);
                        const tipo = String(c.tipo || '');
                        const rec = {
                            ...c,
                            id: c.id || `${sid}|${year}-${quarter}T|${tipo}`,
                            sucursalId: sid,
                            sucursal_id: sid,
                            year,
                            quarter,
                            tipo,
                            baseImponible: num(c.baseImponible ?? c.base_imponible, 0),
                            ivaDevengado: num(c.ivaDevengado ?? c.iva_devengado, 0),
                            ivaDeducible: num(c.ivaDeducible ?? c.iva_deducible, 0),
                            cuota: num(c.cuota ?? c.cuota_diferencial, 0),
                            importePresentado: num(c.importePresentado ?? c.importe_presentado, 0),
                            fechaPresentacion: dateMs(c.fechaPresentacion ?? c.fecha_presentacion, 0),
                            referencia: c.referencia || null,
                            snapshotJson: c.snapshotJson || c.snapshot_json || null,
                            createdAt: dateMs(c.createdAt ?? c.created_at, backupTs),
                            reopenedAt: dateMs(c.reopenedAt ?? c.reopened_at, 0),
                            reopenReason: c.reopenReason || c.reopen_reason || null,
                            synced: bool(c.synced),
                            syncedAt: num(c.syncedAt, 0),
                            ultima_modificacion: modOf(c),
                            deleted: 0
                        };
                        await db.addToStore('fiscal_closings', rec);
                        counts.fiscalClosings++;
                    } catch (e) { console.warn('FiscalClosing skip:', e.message); }
                }
            }

            // 23b. Si no hay sucursal seleccionada válida (p.ej. tras wipe 1:1), elegir la sucursal de origen
            // del backup o, si no viene, la sucursal con más datos.
            try {
                const branchIds = new Set((data.sucursales || []).map(s => s && s.id).filter(Boolean));
                const currentSel = await db.getConfig('selected_sucursal_id').catch(() => null);
                if (branchIds.size > 0 && (!currentSel || !branchIds.has(currentSel))) {
                    const explicitOrigin = data.originSucursalId || data.origin_sucursal_id || null;
                    if (explicitOrigin && branchIds.has(String(explicitOrigin))) {
                        await db.setSelectedSucursalId(String(explicitOrigin));
                        await db.setConfig('sucursal_id', String(explicitOrigin));
                    } else {
                    const scores = {};
                    for (const sid of branchIds) scores[sid] = 0;
                    const bump = (arr, weight) => {
                        for (const x of (arr || [])) {
                            const sid = x && (x.sucursalId || x.sucursal_id || x.sucursalId);
                            if (sid && Object.prototype.hasOwnProperty.call(scores, sid)) scores[sid] += weight;
                        }
                    };
                    bump(data.clientes, 1);
                    bump(data.reparaciones, 5);
                    bump(data.facturas, 3);
                    bump(data.stockItems, 1);
                    bump(data.gastos, 1);
                    bump(data.cajaSessions, 1);
                    let best = null, bestScore = -1;
                    for (const [sid, score] of Object.entries(scores)) {
                        if (score > bestScore) { bestScore = score; best = sid; }
                    }
                    if (best) {
                        await db.setSelectedSucursalId(best);
                        await db.setConfig('sucursal_id', best);
                    }
                    }
                }
            } catch (e) { console.warn('Selección sucursal post-import:', e.message); }

            // 24. Preferencias Android
            if (data.preferences && typeof data.preferences === 'object') {
                await this.importAndroidPreferencesMap(data.preferences);
            }

            app.progress.update(100, 'Completado');
            console.log('[BACKUP IMPORT] importBackupData completado:', counts);
            setTimeout(() => {
                app.progress.hide();
                app.showInfoModal({
                    type: 'success',
                    title: 'Restauración Completa',
                    message: 'Datos importados correctamente.',
                    stats: {
                        'Sucursales': counts.sucursales,
                        'Clientes': counts.clientes,
                        'Reparaciones': counts.reparaciones,
                        'Facturas': counts.facturas,
                        'Stock': counts.stockItems,
                        'Gastos': counts.gastos,
                        'Ingresos': num(counts.ingresos, 0),
                        'Proveedores': counts.proveedores,
                        'Sesiones Caja': counts.cajaSessions,
                        'Mov. Caja': counts.cajaMovimientos,
                        'Eventos VeriFactu': counts.eventosFacturacion,
                        'Inmovilizado': counts.fixedAssets,
                        'Cierres Fiscales': counts.fiscalClosings,
                        'Citas': counts.citas
                    }
                });
                window.location.reload();
            }, 1000);
        } catch (e) {
            try { app.progress.hide(); } catch (_) {}
            console.error(e);
            app.showInfoModal({ type: 'error', title: 'Error al Importar', message: e.message });
            throw e;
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
        try {
            if (window.BackupCrypto && typeof window.BackupCrypto.decryptAndVerify === 'function') {
                const res = await window.BackupCrypto.decryptAndVerify(text);
                json = res.data;
                // Si el wrapper tenía .data, decryptAndVerify ya lo desenvuelve; si no, es el BackupData directo
                if (json && json.data && !json.clientes && !json.reparaciones) json = json.data;
            } else {
                json = JSON.parse(text);
            }
        } catch (e) { throw new Error('JSON inválido o manipulado: ' + (e.message || e)); }

        let data = json;
        if (json && json.data) data = json.data;

        if (await this.showBranchMismatchIfAny(data)) return;

        app.showConfirm(
            '⚠️ Restauración 1:1 (Fidelidad Absoluta)',
            'Se BORRARÁN TODOS los datos actuales y se reemplazarán con los del archivo.\n\nEsta acción es irreversible. ¿Continuar?',
            async () => {
                app.progress.show('Restauración 1:1');
                try {
                    app.progress.update(10, 'Guardando copia para deshacer...');
                    if (window.settingsUI) await window.settingsUI.saveUndoSnapshot();
                    app.progress.update(15, 'Limpiando base de datos...');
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
        let integritySha = null;
        try {
            const integrityFile = zip.file('integrity.json');
            if (integrityFile) {
                const integrityObj = JSON.parse(await integrityFile.async('string'));
                integritySha = integrityObj && integrityObj.sha256 ? String(integrityObj.sha256) : null;
            }
        } catch (e) { console.warn('[BACKUP IMPORT] integrity.json ilegible:', e); }
        let json;
        try {
            if (window.BackupCrypto && typeof window.BackupCrypto.decryptAndVerify === 'function') {
                const res = await window.BackupCrypto.decryptAndVerify(jsonStr, { expectedSha256: integritySha });
                json = res.data;
                if (json && json.data && !json.clientes && !json.reparaciones) json = json.data;
            } else {
                json = JSON.parse(jsonStr);
            }
        } catch (decErr) {
            // Fallback: si el backup_data.json está cifrado para otro dispositivo, restaurar desde CSVs del ZIP
            if (zip.file('clientes.csv') || zip.file('reparaciones.csv') || zip.file('facturas.csv')) {
                console.warn('[BACKUP IMPORT] backup_data.json no legible, usando fallback CSV:', decErr.message);
                try { if (typeof app !== 'undefined' && app.showToast) app.showToast('Backup cifrado no legible en este equipo; importando desde CSV', 'warning'); } catch (e) {}
                return this._importCsvZipFallback(zip);
            }
            throw decErr;
        }
        // Preferencias de preferences.json si el backup no trae preferences
        try {
            const prefFile = zip.file('preferences.json');
            if (prefFile) {
                const prefs = JSON.parse(await prefFile.async('string'));
                if (prefs && typeof prefs === 'object' && (!json.preferences || Object.keys(json.preferences || {}).length === 0)) {
                    json.preferences = prefs;
                }
            }
        } catch (e) { console.warn('[BACKUP IMPORT] preferences.json ilegible:', e); }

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
        // Android hybrid ZIP with CSVs at root and backup_data.json (cifrado AES-GCM)
        const backupDataFile = zip.file('backup_data.json');
        if (backupDataFile) {
            try {
                return await this.importJsonZipBackup(zip);
            } catch (e) {
                if (zip.file('clientes.csv') || zip.file('reparaciones.csv') || zip.file('facturas.csv')) {
                    console.warn('[BACKUP IMPORT] JSON falló, usando CSVs:', e.message);
                    try { if (typeof app !== 'undefined' && app.showToast) app.showToast('Backup cifrado no legible en este equipo; importando desde CSV', 'warning'); } catch (e2) {}
                    return this._importCsvZipFallback(zip);
                }
                throw e;
            }
        }
        return this._importCsvZipFallback(zip);
    }

    async _importCsvZipFallback(zip) {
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

    async generateEventosVerifactuCsv() {
        const eventos = await db.getVerifactuEventos();
        const header = 'secuencia,tipo,motivo,numeroFactura,fechaEvento,base,iva,total,hashEvento,hashRegistroAnterior,nifEmisor';
        const rows = eventos.map(e => {
            const escape = v => `"${String(v || '').replace(/"/g, '""')}"`;
            return [
                e.secuencia,
                escape(e.tipo),
                escape(e.motivo),
                escape(e.numeroFactura),
                escape(e.fechaEvento),
                escape(e.base),
                escape(e.iva),
                escape(e.total),
                escape(e.hashEvento),
                escape(e.hashRegistroAnterior),
                escape(e.nifEmisor)
            ].join(',');
        });
        return [header, ...rows].join('\n');
    }

    async exportVerifactuCsv() {
        const csv = await this.generateEventosVerifactuCsv();
        const dateStr = new Date().toISOString().split('T')[0];
        this.downloadFile(csv, `Verifactu_Eventos_${dateStr}.csv`, 'text/csv;charset=utf-8;');
    }

    /**
     * Exporta los registros XML AEAT (RegistroAlta/RegistroAnulacion) conservados en las
     * facturas y eventos de la sucursal actual, agrupados en sobres RegFactuSistemaFacturacion
     * (máx. 1000 registros por envío, esquema oficial SuministroLR.xsd). Los XML son los
     * generados en el momento de la emisión y no se recalculan.
     */
    async exportAeatXml() {
        if (!window.VerifactuAeat) throw new Error('Motor VerifactuAeat no cargado');
        const sucursalId = await db.getSelectedSucursalId().catch(() => null) || 'default';
        const cfg = await window.VerifactuAeat.loadConfig(sucursalId);
        const facturas = (await db.getAllFacturas()).filter(f => {
            if (!f || f.deleted) return false;
            if ((f.sucursal_id || f.sucursalId || 'default') !== sucursalId) return false;
            return window.VerifactuAeat.esTipoFiscal(f) && !(f.excluido_fiscal || f.excluidoFiscal);
        }).sort((a, b) => Number(a.fecha || 0) - Number(b.fecha || 0));
        const records = [];
        for (const f of facturas) {
            const meta = window.VerifactuAeat.parseMeta(f.desglose_iva ?? f.desgloseIva);
            if (meta && meta.xml) records.push({ ...meta, xml: meta.xml, tipoRegistro: meta.tipoRegistro || 'ALTA' });
        }
        const eventos = await db.getVerifactuEventos().catch(() => []);
        for (const ev of (eventos || [])) {
            if (String(ev.sucursal_id || ev.sucursalId || 'default') !== sucursalId) continue;
            if (ev.xmlAeat && String(ev.tipo || '').toUpperCase() === 'ANULACION') records.push({ ...ev, xml: ev.xmlAeat, tipoRegistro: 'ANULACION' });
        }
        if (!records.length) {
            app.showToast('No hay registros XML AEAT en esta sucursal. Emite una factura o reconstruye la cadena.', 'warning');
            return;
        }
        const dateStr = new Date().toISOString().slice(0, 10);
        const chunks = [];
        for (let i = 0; i < records.length; i += 1000) chunks.push(records.slice(i, i + 1000));
        if (chunks.length === 1) {
            const xml = window.VerifactuAeat.buildEnvelopeXml(chunks[0], cfg);
            this.downloadFile(xml, `Verifactu_AEAT_${dateStr}.xml`, 'application/xml;charset=utf-8;');
        } else {
            const zip = new JSZip();
            chunks.forEach((chunk, idx) => {
                const xml = window.VerifactuAeat.buildEnvelopeXml(chunk, cfg);
                zip.file(`Verifactu_AEAT_${dateStr}_${String(idx + 1).padStart(2, '0')}.xml`, xml);
            });
            const blob = await zip.generateAsync({ type: 'blob' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = `Verifactu_AEAT_${dateStr}.zip`; a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
    }
}

const backupManager = new BackupManager();
window.backupManager = backupManager;
