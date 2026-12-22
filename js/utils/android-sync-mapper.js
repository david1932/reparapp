/**
 * AndroidSyncMapper
 * Traducción canónica bidireccional entre los modelos locales de Windows (IndexedDB)
 * y los DTO snake_case de la app Android (referencia de esquema en Supabase).
 *
 * Regla: las claves enviadas a Supabase son EXACTAMENTE las de SupabaseDTOs.kt.
 * Los ids del cliente por defecto se traducen CLIENTE_GENERAL <-> UUID cero (public_client).
 */
(function () {
    'use strict';

    const CLOUD_DEFAULT_CLIENT_UUID = '00000000-0000-0000-0000-000000000000';
    const LOCAL_DEFAULT_CLIENT_ID = 'CLIENTE_GENERAL';

    const REPAIR_STATES_CLOUD = new Set([
        'RECIBIDO', 'EN_DIAGNOSTICO', 'EN_PROCESO', 'REPARANDO',
        'LISTO', 'ENTREGADO', 'GARANTIA', 'CANCELADO'
    ]);

    const CITA_ESTADO_CLOUD = {
        pendiente: 'PENDIENTE',
        confirmada: 'CONFIRMADA',
        completada: 'COMPLETADA',
        cancelada: 'CANCELADA'
    };
    const CITA_ESTADO_LOCAL = {
        PENDIENTE: 'pendiente',
        CONFIRMADA: 'confirmada',
        COMPLETADA: 'completada',
        CANCELADA: 'cancelada'
    };

    const STOCK_MOV_TIPO_CLOUD = {
        ENTRADA: 'IN', IN: 'IN',
        SALIDA: 'OUT', OUT: 'OUT',
        AJUSTE: 'ADJUSTMENT', ADJUSTMENT: 'ADJUSTMENT',
        REPARACION: 'REPAIR', REPARACIÓN: 'REPAIR', REPAIR: 'REPAIR',
        COMPRA: 'IN', VENTA: 'OUT', DEVOLUCION: 'IN', TRASPASO: 'OUT', PERDIDA: 'OUT'
    };
    const STOCK_MOV_TIPO_LOCAL = {
        IN: 'ENTRADA', OUT: 'SALIDA', ADJUSTMENT: 'AJUSTE', REPAIR: 'REPARACION'
    };

    const CAJA_MOV_TIPOS = new Set([
        'INGRESO', 'RETIRO', 'VENTA_EFECTIVO', 'VENTA_TARJETA',
        'VENTA_TRANSFERENCIA', 'VENTA_BIZUM', 'AJUSTE'
    ]);

    const REMINDER_TYPES = new Set([
        'FOLLOWUP_REPAIR', 'WARRANTY_EXPIRY', 'MAINTENANCE', 'CUSTOM', 'REVIEW_REQUEST'
    ]);

    function str(v, fallback = '') {
        if (v === null || v === undefined) return fallback;
        return String(v);
    }

    function num(v, fallback = 0) {
        if (v === null || v === undefined || v === '') return fallback;
        const n = Number(v);
        return Number.isFinite(n) ? n : fallback;
    }

    function int(v, fallback = 0) {
        const n = parseInt(v, 10);
        return Number.isFinite(n) ? n : fallback;
    }

    function bool(v) {
        if (v === true || v === 1 || v === '1' || v === 'true') return true;
        if (v === false || v === 0 || v === '0' || v === 'false') return false;
        return Boolean(v);
    }

    function nullableNum(v) {
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
    }

    function toMillis(v) {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return Number.isFinite(v) ? v : null;
        if (v instanceof Date) return isNaN(v.getTime()) ? null : v.getTime();
        const s = String(v).trim();
        if (!s) return null;
        if (/^-?\d+$/.test(s)) {
            const n = Number(s);
            if (!Number.isFinite(n)) return null;
            // Segundos epoch -> ms
            if (Math.abs(n) > 0 && Math.abs(n) < 100000000000) return n * 1000;
            return n;
        }
        const t = Date.parse(s);
        return isNaN(t) ? null : t;
    }

    function dateOnly(v) {
        const ms = toMillis(v);
        if (ms === null) return '';
        const d = new Date(ms);
        const p = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }

    function timeOnly(v) {
        const ms = toMillis(v);
        if (ms === null) return '';
        const d = new Date(ms);
        const p = n => String(n).padStart(2, '0');
        return `${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    function isoOrNull(v) {
        const ms = toMillis(v);
        return ms === null ? null : new Date(ms).toISOString();
    }

    function quarterOf(v) {
        const ms = toMillis(v);
        if (ms === null) return 1;
        return Math.floor(new Date(ms).getMonth() / 3) + 1;
    }

    function normalizeQuarter(q) {
        if (q === null || q === undefined || q === '') return '1T';
        const s = String(q).trim().toUpperCase();
        if (/^[1-4]T$/.test(s)) return s;
        if (/^\d{4}-([1-4])T?$/.test(s)) return `${s.match(/^\d{4}-([1-4])T?$/)[1]}T`;
        const n = parseInt(s, 10);
        if (n >= 1 && n <= 4) return `${n}T`;
        return '1T';
    }

    function quarterNumber(q) {
        const s = normalizeQuarter(q);
        return parseInt(s, 10) || 1;
    }

    function jsonArray(v) {
        if (Array.isArray(v)) return v;
        if (typeof v === 'string' && v.trim()) {
            try {
                const parsed = JSON.parse(v);
                return Array.isArray(parsed) ? parsed : [];
            } catch (e) { return []; }
        }
        return [];
    }

    function jsonStringArray(v) {
        const arr = Array.isArray(v) ? v.filter(x => x !== null && x !== undefined && x !== '') : [];
        return JSON.stringify(arr);
    }

    function ensureDataUrl(v) {
        if (!v || typeof v !== 'string') return null;
        const s = v.trim();
        if (!s) return null;
        if (s.startsWith('data:') || s.startsWith('http://') || s.startsWith('https://')) return s;
        if (s.startsWith('/') || s.startsWith('file:') || s.startsWith('content:') || s.startsWith('drive_')) return s;
        return 'data:image/png;base64,' + s;
    }

    function localIdToCloud(id) {
        if (id === null || id === undefined || id === '') return null;
        const s = String(id);
        if (s === LOCAL_DEFAULT_CLIENT_ID || s === 'public_client') return CLOUD_DEFAULT_CLIENT_UUID;
        return s;
    }

    function cloudIdToLocal(id) {
        if (id === null || id === undefined || id === '') return null;
        const s = String(id);
        if (s === CLOUD_DEFAULT_CLIENT_UUID) return LOCAL_DEFAULT_CLIENT_ID;
        return s;
    }

    /** ID numérico estable para la tabla users de Android (bigint). */
    function userIdToCloud(value) {
        if (value === null || value === undefined || value === '') return null;
        const s = String(value).trim();
        if (/^\d+$/.test(s)) return Number(s);
        if (!s) return null;
        // Hash FNV-1a 32 bits positivo y determinista para UUIDs locales de Windows.
        let h = 0x811c9dc5;
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
        }
        return h || 1;
    }

    function normalizeEstadoReparacionCloud(estado) {
        const raw = str(estado, 'recibido').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const map = {
            recibido: 'RECIBIDO', pendiente: 'RECIBIDO', nuevo: 'RECIBIDO',
            diagnostico: 'EN_DIAGNOSTICO', en_diagnostico: 'EN_DIAGNOSTICO',
            en_proceso: 'EN_PROCESO', proceso: 'EN_PROCESO',
            reparando: 'REPARANDO', en_reparacion: 'REPARANDO', esperando_pieza: 'REPARANDO',
            listo: 'LISTO', reparado: 'LISTO', completado: 'LISTO', completada: 'LISTO', terminado: 'LISTO',
            entregado: 'ENTREGADO', entregada: 'ENTREGADO',
            garantia: 'GARANTIA',
            cancelado: 'CANCELADO', cancelada: 'CANCELADO',
            // Android no tiene estado PRESUPUESTO en reparaciones
            presupuesto: 'RECIBIDO'
        };
        const mapped = map[raw] || raw.toUpperCase().replace(/[-\s]/g, '_');
        return REPAIR_STATES_CLOUD.has(mapped) ? mapped : 'RECIBIDO';
    }

    function normalizeEstadoReparacionLocal(estado) {
        const s = str(estado, 'RECIBIDO').trim().toUpperCase();
        const map = {
            RECIBIDO: 'recibido',
            EN_DIAGNOSTICO: 'diagnostico',
            EN_PROCESO: 'en_proceso',
            REPARANDO: 'en_reparacion',
            LISTO: 'listo',
            ENTREGADO: 'entregado',
            GARANTIA: 'garantia',
            CANCELADO: 'cancelado'
        };
        return map[s] || str(estado, 'recibido').toLowerCase();
    }

    function normalizeDispositivoCloud(v) {
        const s = str(v, 'movil').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (s === 'ordenador' || s === 'pc' || s === 'portatil' || s === 'computer') return 'ORDENADOR';
        if (s === 'consola' || s === 'console') return 'CONSOLA';
        if (s === 'tablet' || s === 'tableta') return 'TABLET';
        if (s === 'movil' || s === 'mobile' || s === 'telefono' || s === 'phone' || s === 'smartphone') return 'MOVIL';
        return 'OTRO';
    }

    function normalizeDispositivoLocal(v) {
        return str(v, 'movil').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    function normalizeTipoDocumentoCloud(v) {
        const s = str(v, 'factura').trim().toUpperCase();
        if (['FAC', 'FACTURA', 'INVOICE'].includes(s)) return 'FAC';
        if (['PRE', 'PRESUPUESTO', 'BUDGET', 'PRO', 'PROFORMA'].includes(s)) return s === 'PRO' ? 'PRO' : 'PRE';
        if (['T', 'TICKET', 'TICKETS', 'VENTA'].includes(s)) return 'T';
        if (['FR', 'RECTIFICATIVA', 'RECTIFICACION', 'R'].includes(s)) return 'FR';
        if (['F1', 'F2', 'R1', 'R2', 'R3', 'R4', 'R5'].includes(s)) return s;
        return s || 'FAC';
    }

    function normalizeTipoDocumentoLocal(v) {
        const code = normalizeTipoDocumentoCloud(v);
        if (code === 'PRE' || code === 'PRO') return 'presupuesto';
        return 'factura';
    }

    function normalizeCitaEstadoCloud(v) {
        const s = str(v, 'pendiente').trim().toLowerCase();
        return CITA_ESTADO_CLOUD[s] || s.toUpperCase();
    }

    function normalizeCitaEstadoLocal(v) {
        const s = str(v, 'PENDIENTE').trim().toUpperCase();
        return CITA_ESTADO_LOCAL[s] || s.toLowerCase();
    }

    function normalizeUserRoleCloud(v) {
        const s = str(v, 'TECHNICIAN').trim().toLowerCase();
        if (['admin', 'jefe', 'owner', 'administrador'].includes(s)) return 'ADMIN';
        if (['global_technician', 'global-technician', 'global'].includes(s)) return 'GLOBAL_TECHNICIAN';
        return 'TECHNICIAN';
    }

    function normalizeUserRoleLocal(v) {
        const s = str(v, 'employee').trim().toLowerCase();
        if (['admin', 'jefe', 'owner', 'administrador'].includes(s)) return 'admin';
        if (['global_technician', 'global-technician', 'global', 'tecnico_global', 'técnico global'].includes(s)) return 'global_technician';
        return 'employee';
    }
    function localRoleToCloudRol(v) {
        const local = normalizeUserRoleLocal(v);
        if (local === 'admin') return 'ADMIN';
        if (local === 'global_technician') return 'GLOBAL_TECHNICIAN';
        return 'TECHNICIAN';
    }

    function checklistToCloud(local) {
        if (!local) return {};
        if (typeof local === 'string') {
            try { local = JSON.parse(local); } catch (e) { return {}; }
        }
        if (Array.isArray(local)) return {};
        const map = window.CHECKLIST_KEY_MAP || {};
        const out = {};
        Object.entries(local).forEach(([k, v]) => {
            const key = map[k] || k;
            if (typeof v === 'boolean') out[key] = v ? 'OK' : 'FALLA';
            else if (v === 1 || v === 0) out[key] = v ? 'OK' : 'FALLA';
            else out[key] = str(v, 'OK').toUpperCase() === 'OK' ? 'OK' : (str(v).toUpperCase() === 'FALLA' ? 'FALLA' : str(v));
        });
        return out;
    }

    function checklistFromCloud(cloud) {
        if (!cloud) return {};
        if (typeof cloud === 'string') {
            try { cloud = JSON.parse(cloud); } catch (e) { return {}; }
        }
        if (typeof cloud !== 'object' || Array.isArray(cloud)) return {};
        const map = window.CHECKLIST_KEY_MAP || {};
        const out = {};
        Object.entries(cloud).forEach(([k, v]) => {
            const key = map[k] || k;
            const val = str(v, '').toUpperCase();
            if (val === 'OK') out[key] = true;
            else if (val === 'FALLA') out[key] = false;
            else if (val === 'TRUE') out[key] = true;
            else if (val === 'FALSE') out[key] = false;
            else out[key] = v;
        });
        return out;
    }

    function normalizeParts(parts) {
        if (!Array.isArray(parts)) return [];
        return parts.map((p, i) => ({
            id: p.id ? String(p.id) : null,
            nombre: str(p.nombre || p.concepto || p.descripcion || p.name, 'Pieza'),
            precio: num(p.precio ?? p.precioUnitario ?? p.price ?? 0),
            cantidad: num(p.cantidad ?? p.qty ?? 1, 1),
            sn: str(p.sn || p.serie || p.serial || '')
        }));
    }

    function parsePhotosFromCloud(row) {
        const fotosIniciales = jsonArray(row.fotos_iniciales);
        const driveIds = jsonArray(row.fotos_drive_ids);
        const dataPhotos = fotosIniciales.filter(p => typeof p === 'string' && p.startsWith('data:'));
        return { fotosIniciales, driveIds, dataPhotos };
    }

    function normalizeCajaMovTipo(tipo) {
        const s = str(tipo, '').trim().toUpperCase();
        if (!CAJA_MOV_TIPOS.has(s)) return null;
        return s;
    }

    function normalizeFiscalType(t) {
        const s = str(t, '').trim().toLowerCase();
        if (s === 'modelo130' || s === 'cierre_130' || s.startsWith('cierre_')) return s;
        if (s === 'iva_carry_forward' || s === 'iva') return 'iva_carry_forward';
        if (s === 'modelo303') return 'modelo303';
        return s;
    }

    // ───────────────────────── toCloud ─────────────────────────

    function toCloud(entity, local, ctx) {
        const c = ctx || {};
        const licenseKey = c.licenseKey || '';
        const sucursalId = c.sucursalId || 'default';
        const r = local || {};

        switch (entity) {
            case 'clientes': {
                let nombre = str(r.nombre);
                if (r.dni && nombre.includes('(DNI:')) {
                    nombre = nombre.replace(new RegExp(`\\s*\\(DNI:${String(r.dni).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`, 'gi'), '').trim();
                }
                return {
                    id: localIdToCloud(r.id),
                    nombre: nombre || 'Cliente',
                    apellidos: str(r.apellidos || r.apellido || ''),
                    telefono: str(r.telefono || ''),
                    email: str(r.email || ''),
                    direccion: str(r.direccion || ''),
                    tipo_via: str(r.tipo_via || r.tipoVia || ''),
                    cp: str(r.cp || r.codigo_postal || r.codigoPostal || ''),
                    notas: str(r.notas || r.notes || ''),
                    fecha_creacion: toMillis(r.fecha_creacion ?? r.fechaCreacion) || Date.now(),
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now(),
                    dni: str(r.dni || ''),
                    sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                    licencia_key: licenseKey
                };
            }

            case 'reparaciones': {
                const parts = normalizeParts(r.parts || r.piezas || []);
                const fotosIniciales = (() => {
                    const arr = [];
                    const add = (v) => { if (v && !arr.includes(v)) arr.push(v); };
                    const driveIds = jsonArray(r.fotosDriveIds || r.fotos_drive_ids);
                    const photos = Array.isArray(r.photos) ? r.photos : [];
                    const existingFotos = jsonArray(r.fotosIniciales || r.fotos_iniciales);
                    // Si hay IDs de Drive, éstos son la referencia canónica para Android.
                    driveIds.forEach(id => { if (id) add(`drive_${id}.jpg`); });
                    if (driveIds.length === 0) {
                        existingFotos.forEach(f => {
                            if (typeof f === 'string' && (f.startsWith('drive_') || f.startsWith('data:image'))) add(f);
                        });
                    }
                    photos.forEach((p, i) => {
                        if (!p) return;
                        if (driveIds[i]) { add(`drive_${driveIds[i]}.jpg`); return; }
                        if (typeof p === 'string' && p.startsWith('drive_')) { add(p); return; }
                        if (typeof p === 'string' && (p.startsWith('data:image') || p.startsWith('file:') || p.startsWith('/'))) add(p);
                    });
                    return arr;
                })();
                const fechaEntrega = toMillis(r.fecha_entrega ?? r.fechaEntrega);
                let fechaFinGarantia = toMillis(r.fecha_fin_garantia ?? r.fechaFinGarantia);
                const garantiaMeses = nullableNum(r.garantia_meses ?? r.garantiaMeses);
                if (fechaFinGarantia === null && fechaEntrega !== null && garantiaMeses && garantiaMeses > 0) {
                    fechaFinGarantia = fechaEntrega + garantiaMeses * 30 * 24 * 60 * 60 * 1000;
                }
                const payload = {
                    id: localIdToCloud(r.id),
                    cliente_id: localIdToCloud(r.cliente_id || r.clienteId || LOCAL_DEFAULT_CLIENT_ID),
                    problema: str(r.problema || r.descripcion || ''),
                    estado: normalizeEstadoReparacionCloud(r.estado),
                    precio: num(r.precio ?? r.mano_obra ?? r.manoObra ?? 0),
                    notas: str(r.notas || ''),
                    fecha_creacion: toMillis(r.fecha_creacion ?? r.fechaEntrada ?? r.fecha_entrada) || Date.now(),
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now(),
                    modelo: str(r.modelo || ''),
                    marca: str(r.marca || ''),
                    solucion: str(r.solucion || ''),
                    precio_final: num(r.precio_final ?? r.precioFinal ?? r.precio ?? 0),
                    checklist: checklistToCloud(r.checklist),
                    parts: parts,
                    sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                    garantia_meses: garantiaMeses === null ? null : int(garantiaMeses),
                    fecha_entrega: fechaEntrega,
                    dispositivo: normalizeDispositivoCloud(r.dispositivo || r.tipoDispositivo),
                    imei_serial: str(r.imei || r.imei_serial || r.imeiSerial || r.serial_imei || ''),
                    contrasena: str(r.pin || r.contrasena || ''),
                    firma_entrada: r.firmaEntrada || r.firma_entrada || null,
                    firma_recogida: r.firmaRecogida || r.firma_recogida || null,
                    licencia_key: licenseKey,
                    fotos_iniciales: fotosIniciales.length ? JSON.stringify(fotosIniciales) : null,
                    porcentaje_iva: num(r.porcentaje_iva ?? r.porcentajeIVA, 21),
                    porcentaje_irpf: num(r.porcentaje_irpf ?? r.porcentajeIRPF, 0),
                    tecnico_id: userIdToCloud(r.assigned_to_id ?? r.tecnico_id ?? r.tecnicoId ?? null),
                    numero_presupuesto: str(r.numero_presupuesto || r.numeroPresupuesto || '') || null,
                    drive_folder_id: r.driveFolderId || r.drive_folder_id || null,
                    fotos_drive_ids: jsonStringArray(Array.isArray(r.fotosDriveIds) ? r.fotosDriveIds : jsonArray(r.fotos_drive_ids ?? r.fotosDriveIds)),
                    firma_entrada_drive_id: r.firmaEntradaDriveId || r.firma_entrada_drive_id || null,
                    firma_recogida_drive_id: r.firmaRecogidaDriveId || r.firma_recogida_drive_id || null,
                    drive_sync_status: r.driveSyncStatus || r.drive_sync_status || 'pending',
                    color: r.color || null,
                    accesorios_entregados: r.accesoriosEntregados || r.accesorios_entregados || null,
                    presupuesto_maximo_autorizado: nullableNum(r.presupuesto_maximo_autorizado ?? r.presupuestoMaximoAutorizado),
                    firma_tecnico: r.firmaTecnico || r.firma_tecnico || null,
                    numero_reparacion: r.numero_reparacion || r.numeroReparacion || null,
                    reparacion_original_id: r.reparacion_original_id
                        ? localIdToCloud(r.reparacion_original_id)
                        : (r.reparacionOriginalId ? localIdToCloud(r.reparacionOriginalId) : null),
                    fecha_fin_garantia: fechaFinGarantia
                };
                return payload;
            }

            case 'reclamaciones': {
                return {
                    id: localIdToCloud(r.id),
                    reparacion_original_id: localIdToCloud(r.reparacion_original_id || r.reparacionOriginalId),
                    tipo_origen: str(r.tipo_origen || r.tipoOrigen, 'REPARACION').toUpperCase(),
                    estado: str(r.estado, 'ABIERTA').toUpperCase(),
                    motivo: r.motivo || null,
                    fecha_apertura: toMillis(r.fecha_apertura ?? r.fechaApertura) || Date.now(),
                    tecnico_id: userIdToCloud(r.tecnico_id ?? r.tecnicoId ?? null),
                    descripcion: r.descripcion || null,
                    fecha_resolucion: toMillis(r.fecha_resolucion ?? r.fechaResolucion),
                    nueva_reparacion_id: (r.nueva_reparacion_id || r.nuevaReparacionId) ? localIdToCloud(r.nueva_reparacion_id || r.nuevaReparacionId) : null,
                    pdf_path: r.pdf_path || r.pdfPath || null,
                    admin_aprobacion: userIdToCloud(r.admin_aprobacion ?? r.adminAprobacion ?? null),
                    descripcion: r.descripcion || null,
                    fecha_resolucion: toMillis(r.fecha_resolucion ?? r.fechaResolucion),
                    nueva_reparacion_id: r.nueva_reparacion_id
                        ? localIdToCloud(r.nueva_reparacion_id)
                        : (r.nuevaReparacionId ? localIdToCloud(r.nuevaReparacionId) : null),
                    pdf_path: r.pdf_path || r.pdfPath || null,
                    sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'eventos_facturacion': {
                const rawTipo = str(r.tipo, 'EMISION').toUpperCase();
                let tipo = rawTipo;
                if (rawTipo === 'MODIFICACION') tipo = 'RECTIFICACION';
                if (!['EMISION', 'ANULACION', 'RECTIFICACION', 'LEGACY'].includes(tipo)) tipo = 'EMISION';
                const rawMotivo = r.motivo ? str(r.motivo).toUpperCase() : null;
                const motivoMatch = rawMotivo ? (rawMotivo.match(/(S1|S2|I1|I2|I3|I4)/) || [])[1] : null;
                const fechaEvento = toMillis(r.fecha_evento ?? r.fechaEvento) || Date.now();
                const facturaId = r.factura_id || r.facturaId || null;
                if (!r.id || !facturaId || !r.hashEvento) return null;
                return {
                    id: str(r.id),
                    tipo: tipo,
                    motivo: motivoMatch,
                    factura_id: localIdToCloud(facturaId),
                    factura_numero: str(r.factura_numero || r.facturaNumero || r.numeroFactura || ''),
                    fecha_evento: fechaEvento,
                    secuencia: int(r.secuencia, 0),
                    hash_evento: str(r.hashEvento || r.hash_evento),
                    hash_registro_anterior: (r.hashRegistroAnterior ?? r.hash_registro_anterior ?? null),
                    sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || fechaEvento
                };
            }

            case 'facturas':
            case 'presupuestos': {
                const isPresupuesto = entity === 'presupuestos';
                const rawLineas = Array.isArray(r.lineas) ? r.lineas : (Array.isArray(r.items) ? r.items : []);
                const items = rawLineas.map(l => {
                    const cantidad = num(l.cantidad ?? 1, 1);
                    const precio = num(l.precio ?? l.precio_unitario ?? 0, 0);
                    const total = num(l.total ?? (cantidad * precio), cantidad * precio);
                    const line = {
                        descripcion: str(l.descripcion || l.concepto || l.name || 'Concepto'),
                        cantidad,
                        precio,
                        total
                    };
                    const stockId = l.stock_item_id || l.stockItemId || null;
                    if (stockId) line.stock_item_id = String(stockId);
                    return line;
                });
                let base, iva, irpf, pctIva, pctIrpf, total;
                if (isPresupuesto) {
                    total = num(r.total, 0) || items.reduce((s, l) => s + l.total, 0);
                    base = total;
                    iva = 0;
                    irpf = 0;
                    pctIva = 0;
                    pctIrpf = 0;
                } else {
                    base = num(r.subtotal ?? r.base_imponible ?? r.baseImponible ?? r.base, 0);
                    iva = num(r.iva, 0);
                    irpf = num(r.irpf, 0);
                    pctIva = num(r.impuestos ?? r.porcentaje_iva ?? r.porcentajeIVA ?? r.iva_rate, 21);
                    pctIrpf = num(r.retencion ?? r.porcentaje_irpf ?? r.porcentajeIRPF ?? r.irpf_rate, 0);
                    total = num(r.total, 0);
                    if (!total && items.length) total = items.reduce((s, l) => s + l.total, 0);
                }
                const fecha = toMillis(r.fecha ?? r.fecha_creacion) || Date.now();
                const tipoDoc = isPresupuesto ? 'PRE' : normalizeTipoDocumentoCloud(r.tipo_documento ?? r.tipoDocumento ?? r.tipo);
                const clienteId = r.cliente_id || r.clienteId || (isPresupuesto ? null : LOCAL_DEFAULT_CLIENT_ID);
                let desglose = r.desglose_iva ?? r.desgloseIva ?? null;
                if (desglose && typeof desglose !== 'string') desglose = JSON.stringify(desglose);
                if (!desglose && !isPresupuesto && !bool(r.excluido_fiscal ?? r.excluidoFiscal)) {
                    const tipoLabel = iva === 0 ? 'EX' : String(Number(num(pctIva, 21))).replace(/\.0+$/, '');
                    desglose = JSON.stringify([{
                        tipo: tipoLabel,
                        base: base.toFixed(2),
                        cuota: iva.toFixed(2)
                    }]);
                }
                return {
                    id: localIdToCloud(r.id),
                    cliente_id: localIdToCloud(clienteId || LOCAL_DEFAULT_CLIENT_ID),
                    numero: str(r.numero || r.numeroFactura || ''),
                    fecha: isoOrNull(fecha),
                    base_imponible: base,
                    iva: iva,
                    irpf: irpf,
                    porcentaje_irpf: pctIrpf,
                    total: total,
                    notas: str(r.notas || r.notes || ''),
                    fecha_creacion: toMillis(r.fecha_creacion) || fecha,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now(),
                    items: items,
                    pagada: bool(r.pagada ?? r.cobrado_efectivo ?? r.paid ?? (String(r.estado || '').toLowerCase() === 'pagada')),
                    subtotal: isPresupuesto ? total : num(r.subtotal ?? base, base),
                    sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                    reparacion_id: r.reparacion_id ? localIdToCloud(r.reparacion_id) : (r.reparacionId ? localIdToCloud(r.reparacionId) : null),
                    porcentaje_iva: pctIva,
                    moneda_simbolo: r.monedaSimbolo || r.moneda_simbolo || '€',
                    moneda_codigo: r.monedaCodigo || r.moneda_codigo || 'EUR',
                    licencia_key: licenseKey,
                    vendedor_id: userIdToCloud(r.vendedorId ?? r.vendedor_id ?? null),
                    excluido_fiscal: bool(r.excluido_fiscal ?? r.excluidoFiscal ?? false),
                    coste_total_repuestos: num(r.costeTotalRepuestos ?? r.coste_total_repuestos ?? 0),
                    margen_neto: num(r.margenNeto ?? r.margen_neto ?? 0),
                    tipo_documento: tipoDoc,
                    anulada: bool(r.anulada ?? false),
                    factura_original_id: (r.factura_original_id || r.facturaOriginalId)
                        ? localIdToCloud(r.factura_original_id || r.facturaOriginalId) : null,
                    rectificada: bool(r.rectificada ?? false),
                    desglose_iva: desglose
                };
            }

            case 'reminders': {
                const typeRaw = str(r.type || r.tipo || 'CUSTOM').trim().toUpperCase();
                const type = REMINDER_TYPES.has(typeRaw) ? typeRaw : 'CUSTOM';
                return {
                    id: localIdToCloud(r.id),
                    cliente_id: localIdToCloud(r.cliente_id || r.clienteId || LOCAL_DEFAULT_CLIENT_ID),
                    reparacion_id: (r.reparacion_id || r.reparacionId) ? localIdToCloud(r.reparacion_id || r.reparacionId) : null,
                    type: type,
                    title: str(r.title || r.titulo || 'Recordatorio'),
                    message: str(r.message || r.descripcion || ''),
                    trigger_date: toMillis(r.trigger_date ?? r.triggerDate ?? r.fecha) || Date.now(),
                    sent_date: toMillis(r.sent_date ?? r.sentDate),
                    completed: r.completado !== undefined && r.completado !== null ? bool(r.completado) : bool(r.completed),
                    dismissed: bool(r.dismissed ?? false),
                    sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'gastos': {
                const fechaMs = toMillis(r.fecha ?? r.fecha_creacion ?? r.created_at) || Date.now();
                const trimestre = quarterOf(fechaMs);
                return {
                    id: localIdToCloud(r.id),
                    fecha: fechaMs,
                    proveedor: str(r.proveedor || ''),
                    numero_factura: str(r.numero_factura || r.numeroFactura || r.nfactura || ''),
                    concepto: str(r.concepto || ''),
                    base_imponible: num(r.base ?? r.base_imponible, 0),
                    iva: num(r.iva_cuota ?? r.iva, 0),
                    total: num(r.total, 0),
                    categoria: str(r.categoria || 'otros'),
                    foto_uri: str(r.fotoUri || r.foto_uri || ''),
                    trimestre: trimestre,
                    excluido_fiscal: bool(r.excluidoFiscal ?? r.excluido_fiscal ?? false),
                    porcentaje_deducible: num(r.porcentajeDeducible ?? r.porcentaje_deducible, 100),
                    sucursal_id: r.sucursalId || r.sucursal_id || sucursalId,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'ingresos': {
                const fechaMs = toMillis(r.fecha ?? r.fecha_creacion ?? r.created_at) || Date.now();
                const trimestre = quarterOf(fechaMs);
                return {
                    id: localIdToCloud(r.id),
                    fecha: fechaMs,
                    origen: str(r.cliente || r.origen || 'MANUAL'),
                    concepto: str(r.concepto || ''),
                    base_imponible: num(r.base ?? r.base_imponible, 0),
                    iva: num(r.iva_cuota ?? r.iva, 0),
                    irpf: num(r.irpf_cuota ?? r.irpf, 0),
                    porcentaje_irpf: num(r.irpf_rate ?? r.porcentaje_irpf ?? r.porcentajeIRPF ?? 0),
                    total: num(r.total, 0),
                    documento_uri: str(r.documentoUri ?? r.documento_uri ?? ''),
                    trimestre: trimestre,
                    excluido_fiscal: bool(r.excluidoFiscal ?? r.excluido_fiscal ?? false),
                    sucursal_id: r.sucursalId || r.sucursal_id || sucursalId,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'stock_items': {
                return {
                    id: localIdToCloud(r.id),
                    nombre: str(r.nombre || r.name || 'Artículo'),
                    descripcion: str(r.descripcion || r.description || ''),
                    cantidad: int(r.cantidad ?? r.stock, 0),
                    precio_compra: num(r.precio_compra ?? r.precioCompra ?? r.cost, 0),
                    precio_venta: num(r.precio_venta ?? r.price ?? r.precio, 0),
                    stock_minimo: int(r.stock_minimo ?? r.minStock, 0),
                    categoria: str(r.categoria || r.category || ''),
                    subcategoria: str(r.subcategoria || r.subCategory || ''),
                    barcode: str(r.barcode || r.codigo_barras || r.sku || ''),
                    foto_uri: str(r.foto_uri || r.fotoUri || ''),
                    compatibilidad: str(r.compatibilidad || ''),
                    sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                    es_servicio: bool(r.es_servicio ?? r.esServicio ?? (r.type === 'service')),
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'stock_movements': {
                const tipoRaw = str(r.tipo || 'AJUSTE').trim().toUpperCase();
                const tipo = STOCK_MOV_TIPO_CLOUD[tipoRaw] || 'ADJUSTMENT';
                return {
                    id: localIdToCloud(r.id),
                    item_id: localIdToCloud(r.item_id || r.itemId || r.productId || ''),
                    cantidad: Math.abs(int(r.cantidad, 0)),
                    tipo: tipo,
                    fecha: toMillis(r.fecha) || Date.now(),
                    reparacion_id: (r.reparacion_id || r.reparacionId) ? localIdToCloud(r.reparacion_id || r.reparacionId) : null,
                    proveedor_id: (r.proveedor_id || r.proveedorId) ? localIdToCloud(r.proveedor_id || r.proveedorId) : null,
                    notas: str(r.notas || r.motivo || ''),
                    sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'stock_reservations': {
                return {
                    id: localIdToCloud(r.id),
                    item_id: localIdToCloud(r.item_id || r.itemId || r.productId || ''),
                    reparacion_id: localIdToCloud(r.reparacion_id || r.reparacionId || ''),
                    cantidad: int(r.cantidad, 0),
                    sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                    fecha_reserva: toMillis(r.fecha_reserva ?? r.fechaReserva) || Date.now(),
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'proveedores': {
                const plazo = nullableNum(r.plazo_pago_dias ?? r.plazoPagoDias);
                return {
                    id: localIdToCloud(r.id),
                    nombre: str(r.nombre || 'Proveedor'),
                    contacto: str(r.contacto || ''),
                    telefono: str(r.telefono || ''),
                    email: str(r.email || ''),
                    direccion: str(r.direccion || ''),
                    notas: str(r.notas || ''),
                    cif: str(r.cif || r.nif || ''),
                    web: str(r.web || ''),
                    plazo_pago_dias: plazo === null ? null : int(plazo),
                    forma_pago: str(r.forma_pago || r.formaPago || ''),
                    activo: bool(r.activo ?? true),
                    sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'sucursales': {
                return {
                    id: localIdToCloud(r.id),
                    nombre: str(r.nombre || 'Sucursal'),
                    direccion: str(r.direccion || ''),
                    tipo_via: str(r.tipo_via || r.tipoVia || ''),
                    cp: str(r.cp || r.codigo_postal || ''),
                    telefono: str(r.telefono || ''),
                    titular: str(r.titular || ''),
                    cif: str(r.cif || ''),
                    iae: str(r.iae || ''),
                    email: str(r.email || ''),
                    app_logo_uri: r.app_logo_uri || r.appLogoUri || '',
                    invoice_logo_uri: r.invoice_logo_uri || r.invoiceLogoUri || '',
                    verifactu_enabled: bool(r.verifactu_enabled ?? r.verifactuEnabled ?? false),
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'citas': {
                let fechaInicio = toMillis(r.fechaInicio ?? r.fecha_inicio);
                if (fechaInicio === null && r.fecha) {
                    fechaInicio = toMillis(`${dateOnly(r.fecha)}T${r.hora || '00:00'}:00`);
                }
                if (fechaInicio === null) fechaInicio = Date.now();
                const dur = int(r.duracionMinutos ?? r.duracion_minutos ?? r.duracion, 60) || 60;
                let fechaFin = toMillis(r.fechaFin ?? r.fecha_fin);
                if (fechaFin === null) fechaFin = fechaInicio + dur * 60000;
                return {
                    id: localIdToCloud(r.id),
                    cliente_id: localIdToCloud(r.cliente_id || r.clienteId || LOCAL_DEFAULT_CLIENT_ID),
                    cliente_nombre: str(r.cliente_nombre || r.clienteNombre || ''),
                    fecha_inicio: fechaInicio,
                    fecha_fin: fechaFin,
                    duracion_minutos: dur,
                    estado: normalizeCitaEstadoCloud(r.estado),
                    servicio: str(r.servicio || r.motivo || ''),
                    notas: str(r.notas || ''),
                    telefono: str(r.telefono || ''),
                    google_event_id: r.googleEventId || r.google_event_id || null,
                    sucursal_id: r.sucursalId || r.sucursal_id || sucursalId,
                    created_at: toMillis(r.createdAt ?? r.created_at ?? r.fecha_creacion) || fechaInicio,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'caja_sessions': {
                return {
                    id: localIdToCloud(r.id),
                    fecha_apertura: toMillis(r.fechaApertura ?? r.fecha_apertura) || Date.now(),
                    fecha_cierre: toMillis(r.fechaCierre ?? r.fecha_cierre),
                    saldo_inicial: num(r.saldoInicial ?? r.saldo_inicial, 0),
                    saldo_final_esperado: num(r.saldoFinalEsperado ?? r.saldo_final_esperado, 0),
                    saldo_final_real: nullableNum(r.saldoFinalReal ?? r.saldo_final_real),
                    diferencia: nullableNum(r.diferencia),
                    usuario_id: userIdToCloud(r.usuarioId ?? r.usuario_id ?? null),
                    estado: str(r.estado, 'ABIERTA').toUpperCase(),
                    notas: str(r.notaCierre ?? r.notas ?? ''),
                    sucursal_id: r.sucursalId || r.sucursal_id || sucursalId,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'caja_movimientos': {
                const tipo = normalizeCajaMovTipo(r.tipo);
                // APERTURA / CIERRE son movimientos locales de Windows; Android no los usa.
                if (!tipo) return null;
                return {
                    id: localIdToCloud(r.id),
                    sesion_id: localIdToCloud(r.sesionId || r.sesion_id || r.sesionId || ''),
                    fecha: toMillis(r.fecha) || Date.now(),
                    tipo: tipo,
                    cantidad: num(r.cantidad, 0),
                    concepto: str(r.concepto || ''),
                    referencia_id: r.referenciaId || r.referencia_id || null,
                    usuario_id: userIdToCloud(r.usuarioId ?? r.usuario_id ?? null),
                    sucursal_id: r.sucursalId || r.sucursal_id || sucursalId,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'users': {
                const localRole = normalizeUserRoleLocal(r.role || r.rol);
                return {
                    id: userIdToCloud(r.cloud_id ?? r.id),
                    nombre: str(r.nombre || 'Usuario'),
                    pin: str(r.pin || ''),
                    role: localRole,
                    rol: localRoleToCloudRol(localRole),
                    activo: bool(r.activo ?? true),
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                };
            }

            case 'fiscal_periods':
            case 'fiscal_closings': {
                const year = int(r.year, new Date().getFullYear());
                const quarterStr = normalizeQuarter(r.quarter ?? r.trimestre ?? r.period);
                const period = str(r.period || `${year}-${quarterStr}`);
                const rawType = normalizeFiscalType(r.type || (entity === 'fiscal_closings' ? `cierre_${r.tipo}` : 'modelo130'));
                if (rawType.startsWith('cierre_')) {
                    const tipo = rawType.replace('cierre_', '');
                    const closingObj = {
                        id: str(r.id || `${licenseKey}|${r.sucursal_id || r.sucursalId || sucursalId}|${period}|${rawType}`),
                        sucursalId: r.sucursal_id || r.sucursalId || sucursalId,
                        year,
                        quarter: quarterNumber(quarterStr),
                        tipo: str(r.tipo || tipo),
                        baseImponible: num(r.baseImponible ?? r.base_imponible, 0),
                        ivaDevengado: num(r.ivaDevengado ?? r.iva_devengado, 0),
                        ivaDeducible: num(r.ivaDeducible ?? r.iva_deducible, 0),
                        cuota: num(r.cuota ?? r.cuota_diferencial, 0),
                        importePresentado: num(r.importePresentado ?? r.importe_presentado ?? r.amount, 0),
                        fechaPresentacion: toMillis(r.fechaPresentacion ?? r.fecha_presentacion) || 0,
                        referencia: r.referencia || null,
                        snapshotJson: r.snapshotJson || r.snapshot_json || null,
                        createdAt: toMillis(r.createdAt ?? r.created_at) || Date.now(),
                        reopenedAt: toMillis(r.reopenedAt ?? r.reopened_at) || 0,
                        reopenReason: r.reopenReason || r.reopen_reason || null
                    };
                    return {
                        id: `${licenseKey}|${closingObj.sucursalId}|${period}|${rawType}`,
                        period,
                        year,
                        quarter: quarterStr,
                        type: rawType,
                        amount: closingObj.importePresentado,
                        cuota_diferencial: closingObj.cuota,
                        iva_pendiente: null,
                        sucursal_id: closingObj.sucursalId,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now(),
                        data: closingObj
                    };
                }
                if (rawType === 'modelo130') {
                    const importe = num(r.cuota_diferencial ?? r.cuotaDiferencial ?? r.amount ?? r.cuota, 0);
                    return {
                        id: period,
                        period,
                        year,
                        quarter: quarterStr,
                        type: 'modelo130',
                        amount: importe,
                        cuota_diferencial: importe,
                        iva_pendiente: null,
                        sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                        licencia_key: licenseKey,
                        ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                    };
                }
                // modelo303 local -> iva_carry_forward en Android (importe positivo)
                if (rawType === 'modelo303' || rawType === 'iva_carry_forward') {
                    const rawPend = num(r.iva_pendiente ?? r.ivaPendiente ?? r.amount ?? 0, 0);
                    const pend = rawType === 'iva_carry_forward' ? rawPend : Math.abs(rawPend);
                    return {
                        id: period,
                        period,
                        year,
                        quarter: quarterStr,
                        type: 'iva_carry_forward',
                        amount: pend,
                        cuota_diferencial: null,
                        iva_pendiente: pend,
                        sucursal_id: r.sucursal_id || r.sucursalId || sucursalId,
                        licencia_key: licenseKey,
                        ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now()
                    };
                }
                return null;
            }

            case 'fixed_assets': {
                const id = str(r.id);
                if (!id) return null;
                const fechaAdq = num(r.fechaAdquisicion ?? r.fecha_adquisicion, Date.now());
                const year = new Date(fechaAdq).getFullYear() || new Date().getFullYear();
                return {
                    id: `fixed_asset_${id}`,
                    period: `FA-${id}`,
                    year,
                    quarter: '0',
                    type: 'fixed_asset',
                    amount: num(r.valorAdquisicion ?? r.valor_adquisicion, 0),
                    sucursal_id: r.sucursalId || r.sucursal_id || sucursalId,
                    licencia_key: licenseKey,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || Date.now(),
                    data: {
                        id,
                        sucursalId: r.sucursalId || r.sucursal_id || sucursalId,
                        nombre: str(r.nombre || r.name || 'Bien'),
                        categoria: str(r.categoria || r.category || 'INFORMATICA').toUpperCase(),
                        fechaAdquisicion: fechaAdq,
                        valorAdquisicion: num(r.valorAdquisicion ?? r.valor_adquisicion, 0),
                        ivaSoportado: num(r.ivaSoportado ?? r.iva_soportado, 0),
                        valorResidual: num(r.valorResidual ?? r.valor_residual, 0),
                        porcentajeAnual: num(r.porcentajeAnual ?? r.porcentaje_anual, 25),
                        activo: r.activo !== false && r.activo !== 0 && r.activo !== '0'
                    }
                };
            }

            default:
                return null;
        }
    }

    // ───────────────────────── fromCloud ─────────────────────────

    function fromCloud(entity, row, ctx) {
        const c = ctx || {};
        const sucursalId = c.sucursalId || 'default';
        const r = row || {};
        const now = Date.now();

        switch (entity) {
            case 'clientes':
                return {
                    id: cloudIdToLocal(r.id),
                    nombre: str(r.nombre || ''),
                    apellido: str(r.apellidos || r.apellido || ''),
                    apellidos: str(r.apellidos || r.apellido || ''),
                    telefono: str(r.telefono || ''),
                    email: str(r.email || ''),
                    direccion: str(r.direccion || ''),
                    tipo_via: str(r.tipo_via || ''),
                    tipoVia: str(r.tipo_via || ''),
                    cp: str(r.cp || ''),
                    notas: str(r.notas || ''),
                    dni: str(r.dni || ''),
                    fecha_creacion: toMillis(r.fecha_creacion) || now,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    deleted: 0
                };

            case 'reparaciones': {
                const { fotosIniciales, driveIds, dataPhotos } = parsePhotosFromCloud(r);
                const parts = normalizeParts(jsonArray(r.parts));
                const estadoLocal = normalizeEstadoReparacionLocal(r.estado);
                const checklist = checklistFromCloud(r.checklist);
                const fechaCreacion = toMillis(r.fecha_creacion) || now;
                const ultima = toMillis(r.ultima_modificacion) || now;
                const obj = {
                    id: cloudIdToLocal(r.id),
                    cliente_id: cloudIdToLocal(r.cliente_id) || LOCAL_DEFAULT_CLIENT_ID,
                    clienteId: cloudIdToLocal(r.cliente_id) || LOCAL_DEFAULT_CLIENT_ID,
                    problema: str(r.problema || ''),
                    descripcion: str(r.problema || ''),
                    estado: estadoLocal,
                    precio: num(r.precio, 0),
                    mano_obra: num(r.precio, 0),
                    precio_final: num(r.precio_final, 0),
                    precioFinal: num(r.precio_final, 0),
                    notas: str(r.notas || ''),
                    fecha_creacion: fechaCreacion,
                    fechaEntrada: fechaCreacion,
                    ultima_modificacion: ultima,
                    modelo: str(r.modelo || ''),
                    marca: str(r.marca || ''),
                    solucion: str(r.solucion || ''),
                    checklist: checklist,
                    diagnosticoHw: Object.keys(checklist).length ? JSON.stringify(checklist) : null,
                    parts: parts,
                    piezas: parts,
                    items: parts,
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    garantia_meses: r.garantia_meses ?? null,
                    fecha_entrega: toMillis(r.fecha_entrega),
                    fecha_fin_garantia: toMillis(r.fecha_fin_garantia),
                    dispositivo: normalizeDispositivoLocal(r.dispositivo),
                    imei: str(r.imei_serial || ''),
                    imei_serial: str(r.imei_serial || ''),
                    pin: str(r.contrasena || ''),
                    contrasena: str(r.contrasena || ''),
                    firma_entrada: ensureDataUrl(r.firma_entrada),
                    firmaEntrada: ensureDataUrl(r.firma_entrada),
                    firma_recogida: ensureDataUrl(r.firma_recogida),
                    firmaRecogida: ensureDataUrl(r.firma_recogida),
                    fotos_iniciales: r.fotos_iniciales ? (typeof r.fotos_iniciales === 'string' ? r.fotos_iniciales : JSON.stringify(r.fotos_iniciales)) : null,
                    fotosIniciales: fotosIniciales,
                    photos: dataPhotos,
                    porcentaje_iva: num(r.porcentaje_iva, 21),
                    porcentajeIVA: num(r.porcentaje_iva, 21),
                    porcentaje_irpf: num(r.porcentaje_irpf, 0),
                    porcentajeIRPF: num(r.porcentaje_irpf, 0),
                    tecnico_id: r.tecnico_id ?? r.tecnicoId ?? null,
                    tecnicoId: r.tecnico_id ?? r.tecnicoId ?? null,
                    assigned_to_id: r.tecnico_id !== null && r.tecnico_id !== undefined ? String(r.tecnico_id) : null,
                    numero_presupuesto: r.numero_presupuesto || null,
                    numeroPresupuesto: r.numero_presupuesto || null,
                    drive_folder_id: r.drive_folder_id || null,
                    driveFolderId: r.drive_folder_id || null,
                    fotos_drive_ids: r.fotos_drive_ids || '[]',
                    fotosDriveIds: driveIds,
                    firma_entrada_drive_id: r.firma_entrada_drive_id || null,
                    firmaEntradaDriveId: r.firma_entrada_drive_id || null,
                    firma_recogida_drive_id: r.firma_recogida_drive_id || null,
                    firmaRecogidaDriveId: r.firma_recogida_drive_id || null,
                    drive_sync_status: r.drive_sync_status || 'pending',
                    driveSyncStatus: r.drive_sync_status || 'pending',
                    color: r.color || null,
                    accesorios_entregados: r.accesorios_entregados || null,
                    accesoriosEntregados: r.accesorios_entregados || null,
                    presupuesto_maximo_autorizado: nullableNum(r.presupuesto_maximo_autorizado),
                    presupuestoMaximoAutorizado: nullableNum(r.presupuesto_maximo_autorizado),
                    firma_tecnico: ensureDataUrl(r.firma_tecnico),
                    firmaTecnico: ensureDataUrl(r.firma_tecnico),
                    numero_reparacion: r.numero_reparacion || null,
                    numeroReparacion: r.numero_reparacion || null,
                    reparacion_original_id: r.reparacion_original_id ? cloudIdToLocal(r.reparacion_original_id) : null,
                    reparacionOriginalId: r.reparacion_original_id ? cloudIdToLocal(r.reparacion_original_id) : null,
                    deleted: 0
                };
                return obj;
            }

            case 'reclamaciones':
                return {
                    id: cloudIdToLocal(r.id),
                    reparacion_original_id: cloudIdToLocal(r.reparacion_original_id),
                    reparacionOriginalId: cloudIdToLocal(r.reparacion_original_id),
                    tipo_origen: str(r.tipo_origen, 'REPARACION'),
                    tipoOrigen: str(r.tipo_origen, 'REPARACION'),
                    estado: str(r.estado, 'ABIERTA'),
                    motivo: r.motivo || null,
                    fecha_apertura: toMillis(r.fecha_apertura) || now,
                    fechaApertura: toMillis(r.fecha_apertura) || now,
                    tecnico_id: r.tecnico_id ?? null,
                    tecnicoId: r.tecnico_id ?? null,
                    admin_aprobacion: r.admin_aprobacion ?? null,
                    adminAprobacion: r.admin_aprobacion ?? null,
                    descripcion: r.descripcion || null,
                    fecha_resolucion: toMillis(r.fecha_resolucion),
                    fechaResolucion: toMillis(r.fecha_resolucion),
                    nueva_reparacion_id: r.nueva_reparacion_id ? cloudIdToLocal(r.nueva_reparacion_id) : null,
                    nuevaReparacionId: r.nueva_reparacion_id ? cloudIdToLocal(r.nueva_reparacion_id) : null,
                    pdf_path: r.pdf_path || null,
                    pdfPath: r.pdf_path || null,
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };

            case 'eventos_facturacion':
                return {
                    id: str(r.id),
                    tipo: str(r.tipo, 'EMISION').toUpperCase(),
                    motivo: r.motivo || null,
                    facturaId: cloudIdToLocal(r.factura_id) || r.factura_id || null,
                    factura_id: cloudIdToLocal(r.factura_id) || r.factura_id || null,
                    facturaNumero: r.factura_numero || null,
                    numeroFactura: r.factura_numero || null,
                    fechaEvento: toMillis(r.fecha_evento) || now,
                    secuencia: int(r.secuencia, 0),
                    hashEvento: str(r.hash_evento || ''),
                    hashRegistroAnterior: r.hash_registro_anterior ?? null,
                    sucursalId: r.sucursal_id || sucursalId,
                    sucursal_id: r.sucursal_id || sucursalId,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };

            case 'facturas':
            case 'presupuestos': {
                const lineas = jsonArray(r.items).map(i => ({
                    descripcion: str(i.descripcion ?? i.concepto ?? ''),
                    concepto: str(i.descripcion ?? i.concepto ?? ''),
                    cantidad: num(i.cantidad ?? i.quantity, 1),
                    precio: num(i.precio ?? i.precio_unitario ?? i.unitPrice, 0),
                    total: num(i.total, num(i.cantidad ?? 1, 1) * num(i.precio ?? 0, 0)),
                    stockItemId: i.stock_item_id || null
                }));
                const tipoCode = normalizeTipoDocumentoCloud(r.tipo_documento ?? (entity === 'presupuestos' ? 'PRE' : 'FAC'));
                const fecha = toMillis(r.fecha) || now;
                const pctIva = num(r.porcentaje_iva, 21);
                const pctIrpf = num(r.porcentaje_irpf, 0);
                const base = num(r.base_imponible ?? r.subtotal, 0);
                const total = num(r.total, 0);
                const clienteId = cloudIdToLocal(r.cliente_id) || LOCAL_DEFAULT_CLIENT_ID;
                const fTrim = quarterOf(fecha);
                const fYear = new Date(fecha).getFullYear();
                const desgloseRaw = r.desglose_iva ?? r.desgloseIva ?? null;
                let hashVerifactu = r.hash_verifactu || r.hashVerifactu || null;
                if (!hashVerifactu && desgloseRaw) {
                    try {
                        const d = typeof desgloseRaw === 'string' ? JSON.parse(desgloseRaw) : desgloseRaw;
                        const meta = d && (d.aeat || d);
                        if (meta && meta.huella) hashVerifactu = String(meta.huella);
                    } catch (_) {}
                }
                if (entity === 'presupuestos') {
                    return {
                        id: cloudIdToLocal(r.id),
                        numero: str(r.numero || ''),
                        clienteId: clienteId,
                        cliente_id: clienteId,
                        clienteNombre: '',
                        fecha: fecha,
                        lineas: lineas.map(l => ({ descripcion: l.descripcion, cantidad: l.cantidad, precio: l.precio })),
                        total: total,
                        validez: '',
                        notas: str(r.notas || ''),
                        estado: 'pendiente',
                        sucursal_id: r.sucursal_id || sucursalId,
                        sucursalId: r.sucursal_id || sucursalId,
                        tipoDocumento: 'PRE',
                        tipo_documento: 'PRE',
                        ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                        deleted: 0
                    };
                }
                return {
                    id: cloudIdToLocal(r.id),
                    cliente_id: clienteId,
                    clienteId: clienteId,
                    numero: str(r.numero || ''),
                    numeroFactura: str(r.numero || ''),
                    fecha: fecha,
                    fecha_creacion: toMillis(r.fecha_creacion) || fecha,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    trimestre: normalizeQuarter(r.trimestre ?? fTrim),
                    anio: r.anio ?? fYear,
                    lineas: lineas,
                    base_imponible: base,
                    baseImponible: base,
                    subtotal: num(r.subtotal ?? base, base),
                    iva: num(r.iva, 0),
                    irpf: num(r.irpf, 0),
                    porcentaje_iva: pctIva,
                    porcentajeIVA: pctIva,
                    porcentaje_irpf: pctIrpf,
                    porcentajeIRPF: pctIrpf,
                    impuestos: pctIva,
                    retencion: pctIrpf,
                    total: total,
                    notas: str(r.notas || ''),
                    pagada: bool(r.pagada ?? false),
                    cobrado_efectivo: bool(r.pagada ?? false) || String(r.estado || '').toLowerCase() === 'pagada',
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    reparacion_id: r.reparacion_id ? cloudIdToLocal(r.reparacion_id) : null,
                    reparacionId: r.reparacion_id ? cloudIdToLocal(r.reparacion_id) : null,
                    monedaSimbolo: r.moneda_simbolo || '€',
                    moneda_simbolo: r.moneda_simbolo || '€',
                    monedaCodigo: r.moneda_codigo || 'EUR',
                    moneda_codigo: r.moneda_codigo || 'EUR',
                    excluido_fiscal: bool(r.excluido_fiscal ?? false),
                    excluidoFiscal: bool(r.excluido_fiscal ?? false),
                    costeTotalRepuestos: num(r.coste_total_repuestos, 0),
                    coste_total_repuestos: num(r.coste_total_repuestos, 0),
                    margenNeto: num(r.margen_neto, 0),
                    margen_neto: num(r.margen_neto, 0),
                    tipo: normalizeTipoDocumentoLocal(tipoCode),
                    tipoDocumento: tipoCode,
                    tipo_documento: tipoCode,
                    anulada: bool(r.anulada ?? false),
                    facturaOriginalId: r.factura_original_id ? cloudIdToLocal(r.factura_original_id) : null,
                    factura_original_id: r.factura_original_id ? cloudIdToLocal(r.factura_original_id) : null,
                    rectificada: bool(r.rectificada ?? false),
                    hashVerifactu: hashVerifactu,
                    hashEventoId: r.hash_evento_id || r.hashEventoId || null,
                    desgloseIva: desgloseRaw,
                    desglose_iva: desgloseRaw,
                    vendedorId: r.vendedor_id ?? null,
                    vendedor_id: r.vendedor_id ?? null,
                    deleted: 0
                };
            }

            case 'reminders': {
                const trigger = toMillis(r.trigger_date) || now;
                return {
                    id: cloudIdToLocal(r.id),
                    clienteId: cloudIdToLocal(r.cliente_id) || LOCAL_DEFAULT_CLIENT_ID,
                    cliente_id: cloudIdToLocal(r.cliente_id) || LOCAL_DEFAULT_CLIENT_ID,
                    reparacionId: r.reparacion_id ? cloudIdToLocal(r.reparacion_id) : null,
                    reparacion_id: r.reparacion_id ? cloudIdToLocal(r.reparacion_id) : null,
                    type: str(r.type, 'CUSTOM'),
                    titulo: str(r.title || 'Recordatorio'),
                    title: str(r.title || 'Recordatorio'),
                    descripcion: str(r.message || ''),
                    message: str(r.message || ''),
                    fecha: trigger,
                    triggerDate: trigger,
                    trigger_date: trigger,
                    sentDate: toMillis(r.sent_date),
                    sent_date: toMillis(r.sent_date),
                    completed: bool(r.completed ?? false),
                    completado: bool(r.completed ?? false) ? 1 : 0,
                    dismissed: bool(r.dismissed ?? false),
                    sucursalId: r.sucursal_id || sucursalId,
                    sucursal_id: r.sucursal_id || sucursalId,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };
            }

            case 'gastos': {
                const fechaMs = toMillis(r.fecha) || now;
                const base = num(r.base_imponible, 0);
                const ivaCuota = num(r.iva, 0);
                const total = num(r.total, 0);
                const pctDed = num(r.porcentaje_deducible, 100);
                const ivaRate = base ? (ivaCuota / base) * 100 : 0;
                return {
                    id: cloudIdToLocal(r.id),
                    fecha: dateOnly(fechaMs),
                    fecha_creacion: fechaMs,
                    anio: new Date(fechaMs).getFullYear(),
                    trimestre: normalizeQuarter(r.trimestre ?? quarterOf(fechaMs)),
                    proveedor: str(r.proveedor || ''),
                    numero_factura: r.numero_factura || '',
                    nfactura: r.numero_factura || '',
                    concepto: str(r.concepto || ''),
                    categoria: str(r.categoria || 'otros'),
                    base: base,
                    base_imponible: base,
                    iva_rate: ivaRate,
                    iva_cuota: ivaCuota,
                    iva: ivaCuota,
                    total: total,
                    porcentajeDeducible: pctDed,
                    porcentaje_deducible: pctDed,
                    deducible_irpf: pctDed > 0 ? 1 : 0,
                    excluidoFiscal: bool(r.excluido_fiscal ?? false),
                    excluido_fiscal: bool(r.excluido_fiscal ?? false),
                    fotoUri: r.foto_uri || '',
                    foto_uri: r.foto_uri || '',
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };
            }

            case 'ingresos': {
                const fechaMs = toMillis(r.fecha) || now;
                const base = num(r.base_imponible, 0);
                const ivaCuota = num(r.iva, 0);
                const irpfCuota = num(r.irpf, 0);
                const ivaRate = base ? (ivaCuota / base) * 100 : 0;
                const irpfRate = num(r.porcentaje_irpf, base ? (irpfCuota / base) * 100 : 0);
                return {
                    id: cloudIdToLocal(r.id),
                    fecha: dateOnly(fechaMs),
                    fecha_creacion: fechaMs,
                    anio: new Date(fechaMs).getFullYear(),
                    trimestre: normalizeQuarter(r.trimestre ?? quarterOf(fechaMs)),
                    origen: str(r.origen || ''),
                    cliente: str(r.origen || ''),
                    nfactura: '',
                    concepto: str(r.concepto || ''),
                    base: base,
                    base_imponible: base,
                    iva_rate: ivaRate,
                    iva_cuota: ivaCuota,
                    iva: ivaCuota,
                    irpf_rate: irpfRate,
                    irpf_cuota: irpfCuota,
                    irpf: irpfCuota,
                    porcentajeIRPF: irpfRate,
                    porcentaje_irpf: irpfRate,
                    total: num(r.total, 0),
                    documentoUri: r.documento_uri || '',
                    documento_uri: r.documento_uri || '',
                    excluidoFiscal: bool(r.excluido_fiscal ?? false),
                    excluido_fiscal: bool(r.excluido_fiscal ?? false),
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };
            }

            case 'stock_items': {
                const cantidad = int(r.cantidad, 0);
                const precioCompra = num(r.precio_compra, 0);
                const precioVenta = num(r.precio_venta, 0);
                const stockMinimo = int(r.stock_minimo, 0);
                return {
                    id: cloudIdToLocal(r.id),
                    nombre: str(r.nombre || ''),
                    name: str(r.nombre || ''),
                    descripcion: str(r.descripcion || ''),
                    description: str(r.descripcion || ''),
                    cantidad: cantidad,
                    stock: cantidad,
                    precio_compra: precioCompra,
                    precioCompra: precioCompra,
                    cost: precioCompra,
                    precio_venta: precioVenta,
                    precio: precioVenta,
                    price: precioVenta,
                    stock_minimo: stockMinimo,
                    stockMinimo: stockMinimo,
                    minStock: stockMinimo,
                    categoria: str(r.categoria || ''),
                    category: str(r.categoria || ''),
                    subcategoria: str(r.subcategoria || ''),
                    subCategory: str(r.subcategoria || ''),
                    barcode: str(r.barcode || ''),
                    sku: str(r.barcode || ''),
                    fotoUri: r.foto_uri || '',
                    foto_uri: r.foto_uri || '',
                    compatibilidad: str(r.compatibilidad || ''),
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    es_servicio: bool(r.es_servicio ?? false),
                    esServicio: bool(r.es_servicio ?? false),
                    type: bool(r.es_servicio ?? false) ? 'service' : 'product',
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };
            }

            case 'stock_movements': {
                const tipoCloud = str(r.tipo, 'ADJUSTMENT').toUpperCase();
                const tipoLocal = STOCK_MOV_TIPO_LOCAL[tipoCloud] || 'AJUSTE';
                return {
                    id: cloudIdToLocal(r.id),
                    item_id: cloudIdToLocal(r.item_id),
                    itemId: cloudIdToLocal(r.item_id),
                    productId: cloudIdToLocal(r.item_id),
                    productoNombre: '',
                    cantidad: int(r.cantidad, 0),
                    tipo: tipoLocal,
                    tipoCanonico: tipoCloud,
                    fecha: toMillis(r.fecha) || now,
                    reparacion_id: r.reparacion_id ? cloudIdToLocal(r.reparacion_id) : null,
                    reparacionId: r.reparacion_id ? cloudIdToLocal(r.reparacion_id) : null,
                    proveedor_id: r.proveedor_id ? cloudIdToLocal(r.proveedor_id) : null,
                    proveedorId: r.proveedor_id ? cloudIdToLocal(r.proveedor_id) : null,
                    notas: str(r.notas || ''),
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };
            }

            case 'stock_reservations':
                return {
                    id: cloudIdToLocal(r.id),
                    item_id: cloudIdToLocal(r.item_id),
                    itemId: cloudIdToLocal(r.item_id),
                    reparacion_id: cloudIdToLocal(r.reparacion_id),
                    reparacionId: cloudIdToLocal(r.reparacion_id),
                    cantidad: int(r.cantidad, 0),
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    fecha_reserva: toMillis(r.fecha_reserva) || now,
                    fechaReserva: toMillis(r.fecha_reserva) || now,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };

            case 'proveedores':
                return {
                    id: cloudIdToLocal(r.id),
                    nombre: str(r.nombre || ''),
                    contacto: str(r.contacto || ''),
                    telefono: str(r.telefono || ''),
                    email: str(r.email || ''),
                    direccion: str(r.direccion || ''),
                    notas: str(r.notas || ''),
                    cif: str(r.cif || ''),
                    web: str(r.web || ''),
                    plazoPagoDias: r.plazo_pago_dias ?? null,
                    plazo_pago_dias: r.plazo_pago_dias ?? null,
                    formaPago: str(r.forma_pago || ''),
                    forma_pago: str(r.forma_pago || ''),
                    activo: r.activo === undefined ? true : bool(r.activo),
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };

            case 'sucursales':
                return {
                    id: cloudIdToLocal(r.id) || r.id,
                    nombre: str(r.nombre || 'Sucursal'),
                    direccion: str(r.direccion || ''),
                    tipoVia: str(r.tipo_via || ''),
                    tipo_via: str(r.tipo_via || ''),
                    cp: str(r.cp || ''),
                    telefono: str(r.telefono || ''),
                    titular: str(r.titular || ''),
                    cif: str(r.cif || ''),
                    iae: str(r.iae || ''),
                    email: str(r.email || ''),
                    appLogoUri: r.app_logo_uri || '',
                    app_logo_uri: r.app_logo_uri || '',
                    invoiceLogoUri: r.invoice_logo_uri || '',
                    invoice_logo_uri: r.invoice_logo_uri || '',
                    verifactuEnabled: bool(r.verifactu_enabled ?? false),
                    verifactu_enabled: bool(r.verifactu_enabled ?? false),
                    esCentral: r.esCentral !== undefined ? bool(r.esCentral) : (r.id === 'default'),
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };

            case 'citas': {
                const inicio = toMillis(r.fecha_inicio) || now;
                const dur = int(r.duracion_minutos, 60) || 60;
                const fin = toMillis(r.fecha_fin) ?? (inicio + dur * 60000);
                return {
                    id: cloudIdToLocal(r.id),
                    cliente_id: cloudIdToLocal(r.cliente_id) || LOCAL_DEFAULT_CLIENT_ID,
                    clienteId: cloudIdToLocal(r.cliente_id) || LOCAL_DEFAULT_CLIENT_ID,
                    cliente_nombre: str(r.cliente_nombre || ''),
                    clienteNombre: str(r.cliente_nombre || ''),
                    fecha: dateOnly(inicio),
                    hora: timeOnly(inicio),
                    fechaInicio: inicio,
                    fecha_inicio: inicio,
                    fechaFin: fin,
                    fecha_fin: fin,
                    duracionMinutos: dur,
                    duracion_minutos: dur,
                    estado: normalizeCitaEstadoLocal(r.estado),
                    servicio: str(r.servicio || ''),
                    motivo: str(r.servicio || ''),
                    notas: str(r.notas || ''),
                    telefono: str(r.telefono || ''),
                    googleEventId: r.google_event_id || null,
                    google_event_id: r.google_event_id || null,
                    sucursal_id: r.sucursal_id || sucursalId,
                    sucursalId: r.sucursal_id || sucursalId,
                    fecha_creacion: toMillis(r.created_at) || inicio,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };
            }

            case 'caja_sessions': {
                const apertura = toMillis(r.fecha_apertura) || now;
                const cierre = toMillis(r.fecha_cierre);
                return {
                    id: cloudIdToLocal(r.id),
                    fechaApertura: apertura,
                    fecha_apertura: apertura,
                    fechaCierre: cierre,
                    fecha_cierre: cierre,
                    saldoInicial: num(r.saldo_inicial, 0),
                    saldo_inicial: num(r.saldo_inicial, 0),
                    saldoFinalEsperado: num(r.saldo_final_esperado, 0),
                    saldo_final_esperado: num(r.saldo_final_esperado, 0),
                    saldoFinalReal: nullableNum(r.saldo_final_real),
                    saldo_final_real: nullableNum(r.saldo_final_real),
                    diferencia: nullableNum(r.diferencia),
                    usuarioId: r.usuario_id ?? null,
                    usuario_id: r.usuario_id ?? null,
                    estado: str(r.estado, 'ABIERTA').toUpperCase(),
                    notas: str(r.notas || ''),
                    notaCierre: str(r.notas || ''),
                    sucursalId: r.sucursal_id || sucursalId,
                    sucursal_id: r.sucursal_id || sucursalId,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };
            }

            case 'caja_movimientos': {
                const fecha = toMillis(r.fecha) || now;
                return {
                    id: cloudIdToLocal(r.id),
                    sesionId: cloudIdToLocal(r.sesion_id) || r.sesion_id,
                    sesion_id: cloudIdToLocal(r.sesion_id) || r.sesion_id,
                    fecha: fecha,
                    tipo: str(r.tipo, 'AJUSTE').toUpperCase(),
                    cantidad: num(r.cantidad, 0),
                    concepto: str(r.concepto || ''),
                    referenciaId: r.referencia_id || null,
                    referencia_id: r.referencia_id || null,
                    usuarioId: r.usuario_id ?? null,
                    usuario_id: r.usuario_id ?? null,
                    sucursalId: r.sucursal_id || sucursalId,
                    sucursal_id: r.sucursal_id || sucursalId,
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };
            }

            case 'users':
                return {
                    id: String(r.id),
                    cloud_id: r.id,
                    nombre: str(r.nombre || ''),
                    pin: str(r.pin || ''),
                    role: normalizeUserRoleLocal(r.role || r.rol),
                    rol: normalizeUserRoleLocal(r.rol || r.role),
                    activo: r.activo === undefined ? true : bool(r.activo),
                    licencia_key: r.licencia_key || c.licenseKey || '',
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    deleted: 0
                };

            case 'fiscal_periods':
            case 'fiscal_closings': {
                const rawType = normalizeFiscalType(r.type || (entity === 'fiscal_closings' ? `cierre_${r.tipo}` : ''));
                if (rawType === 'fixed_asset' || rawType === 'fixed_assets') return null;
                const year = int(r.year, new Date().getFullYear());
                const quarterStr = normalizeQuarter(r.quarter ?? r.period);
                const period = str(r.period || `${year}-${quarterStr}`);
                if (rawType.startsWith('cierre_')) {
                    const tipo = rawType.replace('cierre_', '');
                    const data = r.data || null;
                    const closingTipo = str(data?.tipo || tipo);
                    const closingSucursal = r.sucursal_id || sucursalId;
                    return {
                        id: str(`${closingSucursal}|${year}-${quarterNumber(quarterStr)}T|${closingTipo}`),
                        sucursalId: closingSucursal,
                        sucursal_id: r.sucursal_id || sucursalId,
                        year,
                        quarter: quarterNumber(quarterStr),
                        tipo: str(data?.tipo || tipo),
                        baseImponible: num(data?.baseImponible, 0),
                        ivaDevengado: num(data?.ivaDevengado, 0),
                        ivaDeducible: num(data?.ivaDeducible, 0),
                        cuota: num(data?.cuota ?? r.cuota_diferencial, 0),
                        importePresentado: num(data?.importePresentado ?? r.amount, 0),
                        fechaPresentacion: toMillis(data?.fechaPresentacion) || 0,
                        referencia: data?.referencia || null,
                        snapshotJson: data?.snapshotJson || null,
                        createdAt: toMillis(data?.createdAt) || now,
                        reopenedAt: toMillis(data?.reopenedAt) || 0,
                        reopenReason: data?.reopenReason || null,
                        ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                        deleted: 0
                    };
                }
                if (rawType === 'modelo130') {
                    const cuota = num(r.cuota_diferencial ?? r.amount, 0);
                    return {
                        id: str(r.id || period),
                        period,
                        year,
                        quarter: quarterNumber(quarterStr),
                        type: 'modelo130',
                        cuotaDiferencial: cuota,
                        cuota_diferencial: cuota,
                        amount: cuota,
                        ivaPendiente: 0,
                        iva_pendiente: 0,
                        sucursal_id: r.sucursal_id || sucursalId,
                        sucursalId: r.sucursal_id || sucursalId,
                        ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                        deleted: 0
                    };
                }
                if (rawType === 'iva_carry_forward' || rawType === 'modelo303') {
                    const pend = num(r.iva_pendiente ?? r.amount, 0);
                    return {
                        id: str(r.id || period),
                        period,
                        year,
                        quarter: quarterNumber(quarterStr),
                        type: rawType === 'modelo303' ? 'modelo303' : 'iva_carry_forward',
                        ivaPendiente: -Math.abs(pend),
                        iva_pendiente: pend,
                        amount: pend,
                        cuotaDiferencial: num(r.cuota_diferencial, 0),
                        cuota_diferencial: num(r.cuota_diferencial, 0),
                        sucursal_id: r.sucursal_id || sucursalId,
                        sucursalId: r.sucursal_id || sucursalId,
                        ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                        deleted: 0
                    };
                }
                return null;
            }

            case 'fixed_assets': {
                let d = r.data;
                if (typeof d === 'string') { try { d = JSON.parse(d); } catch (_) { d = null; } }
                if (!d || typeof d !== 'object') d = r;
                const id = str(d.id || (r.period ? String(r.period).replace(/^FA-/, '') : '') || String(r.id || '').replace(/^fixed_asset_/, ''));
                if (!id) return null;
                const fechaAdq = num(d.fechaAdquisicion ?? d.fecha_adquisicion, new Date(num(r.year, new Date().getFullYear()), 0, 1).getTime());
                return {
                    id,
                    sucursalId: d.sucursalId || d.sucursal_id || r.sucursal_id || sucursalId,
                    sucursal_id: d.sucursalId || d.sucursal_id || r.sucursal_id || sucursalId,
                    nombre: str(d.nombre || d.name || 'Bien'),
                    categoria: str(d.categoria || d.category || 'INFORMATICA').toUpperCase(),
                    fechaAdquisicion: fechaAdq,
                    valorAdquisicion: num(d.valorAdquisicion ?? d.valor_adquisicion ?? r.amount, 0),
                    ivaSoportado: num(d.ivaSoportado ?? d.iva_soportado, 0),
                    valorResidual: num(d.valorResidual ?? d.valor_residual, 0),
                    porcentajeAnual: num(d.porcentajeAnual ?? d.porcentaje_anual, 25),
                    activo: d.activo !== false && d.activo !== 0 && d.activo !== '0',
                    ultima_modificacion: toMillis(r.ultima_modificacion) || now,
                    synced: true,
                    deleted: 0
                };
            }

            default:
                return null;
        }
    }

    window.AndroidSyncMapper = {
        toCloud,
        fromCloud,
        localIdToCloud,
        cloudIdToLocal,
        userIdToCloud,
        toMillis,
        dateOnly,
        timeOnly,
        num,
        int,
        bool,
        jsonArray,
        jsonStringArray
    };
})();
