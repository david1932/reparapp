/**
 * Sync Module - Sincronización bidireccional
 * Windows ↔ Cloud ↔ Android
 */

/**
 * Bidirectional status mapper delegates to shared module
 */
function cloudToLocalStatus(status) {
    return window.statusMapper.cloudToLocalStatus(status);
}

function localToCloudStatus(status) {
    return window.statusMapper.localToCloudStatus(status);
}

class SyncManager {
    constructor() {
        this.isSyncing = false;
        this.lastSyncTimestamp = 0;
    }

    /**
     * Inicializa el gestor de sincronización
     */
    async init() {
        // Cargar último timestamp de sincronización
        this.lastSyncTimestamp = await db.getConfig('last_sync') || 0;

        // Cargar configuración de Supabase si existe
        supabaseClient.loadConfiguration();
    }

    /**
     * Verifica si la sincronización está disponible
     */
    isAvailable() {
        return supabaseClient.checkConfiguration();
    }

    /**
     * Ejecuta sincronización completa bidireccional
     */
    async sync(forceFull = false, options = {}) {
        const silent = !!(options && options.silent);
        if (this.isSyncing) {
            return { success: false, message: 'Sincronización en progreso' };
        }

        if (!this.isAvailable()) {
            return { success: false, message: 'Supabase no configurado' };
        }

        if (forceFull) {
            this.lastSyncTimestamp = 0;
            await db.setConfig('last_sync', 0);
        }

        const syncStartedAt = Date.now();
        this.isSyncing = true;
        if (!silent) this.updateSyncUI(true);

        try {
            // Resolve license key and sucursal ID
            let licenseKey = '';
            try {
                if (window.supabaseClient?.getTenantKey) licenseKey = await window.supabaseClient.getTenantKey();
            } catch (_) {}
            if (!licenseKey && window.licenseManager && window.licenseManager.licenseData) {
                licenseKey = window.licenseManager.licenseData.licenseKey || '';
            }

            let sucursalId = await db.getConfig('sucursal_id');
            try {
                const selectedBranch = await db.getSelectedSucursalId();
                if (selectedBranch && selectedBranch !== 'all' && selectedBranch !== 'default') {
                    sucursalId = selectedBranch;
                }
            } catch (e) { /* mantener config */ }
            const LEGACY_BRANCH_IDS = ['161cfda2-f8d2-45cd-8744-08a88470a2e4', '24fe7c9c-4735-453e-9bb8-4a6540920a8b', '3855d9b8-f048-4fdb-8c0d-f660517fa2b6', 'ecf77f38-dcb8-456d-8bda-ce89d803625f', 'default'];
            if (!sucursalId || LEGACY_BRANCH_IDS.includes(sucursalId)) {
                try {
                    const sucursales = await supabaseClient.getSucursales(licenseKey);
                    if (sucursales && sucursales.length > 0) {
                        const central = sucursales.find(s => s.esCentral) || sucursales[0];
                        sucursalId = central.id;
                    } else {
                        sucursalId = 'df0e8586-0ee4-4f93-8f06-d3dd3fd1a29e';
                    }
                } catch (e) {
                    console.warn('Sync: No se pudo obtener sucursal, usando REPARALO central:', e);
                    sucursalId = 'df0e8586-0ee4-4f93-8f06-d3dd3fd1a29e';
                }
                await db.setConfig('sucursal_id', sucursalId);
            }

            // AUTO-REPAIR: Corregir formatos de fecha antes de sincronizar
            if (typeof app !== 'undefined' && app.progress) { app.progress.update(0, 'Reparando datos locales...'); app.progress.log('🔧 Reparando datos locales...', 'info'); }
            await this.repairLocalData();

            // Paso 1: Subir cambios locales (mismo orden que Android: push y después pull)
            if (typeof app !== 'undefined' && app.progress) { app.progress.update(5, 'Subiendo cambios locales...'); app.progress.log('⬆️ Subiendo cambios locales...', 'sync'); }
            const pushStats = await this.pushToServer(licenseKey, sucursalId);
            if (typeof app !== 'undefined' && app.progress) app.progress.log(`   📤 Subidos: ${this.formatStatsSummary(pushStats)}`, 'success');

            // Paso 2: Descargar cambios del servidor
            if (typeof app !== 'undefined' && app.progress) { app.progress.update(50, 'Descargando cambios del servidor...'); app.progress.log('⬇️ Descargando cambios del servidor...', 'sync'); }
            const pullStats = await this.pullFromServer(licenseKey, sucursalId);
            if (typeof app !== 'undefined' && app.progress) app.progress.log(`   📥 Descargados: ${this.formatStatsSummary(pullStats)}`, 'success');

            // Actualizar timestamp de última sincronización solo si no hubo errores al subir ni al bajar.
            // Se guarda la hora de INICIO (con 1s de margen), no la de fin: cualquier cambio o
            // borrado ocurrido mientras la sincronización estaba en curso quedará incluido en el siguiente push.
            if ((!pushStats || !pushStats.errors) && !this._lastPullHadErrors) {
                this.lastSyncTimestamp = Math.max(0, syncStartedAt - 1000, this._maxPushedTs || 0);
                await db.setConfig('last_sync', this.lastSyncTimestamp);
            } else {
                console.warn('[Sync] Push/Pull con errores; no se avanza last_sync para reintentar los cambios.');
            }

            this.isSyncing = false;
            if (!silent) this.updateSyncUI(false);
            this.updateLastSyncDisplay();

            const nonZero = (pullKey, pushKey, label) => {
                const pVal = pullStats[pullKey] || 0;
                const puVal = pushStats[pushKey] || 0;
                return (pVal || puVal) ? ` | ${label}: +${pVal}/${puVal}` : '';
            };
            const summary = `Clientes: +${pullStats.clientes}/${pushStats.clientes} | Repar: +${pullStats.reparaciones}/${pushStats.reparaciones} | Fact: +${pullStats.facturas}/${pushStats.facturas}`
                + nonZero('cajaSessions', 'cajaSessions', 'Caja')
                + nonZero('products', 'products', 'Stock')
                + nonZero('gastos', 'gastos', 'Gastos')
                + nonZero('ingresosExtra', 'ingresosExtra', 'IngExt')
                + nonZero('proveedores', 'proveedores', 'Prov')
                + nonZero('recordatorios', 'recordatorios', 'Rec')
                + nonZero('stockMovements', 'stockMovements', 'MovStk')
                + nonZero('presupuestos', 'presupuestos', 'Presup')
                + nonZero('citas', 'citas', 'Citas')
                + nonZero('users', 'users', 'Users')
                + nonZero('fiscalPeriods', 'fiscalPeriods', 'Fisc')
                + nonZero('stockReservations', 'stockReservations', 'ResStk')
                + (pushStats.errors > 0 ? ` | ⚠️ ${pushStats.errors} errores` : '');
            if (typeof app !== 'undefined' && app.progress) { app.progress.update(100, 'Sincronización completada'); }
            return {
                success: true,
                message: summary,
                summary,
                details: {
                    downloaded: pullStats,
                    uploaded: pushStats
                }
            };

        } catch (error) {
            console.error('Sync error:', error);
            this.isSyncing = false;
            if (!silent) this.updateSyncUI(false);
            return { success: false, message: `Error al sincronizar: ${error.message || error}` };
        }
    }

