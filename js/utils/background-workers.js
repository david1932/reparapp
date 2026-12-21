/**
 * BackgroundWorkers — Paridad Android WorkManager (Windows/Electron renderer):
 *  - ReminderWorker: cada hora, purga recordatorios enviados >7 días y notifica pendientes.
 *  - StockWorker: cada 6 horas, alerta de artículos bajo mínimo.
 *  - FiscalAlertWorker: cada 24 horas, avisos de obligaciones fiscales próximas (0..3 días).
 *  - DriveMigrationWorker: migra fotos/firmas pendientes a Drive (carpeta visible).
 *  - VerifactuBackfillWorker: genera eventos LEGACY/hash encadenado para facturas históricas.
 * Usa notificaciones nativas de Electron (Notification API) con fallback a toast.
 */
(function () {
    'use strict';

    const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    const toMs = (v) => {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return Number.isFinite(v) ? v : null;
        const n = Number(v);
        if (String(v).trim() !== '' && Number.isFinite(n) && !/[-T: ]/.test(String(v))) return n;
        const t = new Date(v).getTime();
        return Number.isFinite(t) ? t : null;
    };
    const dayKey = () => new Date().toISOString().slice(0, 10);

    class BackgroundWorkers {
        constructor() {
            this.started = false;
            this.timers = [];
            this._notifiedToday = new Set();
        }

        async init() {
            if (this.started) return;
            this.started = true;
            try {
                if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
                    try { await Notification.requestPermission(); } catch (e) { /* noop */ }
                }
            } catch (e) { /* noop */ }

            // Ejecuciones iniciales diferidas para no bloquear el arranque
            setTimeout(() => this.runReminderCheck().catch(() => {}), 8000);
            setTimeout(() => this.runStockCheck().catch(() => {}), 12000);
            setTimeout(() => this.runFiscalAlertCheck().catch(() => {}), 16000);
            setTimeout(() => this.runDriveMigration().catch(() => {}), 20000);
            setTimeout(() => this.runVerifactuBackfill().catch(() => {}), 25000);
            setTimeout(() => this.runRemoteWipeCheck().catch(() => {}), 30000);

            // Periodicidades Android (WorkManager): reminders 1h, stock 6h, fiscal 24h, drive 6h, backfill diario
            this._addInterval(() => this.runReminderCheck(), 60 * 60 * 1000);
            this._addInterval(() => this.runStockCheck(), 6 * 60 * 60 * 1000);
            this._addInterval(() => this.runFiscalAlertCheck(), 24 * 60 * 60 * 1000);
            this._addInterval(() => this.runDriveMigration(), 6 * 60 * 60 * 1000);
            this._addInterval(() => this.runVerifactuBackfill(), 24 * 60 * 60 * 1000);
            this._addInterval(() => this.runRemoteWipeCheck(), 60 * 1000);
        }

        _addInterval(fn, ms) {
            const id = setInterval(() => { try { fn().catch(e => console.warn('[Workers]', e)); } catch (e) { console.warn('[Workers]', e); } }, ms);
            this.timers.push(id);
        }

        stopAll() {
            for (const id of this.timers) clearInterval(id);
            this.timers = [];
            this.started = false;
        }

        notify(title, body, opts = {}) {
            const tag = opts.tag || title;
            try {
                if (typeof app !== 'undefined' && app.showToast) app.showToast(`${title}: ${body}`, opts.type || 'info');
            } catch (e) { /* noop */ }
            try {
                if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                    const n = new Notification(title, { body, tag, silent: false });
                    n.onclick = () => {
                        try {
                            window.focus();
                            if (opts.view && window.navigation && navigation.navigateTo) navigation.navigateTo(opts.view);
                            n.close();
                        } catch (e) { /* noop */ }
                    };
                    return n;
                }
            } catch (e) { console.warn('Notification failed:', e); }
            return null;
        }

        // ── ReminderWorker (Android: purga 7 días, notifica pendientes y marca enviados) ──
        async runReminderCheck() {
            if (typeof db === 'undefined') return 0;
            const now = Date.now();
            const purgeCutoff = now - 7 * 24 * 60 * 60 * 1000;
            let all = [];
            try { all = await db.getAllRecordatorios(); } catch (e) { return 0; }

            // Purga recordatorios ya enviados hace más de 7 días (Android deleteOldReminders)
            for (const r of all) {
                const sent = toMs(r.sent_date ?? r.sentDate ?? r.fecha_envio ?? r.notified_at);
                if (sent && sent < purgeCutoff && (r.completado || r.completed || r.sent_date || r.sentDate)) {
                    try { await db.deleteRecordatorio(r.id); } catch (e) { /* noop */ }
                }
            }

            let scope = 'all';
            try { scope = (await db.getConfig('notification_scope')) || 'all'; } catch (e) { /* noop */ }
            const currentBranch = (window.sucursalesUI && window.sucursalesUI.selectedSucursalId) || null;

            let pending = [];
            try { pending = await db.getRecordatoriosPendientes(); } catch (e) { pending = []; }
            pending = pending.filter(r => {
                if (r.completado || r.completed || r.deleted) return false;
                const sent = toMs(r.sent_date ?? r.sentDate ?? r.notified_at);
                if (sent) return false;
                const due = toMs(r.fecha ?? r.triggerDate ?? r.trigger_date ?? r.fecha_recordatorio) || 0;
                if (due > now) return false;
                if (scope === 'active' && currentBranch && currentBranch !== 'all' && currentBranch !== 'default') {
                    const rb = r.sucursal_id || r.sucursalId || 'default';
                    if (rb !== 'default' && String(rb) !== String(currentBranch)) return false;
                }
                return true;
            });

            for (const r of pending) {
                try {
                    const title = r.title || r.titulo || 'Recordatorio';
                    const message = r.message || r.descripcion || r.mensaje || '';
                    this.notify(title, message, { tag: 'reminder_' + r.id, view: 'recordatorios' });
                    const updated = { ...r, sent_date: now, sentDate: now, fecha_envio: now, notified_at: now, completado: r.completado ?? r.completed ?? false, ultima_modificacion: now };
                    await db.saveRecordatorio(updated);
                } catch (e) { console.warn('Reminder notify error:', e); }
            }
            return pending.length;
        }

        // ── StockWorker (Android: artículos no-servicio con disponible <= mínimo y mínimo >0) ──
        async runStockCheck() {
            if (typeof db === 'undefined') return [];
            const today = dayKey();
            const lastKey = 'worker_stock_alert_day';
            try { if ((await db.getConfig(lastKey)) === today) return []; } catch (e) { /* noop */ }

            let products = await db.getAllProducts().catch(() => []);
            try {
                if (window.sucursalesUI && window.sucursalesUI.filterByBranch) products = window.sucursalesUI.filterByBranch(products) || products;
            } catch (e) { /* noop */ }
            const reservations = await db.getAllFromStore('stock_reservations').catch(() => []) || [];
            const resByItem = new Map();
            for (const r of reservations) {
                if (r.deleted) continue;
                const id = String(r.item_id || r.itemId || r.productId || '');
                if (!id) continue;
                resByItem.set(id, (resByItem.get(id) || 0) + num(r.cantidad, 0));
            }
            const low = [];
            for (const p of products) {
                if (!p) continue;
                if (p.type === 'service' || p.es_servicio || p.esServicio) continue;
                const min = num(p.stock_minimo ?? p.minStock ?? p.stockMinimo ?? p.minimo, 0);
                if (!(min > 0)) continue;
                const stock = num(p.stock ?? p.stock_actual ?? p.cantidad, 0);
                const reserved = resByItem.get(String(p.id)) || 0;
                const available = stock - reserved;
                if (available <= min) {
                    low.push({ id: p.id, nombre: p.nombre || p.name || 'Artículo', available, stock, min });
                }
            }
            if (low.length > 0) {
                const title = 'Alerta de Stock Bajo';
                let message;
                if (low.length === 1) {
                    message = `El artículo '${low[0].nombre}' está bajo de stock (${low[0].available} disp. de ${low[0].stock}).`;
                } else {
                    message = `Tienes ${low.length} artículos con poco stock en el inventario.`;
                }
                this.notify(title, message, { tag: 'stock_alert', view: 'inventory', type: 'warning' });
            }
            try { await db.saveConfig(lastKey, today); } catch (e) { /* noop */ }
            return low;
        }

        // ── FiscalAlertWorker (Android: alertas activas que vencen en 0..3 días) ──
        async runFiscalAlertCheck() {
            if (typeof db === 'undefined') return [];
            const today = dayKey();
            const lastKey = 'worker_fiscal_alert_day';
            try { if ((await db.getConfig(lastKey)) === today) return []; } catch (e) { /* noop */ }

            let alerts = null;
            try { alerts = await db.getConfig('fiscal_alerts'); } catch (e) { alerts = null; }
            if (!Array.isArray(alerts)) {
                // Obligaciones estándar (trimestrales: días 20 de ene/abr/jul/oct; anuales: day 30 ene)
                alerts = [
                    { id: 'default-303-130-trimestral', label: 'Modelo 303 / 130 trimestral', day: 20, frequency: 'QUARTERLY', isActive: true },
                    { id: 'default-390-anual', label: 'Modelo 390 / resumen anual', day: 30, frequency: 'YEARLY', isActive: true }
                ];
            }
            const now = new Date();
            const currentDay = now.getDate();
            const currentMonth = now.getMonth(); // 0-11
            const upcoming = [];
            for (const alert of alerts) {
                if (!alert || alert.isActive === false) continue;
                const freq = String(alert.frequency || alert.frecuencia || 'MONTHLY').toUpperCase();
                let isDueMonth = true;
                if (freq === 'QUARTERLY' || freq === 'TRIMESTRAL') isDueMonth = currentMonth % 3 === 0;
                else if (freq === 'YEARLY' || freq === 'ANUAL') isDueMonth = false; // se gestiona por mes si se indica
                if (freq === 'YEARLY' || freq === 'ANUAL') {
                    const monthly = alert.month !== undefined ? num(alert.month, 0) : 0;
                    isDueMonth = currentMonth === monthly;
                }
                if (!isDueMonth) continue;
                const dueDay = num(alert.day, 20);
                const daysUntil = dueDay - currentDay;
                if (daysUntil >= 0 && daysUntil <= 3) upcoming.push(alert);
            }
            if (upcoming.length > 0) {
                const title = 'Alerta Fiscal';
                const message = upcoming.length === 1
                    ? `Vencimiento próximo: ${upcoming[0].label} el día ${num(upcoming[0].day, 20)}.`
                    : `Tienes ${upcoming.length} obligaciones fiscales venciendo pronto.`;
                this.notify(title, message, { tag: 'fiscal_alert', view: 'gestor', type: 'warning' });
            }
            try { await db.saveConfig(lastKey, today); } catch (e) { /* noop */ }
            return upcoming;
        }

        // ── DriveMigrationWorker (Android: migra fotos/firmas de reparaciones con drive_sync_status pendiente) ──
        async runDriveMigration() {
            if (typeof db === 'undefined') return 0;
            const drive = window.googleDriveManager;
            if (!drive || !drive.isConnected || !drive.isConnected()) return 0;
            let repairs = await db.getAllReparaciones().catch(() => []);
            try {
                if (window.sucursalesUI && window.sucursalesUI.filterByBranch) repairs = window.sucursalesUI.filterByBranch(repairs) || repairs;
            } catch (e) { /* noop */ }
            const pending = repairs.filter(r => {
                const status = String(r.drive_sync_status || r.driveSyncStatus || 'pending').toLowerCase();
                if (status === 'synced') return false;
                const photos = Array.isArray(r.photos) ? r.photos.filter(p => typeof p === 'string' && p.startsWith('data:image')) : [];
                const hasPhotos = photos.length > 0;
                const sigs = [r.firmaEntrada || r.firma_entrada, r.firmaRecogida || r.firma_recogida].filter(Boolean);
                return hasPhotos || sigs.length > 0;
            });
            let migrated = 0;
            for (const r of pending) {
                try {
                    const sid = r.sucursal_id || r.sucursalId || 'default';
                    const updates = { ...r };
                    let changed = false;
                    const photos = Array.isArray(r.photos) ? r.photos.filter(p => typeof p === 'string' && p.startsWith('data:image')) : [];
                    if (photos.length > 0) {
                        const res = await drive.uploadRepairPhotosToDrive(sid, r.id, photos);
                        if (res && Array.isArray(res.driveIds) && res.driveIds.some(Boolean)) {
                            updates.fotosDriveIds = res.driveIds;
                            updates.fotos_drive_ids = JSON.stringify(res.driveIds);
                            if (res.folderId) {
                                updates.driveFolderId = res.folderId;
                                updates.drive_folder_id = res.folderId;
                            }
                            changed = true;
                        }
                    }
                    const firmaEntrada = r.firmaEntrada || r.firma_entrada;
                    const firmaRecogida = r.firmaRecogida || r.firma_recogida;
                    const needEntry = firmaEntrada && !(r.firmaEntradaDriveId || r.firma_entrada_drive_id);
                    const needPickup = firmaRecogida && !(r.firmaRecogidaDriveId || r.firma_recogida_drive_id);
                    if (needEntry || needPickup) {
                        const sigRes = await drive.uploadSignaturesToDrive(
                            sid, r.id,
                            needEntry ? firmaEntrada : null,
                            needPickup ? firmaRecogida : null
                        );
                        if (sigRes) {
                            if (sigRes.firmaEntradaDriveId) {
                                updates.firmaEntradaDriveId = sigRes.firmaEntradaDriveId;
                                updates.firma_entrada_drive_id = sigRes.firmaEntradaDriveId;
                                changed = true;
                            }
                            if (sigRes.firmaRecogidaDriveId) {
                                updates.firmaRecogidaDriveId = sigRes.firmaRecogidaDriveId;
                                updates.firma_recogida_drive_id = sigRes.firmaRecogidaDriveId;
                                changed = true;
                            }
                            if (sigRes.folderId && !updates.driveFolderId) {
                                updates.driveFolderId = sigRes.folderId;
                                updates.drive_folder_id = sigRes.folderId;
                                changed = true;
                            }
                        }
                    }
                    if (changed) {
                        updates.driveSyncStatus = 'synced';
                        updates.drive_sync_status = 'synced';
                        updates.ultima_modificacion = Date.now();
                        await db.saveReparacion(updates);
                        migrated++;
                    }
                } catch (e) {
                    console.warn('[DriveMigration] fallo reparación', r.id, e.message);
                    try { await db.saveReparacion({ ...r, driveSyncStatus: 'failed', drive_sync_status: 'failed' }); } catch (e2) { /* noop */ }
                }
            }
            return migrated;
        }


        // ── Remote wipe fast-poll (Android RemoteWipeRealtimeManager: cada 60s) ──
        async runRemoteWipeCheck() {
            try {
                if (!window.api || !window.api.license || !window.api.license.remoteWipeCheck) return false;
                const res = await window.api.license.remoteWipeCheck();
                if (res && res.revoked) {
                    if (window.licenseManager && typeof window.licenseManager.performRemoteWipe === 'function') {
                        await window.licenseManager.performRemoteWipe('Dispositivo revocado remotamente por el administrador. Datos locales eliminados.');
                    }
                    return true;
                }
            } catch (e) { console.warn('[RemoteWipePoll]', e); }
            return false;
        }

        // ── VerifactuBackfillWorker (Android: eventos LEGACY/hash encadenado para facturas antiguas) ──
        async runVerifactuBackfill() {
            if (typeof db === 'undefined' || !window.VerifactuHasher) return 0;
            const today = dayKey();
            const lastKey = 'worker_verifactu_backfill_day';
            try { if ((await db.getConfig(lastKey)) === today) return 0; } catch (e) { /* noop */ }

            let totalUpdated = 0;
            try {
                const sucursales = await db.getAllSucursales().catch(() => []);
                let facturas = await db.getAllFacturas().catch(() => []);
                const enabledBranches = new Set();
                for (const s of sucursales) {
                    if (s.verifactu_enabled === true || s.verifactuEnabled === true || String(s.verifactu_enabled) === 'true') {
                        enabledBranches.add(String(s.id));
                    }
                }
                // Si existe configuración global verifactu_enabled y no hay flags por sucursal
                if (enabledBranches.size === 0) {
                    const global = await db.getConfig('verifactu_enabled').catch(() => null);
                    if (global === true || global === 'true') {
                        for (const s of sucursales) enabledBranches.add(String(s.id));
                    }
                }
                if (enabledBranches.size === 0) { await db.saveConfig(lastKey, today).catch(() => {}); return 0; }

                for (const sid of enabledBranches) {
                    const hist = facturas.filter(f => {
                        if (!f) return false;
                        const fb = String(f.sucursal_id || f.sucursalId || 'default');
                        if (fb !== sid && fb !== 'default') return false;
                        if (f.deleted) return false;
                        const tipo = String(f.tipo_documento || f.tipoDocumento || 'FAC').toUpperCase();
                        if (tipo === 'PRE' || tipo === 'PRESUPUESTO') return false;
                        if (f.excluido_fiscal || f.excluidoFiscal) return false;
                        if (f.hashVerifactu) return false;
                        return true;
                    }).sort((a, b) => (toMs(a.fecha) || 0) - (toMs(b.fecha) || 0) || String(a.id).localeCompare(String(b.id)));
                    if (hist.length === 0) continue;

                    let previo = null;
                    try {
                        const lastEv = await db.getLastVerifactuEvento(sid);
                        previo = lastEv ? lastEv.hashEvento : null;
                    } catch (e) { previo = null; }
                    let primero = previo === null;

                    for (const factura of hist) {
                        try {
                            const contenido = VerifactuHasher.serializarV1(factura, 'LEGACY', null);
                            const hash = await VerifactuHasher.sha256Hex(contenido + (previo || ''));
                            if (primero && previo === null) {
                                const evento = {
                                    id: (typeof db.generateUUID === 'function' ? db.generateUUID() : (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2))),
                                    tipo: 'LEGACY',
                                    motivo: null,
                                    facturaId: factura.id,
                                    factura_id: factura.id,
                                    facturaNumero: factura.numero || factura.numeroFactura || null,
                                    numeroFactura: factura.numero || factura.numeroFactura || null,
                                    fechaEvento: Date.now(),
                                    fecha_evento: Date.now(),
                                    secuencia: 0,
                                    hashEvento: hash,
                                    hash_evento: hash,
                                    hashRegistroAnterior: null,
                                    hash_registro_anterior: null,
                                    sucursalId: sid,
                                    sucursal_id: sid,
                                    ultima_modificacion: Date.now()
                                };
                                await db.addVerifactuEvento(evento);
                                factura.hashVerifactu = hash;
                                factura.hash_evento_id = evento.id;
                                factura.hashEventoId = evento.id;
                                factura.verifactuSecuencia = 0;
                                await db.saveFactura(factura);
                                previo = hash;
                            } else if (previo !== null) {
                                factura.hashVerifactu = hash;
                                await db.saveFactura(factura);
                                previo = hash;
                            }
                            totalUpdated++;
                        } catch (e) { console.warn('[VerifactuBackfill] factura', factura.id, e.message); }
                        primero = false;
                    }
                }
                await db.saveConfig(lastKey, today).catch(() => {});
            } catch (e) {
                console.warn('[VerifactuBackfill]', e);
            }
            return totalUpdated;
        }
    }

    window.BackgroundWorkers = new BackgroundWorkers();
})();
