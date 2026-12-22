/**
 * Android Sync Engine (Windows)
 * Sustituye pullFromServer / pushToServer del SyncManager usando AndroidSyncMapper
 * para hablar exactamente el mismo contrato que la app Android (snake_case + tablas canónicas).
 */
(function () {
    'use strict';

    const M = window.AndroidSyncMapper;
    if (!M) { console.error('AndroidSyncMapper no cargado'); return; }
    const SM = window.syncManager && window.syncManager.constructor;
    if (!SM) { console.error('SyncManager no inicializado'); return; }

    const isEmpty = (v) => v === null || v === undefined || v === '';
    const isDeleted = (v) => v === true || v === 1 || v === '1' || v === 'true' || (v && typeof v === 'object' && (v.deleted === true || v.deleted === 1 || v.deleted === '1' || v.deleted === 'true'));

    // ── Protección de conflictos en push (last-write-wins real) ──
    // Antes de subir una fila, consultamos el ultima_modificacion remoto.
    // Si la nube es más nueva, se omite el upsert (no se pisa) y se baja el
    // punto de partida del pull siguiente para que importFromServer aplique
    // la versión remota sobre la local (incomingTs > localTs).
    const CONFLICT = { active: false, count: 0, minTs: null, maxPushedTs: null };
    const UPSERT_METHOD_TABLE = {
        upsertCliente: 'clientes',
        upsertReparacion: 'reparaciones',
        upsertFactura: 'facturas',
        // upsertPresupuesto delega en upsertFactura (ya protegido)
        upsertSucursal: 'sucursales',
        upsertCajaSession: 'caja_sessions',
        upsertCajaMovimiento: 'caja_movimientos',
        upsertProduct: 'stock_items',
        upsertGasto: 'gastos',
        upsertIngresoExtra: 'ingresos',
        upsertProveedor: 'proveedores',
        upsertRecordatorio: 'reminders',
        upsertStockMovement: 'stock_movements',
        upsertStockReservation: 'stock_reservations',
        upsertCita: 'citas',
        upsertReparacionItem: 'reparacion_items',
        upsertUser: 'users',
        upsertFiscalPeriod: 'fiscal_periods',
        upsertReclamacion: 'reclamaciones',
        upsertEventoFacturacion: 'eventos_facturacion'
    };

    async function remoteTimestamp(table, id) {
        try {
            const rows = await supabaseClient.request(`${table}?select=ultima_modificacion&id=eq.${encodeURIComponent(String(id))}&limit=1`);
            if (Array.isArray(rows) && rows[0] && rows[0].ultima_modificacion !== undefined && rows[0].ultima_modificacion !== null) {
                return M.num(rows[0].ultima_modificacion, 0);
            }
        } catch (e) { /* sin lectura remota: no bloquear el push */ }
        return null;
    }

    function installConflictGuard() {
        for (const [method, table] of Object.entries(UPSERT_METHOD_TABLE)) {
            const orig = supabaseClient[method];
            if (typeof orig !== 'function' || orig.__conflictWrapped) continue;
            const wrapped = async function (payload) {
                if (CONFLICT.active && payload && payload.id && payload.ultima_modificacion !== undefined && payload.ultima_modificacion !== null) {
                    const localTs = M.num(payload.ultima_modificacion, 0);
                    if (localTs > 0) {
                        const remoteTs = await remoteTimestamp(table, payload.id);
                        if (remoteTs !== null && remoteTs > localTs) {
                            CONFLICT.count++;
                            CONFLICT.minTs = CONFLICT.minTs === null ? localTs : Math.min(CONFLICT.minTs, localTs);
                            console.warn(`[SyncEngine] Conflicto en ${table}: remoto (${remoteTs}) > local (${localTs}); se omite push y el pull aplicará la versión remota.`);
                            return null;
                        }
                        if (remoteTs !== null && remoteTs === localTs) {
                            return null;
                        }
                    }
                }
                // El timestamp que viaja a la nube es la hora real del push (no la de la
                // edición local): si entre editar y subir pasó tiempo (p.ej. subiendo fotos
                // a Drive), el pull incremental de otro dispositivo no debe saltarse la fila.
                if (CONFLICT.active && payload && payload.ultima_modificacion !== undefined && payload.ultima_modificacion !== null) {
                    payload.ultima_modificacion = Date.now();
                    CONFLICT.maxPushedTs = Math.max(CONFLICT.maxPushedTs || 0, payload.ultima_modificacion);
                }
                return orig.call(this, payload);
            };
            wrapped.__conflictWrapped = true;
            supabaseClient[method] = wrapped;
        }
    }

    async function localStore(storeName) {
        try {
            const rows = await db.getAllFromStore(storeName);
            return Array.isArray(rows) ? rows : [];
        } catch (e) {
            console.warn('[SyncEngine] No se pudo leer store', storeName, e);
            return [];
        }
    }

    function changedSince(rows, since) {
        if (!since || since <= 0) return rows;
        return rows.filter(r => {
            if (!r) return false;
            const raw = r.ultima_modificacion ?? r.ultimaModificacion;
            if (raw === undefined || raw === null || raw === '') return false;
            return (M.toMillis(raw) || 0) > since;
        });
    }

    function mapMany(entity, rows, ctx) {
        const out = [];
        for (const row of rows || []) {
            try {
                const mapped = M.fromCloud(entity, row, ctx);
                if (mapped) out.push(mapped);
            } catch (e) {
                console.warn('[SyncEngine] Error mapeando', entity, e);
            }
        }
        return out;
    }

    SM.prototype.pullFromServer = async function (licenseKey = '', sucursalId = '') {
        const ctx = { licenseKey, sucursalId: sucursalId || 'default' };
        const canonicalReady = (await db.getConfig('_sync_engine_canonical_v1')) === 'true';
        const last = canonicalReady ? (this.lastSyncTimestamp || 0) : 0;
        // Pequeño margen para absorber desfases de reloj entre dispositivos.
        const since = last > 0 ? Math.max(0, last - 15 * 1000) : 0;
        const pullErrors = new Set();
        const safe = (promise, label) => promise.catch(e => {
            pullErrors.add(label);
            console.warn(`[SyncEngine] Pull ${label} falló:`, e && e.message ? e.message : e);
            return [];
        });

        const results = await Promise.all([
            safe(supabaseClient.getClientesModifiedAfter(since, licenseKey), 'clientes'),
            safe(supabaseClient.getReparacionesModifiedAfter(since, licenseKey), 'reparaciones'),
            safe(supabaseClient.getFacturasModifiedAfter(since, licenseKey), 'facturas'),
            safe(supabaseClient.getCajaSessionsModifiedAfter(since, licenseKey), 'caja_sessions'),
            safe(supabaseClient.getCajaMovimientosModifiedAfter(since, licenseKey), 'caja_movimientos'),
            safe(supabaseClient.getProductsModifiedAfter(since, licenseKey), 'stock_items'),
            safe(supabaseClient.getGastosModifiedAfter(since, licenseKey), 'gastos'),
            safe(supabaseClient.getIngresosExtraModifiedAfter(since, licenseKey), 'ingresos'),
            safe(supabaseClient.getProveedoresModifiedAfter(since, licenseKey), 'proveedores'),
            safe(supabaseClient.getRecordatoriosModifiedAfter(since, licenseKey), 'reminders'),
            safe(supabaseClient.getStockMovementsModifiedAfter(since, licenseKey), 'stock_movements'),
            safe(supabaseClient.getCitasModifiedAfter(since, licenseKey), 'citas'),
            safe(supabaseClient.getUsersModifiedAfter(since, licenseKey), 'users'),
            safe(supabaseClient.getFiscalPeriodsModifiedAfter(since, licenseKey), 'fiscal_periods'),
            safe(supabaseClient.getStockReservationsModifiedAfter(since, licenseKey), 'stock_reservations'),
            safe(supabaseClient.getReclamacionesModifiedAfter(since, licenseKey), 'reclamaciones'),
            safe(supabaseClient.getEventosFacturacionModifiedAfter(since, licenseKey), 'eventos_facturacion'),
            safe(supabaseClient.getSucursales(licenseKey), 'sucursales')
        ]);

        const rawClientes = results[0] || [];
        const rawReparaciones = results[1] || [];
        const rawFacturas = results[2] || [];
        const rawCajaSessions = results[3] || [];
        const rawCajaMovimientos = results[4] || [];
        const rawProducts = results[5] || [];
        const rawGastos = results[6] || [];
        const rawIngresos = results[7] || [];
        const rawProveedores = results[8] || [];
        const rawReminders = results[9] || [];
        const rawStockMovements = results[10] || [];
        const rawCitas = results[11] || [];
        const rawUsers = results[12] || [];
        const rawFiscal = results[13] || [];
        const rawStockReservations = results[14] || [];
        const rawReclamaciones = results[15] || [];
        const rawEventos = results[16] || [];
        const rawSucursales = results[17] || [];

        const mappedClientes = mapMany('clientes', rawClientes, ctx);

        // Usuarios: reconciliar con ids locales existentes mediante cloud_id
        const localUsers = await db.getAllUsers().catch(() => []);
        const cloudUserToLocalId = new Map();
        for (const u of localUsers) {
            if (u.cloud_id !== undefined && u.cloud_id !== null) cloudUserToLocalId.set(String(u.cloud_id), u.id);
            if (/^\d+$/.test(String(u.id))) cloudUserToLocalId.set(String(u.id), u.id);
        }
        const mappedUsers = mapMany('users', rawUsers, ctx);
        for (const mu of mappedUsers) {
            const existing = localUsers.find(u =>
                String(u.cloud_id ?? '') === String(mu.cloud_id) ||
                String(u.id) === String(mu.id) ||
                String(u.pin || '') === String(mu.pin || '') && String(u.nombre || '') === String(mu.nombre || '')
            );
            if (existing) mu.id = existing.id;
            cloudUserToLocalId.set(String(mu.cloud_id), mu.id);
        }

        // Reparaciones (incluye parts y fotos canónicas)
        const mappedReparaciones = [];
        const mappedReparacionItems = [];
        for (const row of rawReparaciones) {
            try {
                const rep = M.fromCloud('reparaciones', row, ctx);
                if (!rep) continue;
                if (rep.tecnico_id !== null && rep.tecnico_id !== undefined) {
                    const localTechId = cloudUserToLocalId.get(String(rep.tecnico_id));
                    if (localTechId !== undefined) {
                        rep.assigned_to_id = localTechId;
                    }
                }
                mappedReparaciones.push(rep);
                (rep.parts || []).forEach((p, i) => {
                    mappedReparacionItems.push({
                        id: p.id || `${rep.id}_part_${i}`,
                        reparacionId: rep.id,
                        reparacion_id: rep.id,
                        concepto: p.nombre || 'Pieza',
                        precio: M.num(p.precio, 0),
                        cantidad: M.num(p.cantidad, 1),
                        ultima_modificacion: rep.ultima_modificacion
                    });
                });
            } catch (e) { console.warn('[SyncEngine] rep mapeo', e); }
        }

        // Facturas y presupuestos (Android: facturas con tipo_documento PRE = presupuestos)
        const mappedFacturas = [];
        const mappedPresupuestos = [];
        const clientNameById = new Map();
        try {
            const localClientes = await db.getAllClientes().catch(() => []);
            [...localClientes, ...mappedClientes].forEach(c => {
                if (c && c.id) clientNameById.set(String(c.id), `${c.nombre || ''} ${c.apellido || c.apellidos || ''}`.trim());
            });
        } catch (e) { /* ignore */ }
        for (const row of rawFacturas) {
            try {
                const tipo = String(row.tipo_documento || row.tipoDocumento || '').toUpperCase();
                if (tipo === 'PRE') {
                    const p = M.fromCloud('presupuestos', row, ctx);
                    if (p) {
                        p.clienteNombre = clientNameById.get(String(p.clienteId)) || '';
                        mappedPresupuestos.push(p);
                    }
                } else {
                    const f = M.fromCloud('facturas', row, ctx);
                    if (f) mappedFacturas.push(f);
                }
            } catch (e) { console.warn('[SyncEngine] factura mapeo', e); }
        }

        const mappedCajaSessions = mapMany('caja_sessions', rawCajaSessions, ctx);
        const mappedCajaMovimientos = mapMany('caja_movimientos', rawCajaMovimientos, ctx);
        const mappedProducts = mapMany('stock_items', rawProducts, ctx);
        const mappedGastos = mapMany('gastos', rawGastos, ctx);
        const mappedIngresos = mapMany('ingresos', rawIngresos, ctx);
        const mappedProveedores = mapMany('proveedores', rawProveedores, ctx);
        const mappedReminders = mapMany('reminders', rawReminders, ctx);
        const mappedStockMovements = mapMany('stock_movements', rawStockMovements, ctx);
        const mappedCitas = mapMany('citas', rawCitas, ctx);
        const mappedStockReservations = mapMany('stock_reservations', rawStockReservations, ctx);
        const mappedReclamacionesRma = mapMany('reclamaciones', rawReclamaciones, ctx);
        const mappedEventos = mapMany('eventos_facturacion', rawEventos, ctx);

        // Enlazar eventos VeriFactu con facturas: el hash/ID de evento no viaja en la fila factura
        // de Supabase, así que se reconstruye desde desglose_iva/eventos para no regenerar la cadena.
        try {
            const latestEventByFactura = new Map();
            for (const ev of mappedEventos) {
                if (!ev || !ev.facturaId) continue;
                const fid = String(ev.facturaId);
                const prev = latestEventByFactura.get(fid);
                if (!prev || Number(ev.secuencia || 0) >= Number(prev.secuencia || 0)) latestEventByFactura.set(fid, ev);
            }
            for (const f of mappedFacturas) {
                if (!f || !f.id) continue;
                const ev = latestEventByFactura.get(String(f.id));
                if (!ev) continue;
                if (!f.hashVerifactu) f.hashVerifactu = ev.hashEvento || ev.hash_evento || null;
                if (!f.hashEventoId) f.hashEventoId = ev.id;
                if (!f.hash_evento_id) f.hash_evento_id = ev.id;
                if (!f.verifactuSecuencia) f.verifactuSecuencia = Number(ev.secuencia || 0);
            }
        } catch (e) { console.warn('[SyncEngine] vínculo VeriFactu:', e); }

        const mappedFiscalPeriods = [];
        const mappedFiscalClosings = [];
        const mappedFixedAssets = [];
        for (const row of rawFiscal) {
            try {
                const t = String(row.type || '').toLowerCase();
                if (t === 'fixed_asset' || t === 'fixed_assets' || t.startsWith('fixed_asset_')) {
                    const a = M.fromCloud('fixed_assets', row, ctx);
                    if (a) mappedFixedAssets.push(a);
                } else if (t.startsWith('cierre_')) {
                    const c = M.fromCloud('fiscal_closings', row, ctx);
                    if (c) mappedFiscalClosings.push(c);
                } else {
                    const p = M.fromCloud('fiscal_periods', row, ctx);
                    if (p) mappedFiscalPeriods.push(p);
                }
            } catch (e) { console.warn('[SyncEngine] fiscal mapeo', e); }
        }

        await db.importFromServer(
            mappedClientes,
            mappedReparaciones,
            mappedFacturas,
            mappedCajaSessions,
            mappedCajaMovimientos,
            mappedProducts,
            mappedGastos,
            mappedIngresos,
            mappedProveedores,
            mappedReminders,
            mappedStockMovements,
            mappedPresupuestos,
            mappedCitas,
            mappedReparacionItems,
            mappedUsers,
            mappedFiscalPeriods,
            mappedStockReservations,
            mappedReclamacionesRma,
            mappedFiscalClosings,
            mappedEventos
        );

        // Inmovilizado / amortizaciones (fiscal_periods tipo fixed_asset)
        try {
            for (const a of mappedFixedAssets) {
                if (!a || !a.id) continue;
                const local = await db.getFixedAsset(a.id).catch(() => null);
                const localTs = Number(local?.ultima_modificacion || 0);
                const remoteTs = Number(a.ultima_modificacion || 0);
                if (!local || (local.synced !== false && remoteTs >= localTs)) {
                    await db.saveFixedAsset({ ...a, synced: true });
                }
            }
        } catch (e) { console.warn('[SyncEngine] fixed_assets pull:', e); }

        // Sucursales (no van por importFromServer)
        try {
            for (const row of rawSucursales) {
                const s = M.fromCloud('sucursales', row, ctx);
                if (!s || !s.id) continue;
                const existing = await db.getSucursal(s.id).catch(() => null);
                if (existing) {
                    s.esCentral = existing.esCentral;
                    s.ultima_modificacion = Math.max(Number(s.ultima_modificacion) || 0, Number(existing.ultima_modificacion) || 0);
                }
                await db.saveSucursal(s, true);
            }
        } catch (e) { console.warn('[SyncEngine] sucursales pull:', e); }

        // Checklist fallback para reparaciones antiguas sin cambio de timestamp
        try {
            if (licenseKey) {
                const rows = await supabaseClient.request(`reparaciones?select=id,checklist&licencia_key=eq.${encodeURIComponent(licenseKey)}`);
                if (Array.isArray(rows)) {
                    for (const item of rows) {
                        if (!item.checklist || typeof item.checklist !== 'object' || !Object.keys(item.checklist).length) continue;
                        const local = await db.getReparacion(item.id);
                        if (!local) continue;
                        if (!local.checklist || typeof local.checklist !== 'object' || Object.keys(local.checklist).length === 0) {
                            local.checklist = M.fromCloud('reparaciones', { id: item.id, checklist: item.checklist }, ctx).checklist;
                            await db.saveReparacionPreservingTimestamp(local);
                        }
                    }
                }
            }
        } catch (e) { console.warn('[SyncEngine] checklist fallback:', e); }

        // Fotos/firmas en Drive
        try {
            if (window.googleDriveManager && rawReparaciones.length > 0) {
                await this._syncDrivePhotos(rawReparaciones);
            }
        } catch (e) { console.warn('[SyncEngine] Drive photos sync:', e); }

        // Reconciliar borrados hechos en Android/otro dispositivo.
        // Solo se poda una tienda si su consulta de IDs remota fue exitosa.
        try {
            const cutoff = (canonicalReady ? (this.lastSyncTimestamp || 0) : 0);
            if (cutoff > 0 && !this._lastPushErrors) {
                const ids = arr => new Set((arr || []).map(x => String(x.id)));
                const prune = async (store, keepSet, always = []) => {
                    if (!keepSet) return;
                    try { await db.pruneMissingFromStore(store, keepSet, cutoff, always); }
                    catch (e) { console.warn('[SyncEngine] prune', store, e); }
                };
                const fetchCloudIds = async (table, select = 'id') => {
                    try {
                        const filter = licenseKey ? supabaseClient.buildLicenseFilter(licenseKey) : '';
                        const rows = await supabaseClient.request(`${table}?select=${select}${filter}`);
                        return Array.isArray(rows) ? rows : null;
                    } catch (e) {
                        console.warn(`[SyncEngine] No se pudo listar IDs de ${table}:`, e && e.message ? e.message : e);
                        return null;
                    }
                };

                // Para todas las tablas se usa la lista COMPLETA de IDs de la nube:
                // el pull puede ser incremental (solo cambios recientes), pero el prune
                // nunca debe usar solo esas filas recientes como keep-set.
                const keepFromCloud = async (table, select = 'id') => {
                    const rows = await fetchCloudIds(table, select);
                    if (!rows) return null;
                    return new Set(rows.map(r => String(M.cloudIdToLocal(r.id) ?? r.id)));
                };
                if (!pullErrors.has('caja_sessions')) { const k = await keepFromCloud('caja_sessions'); if (k) await prune('caja_sessions', k); }
                if (!pullErrors.has('caja_movimientos')) { const k = await keepFromCloud('caja_movimientos'); if (k) await prune('caja_movimientos', k); }
                if (!pullErrors.has('stock_items')) { const k = await keepFromCloud('stock_items'); if (k) await prune('products', k); }
                if (!pullErrors.has('gastos')) { const k = await keepFromCloud('gastos'); if (k) await prune('gastos', k); }
                if (!pullErrors.has('ingresos')) { const k = await keepFromCloud('ingresos'); if (k) await prune('ingresos_extra', k); }
                if (!pullErrors.has('proveedores')) { const k = await keepFromCloud('proveedores'); if (k) await prune('proveedores', k); }
                if (!pullErrors.has('stock_movements')) { const k = await keepFromCloud('stock_movements'); if (k) await prune('stock_movements', k); }
                if (!pullErrors.has('stock_reservations')) { const k = await keepFromCloud('stock_reservations'); if (k) await prune('stock_reservations', k); }
                if (!pullErrors.has('fiscal_periods')) {
                    const rows = await fetchCloudIds('fiscal_periods', '*');
                    if (rows) {
                        const keepPeriods = new Set();
                        const keepClosings = new Set();
                        for (const row of rows) {
                            const t = String(row.type || '').toLowerCase();
                            if (t.startsWith('cierre_')) {
                                const c = M.fromCloud('fiscal_closings', row, ctx);
                                if (c) keepClosings.add(String(c.id));
                            } else {
                                const fp = M.fromCloud('fiscal_periods', row, ctx);
                                if (fp) keepPeriods.add(String(fp.id));
                            }
                        }
                        await prune('fiscal_periods', keepPeriods);
                        await prune('fiscal_closings', keepClosings);
                    }
                }

                // Tablas incrementales: pedir lista completa de IDs (ligera) para detectar borrados
                const [cliIdRows, repIdRows, factIdRows, citaIdRows, remIdRows, recIdRows] = await Promise.all([
                    fetchCloudIds('clientes'),
                    fetchCloudIds('reparaciones'),
                    fetchCloudIds('facturas', 'id,tipo_documento'),
                    fetchCloudIds('citas'),
                    fetchCloudIds('reminders'),
                    fetchCloudIds('reclamaciones')
                ]);
                if (cliIdRows) {
                    const keepCli = new Set(cliIdRows.map(r => String(M.cloudIdToLocal(r.id) || r.id)));
                    await prune('clientes', keepCli, ['CLIENTE_GENERAL']);
                }
                if (repIdRows) {
                    const keepReps = new Set(repIdRows.map(r => String(M.cloudIdToLocal(r.id) || r.id)));
                    await prune('reparaciones', keepReps);
                }
                if (factIdRows) {
                    const keepFac = new Set(factIdRows.map(r => String(M.cloudIdToLocal(r.id) || r.id)));
                    await prune('facturas', keepFac);
                    const keepPre = new Set(factIdRows
                        .filter(r => String(r.tipo_documento || '').toUpperCase() === 'PRE')
                        .map(r => String(M.cloudIdToLocal(r.id) || r.id)));
                    await prune('presupuestos', keepPre);
                }
                if (citaIdRows) await prune('citas', new Set(citaIdRows.map(r => String(M.cloudIdToLocal(r.id) || r.id))));
                if (remIdRows) await prune('recordatorios', new Set(remIdRows.map(r => String(M.cloudIdToLocal(r.id) || r.id))));
                if (recIdRows) await prune('reclamaciones_rma', new Set(recIdRows.map(r => String(M.cloudIdToLocal(r.id) || r.id))));
            }
        } catch (e) { console.warn('[SyncEngine] reconciliación borrados:', e); }

        this._lastPullHadErrors = pullErrors.size > 0;
        if (this._lastPullHadErrors) {
            console.warn('[SyncEngine] Pull con errores en:', Array.from(pullErrors).join(', '));
        } else if (!this._lastPushErrors) {
            await db.setConfig('_sync_engine_canonical_v1', 'true');
        }

        return {
            clientes: mappedClientes.length,
            reparaciones: mappedReparaciones.length,
            reparacionItems: mappedReparacionItems.length,
            facturas: mappedFacturas.length,
            presupuestos: mappedPresupuestos.length,
            cajaSessions: mappedCajaSessions.length,
            cajaMovimientos: mappedCajaMovimientos.length,
            products: mappedProducts.length,
            gastos: mappedGastos.length,
            ingresosExtra: mappedIngresos.length,
            proveedores: mappedProveedores.length,
            recordatorios: mappedReminders.length,
            stockMovements: mappedStockMovements.length,
            citas: mappedCitas.length,
            users: mappedUsers.length,
            fiscalPeriods: mappedFiscalPeriods.length,
            fiscalClosings: mappedFiscalClosings.length,
            stockReservations: mappedStockReservations.length,
            reclamaciones: mappedReclamacionesRma.length,
            eventosFacturacion: mappedEventos.length,
            sucursales: rawSucursales.length
        };
    };

    SM.prototype.pushToServer = async function (licenseKey = '', sucursalId = '') {
        const ctx = { licenseKey, sucursalId: sucursalId || 'default' };
        const canonicalReady = (await db.getConfig('_sync_engine_canonical_v1')) === 'true';
        const since = canonicalReady ? (this.lastSyncTimestamp || 0) : 0;
        const stats = {
            clientes: 0, reparaciones: 0, reparacionItems: 0, facturas: 0, presupuestos: 0,
            cajaSessions: 0, cajaMovimientos: 0, products: 0, gastos: 0, ingresosExtra: 0,
            proveedores: 0, recordatorios: 0, stockMovements: 0, citas: 0, users: 0,
            fiscalPeriods: 0, fiscalClosings: 0, fixedAssets: 0, stockReservations: 0, reclamaciones: 0,
            eventosFacturacion: 0, sucursales: 0, errors: 0, lastError: null
        };
        const fail = (label, e) => {
            this._lastPushErrors = true;
            stats.errors++;
            const msg = e && e.message ? e.message : String(e);
            if (!stats.lastError) stats.lastError = `${label}: ${msg}`;
            console.error(`[SyncEngine] Push ${label} error:`, msg);
        };
        this._lastPushErrors = false;
        CONFLICT.active = true;
        CONFLICT.count = 0;
        CONFLICT.minTs = null;
        CONFLICT.maxPushedTs = null;
        this._maxPushedTs = 0;

        // 1) Sucursales
        try {
            const sucursales = changedSince(await localStore('sucursales'), since);
            for (const s of sucursales) {
                if (!s || !s.id) continue;
                try {
                    const cloudId = M.localIdToCloud(s.id);
                    if (isDeleted(s.deleted)) { await supabaseClient.deleteSucursal(cloudId); stats.sucursales++; continue; }
                    const payload = M.toCloud('sucursales', s, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertSucursal(payload);
                    stats.sucursales++;
                } catch (e) { fail('sucursal', e); }
            }
        } catch (e) { fail('sucursales', e); }

        // 2) Clientes
        try {
            const rows = changedSince(await localStore('clientes'), since);
            for (const c of rows) {
                if (!c || !c.id) continue;
                try {
                    const cloudId = M.localIdToCloud(c.id);
                    if (isDeleted(c.deleted)) { await supabaseClient.deleteCliente(cloudId); stats.clientes++; continue; }
                    const payload = M.toCloud('clientes', c, ctx);
                    if (!payload) continue;
                    try {
                        await supabaseClient.upsertCliente(payload);
                        stats.clientes++;
                    } catch (cliErr) {
                        const msg = String(cliErr && cliErr.message || '');
                        // Duplicado local con mismo DNI en la misma sucursal/licencia: la nube ya tiene uno.
                        // Se omite para no bloquear el resto de la sincronización.
                        if (msg.includes('409') && msg.includes('clientes_licencia_sucursal_dni_key')) {
                            stats.clientesDuplicados = (stats.clientesDuplicados || 0) + 1;
                            console.warn('[SyncEngine] Cliente duplicado por DNI omitido:', c.id);
                            continue;
                        }
                        throw cliErr;
                    }
                } catch (e) { fail('cliente ' + (c.id || ''), e); }
            }
        } catch (e) { fail('clientes', e); }

        // 3) Usuarios (bigint en Android; UUID local -> hash numérico estable + cloud_id)
        try {
            const rows = changedSince(await localStore('users'), since);
            for (const u of rows) {
                if (!u || !u.id) continue;
                try {
                    const payload = M.toCloud('users', u, ctx);
                    if (!payload) continue;
                    if (isDeleted(u.deleted)) { await supabaseClient.deleteUser(payload.id); stats.users++; continue; }
                    await supabaseClient.upsertUser(payload);
                    // Guardar mapping cloud_id para no duplicar al hacer pull de vuelta
                    if (String(u.cloud_id ?? '') !== String(payload.id)) {
                        u.cloud_id = payload.id;
                        try { await db.addToStore('users', u); } catch (_) { /* noop */ }
                    }
                    stats.users++;
                } catch (e) { fail('usuario ' + (u.id || ''), e); }
            }
        } catch (e) { fail('users', e); }

        // 4) Reparaciones (parts dentro de reparaciones.parts; fotos en fotos_iniciales)
        try {
            const rows = changedSince(await localStore('reparaciones'), since);
            for (const r of rows) {
                if (!r || !r.id) continue;
                try {
                    const cloudId = M.localIdToCloud(r.id);
                    if (isDeleted(r.deleted)) { await supabaseClient.deleteReparacion(cloudId); stats.reparaciones++; continue; }
                    const payload = M.toCloud('reparaciones', r, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertReparacion(payload);
                    stats.reparaciones++;
                } catch (e) { fail('reparacion ' + (r.id || ''), e); }
            }
        } catch (e) { fail('reparaciones', e); }

        // 5) Reclamaciones RMA (Android)
        try {
            const rows = changedSince(await localStore('reclamaciones_rma'), since);
            for (const r of rows) {
                if (!r || !r.id) continue;
                try {
                    const cloudId = M.localIdToCloud(r.id);
                    if (isDeleted(r.deleted)) { await supabaseClient.deleteReclamacion(cloudId); stats.reclamaciones++; continue; }
                    const payload = M.toCloud('reclamaciones', r, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertReclamacion(payload);
                    stats.reclamaciones++;
                } catch (e) { fail('reclamacion ' + (r.id || ''), e); }
            }
        } catch (e) { fail('reclamaciones', e); }

        // 6) Facturas
        try {
            const rows = changedSince(await localStore('facturas'), since);
            for (const f of rows) {
                if (!f || !f.id) continue;
                try {
                    const cloudId = M.localIdToCloud(f.id);
                    if (isDeleted(f.deleted)) { await supabaseClient.deleteFactura(cloudId); stats.facturas++; continue; }
                    const payload = M.toCloud('facturas', f, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertFactura(payload);
                    stats.facturas++;
                } catch (e) { fail('factura ' + (f.id || ''), e); }
            }
        } catch (e) { fail('facturas', e); }

        // 7) Presupuestos (tabla facturas, tipo_documento = PRE)
        try {
            const rows = changedSince(await localStore('presupuestos'), since);
            for (const p of rows) {
                if (!p || !p.id) continue;
                try {
                    const cloudId = M.localIdToCloud(p.id);
                    if (isDeleted(p.deleted)) { await supabaseClient.deletePresupuesto(cloudId); stats.presupuestos++; continue; }
                    const payload = M.toCloud('presupuestos', p, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertPresupuesto(payload);
                    stats.presupuestos++;
                } catch (e) { fail('presupuesto ' + (p.id || ''), e); }
            }
        } catch (e) { fail('presupuestos', e); }

        // 8) Recordatorios (tabla reminders)
        try {
            const rows = changedSince(await localStore('recordatorios'), since);
            for (const r of rows) {
                if (!r || !r.id) continue;
                try {
                    const cloudId = M.localIdToCloud(r.id);
                    if (isDeleted(r.deleted)) { await supabaseClient.deleteRecordatorio(cloudId); stats.recordatorios++; continue; }
                    const payload = M.toCloud('reminders', r, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertRecordatorio(payload);
                    stats.recordatorios++;
                } catch (e) { fail('recordatorio ' + (r.id || ''), e); }
            }
        } catch (e) { fail('recordatorios', e); }

        // 9) Gastos
        try {
            const rows = changedSince(await localStore('gastos'), since);
            for (const g of rows) {
                if (!g || !g.id) continue;
                try {
                    const cloudId = M.localIdToCloud(g.id);
                    if (isDeleted(g.deleted)) { await supabaseClient.deleteGasto(cloudId); stats.gastos++; continue; }
                    const payload = M.toCloud('gastos', g, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertGasto(payload);
                    stats.gastos++;
                } catch (e) { fail('gasto ' + (g.id || ''), e); }
            }
        } catch (e) { fail('gastos', e); }

        // 10) Ingresos (tabla ingresos)
        try {
            const rows = changedSince(await localStore('ingresos_extra'), since);
            for (const i of rows) {
                if (!i || !i.id) continue;
                try {
                    const cloudId = M.localIdToCloud(i.id);
                    if (isDeleted(i.deleted)) { await supabaseClient.deleteIngresoExtra(cloudId); stats.ingresosExtra++; continue; }
                    const payload = M.toCloud('ingresos', i, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertIngresoExtra(payload);
                    stats.ingresosExtra++;
                } catch (e) { fail('ingreso ' + (i.id || ''), e); }
            }
        } catch (e) { fail('ingresos', e); }

        // 11) Inventario (tabla stock_items)
        try {
            const rows = changedSince(await localStore('products'), since);
            for (const p of rows) {
                if (!p || !p.id) continue;
                try {
                    const cloudId = M.localIdToCloud(p.id);
                    if (isDeleted(p.deleted)) { await supabaseClient.deleteProduct(cloudId); stats.products++; continue; }
                    const payload = M.toCloud('stock_items', p, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertProduct(payload);
                    stats.products++;
                } catch (e) { fail('producto ' + (p.id || ''), e); }
            }
        } catch (e) { fail('products', e); }

        // 12) Movimientos de stock
        try {
            const rows = changedSince(await localStore('stock_movements'), since);
            for (const m of rows) {
                if (!m || !m.id) continue;
                try {
                    const cloudId = M.localIdToCloud(m.id);
                    if (isDeleted(m.deleted)) { await supabaseClient.deleteStockMovement(cloudId); stats.stockMovements++; continue; }
                    const payload = M.toCloud('stock_movements', m, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertStockMovement(payload);
                    stats.stockMovements++;
                } catch (e) { fail('mov_stock ' + (m.id || ''), e); }
            }
        } catch (e) { fail('stock_movements', e); }

        // 13) Citas
        try {
            const rows = changedSince(await localStore('citas'), since);
            for (const c of rows) {
                if (!c || !c.id) continue;
                try {
                    const cloudId = M.localIdToCloud(c.id);
                    if (isDeleted(c.deleted)) { await supabaseClient.deleteCita(cloudId); stats.citas++; continue; }
                    const payload = M.toCloud('citas', c, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertCita(payload);
                    stats.citas++;
                } catch (e) { fail('cita ' + (c.id || ''), e); }
            }
        } catch (e) { fail('citas', e); }

        // 14) Proveedores
        try {
            const rows = changedSince(await localStore('proveedores'), since);
            for (const p of rows) {
                if (!p || !p.id) continue;
                try {
                    const cloudId = M.localIdToCloud(p.id);
                    if (isDeleted(p.deleted)) { await supabaseClient.deleteProveedor(cloudId); stats.proveedores++; continue; }
                    const payload = M.toCloud('proveedores', p, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertProveedor(payload);
                    stats.proveedores++;
                } catch (e) { fail('proveedor ' + (p.id || ''), e); }
            }
        } catch (e) { fail('proveedores', e); }

        // 15) Caja sesiones
        try {
            const rows = changedSince(await localStore('caja_sessions'), since);
            for (const s of rows) {
                if (!s || !s.id) continue;
                try {
                    const cloudId = M.localIdToCloud(s.id);
                    if (isDeleted(s.deleted)) { await supabaseClient.deleteCajaSession(cloudId); stats.cajaSessions++; continue; }
                    const payload = M.toCloud('caja_sessions', s, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertCajaSession(payload);
                    stats.cajaSessions++;
                } catch (e) { fail('caja_sesion ' + (s.id || ''), e); }
            }
        } catch (e) { fail('caja_sessions', e); }

        // 16) Caja movimientos
        try {
            const rows = changedSince(await localStore('caja_movimientos'), since);
            for (const m of rows) {
                if (!m || !m.id) continue;
                try {
                    const cloudId = M.localIdToCloud(m.id);
                    if (isDeleted(m.deleted)) { await supabaseClient.deleteCajaMovimiento(cloudId); stats.cajaMovimientos++; continue; }
                    const payload = M.toCloud('caja_movimientos', m, ctx);
                    if (!payload) continue; // APERTURA/CIERRE no existen en Android
                    await supabaseClient.upsertCajaMovimiento(payload);
                    stats.cajaMovimientos++;
                } catch (e) { fail('caja_mov ' + (m.id || ''), e); }
            }
        } catch (e) { fail('caja_movimientos', e); }

        // 17) Periodos fiscales
        try {
            const rows = changedSince(await localStore('fiscal_periods'), since);
            for (const p of rows) {
                if (!p || !p.id) continue;
                try {
                    if (isDeleted(p.deleted)) { await supabaseClient.deleteFiscalPeriod(p.id); stats.fiscalPeriods++; continue; }
                    const payload = M.toCloud('fiscal_periods', p, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertFiscalPeriod(payload);
                    stats.fiscalPeriods++;
                } catch (e) { fail('fiscal_period ' + (p.id || ''), e); }
            }
        } catch (e) { fail('fiscal_periods', e); }

        // 17b) Inmovilizado / amortizaciones -> fiscal_periods tipo fixed_asset
        try {
            const allAssets = await localStore('fixed_assets').catch(() => []);
            const rows = changedSince(allAssets, since).filter(a => a && a.id && !a.synced);
            for (const a of rows) {
                try {
                    const payload = M.toCloud('fixed_assets', a, ctx);
                    if (!payload) continue;
                    if (isDeleted(a.deleted)) {
                        await supabaseClient.deleteFiscalPeriod(payload.id);
                        await db.addToStore('fixed_assets', { ...a, synced: true, ultima_modificacion: Date.now() });
                        stats.fixedAssets++;
                        continue;
                    }
                    await supabaseClient.upsertFiscalPeriod(payload);
                    await db.addToStore('fixed_assets', { ...a, synced: true, ultima_modificacion: Number(a.ultima_modificacion) || Date.now() });
                    stats.fixedAssets++;
                } catch (e) { fail('fixed_asset ' + (a.id || ''), e); }
            }
        } catch (e) { fail('fixed_assets', e); }

        // 18) Cierres fiscales (fiscal_closings -> fiscal_periods)
        try {
            const rows = changedSince(await localStore('fiscal_closings'), since);
            for (const c of rows) {
                if (!c || !c.id) continue;
                try {
                    if (isDeleted(c.deleted)) continue;
                    const payload = M.toCloud('fiscal_closings', c, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertFiscalPeriod(payload);
                    stats.fiscalClosings++;
                } catch (e) { fail('fiscal_closing ' + (c.id || ''), e); }
            }
        } catch (e) { fail('fiscal_closings', e); }

        // 19) Reservas de stock
        try {
            const rows = changedSince(await localStore('stock_reservations'), since);
            for (const r of rows) {
                if (!r || !r.id) continue;
                try {
                    const cloudId = M.localIdToCloud(r.id);
                    if (isDeleted(r.deleted)) { await supabaseClient.deleteStockReservation(cloudId); stats.stockReservations++; continue; }
                    const payload = M.toCloud('stock_reservations', r, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertStockReservation(payload);
                    stats.stockReservations++;
                } catch (e) { fail('stock_reservation ' + (r.id || ''), e); }
            }
        } catch (e) { fail('stock_reservations', e); }

        // 20) Eventos VeriFactu (insert-only en Android)
        try {
            const all = await db.getVerifactuEventos().catch(() => []);
            const rows = all.filter(e => {
                if (!e || !e.id || !e.hashEvento) return false;
                if (!since || since <= 0) return true;
                const raw = e.ultima_modificacion ?? e.ultimaModificacion;
                if (raw === undefined || raw === null || raw === '') return false;
                return (M.toMillis(raw) || 0) > since;
            });
            for (const ev of rows) {
                if (!ev || !ev.id || !ev.hashEvento) continue;
                try {
                    const payload = M.toCloud('eventos_facturacion', ev, ctx);
                    if (!payload) continue;
                    await supabaseClient.upsertEventoFacturacion(payload);
                    stats.eventosFacturacion++;
                } catch (e) { fail('evento_facturacion ' + (ev.id || ''), e); }
            }
        } catch (e) { fail('eventos_facturacion', e); }

        CONFLICT.active = false;
        this._maxPushedTs = CONFLICT.maxPushedTs || 0;
        stats.conflictos = CONFLICT.count;
        if (CONFLICT.minTs !== null) {
            // Bajar el punto de partida del pull para traer la versión remota ganadora
            this.lastSyncTimestamp = Math.min(this.lastSyncTimestamp || CONFLICT.minTs, Math.max(0, CONFLICT.minTs - 1));
        }

        return stats;
    };

    installConflictGuard();
})();