    formatStatsSummary(stats) {
        if (!stats) return 'Sin datos';
        const map = [
            ['clientes', '👥 Clientes'],
            ['reparaciones', '🛠️ Reparaciones'],
            ['reparacionItems', '🔩 Piezas'],
            ['facturas', '🧾 Facturas'],
            ['citas', '📅 Citas'],
            ['recordatorios', '⏰ Recordatorios'],
            ['products', '📦 Stock'],
            ['stockMovements', '📊 Mov.Stock'],
            ['stockReservations', '📌 Res.Stock'],
            ['cajaSessions', '💰 Ses.Caja'],
            ['cajaMovimientos', '💵 Mov.Caja'],
            ['gastos', '🧾 Gastos'],
            ['ingresosExtra', '💸 Ing.Extra'],
            ['proveedores', '🏢 Proveedores'],
            ['presupuestos', '📋 Presupuestos'],
            ['users', '👤 Usuarios'],
            ['fiscalPeriods', '📈 Fiscal']
        ];
        const parts = [];
        for (const [key, label] of map) {
            const count = stats[key] || 0;
            if (count > 0) {
                parts.push(`${label}: ${count}`);
            }
        }
        return parts.length > 0 ? parts.join(' | ') : 'Sin datos';
    }

    /**
     * Descarga cambios del servidor
     */
    async pullFromServer(licenseKey = '', sucursalId = '') {

        // Obtener datos modificados después de la última sincronización
        // NOTA: No filtramos por sucursal_id para asegurar que bajamos TODO el
        // data de esta licencia, incluyendo registros creados desde Android
        // que puedan tener sucursal_id = null
        const [serverClientes, serverReparaciones, serverFacturas, serverCajaSessions, serverCajaMovimientos,
               serverProducts, serverGastos, serverIngresosExtra, serverProveedores, serverRecordatorios,
               serverStockMovements, serverPresupuestos, serverCitas, serverReparacionItems,
                serverUsers, serverFiscalPeriods, serverStockReservations] = await Promise.all([
            supabaseClient.getClientesModifiedAfter(this.lastSyncTimestamp, licenseKey),
            supabaseClient.getReparacionesModifiedAfter(this.lastSyncTimestamp, licenseKey),
            supabaseClient.getFacturasModifiedAfter(this.lastSyncTimestamp, licenseKey),
            supabaseClient.getCajaSessionsModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getCajaMovimientosModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getProductsModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getGastosModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getIngresosExtraModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getProveedoresModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getRecordatoriosModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getStockMovementsModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getPresupuestosModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getCitasModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getReparacionItemsModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getUsersModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getFiscalPeriodsModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => []),
            supabaseClient.getStockReservationsModifiedAfter(this.lastSyncTimestamp, licenseKey).catch(() => [])
        ]);


        // Importar con resolución de conflictos
        await db.importFromServer(serverClientes, serverReparaciones, serverFacturas, serverCajaSessions, serverCajaMovimientos,
            serverProducts, serverGastos, serverIngresosExtra, serverProveedores, serverRecordatorios,
            serverStockMovements, serverPresupuestos, serverCitas, serverReparacionItems,
            serverUsers, serverFiscalPeriods, serverStockReservations);

        // ── Descargar fotos de Drive para reparaciones nuevas que tienen Drive IDs ──
        await this._syncDrivePhotos(serverReparaciones).catch(e => console.error('Drive photo sync after pull:', e));

        // ── Sincronizar checklists faltantes (Android añadió checklist sin cambiar ultima_modificacion) ──
        try {
            if (licenseKey) {
                console.log('Checklist: buscando checklists del servidor...');
                const checklistItems = await supabaseClient.request(
                    `reparaciones?select=id,checklist&licencia_key=eq.${encodeURIComponent(licenseKey)}`
                );
                console.log('Checklist: servidor devolvió', checklistItems?.length, 'reparaciones');
                if (Array.isArray(checklistItems) && checklistItems.length > 0) {
                    let imported = 0;
                    for (const item of checklistItems) {
                        if (!item.checklist || typeof item.checklist !== 'object' || !Object.keys(item.checklist).length) continue;
                        const local = await db.getReparacion(item.id);
                        if (!local) continue;
                        if (!local.checklist || typeof local.checklist !== 'object' || Object.keys(local.checklist).length === 0) {
                            const boolMap = {};
                            for (const [key, val] of Object.entries(item.checklist)) {
                                const enKey = (window.CHECKLIST_KEY_MAP && window.CHECKLIST_KEY_MAP[key]) || key;
                                boolMap[enKey] = val === 'OK' ? true : (val === 'FALLA' ? false : val);
                            }
                            local.checklist = boolMap;
                            await db.saveReparacionPreservingTimestamp(local);
                            imported++;
                        }
                    }
                    console.log('Checklist: importadas', imported, 'reparaciones');
                }
            }
        } catch (e) {
            console.warn('Error syncing checklists:', e);
        }

        // ONE-TIME MIGRATION: Asignar sucursal_id a registros que tienen NULL
        // (provenientes de Android o versiones anteriores sin soporte multisucursal)
        try {
            if (licenseKey && sucursalId && this.lastSyncTimestamp === 0) {
                console.log('Sync: Asignando sucursal_id a registros huérfanos (sin sucursal)...');

                // Clientes sin sucursal
                const clientesOrphan = await supabaseClient.request(
                    `clientes?licencia_key=eq.${licenseKey}&sucursal_id=is.null&select=id`
                );
                if (clientesOrphan && clientesOrphan.length > 0) {
                    const ids = clientesOrphan.map(c => c.id);
                    console.log(`Sync: Reparando ${ids.length} clientes sin sucursal`);
                    await supabaseClient.request(`clientes?id=in.(${ids.join(',')})`, {
                        method: 'PATCH',
                        headers: { 'Prefer': 'return=minimal' },
                        body: JSON.stringify({ sucursal_id: sucursalId, ultima_modificacion: Date.now() })
                    });
                }

                // Reparaciones sin sucursal
                const reparacionesOrphan = await supabaseClient.request(
                    `reparaciones?licencia_key=eq.${licenseKey}&sucursal_id=is.null&select=id`
                );
                if (reparacionesOrphan && reparacionesOrphan.length > 0) {
                    const ids = reparacionesOrphan.map(r => r.id);
                    console.log(`Sync: Reparando ${ids.length} reparaciones sin sucursal`);
                    await supabaseClient.request(`reparaciones?id=in.(${ids.join(',')})`, {
                        method: 'PATCH',
                        headers: { 'Prefer': 'return=minimal' },
                        body: JSON.stringify({ sucursal_id: sucursalId, ultima_modificacion: Date.now() })
                    });
                }

                // Facturas sin sucursal
                const facturasOrphan = await supabaseClient.request(
                    `facturas?licencia_key=eq.${licenseKey}&sucursal_id=is.null&select=id`
                );
                if (facturasOrphan && facturasOrphan.length > 0) {
                    const ids = facturasOrphan.map(f => f.id);
                    console.log(`Sync: Reparando ${ids.length} facturas sin sucursal`);
                    await supabaseClient.request(`facturas?id=in.(${ids.join(',')})`, {
                        method: 'PATCH',
                        headers: { 'Prefer': 'return=minimal' },
                        body: JSON.stringify({ sucursal_id: sucursalId, ultima_modificacion: Date.now() })
                    });
                }

                // Productos sin sucursal
                try {
                    const productsOrphan = await supabaseClient.request(
                        `products?licencia_key=eq.${licenseKey}&sucursal_id=is.null&select=id`
                    );
                    if (productsOrphan && productsOrphan.length > 0) {
                        const ids = productsOrphan.map(p => p.id);
                        console.log(`Sync: Reparando ${ids.length} productos sin sucursal`);
                        await supabaseClient.request(`products?id=in.(${ids.join(',')})`, {
                            method: 'PATCH',
                            headers: { 'Prefer': 'return=minimal' },
                            body: JSON.stringify({ sucursal_id: sucursalId, ultima_modificacion: Date.now() })
                        });
                    }
                } catch (e) { console.warn('Sync: Error en migración sucursal_id para products:', e); }

                // Presupuestos sin sucursal
                try {
                    const presupuestosOrphan = await supabaseClient.request(
                        `presupuestos?licencia_key=eq.${licenseKey}&sucursal_id=is.null&select=id`
                    );
                    if (presupuestosOrphan && presupuestosOrphan.length > 0) {
                        const ids = presupuestosOrphan.map(p => p.id);
                        console.log(`Sync: Reparando ${ids.length} presupuestos sin sucursal`);
                        await supabaseClient.request(`presupuestos?id=in.(${ids.join(',')})`, {
                            method: 'PATCH',
                            headers: { 'Prefer': 'return=minimal' },
                            body: JSON.stringify({ sucursal_id: sucursalId, ultima_modificacion: Date.now() })
                        });
                    }
                } catch (e) { console.warn('Sync: Error en migración sucursal_id para presupuestos:', e); }

                // Citas sin sucursal
                try {
                    const citasOrphan = await supabaseClient.request(
                        `citas?licencia_key=eq.${licenseKey}&sucursal_id=is.null&select=id`
                    );
                    if (citasOrphan && citasOrphan.length > 0) {
                        const ids = citasOrphan.map(c => c.id);
                        console.log(`Sync: Reparando ${ids.length} citas sin sucursal`);
                        await supabaseClient.request(`citas?id=in.(${ids.join(',')})`, {
                            method: 'PATCH',
                            headers: { 'Prefer': 'return=minimal' },
                            body: JSON.stringify({ sucursal_id: sucursalId, ultima_modificacion: Date.now() })
                        });
                    }
                } catch (e) { console.warn('Sync: Error en migración sucursal_id para citas:', e); }

                // ReparacionItems sin sucursal
                try {
                    const riOrphan = await supabaseClient.request(
                        `reparacion_items?licencia_key=eq.${licenseKey}&sucursal_id=is.null&select=id`
                    );
                    if (riOrphan && riOrphan.length > 0) {
                        const ids = riOrphan.map(r => r.id);
                        console.log(`Sync: Reparando ${ids.length} reparacion_items sin sucursal`);
                        await supabaseClient.request(`reparacion_items?id=in.(${ids.join(',')})`, {
                            method: 'PATCH',
                            headers: { 'Prefer': 'return=minimal' },
                            body: JSON.stringify({ sucursal_id: sucursalId, ultima_modificacion: Date.now() })
                        });
                    }
                } catch (e) { console.warn('Sync: Error en migración sucursal_id para reparacion_items:', e); }

                // Gastos sin sucursal
                try {
                    const gastosOrphan = await supabaseClient.request(
                        `gastos?licencia_key=eq.${licenseKey}&sucursal_id=is.null&select=id`
                    );
                    if (gastosOrphan && gastosOrphan.length > 0) {
                        const ids = gastosOrphan.map(g => g.id);
                        console.log(`Sync: Reparando ${ids.length} gastos sin sucursal`);
                        await supabaseClient.request(`gastos?id=in.(${ids.join(',')})`, {
                            method: 'PATCH',
                            headers: { 'Prefer': 'return=minimal' },
                            body: JSON.stringify({ sucursal_id: sucursalId, ultima_modificacion: Date.now() })
                        });
                    }
                } catch (e) { console.warn('Sync: Error en migración sucursal_id para gastos:', e); }

                // Ingresos extra sin sucursal
                try {
                    const ingresosOrphan = await supabaseClient.request(
                        `ingresos_extra?licencia_key=eq.${licenseKey}&sucursal_id=is.null&select=id`
                    );
                    if (ingresosOrphan && ingresosOrphan.length > 0) {
                        const ids = ingresosOrphan.map(i => i.id);
                        console.log(`Sync: Reparando ${ids.length} ingresos_extra sin sucursal`);
                        await supabaseClient.request(`ingresos_extra?id=in.(${ids.join(',')})`, {
                            method: 'PATCH',
                            headers: { 'Prefer': 'return=minimal' },
                            body: JSON.stringify({ sucursal_id: sucursalId, ultima_modificacion: Date.now() })
                        });
                    }
                } catch (e) { console.warn('Sync: Error en migración sucursal_id para ingresos_extra:', e); }
            }
        } catch (e) {
            console.warn('Sync: Error en migración de sucursal_id (no crítico):', e);
        }

        // Descargar sucursales de la nube
        try {
            if (licenseKey) {
                const serverSucursales = await supabaseClient.getSucursales(licenseKey);
                console.log('Sync: Sucursales descargadas de la nube:', serverSucursales.length);
                const serverIds = new Set(serverSucursales.map(s => s.id));

                // Guardar/Actualizar locales
                for (const s of serverSucursales) {
                    const local = await db.getSucursal(s.id);
                    if (!local || local.nombre !== s.nombre || local.direccion !== s.direccion || local.telefono !== s.telefono) {
                        await db.saveSucursal({
                            id: s.id,
                            nombre: s.nombre,
                            direccion: s.direccion || '',
                            telefono: s.telefono || '',
                            tipo_via: s.tipo_via || (local && (local.tipo_via || local.tipoVia)) || '',
                            cp: s.cp || (local && local.cp) || '',
                            titular: s.titular || (local && local.titular) || '',
                            cif: s.cif || (local && local.cif) || '',
                            iae: s.iae || (local && local.iae) || '',
                            email: s.email || (local && local.email) || '',
                            esCentral: local ? local.esCentral : (s.id === 'default'),
                            deleted: 0
                        });
                    }
                }

                // Eliminar sucursales locales que no pertenecen a esta licencia (huérfanas)
                const localSucursales = await db.getAllActive('sucursales');
                for (const local of localSucursales) {
                    if (local.id !== 'default' && !serverIds.has(local.id) && local.ultima_modificacion <= this.lastSyncTimestamp) {
                        console.log(`Sync: Eliminando sucursal huérfana de otra licencia: ${local.nombre} (${local.id})`);
                        await new Promise((resolve, reject) => {
                            const transaction = db.db.transaction(['sucursales'], 'readwrite');
                            const store = transaction.objectStore('sucursales');
                            const request = store.delete(local.id);
                            request.onsuccess = () => resolve();
                            request.onerror = () => reject(request.error);
                        });
                    }
                }

                // Refrescar selector en barra lateral
                if (window.sucursalesUI) {
                    await window.sucursalesUI.renderBranchSwitcher();
                    await window.sucursalesUI.renderSucursalesList();
                }
            }
        } catch (e) {
            console.warn('Sync: Error al sincronizar sucursales:', e);
        }

        // Descargar fotos y firmas desde Google Drive si existen Drive IDs en reparaciones
        if (window.googleDriveManager?.isConnected() && serverReparaciones.length > 0) {
            this._syncDrivePhotos(serverReparaciones).catch(e => console.error('Drive media sync error:', e));
        }

        return {
            clientes: serverClientes.length,
            reparaciones: serverReparaciones.length,
            facturas: serverFacturas.length,
            cajaSessions: serverCajaSessions.length,
            cajaMovimientos: serverCajaMovimientos.length,
            products: serverProducts.length,
            gastos: serverGastos.length,
            ingresosExtra: serverIngresosExtra.length,
            proveedores: serverProveedores.length,
            recordatorios: serverRecordatorios.length,
            stockMovements: serverStockMovements.length,
            presupuestos: serverPresupuestos.length,
            citas: serverCitas.length,
            users: serverUsers.length,
            fiscalPeriods: serverFiscalPeriods.length,
            stockReservations: serverStockReservations.length
        };
    }

    /**
     * Sube cambios locales al servidor
     */
    /**
     * Sube cambios locales al servidor
     */
    async pushToServer(licenseKey = '', sucursalId = '') {

        // Obtener usuario actual para asegurar propiedad
        const user = await supabaseClient.getUser();
        const userId = user ? user.id : null;

        if (!userId) {
            return { clientes: 0, reparaciones: 0, facturas: 0, errors: 0, skipped: 0 };
        }

        // Subir sucursales locales
        try {
            const localSucursales = await db.getAllSucursales();
            let companyProfile = {};
            try {
                companyProfile = {
                    titular: await db.getConfig('company_legal_name') || '',
                    cif: await db.getConfig('company_dni') || '',
                    iae: await db.getConfig('company_iae_codes') || '',
                    email: await db.getConfig('company_email') || '',
                    direccion: await db.getConfig('company_address') || '',
                    tipo_via: await db.getConfig('company_tipo_via') || '',
                    cp: await db.getConfig('company_cp') || '',
                    telefono: await db.getConfig('company_phone') || ''
                };
            } catch (_) { /* sin perfil de empresa */ }
            const sucursalTasks = localSucursales.map(async (sucursal) => {
                try {
                    if (sucursal.deleted) {
                        await supabaseClient.deleteSucursal(sucursal.id);
                    } else {
                        const payload = {
                            id: sucursal.id,
                            nombre: sucursal.nombre,
                            direccion: sucursal.direccion || '',
                            telefono: sucursal.telefono || '',
                            licencia_key: licenseKey
                        };
                        if (sucursal.tipo_via || sucursal.tipoVia) payload.tipo_via = sucursal.tipo_via || sucursal.tipoVia;
                        if (sucursal.cp) payload.cp = sucursal.cp;
                        if (sucursal.titular) payload.titular = sucursal.titular;
                        if (sucursal.cif) payload.cif = sucursal.cif;
                        if (sucursal.iae) payload.iae = sucursal.iae;
                        if (sucursal.email) payload.email = sucursal.email;
                        if (sucursal.esCentral) {
                            if (!payload.direccion && companyProfile.direccion) payload.direccion = companyProfile.direccion;
                            if (!payload.telefono && companyProfile.telefono) payload.telefono = companyProfile.telefono;
                            if (!payload.tipo_via && companyProfile.tipo_via) payload.tipo_via = companyProfile.tipo_via;
                            if (!payload.cp && companyProfile.cp) payload.cp = companyProfile.cp;
                            if (!payload.titular && companyProfile.titular) payload.titular = companyProfile.titular;
                            if (!payload.cif && companyProfile.cif) payload.cif = companyProfile.cif;
                            if (!payload.iae && companyProfile.iae) payload.iae = companyProfile.iae;
                            if (!payload.email && companyProfile.email) payload.email = companyProfile.email;
                        }
                        await supabaseClient.upsertSucursal(payload);
                    }
                } catch (e) {
                    console.error('Sync: Error al subir sucursal:', e);
                }
            });
            await Promise.all(sucursalTasks);
        } catch (e) {
            console.warn('Sync: Error en subida de sucursales:', e);
        }

        // Obtener datos modificados localmente (incluye eliminados soft-delete)
        const [localClientes, localReparaciones, localFacturas, localCajaSessions, localCajaMovimientos,
               localProducts, localGastos, localIngresosExtra, localProveedores, localRecordatorios,
               localStockMovements, localPresupuestos, localCitas, localReparacionItems,
                localUsers, localFiscalPeriods, localStockReservations] = await Promise.all([
            db.getClientesModifiedAfter(this.lastSyncTimestamp),
            db.getReparacionesModifiedAfter(this.lastSyncTimestamp),
            db.getFacturasModifiedAfter(this.lastSyncTimestamp),
            db.getCajaSessionsModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getCajaMovimientosModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getProductsModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getGastosModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getIngresosExtraModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getProveedoresModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getRecordatoriosModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getStockMovementsModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getPresupuestosModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getCitasModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getReparacionItemsModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getUsersModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getFiscalPeriodsModifiedAfter(this.lastSyncTimestamp).catch(() => []),
            db.getStockReservationsModifiedAfter(this.lastSyncTimestamp).catch(() => [])
        ]);


        const stats = { clientes: 0, reparaciones: 0, facturas: 0, cajaSessions: 0, cajaMovimientos: 0,
            products: 0, gastos: 0, ingresosExtra: 0, proveedores: 0, recordatorios: 0,
            stockMovements: 0, presupuestos: 0, citas: 0, reparacionItems: 0,
            users: 0, fiscalPeriods: 0, stockReservations: 0,
            errors: 0, lastError: null, skipped: 0 };

        // Helper to capture error
        const captureError = (error) => {
            console.error(error);
            stats.errors++;
            if (!stats.lastError) stats.lastError = error.message || error.toString();
        };

        // Helper to validate UUID
        const isValidUUID = (id) => {
            const regex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
            return regex.test(id);
        };

        // Subir clientes
        const clientTasks = localClientes.map(async (cliente) => {
            try {
                if (!isValidUUID(cliente.id)) {
                    console.warn(`Skipping invalid client ID: ${cliente.id}`);
                    stats.skipped++;
                    return;
                }

                if (cliente.deleted) {
                    await supabaseClient.deleteCliente(cliente.id);
                } else {
                    let cBranch = cliente.sucursal_id || cliente.sucursalId;
                    if (!cBranch || LEGACY_BRANCH_IDS.includes(cBranch)) cBranch = sucursalId;

                    const payload = {
                        id: cliente.id,
                        nombre: cliente.nombre,
                        telefono: cliente.telefono || '',
                        email: cliente.email || '',
                        direccion: cliente.direccion || '',
                        notas: cliente.notas || '',
                        dni: cliente.dni || '',
                        sucursal_id: cBranch,
                        licencia_key: licenseKey,
                        // REVERT: Database expects BIGINT (numbers), not ISO Strings
                        fecha_creacion: (() => {
                            const parsed = cliente.fecha_creacion ? new Date(cliente.fecha_creacion).getTime() : Date.now();
                            return isNaN(parsed) ? Date.now() : parsed;
                        })(),
                        ultima_modificacion: Date.now()
                    };

                    // Push apellido, cp, poblacion, provincia as separate fields
                    if (cliente.apellido) payload.apellido = cliente.apellido;
                    if (cliente.cp) payload.cp = cliente.cp;
                    if (cliente.poblacion) payload.poblacion = cliente.poblacion;
                    if (cliente.provincia) payload.provincia = cliente.provincia;

                    // Merge Apellido into Nombre (fallback for older Supabase schema)
                    if (cliente.apellido && !payload.nombre.includes(cliente.apellido)) {
                        payload.nombre = `${payload.nombre} ${cliente.apellido}`.trim();
                    }

                    // Merge DNI into Nombre (fallback for older Supabase schema)
                    if (cliente.dni && !payload.nombre.includes(cliente.dni)) {
                        payload.nombre = `${payload.nombre} (DNI:${cliente.dni})`;
                    }

                    // Merge CP/City into Address (fallback for older Supabase schema)
                    let extraAddress = [];
                    if (cliente.cp) extraAddress.push(`CP:${cliente.cp}`);
                    if (cliente.poblacion) extraAddress.push(cliente.poblacion);
                    if (cliente.provincia) extraAddress.push(cliente.provincia);

                    if (extraAddress.length > 0) {
                        const extraStr = extraAddress.join(', ');
                        if (!payload.direccion.includes(extraStr)) {
                            payload.direccion = payload.direccion ? `${payload.direccion}, ${extraStr}` : extraStr;
                        }
                    }

                    await supabaseClient.upsertCliente(payload);
                }
                stats.clientes++;
            } catch (error) {
                captureError(error);
            }
        });
        await Promise.all(clientTasks);

        // Subir reparaciones
        const repairTasks = localReparaciones.map(async (reparacion) => {
            try {
                if (!isValidUUID(reparacion.id) || (reparacion.cliente_id && !isValidUUID(reparacion.cliente_id))) {
                    stats.skipped++;
                    return;
                }

                if (reparacion.deleted) {
                    await supabaseClient.deleteReparacion(reparacion.id);
                } else {
                    let rBranch = reparacion.sucursal_id || reparacion.sucursalId;
                    if (!rBranch || LEGACY_BRANCH_IDS.includes(rBranch)) rBranch = sucursalId;

                    const cleanPayload = {
                        id: reparacion.id,
                        cliente_id: reparacion.cliente_id || reparacion.clientId,
                        problema: reparacion.problema || reparacion.descripcion || 'Sin descripción',
                        estado: localToCloudStatus(reparacion.estado || 'pendiente'),
                        precio: reparacion.precio || reparacion.coste || 0,
                        precio_final: reparacion.precio_final || null,
                        sucursal_id: rBranch,
                        licencia_key: licenseKey,
                        fecha_creacion: (() => {
                            const parsed = new Date(reparacion.fecha_creacion || reparacion.fechaCreacion || Date.now()).getTime();
                            return isNaN(parsed) ? Date.now() : parsed;
                        })(),
                        ultima_modificacion: Date.now(),
                        dispositivo: reparacion.dispositivo || reparacion.tipoDispositivo || reparacion.tipo || 'otros',
                        notas: reparacion.notas || '',
                        contrasena: reparacion.contrasena || reparacion.pin || ''
                    };
                    if (reparacion.marca) cleanPayload.marca = reparacion.marca;
                    if (reparacion.modelo) cleanPayload.modelo = reparacion.modelo;
                    
                    const imeiVal = reparacion.imei || reparacion.imei_serial || null;
                    if (imeiVal) {
                        cleanPayload.imei = imeiVal;
                        cleanPayload.imei_serial = imeiVal;
                    }

                    if (reparacion.solucion) cleanPayload.solucion = reparacion.solucion;

                    if (reparacion.garantia_meses !== undefined) {
                        cleanPayload.garantia_meses = parseInt(reparacion.garantia_meses) || null;
                    } else if (reparacion.garantia !== undefined) {
                        cleanPayload.garantia_meses = parseInt(reparacion.garantia) || null;
                    }

                    if (reparacion.fecha_entrega) {
                        try {
                            const d = new Date(reparacion.fecha_entrega);
                            if (!isNaN(d.getTime())) cleanPayload.fecha_entrega = d.getTime();
                        } catch (e) {}
                    }

                    if (reparacion.fecha_estimada) {
                        try {
                            const d = new Date(reparacion.fecha_estimada);
                            if (!isNaN(d.getTime())) cleanPayload.fecha_estimada = d.getTime();
                        } catch (e) { }
                    }

                    if (reparacion.fecha_fin_garantia) {
                        try {
                            const d = new Date(reparacion.fecha_fin_garantia);
                            if (!isNaN(d.getTime())) cleanPayload.fecha_fin_garantia = d.getTime();
                        } catch (e) {}
                    }

                    if (reparacion.checklist) {
                        // Convert boolean checklist to OK/FALLA format and English keys to Spanish for Android
                        const revMap = window.REV_CHECKLIST_KEY_MAP || {};
                        const diagMap = {};
                        for (const [key, val] of Object.entries(reparacion.checklist)) {
                            const esKey = revMap[key] || key;
                            diagMap[esKey] = val === true ? 'OK' : (val === false ? 'FALLA' : String(val));
                        }
                        cleanPayload.checklist = diagMap;
                    }
                    if (reparacion.parts) cleanPayload.parts = reparacion.parts;

                    // Sync repair items (componentes / piezas)
                    const items = reparacion.items || reparacion.componentes || reparacion.piezas;
                    if (Array.isArray(items) && items.length > 0) {
                        cleanPayload.items = items;
                        cleanPayload.componentes = items;
                        cleanPayload.piezas = items;
                    }

                    // LITE SYNC: Sincronizar fotos para que el cliente las vea en la web
                    if (reparacion.photos && reparacion.photos.length > 0) {
                        const dataURLs = reparacion.photos.filter(p => typeof p === 'string' && p.startsWith('data:'));
                        if (dataURLs.length > 0) {
                            cleanPayload.photos = dataURLs.slice(0, 3);
                        }
                    }

                    const feSig = reparacion.firmaEntrada || reparacion.firma_entrada;
                    const frSig = reparacion.firmaRecogida || reparacion.firma_recogida;
                    const mainSig = reparacion.signature || frSig || feSig;
                    if (mainSig) cleanPayload.signature = mainSig;
                    if (feSig) {
                        cleanPayload.firma_entrada = feSig;
                        cleanPayload.firmaEntrada = feSig;
                    }
                    if (frSig) {
                        cleanPayload.firma_recogida = frSig;
                        cleanPayload.firmaRecogida = frSig;
                    }

                    if (reparacion.signatureStrokes) cleanPayload.signatureStrokes = reparacion.signatureStrokes;
                    if (reparacion.signatureStrokesEntry) cleanPayload.signatureStrokesEntry = reparacion.signatureStrokesEntry;
                    if (reparacion.signatureStrokesPickup) cleanPayload.signatureStrokesPickup = reparacion.signatureStrokesPickup;

                    // ── Campos Google Drive ──
                    if (reparacion.fotosDriveIds?.length) cleanPayload.fotos_drive_ids = reparacion.fotosDriveIds;
                    if (reparacion.driveFolderId) cleanPayload.drive_folder_id = reparacion.driveFolderId;
                    if (reparacion.driveSyncStatus) cleanPayload.drive_sync_status = reparacion.driveSyncStatus;
                    if (reparacion.firmaEntradaDriveId) cleanPayload.firma_entrada_drive_id = reparacion.firmaEntradaDriveId;
                    if (reparacion.firmaRecogidaDriveId) cleanPayload.firma_recogida_drive_id = reparacion.firmaRecogidaDriveId;

                    await supabaseClient.upsertReparacion(cleanPayload);
                }
                stats.reparaciones++;
            } catch (error) {
                captureError(error);
            }
        });
        await Promise.all(repairTasks);

        // Subir facturas
        const invoiceTasks = localFacturas.map(async (factura) => {
            try {
                if (!isValidUUID(factura.id) || (factura.cliente_id && !isValidUUID(factura.cliente_id))) {
                    stats.skipped++;
                    return;
                }

                if (factura.deleted) {
                    await supabaseClient.deleteFactura(factura.id);
                } else {
                    let fBranch = factura.sucursal_id || factura.sucursalId;
                    if (!fBranch || LEGACY_BRANCH_IDS.includes(fBranch)) fBranch = sucursalId;

                    const payload = { 
                        ...factura,
                        sucursal_id: fBranch,
                        licencia_key: licenseKey
                    };
                    delete payload.user_id;

                    // Usar POST con Prefer resolution=merge-duplicates para upsert
                    await supabaseClient.request('facturas', {
                        method: 'POST',
                        headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                        body: JSON.stringify(payload)
                    });
                }
                stats.facturas++;
            } catch (error) {
                captureError(error);
            }
        });
        await Promise.all(invoiceTasks);

        // Subir sesiones de caja
        for (const s of localCajaSessions) {
            try {
                if (s.deleted) {
                    await supabaseClient.deleteCajaSession(s.id);
                } else {
                    await supabaseClient.upsertCajaSession({
                        ...s,
                        sucursalId: s.sucursalId || sucursalId,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.cajaSessions++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir movimientos de caja
        for (const m of localCajaMovimientos) {
            try {
                if (m.deleted) {
                    await supabaseClient.deleteCajaMovimiento(m.id);
                } else {
                    await supabaseClient.upsertCajaMovimiento({
                        ...m,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.cajaMovimientos++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir productos (stock)
        for (const p of localProducts) {
            try {
                if (p.deleted) {
                    await supabaseClient.deleteProduct(p.id);
                } else {
                    await supabaseClient.upsertProduct({
                        id: p.id,
                        nombre: p.nombre || p.name || '',
                        descripcion: p.descripcion || p.description || '',
                        categoria: p.categoria || p.category || '',
                        subcategoria: p.subcategoria || p.subCategory || '',
                        precio_venta: Number(p.precio_venta || p.precio || p.price || 0),
                        precio_compra: Number(p.precio_compra || p.precioCompra || p.cost || 0),
                        cantidad: Number(p.cantidad || p.stock || 0),
                        stock_minimo: Number(p.stock_minimo || p.stockMinimo || p.minStock || 0),
                        barcode: p.barcode || p.codigoBarras || p.sku || '',
                        es_servicio: Boolean(p.es_servicio || p.type === 'service'),
                        proveedor_id: p.proveedor_id || p.proveedorId || p.supplier || '',
                        sucursal_id: sucursalId,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.products++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir gastos
        for (const g of localGastos) {
            try {
                if (!isValidUUID(g.id)) {
                    const newId = crypto.randomUUID();
                    console.warn(`Migrating gasto ID from ${g.id} to ${newId}`);
                    g.id = newId;
                    g.ultima_modificacion = Date.now();
                    await db.addToStore('gastos', g);
                }
                if (g.deleted) {
                    await supabaseClient.deleteGasto(g.id);
                } else {
                    await supabaseClient.upsertGasto({
                        ...g,
                        sucursal_id: sucursalId,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.gastos++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir ingresos extra
        for (const i of localIngresosExtra) {
            try {
                if (!isValidUUID(i.id)) {
                    const newId = crypto.randomUUID();
                    console.warn(`Migrating ingreso ID from ${i.id} to ${newId}`);
                    i.id = newId;
                    i.ultima_modificacion = Date.now();
                    await db.addToStore('ingresos_extra', i);
                }
                if (i.deleted) {
                    await supabaseClient.deleteIngresoExtra(i.id);
                } else {
                    await supabaseClient.upsertIngresoExtra({
                        ...i,
                        sucursal_id: sucursalId,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.ingresosExtra++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir proveedores
        for (const p of localProveedores) {
            try {
                if (p.deleted) {
                    await supabaseClient.deleteProveedor(p.id);
                } else {
                    await supabaseClient.upsertProveedor({
                        ...p,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.proveedores++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir recordatorios
        for (const r of localRecordatorios) {
            try {
                if (r.deleted) {
                    await supabaseClient.deleteRecordatorio(r.id);
                } else {
                    await supabaseClient.upsertRecordatorio({
                        ...r,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.recordatorios++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir movimientos de stock
        for (const m of localStockMovements) {
            try {
                if (m.deleted) {
                    await supabaseClient.deleteStockMovement(m.id);
                } else {
                    await supabaseClient.upsertStockMovement({
                        ...m,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.stockMovements++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir presupuestos
        for (const p of localPresupuestos) {
            try {
                if (p.deleted) {
                    await supabaseClient.deletePresupuesto(p.id);
                } else {
                    await supabaseClient.upsertPresupuesto({
                        ...p,
                        sucursal_id: sucursalId,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.presupuestos++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir citas
        for (const c of localCitas) {
            try {
                if (c.deleted) {
                    await supabaseClient.deleteCita(c.id);
                } else {
                    await supabaseClient.upsertCita({
                        ...c,
                        sucursal_id: sucursalId,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.citas++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir reparacionItems
        for (const item of localReparacionItems) {
            try {
                if (item.deleted) {
                    await supabaseClient.deleteReparacionItem(item.id);
                } else {
                    await supabaseClient.upsertReparacionItem({
                        ...item,
                        sucursal_id: sucursalId,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.reparacionItems++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir usuarios (staff)
        for (const u of localUsers) {
            try {
                if (u.deleted) {
                    await supabaseClient.deleteUser(u.id);
                } else {
                    await supabaseClient.upsertUser({
                        ...u,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.users++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir periodos fiscales (carry-forward)
        for (const p of localFiscalPeriods) {
            try {
                if (p.deleted) {
                    await supabaseClient.deleteFiscalPeriod(p.id);
                } else {
                    await supabaseClient.upsertFiscalPeriod({
                        ...p,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.fiscalPeriods++;
            } catch (error) {
                captureError(error);
            }
        }

        // Subir reservas de stock
        for (const r of localStockReservations) {
            try {
                if (r.deleted) {
                    await supabaseClient.deleteStockReservation(r.id);
                } else {
                    await supabaseClient.upsertStockReservation({
                        ...r,
                        licencia_key: licenseKey,
                        ultima_modificacion: Date.now()
                    });
                }
                stats.stockReservations++;
            } catch (error) {
                captureError(error);
            }
        }

        return stats;
    }

    /**
     * Actualiza la UI del botón de sync
     */
    updateSyncUI(syncing) {
        // Desktop Button
        const btnSync = document.getElementById('btn-sync');
        if (btnSync) {
            if (syncing) {
                btnSync.classList.add('syncing');
                btnSync.querySelector('span').textContent = 'Sincronizando...';
            } else {
                btnSync.classList.remove('syncing');
                btnSync.querySelector('span').textContent = 'Sincronizar';
            }
        }

        // Mobile Button
        const btnSyncMobile = document.getElementById('btn-sync-mobile');
        if (btnSyncMobile) {
            if (syncing) {
                btnSyncMobile.classList.add('syncing');
                if (window.app && window.app.showToast) window.app.showToast('Sincronizando...', 'info');
            } else {
                btnSyncMobile.classList.remove('syncing');
            }
        }

        // Dashboard toolbar button
        const btnSyncDashboard = document.getElementById('btn-sync-dashboard');
        if (btnSyncDashboard) {
            if (syncing) {
                btnSyncDashboard.classList.add('syncing');
                const span = btnSyncDashboard.querySelector('span');
                if (span) span.textContent = 'Sincronizando...';
            } else {
                btnSyncDashboard.classList.remove('syncing');
                const span = btnSyncDashboard.querySelector('span');
                if (span) span.textContent = 'Sincronizar';
            }
        }
    }

    /**
     * Actualiza el display de última sincronización
     */
    updateLastSyncDisplay() {
        const syncStatus = document.getElementById('sync-status');
        if (syncStatus) {
            if (this.lastSyncTimestamp > 0) {
                const date = new Date(this.lastSyncTimestamp);
                syncStatus.textContent = `Última: ${date.toLocaleTimeString()}`;
            } else {
                syncStatus.textContent = 'Sin sincronizar';
            }
        }
    }

    /**
     * Configura Supabase y prueba la conexión
     */
    async configureAndTest(url, anonKey) {
        supabaseClient.configure(url, anonKey);
        const result = await supabaseClient.testConnection();

        if (result.success) {
            // Guardar configuración
            localStorage.setItem('supabase_url', url);
            localStorage.setItem('supabase_key', anonKey);
        }

        return result;
    }

    /**
     * REPARACIÓN DE DATOS (Data Doctor Integrado)
     * Corrige formatos de fecha (String -> Number) antes de subir
     */
    async repairLocalData() {
        console.log('👨‍⚕️ Ejecutando Doctor de Datos previo al sync...');
        try {
            const reparaciones = await db.getAllReparaciones();
            let fixedCount = 0;

            for (const r of reparaciones) {
                let modified = false;

                // Corregir fecha_creacion
                if (typeof r.fecha_creacion === 'string') {
                    r.fecha_creacion = new Date(r.fecha_creacion).getTime();
                    modified = true;
                }

                // Corregir ultima_modificacion
                if (typeof r.ultima_modificacion === 'string') {
                    r.ultima_modificacion = new Date(r.ultima_modificacion).getTime();
                    modified = true;
                }

                // Corregir estado (mayúsculas o legacy a minúsculas estándar local)
                const localState = cloudToLocalStatus(r.estado);
                if (r.estado !== localState) {
                    r.estado = localState;
                    modified = true;
                }

                // Normalize items/componentes/piezas so all are available locally
                const itemsVal = r.items || r.componentes || r.piezas;
                if (Array.isArray(itemsVal) && itemsVal.length > 0) {
                    if (!r.items || !r.componentes || !r.piezas) {
                        r.items = itemsVal;
                        r.componentes = itemsVal;
                        r.piezas = itemsVal;
                        modified = true;
                    }
                }

                // Filter out non-dataURL photos (Android file paths won't render)
                if (Array.isArray(r.photos) && r.photos.some(p => typeof p === 'string' && !p.startsWith('data:'))) {
                    r.photos = r.photos.filter(p => typeof p === 'string' && p.startsWith('data:'));
                    modified = true;
                }

                // Normalizar firmas (firma_entrada/firmaEntrada y firma_recogida/firmaRecogida)
                const isDelivered = ['listo', 'entregado'].includes(r.estado);
                const sigRaw = r.signature || r.signature_url || r.firma_url;
                const feSig = r.firmaEntrada || r.firma_entrada || (!isDelivered ? sigRaw : null);
                if (feSig && (r.firmaEntrada !== feSig || r.firma_entrada !== feSig)) {
                    r.firmaEntrada = feSig;
                    r.firma_entrada = feSig;
                    modified = true;
                }
                const frSig = r.firmaRecogida || r.firma_recogida || (isDelivered ? sigRaw : null);
                if (frSig && (r.firmaRecogida !== frSig || r.firma_recogida !== frSig)) {
                    r.firmaRecogida = frSig;
                    r.firma_recogida = frSig;
                    modified = true;
                }

                if (modified) {
                    // Save local sanitizations preserving timestamp to avoid feedback loops
                    await db.saveReparacionPreservingTimestamp(r);
                    fixedCount++;
                }
            }
            if (fixedCount > 0) {
                console.log(`✅ Doctor: ${fixedCount} reparaciones corregidas.`);
                // Show a small toast if repairs were made
                if (window.app && window.app.showToast) {
                    window.app.showToast(`Datos corregidos: ${fixedCount}`, 'info');
                }
            }
        } catch (e) {
            console.error('Error en Data Doctor:', e);
        }
    }

    /**
     * CLEANUP: Política de retención (10 días)
     * Elimina de la nube las reparaciones entregadas hace más de 10 días
     * para ahorrar espacio y privacidad. Mantiene copia local.
     */
    async cleanupOldData() {
        console.log('🧹 Ejecutando limpieza de nube (Retention Policy)...');
        try {
            const reparaciones = await db.getAllReparaciones();
            const RETENTION_DAYS = 7;
            const cutoffDate = Date.now() - (RETENTION_DAYS * 24 * 60 * 60 * 1000);

            let deletedCount = 0;

            // Agrupar IDs para borrar
            const idsToDelete = [];

            for (const r of reparaciones) {
                // Criterio: Entregada Y (Fecha Entrega o Creación > 10 días)
                // Priorizamos fecha_creacion porque ultima_modificacion cambia al sincronizar
                const dateVal = r.fecha_creacion || r.ultima_modificacion;
                const localState = cloudToLocalStatus(r.estado);
                if ((localState === 'entregada' || localState === 'entregado') && dateVal < cutoffDate) {
                    idsToDelete.push(r.id);
                }
            }

            if (idsToDelete.length > 0) {
                console.log(`🧹 Encontradas ${idsToDelete.length} reparaciones caducadas para borrar de la nube.`);

                // Borrar en lotes (batch) si es posible, o uno a uno
                // Supabase permite IN filter para deletes massivos: DELETE FROM reparaciones WHERE id IN (...)
                // Haremos uno a uno por seguridad de la librería actual o pequeño batch

                // Borrar en paralelo para mayor velocidad
                const deletePromises = idsToDelete.map(async (id) => {
                    try {
                        await supabaseClient.deleteReparacion(id);
                        return true;
                    } catch (e) {
                        console.warn(`Error borrando reparación caducada ${id}:`, e);
                        return false;
                    }
                });

                const results = await Promise.all(deletePromises);
                deletedCount = results.filter(r => r).length;
            }

            if (deletedCount > 0) {
                console.log(`✅ Limpieza: ${deletedCount} reparaciones eliminadas de la nube.`);
            }
        } catch (e) {
            console.error('Error en Cloud Cleanup:', e);
        }
    }

    /**
     * TEST: Verificar Política de Retención
     */
    async testRetentionPolicy() {
        if (!confirm('Se va a crear una reparación de prueba con fecha antigua (20 días) y se intentará borrar automáticamente. ¿Continuar?')) return;

        try {
            const clients = await db.getAllClientes();
            if (!clients || clients.length === 0) {
                alert('Ve a Ajustes > Sincronización: Crea un cliente primero.');
                return;
            }
            // 0. Ensure Client Exists in Cloud (Fix 409 Error)
            const client = clients[0];

            // Resolve license key and sucursal ID
            let licenseKey = '';
            try {
                if (window.supabaseClient?.getTenantKey) licenseKey = await window.supabaseClient.getTenantKey();
            } catch (_) {}
            if (!licenseKey && window.licenseManager && window.licenseManager.licenseData) {
                licenseKey = window.licenseManager.licenseData.licenseKey || '';
            }
            const sucursalId = await db.getConfig('sucursal_id') || 'default';

            const clientPayload = {
                id: client.id,
                nombre: (client.nombre || '') + (client.apellido ? ' ' + client.apellido : ''),
                telefono: client.telefono || '',
                email: client.email || '',
                direccion: client.direccion || '',
                notas: client.notas || '',
                dni: client.dni || '',
                sucursal_id: sucursalId,
                licencia_key: licenseKey,
                fecha_creacion: typeof client.fecha_creacion === 'string' ? new Date(client.fecha_creacion).getTime() : (client.fecha_creacion || Date.now()),
                ultima_modificacion: Date.now()
            };
            await supabaseClient.upsertCliente(clientPayload);

            // 1. Mock Repair with VALID UUID (Supabase requires UUID)
            const oldId = crypto.randomUUID();
            const daysAgo = 20;
            const pastDate = Date.now() - (daysAgo * 24 * 60 * 60 * 1000);

            const oldRepair = {
                id: oldId,
                cliente_id: client.id,
                descripcion: 'Test Retention Policy',
                estado: 'entregada',
                fecha_creacion: pastDate,
                ultima_modificacion: pastDate,
                precio: 0, precio_final: 0
            };

            await db.saveReparacion(oldRepair);

            // Forzar fechas antiguas después del save (por si db.save las sobreescribe)
            const forceOld = await db.getReparacion(oldId);
            forceOld.fecha_creacion = pastDate;
            forceOld.ultima_modificacion = pastDate;
            await db.saveReparacion(forceOld);

            // 2. Upload to Cloud
            const repairPayload = { ...forceOld };
            delete repairPayload.precio; delete repairPayload.precio_final;
            repairPayload.licencia_key = licenseKey;
            repairPayload.sucursal_id = sucursalId;
            await supabaseClient.upsertReparacion(repairPayload);

            // 3. Run Cleanup
            alert(`✅ Prueba subida.\nID: ${oldId}\n\nEjecutando limpieza...`);
            await this.cleanupOldData();

            // 4. Verify
            const check = await supabaseClient.getReparacion(oldId);
            await db.deleteReparacion(oldId); // Cleanup local

            if (!check) {
                alert('🎉 ¡ÉXITO! La reparación se borró de la nube.\n\nLa política de 10 días funciona correctamente.');
            } else {
                alert('❌ FALLO: Sigue en la nube.\n\nRevisa si la sección de Ajustes > Sincronización tiene errores.');
            }

        } catch (e) {
            alert('Error: ' + (e.message || JSON.stringify(e)));
            console.error(e);
        }
    }

    async _syncDrivePhotos(serverReparaciones) {
        if (!window.googleDriveManager || !serverReparaciones?.length) return;
        if (!window.googleDriveManager.accessToken && !window.googleDriveManager.refreshToken) return;
        if (!await window.googleDriveManager.ensureToken()) return;
        const total = serverReparaciones.length;
        let idx = 0;
        for (const serverRep of serverReparaciones) {
            idx++;
            try {
                const local = await db.getReparacion(serverRep.id);
                if (!local) continue;
                let needsSave = false;

                // Descargar fotos que falten en la caché local alineada con fotosDriveIds
                let rawIds = serverRep.fotos_drive_ids ?? serverRep.fotosDriveIds ?? null;
                if (typeof rawIds === 'string') try { rawIds = JSON.parse(rawIds); } catch (e) { rawIds = []; }
                const driveIds = Array.isArray(rawIds) ? rawIds : [];
                if (driveIds.length > 0) {
                    const currentPhotos = Array.isArray(local.photos) ? local.photos.slice() : [];
                    if (currentPhotos.length !== driveIds.length) {
                        const localIds = Array.isArray(local.fotosDriveIds) ? local.fotosDriveIds : [];
                        const byId = new Map();
                        if (localIds.length === currentPhotos.length) {
                            localIds.forEach((id, i) => { if (id && currentPhotos[i]) byId.set(String(id), currentPhotos[i]); });
                        }
                        local.photos = driveIds.map((id, i) => byId.get(String(id)) || currentPhotos[i] || null);
                        needsSave = true;
                    }
                    const missingIdx = [];
                    driveIds.forEach((id, i) => { if (id && !local.photos[i]) missingIdx.push(i); });
                    if (missingIdx.length) {
                        try {
                            const downloaded = await window.googleDriveManager.downloadRepairPhotosFromDrive(missingIdx.map(i => String(driveIds[i])));
                            let added = 0;
                            downloaded.forEach((p, k) => {
                                if (p) { const i = missingIdx[k]; if (i !== undefined) { local.photos[i] = p; added++; } }
                            });
                            if (added > 0) {
                                needsSave = true;
                                console.log(`Drive: ${added} foto(s) descargadas para ${serverRep.id}`);
                            }
                        } catch (e) { console.error(`Drive: error fotos ${serverRep.id}:`, e); }
                    }
                }

                // Descargar firmas si hay Drive IDs pero no firma local
                const firmaEntradaId = serverRep.firma_entrada_drive_id || serverRep.firmaEntradaDriveId;
                const firmaRecogidaId = serverRep.firma_recogida_drive_id || serverRep.firmaRecogidaDriveId;
                if (firmaEntradaId && (!local.firmaEntrada && !local.firma_entrada)) {
                    try {
                        const base64 = await window.googleDriveManager.downloadSignatureAsBase64(firmaEntradaId);
                        if (base64) {
                            local.firmaEntrada = base64;
                            local.firma_entrada = base64;
                            needsSave = true;
                            console.log(`Drive: firma entrada descargada para ${serverRep.id}`);
                        }
                    } catch (e) { console.error(`Drive: error firma entrada ${serverRep.id}:`, e); }
                }
                if (firmaRecogidaId && (!local.firmaRecogida && !local.firma_recogida)) {
                    try {
                        const base64 = await window.googleDriveManager.downloadSignatureAsBase64(firmaRecogidaId);
                        if (base64) {
                            local.firmaRecogida = base64;
                            local.firma_recogida = base64;
                            needsSave = true;
                            console.log(`Drive: firma recogida descargada para ${serverRep.id}`);
                        }
                    } catch (e) { console.error(`Drive: error firma recogida ${serverRep.id}:`, e); }
                }

                if (needsSave) {
                    if (typeof db.saveReparacionPreservingTimestamp === 'function') {
                        await db.saveReparacionPreservingTimestamp(local);
                    } else {
                        await db.saveReparacion(local);
                    }
                }
            } catch (e) {
                console.error(`Drive: error en sync para ${serverRep.id}:`, e);
            }
        }
    }
}

// Instancia global explícita
window.syncManager = new SyncManager();
