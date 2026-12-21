/**
 * RmaManager — Gestión de Reclamaciones de Garantía (RMA) con paridad Android:
 * Flujo WC-1..WC-9 de ReparAppRepository + ReclamacionesViewModel.
 *
 * Reglas:
 *  - Solo se abre reclamación sobre reparación ENTREGADO con garantía activa
 *    (fecha_fin_garantia persistida o fecha_entrega + garantia_meses * 30 días).
 *  - Solo puede existir una reclamación activa (ABIERTA/APROBADA) por reparación.
 *  - Aprobar crea (o reutiliza) una reparación gratuita en estado GARANTIA,
 *    vinculada por reparacion_original_id, y deja la reclamación en
 *    NUEVA_REPARACION_CREADA.
 *  - Al entregar la reparación gratuita, la reclamación pasa a RESUELTA.
 *  - Rechazar deja motivo + fecha_resolucion.
 */
(function () {
    'use strict';

    const ESTADOS = ['ABIERTA', 'APROBADA', 'RECHAZADA', 'NUEVA_REPARACION_CREADA', 'RESUELTA'];
    const ESTADO_LABELS = {
        ABIERTA: 'Abierta',
        APROBADA: 'Aprobada',
        RECHAZADA: 'Rechazada',
        NUEVA_REPARACION_CREADA: 'Nueva reparación',
        RESUELTA: 'Resuelta'
    };
    const ACTIVE_STATES = ['ABIERTA', 'APROBADA'];

    const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    const toMs = (v) => {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return Number.isFinite(v) ? v : null;
        if (v instanceof Date) return v.getTime();
        const n = Number(v);
        if (String(v).trim() !== '' && Number.isFinite(n) && !/[-T: ]/.test(String(v))) return n;
        const t = new Date(v).getTime();
        return Number.isFinite(t) ? t : null;
    };
    const pad = (n) => String(n).padStart(2, '0');
    const fmtDate = (v) => {
        const ms = toMs(v);
        if (!ms) return '---';
        const d = new Date(ms);
        return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    };
    const fmtDateTime = (v) => {
        const ms = toMs(v);
        if (!ms) return '---';
        const d = new Date(ms);
        return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    const esc = (v) => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    function normalizeEstado(e) {
        const s = String(e || '').trim().toUpperCase();
        if (ESTADOS.includes(s)) return s;
        if (s === 'ABIERTA' || s === 'OPEN') return 'ABIERTA';
        if (s === 'APROBADA' || s === 'APPROVED') return 'APROBADA';
        if (s === 'RECHAZADA' || s === 'REJECTED') return 'RECHAZADA';
        if (s === 'RESUELTA' || s === 'RESOLVED') return 'RESUELTA';
        if (s === 'NUEVA_REPARACION_CREADA') return 'NUEVA_REPARACION_CREADA';
        return 'ABIERTA';
    }

    function isDelivered(r) {
        const s = String(r?.estado || '').trim().toLowerCase();
        return s === 'entregado' || s === 'entregada';
    }

    function normalizeRepairLocal(r) {
        if (!r) return r;
        const out = { ...r };
        if (out.clienteId && !out.cliente_id) out.cliente_id = out.clienteId;
        if (out.reparacionOriginalId && !out.reparacion_original_id) out.reparacion_original_id = out.reparacionOriginalId;
        if (out.nuevaReparacionId && !out.nueva_reparacion_id) out.nueva_reparacion_id = out.nuevaReparacionId;
        if (out.sucursalId && !out.sucursal_id) out.sucursal_id = out.sucursalId;
        if (out.garantiaMeses !== undefined && out.garantia_meses === undefined) out.garantia_meses = out.garantiaMeses;
        if (out.fechaFinGarantia !== undefined && out.fecha_fin_garantia === undefined) out.fecha_fin_garantia = out.fechaFinGarantia;
        if (out.fechaApertura !== undefined && out.fecha_apertura === undefined) out.fecha_apertura = out.fechaApertura;
        if (out.adminAprobacion !== undefined && out.admin_aprobacion === undefined) out.admin_aprobacion = out.adminAprobacion;
        if (out.fechaResolucion !== undefined && out.fecha_resolucion === undefined) out.fecha_resolucion = out.fechaResolucion;
        if (out.tecnicoId !== undefined && out.tecnico_id === undefined) out.tecnico_id = out.tecnicoId;
        return out;
    }
    function normalizeClaim(c) {
        const out = normalizeRepairLocal(c || {});
        out.estado = normalizeEstado(out.estado);
        out.fecha_apertura = toMs(out.fecha_apertura) || Date.now();
        out.fecha_resolucion = toMs(out.fecha_resolucion);
        if (!out.sucursal_id) out.sucursal_id = out.sucursalId || 'default';
        return out;
    }

    class RmaManager {
        estados() { return ESTADOS.slice(); }
        estadoLabel(e) { return ESTADO_LABELS[normalizeEstado(e)] || String(e || ''); }
        isActiveClaim(c) { return ACTIVE_STATES.includes(normalizeEstado(c?.estado)); }

        computeFechaFinGarantia(fechaEntrega, garantiaMeses) {
            const meses = Number(garantiaMeses);
            const entrega = toMs(fechaEntrega);
            if (!Number.isFinite(meses) || meses <= 0 || !entrega) return null;
            return entrega + meses * 30 * 24 * 60 * 60 * 1000;
        }

        warrantyEndForRepair(repair) {
            const r = normalizeRepairLocal(repair);
            if (!r) return null;
            const persisted = toMs(r.fecha_fin_garantia);
            if (persisted) return persisted;
            const entrega = toMs(r.fecha_entrega) || toMs(r.fecha_creacion) || toMs(r.fechaEntrada);
            return this.computeFechaFinGarantia(entrega, r.garantia_meses);
        }

        /**
         * Estado de entrada de reclamación en detalle de reparación (Android resolveClaimEntryState).
         * @returns {'HIDDEN'|'READY'|'EXPIRADA'|'RECLAMACION_ACTIVA'}
         */
        async getClaimEntryState(repairOrId, now = Date.now()) {
            const repair = typeof repairOrId === 'string' ? await db.getReparacion(repairOrId) : repairOrId;
            if (!repair) return 'HIDDEN';
            if (!isDelivered(repair)) return 'HIDDEN';
            const meses = Number(repair.garantia_meses ?? repair.garantiaMeses ?? 0);
            if (!Number.isFinite(meses) || meses <= 0) return 'HIDDEN';
            const end = this.warrantyEndForRepair(repair);
            if (!end) return 'EXPIRADA';
            if (now > end) return 'EXPIRADA';
            const active = await this.getActiveClaimForRepair(repair.id);
            if (active) return 'RECLAMACION_ACTIVA';
            return 'READY';
        }

        async getAllClaims() {
            const all = await db.getAllReclamacionesRma().catch(() => []);
            return (all || []).map(normalizeClaim).sort((a, b) => (b.fecha_apertura || 0) - (a.fecha_apertura || 0));
        }

        async getClaim(id) {
            const c = await db.getReclamacionRma(id);
            return c ? normalizeClaim(c) : null;
        }

        async getActiveClaimForRepair(reparacionOriginalId) {
            if (!reparacionOriginalId) return null;
            const claims = await this.getAllClaims();
            return claims.find(c => String(c.reparacion_original_id || c.reparacionOriginalId || '') === String(reparacionOriginalId) && this.isActiveClaim(c)) || null;
        }

        async getClaimByNuevaReparacion(nuevaReparacionId) {
            if (!nuevaReparacionId) return null;
            const claims = await this.getAllClaims();
            return claims.find(c => String(c.nueva_reparacion_id || c.nuevaReparacionId || '') === String(nuevaReparacionId)) || null;
        }

        async getActiveGarantiaRepairForOriginal(reparacionOriginalId) {
            if (!reparacionOriginalId) return null;
            const reps = await db.getAllReparaciones().catch(() => []);
            return reps.find(r => String(r.reparacion_original_id || r.reparacionOriginalId || '') === String(reparacionOriginalId) &&
                String(r.estado || '').trim().toLowerCase() === 'garantia') || null;
        }

        async getCurrentActorId() {
            try {
                if (typeof supabaseClient !== 'undefined' && supabaseClient.getUser) {
                    const u = await supabaseClient.getUser().catch(() => null);
                    if (u && u.id != null) return u.id;
                }
            } catch (e) { /* noop */ }
            try {
                const raw = localStorage.getItem('current_user') || localStorage.getItem('employee_session') || localStorage.getItem('user_session');
                if (raw) {
                    const u = JSON.parse(raw);
                    if (u && (u.id != null || u.cloud_id != null)) return u.cloud_id ?? u.id;
                }
            } catch (e) { /* noop */ }
            return null;
        }

        async isAdmin() {
            try {
                const role = String(localStorage.getItem('user_role') || 'admin').toLowerCase();
                if (role === 'admin' || role === 'jefe' || role === 'owner' || role === 'administrador') return true;
                const raw = localStorage.getItem('current_user') || localStorage.getItem('employee_session') || localStorage.getItem('user_session');
                if (raw) {
                    const u = JSON.parse(raw);
                    const r = String(u.role || u.rol || '').toLowerCase();
                    if (r === 'admin' || r === 'jefe' || r === 'owner' || r === 'administrador') return true;
                }
            } catch (e) { /* noop */ }
            return false;
        }

        /**
         * Abre reclamación (Android openClaim).
         * @returns {Promise<{ok:boolean, reason?:string, claimId?:string, existingClaimId?:string}>}
         */
        async openClaim(reparacionOriginalId, opts = {}) {
            const now = nowOr(opts.now);
            const repair = normalizeRepairLocal(await db.getReparacion(reparacionOriginalId));
            if (!repair) return { ok: false, reason: 'NO_ENTREGADA' };
            if (!isDelivered(repair)) return { ok: false, reason: 'NO_ENTREGADA' };
            const warrantyEnd = this.warrantyEndForRepair(repair);
            if (!warrantyEnd || now > warrantyEnd) return { ok: false, reason: 'EXPIRADA' };
            const active = await this.getActiveClaimForRepair(reparacionOriginalId);
            if (active) return { ok: false, reason: 'RECLAMACION_ACTIVA', existingClaimId: active.id };

            const claim = {
                id: (typeof db.generateUUID === 'function' ? db.generateUUID() : crypto.randomUUID()),
                reparacion_original_id: reparacionOriginalId,
                reparacionOriginalId: reparacionOriginalId,
                tipo_origen: 'REPARACION',
                tipoOrigen: 'REPARACION',
                estado: 'ABIERTA',
                motivo: opts.motivo || null,
                fecha_apertura: now,
                fechaApertura: now,
                tecnico_id: opts.tecnicoId ?? repair.tecnico_id ?? repair.tecnicoId ?? repair.assigned_to_id ?? null,
                tecnicoId: opts.tecnicoId ?? repair.tecnico_id ?? repair.tecnicoId ?? repair.assigned_to_id ?? null,
                admin_aprobacion: null,
                adminAprobacion: null,
                descripcion: opts.descripcion || null,
                fecha_resolucion: null,
                fechaResolucion: null,
                nueva_reparacion_id: null,
                nuevaReparacionId: null,
                pdf_path: null,
                pdfPath: null,
                sucursal_id: repair.sucursal_id || repair.sucursalId || 'default',
                sucursalId: repair.sucursal_id || repair.sucursalId || 'default',
                ultima_modificacion: now,
                deleted: 0
            };
            await db.saveReclamacionRma(claim);
            return { ok: true, claimId: claim.id };
        }

        async _createFreeRepair(original, claim, now) {
            const meses = original.garantia_meses !== undefined && original.garantia_meses !== null
                ? Number(original.garantia_meses)
                : (original.garantiaMeses !== undefined && original.garantiaMeses !== null ? Number(original.garantiaMeses) : null);
            const motivo = String(claim.motivo || '').trim();
            const numOrig = original.numero_reparacion || original.numeroReparacion || String(original.id || '').slice(0, 8).toUpperCase();
            let notaGarantia = `RECLAMACIÓN GARANTÍA de ${numOrig}`;
            if (motivo) notaGarantia += ` — ${motivo}`;
            const notasPrev = String(original.notas || '').trim();
            const notas = notasPrev ? `${notasPrev}\n${notaGarantia}` : notaGarantia;

            const newRepair = {
                id: (typeof db.generateUUID === 'function' ? db.generateUUID() : crypto.randomUUID()),
                cliente_id: original.cliente_id || original.clienteId || null,
                clienteId: original.cliente_id || original.clienteId || null,
                dispositivo: original.dispositivo || original.tipoDispositivo || 'otro',
                marca: original.marca || '',
                modelo: original.modelo || '',
                imei: original.imei || original.imei_serial || original.imeiSerial || '',
                imei_serial: original.imei || original.imei_serial || original.imeiSerial || '',
                pin: original.pin || original.contrasena || '',
                contrasena: original.contrasena || original.pin || '',
                problema: motivo || original.problema || original.descripcion || '',
                descripcion: motivo || original.problema || original.descripcion || '',
                notas,
                estado: 'garantia',
                precio: 0,
                mano_obra: 0,
                precio_final: 0,
                precioFinal: 0,
                fecha_creacion: now,
                fechaEntrada: now,
                fecha_entrega: null,
                tecnico_id: original.tecnico_id ?? original.tecnicoId ?? original.assigned_to_id ?? claim.tecnico_id ?? claim.tecnicoId ?? null,
                tecnicoId: original.tecnico_id ?? original.tecnicoId ?? original.assigned_to_id ?? claim.tecnico_id ?? claim.tecnicoId ?? null,
                assigned_to_id: original.assigned_to_id ?? original.tecnico_id ?? null,
                sucursal_id: claim.sucursal_id || claim.sucursalId || original.sucursal_id || original.sucursalId || 'default',
                sucursalId: claim.sucursal_id || claim.sucursalId || original.sucursal_id || original.sucursalId || 'default',
                garantia_meses: meses,
                garantiaMeses: meses,
                fecha_fin_garantia: this.computeFechaFinGarantia(now, meses),
                fechaFinGarantia: this.computeFechaFinGarantia(now, meses),
                reparacion_original_id: original.id,
                reparacionOriginalId: original.id,
                photos: Array.isArray(original.photos) ? original.photos.slice() : [],
                fotosIniciales: Array.isArray(original.fotosIniciales) ? original.fotosIniciales.slice() : [],
                porcentaje_iva: original.porcentaje_iva ?? original.porcentajeIVA ?? 21,
                porcentaje_irpf: original.porcentaje_irpf ?? original.porcentajeIRPF ?? 0,
                items: [],
                parts: [],
                drive_sync_status: 'pending',
                driveSyncStatus: 'pending',
                ultima_modificacion: now,
                deleted: 0
            };
            await db.saveReparacion(newRepair);
            return newRepair;
        }

        /**
         * Aprueba reclamación (Android approveClaim):
         * crea/reutiliza reparación gratuita GARANTIA y actualiza la reclamación.
         * @returns {Promise<{ok:boolean, repairId?:string}>}
         */
        async approveClaim(claimId, opts = {}) {
            const now = nowOr(opts.now);
            const claim = await this.getClaim(claimId);
            if (!claim) return { ok: false };
            const estado = normalizeEstado(claim.estado);
            const pending = estado === 'ABIERTA' || (estado === 'APROBADA' && !claim.nueva_reparacion_id && !claim.nuevaReparacionId);
            if (!pending) return { ok: false };

            const original = normalizeRepairLocal(await db.getReparacion(claim.reparacion_original_id || claim.reparacionOriginalId));
            if (!original) return { ok: false };

            let repair = await this.getActiveGarantiaRepairForOriginal(original.id);
            if (!repair) {
                repair = await this._createFreeRepair(original, claim, now);
            }
            const adminId = opts.adminId !== undefined ? opts.adminId : await this.getCurrentActorId();
            const updated = {
                ...claim,
                estado: 'NUEVA_REPARACION_CREADA',
                admin_aprobacion: adminId,
                adminAprobacion: adminId,
                nueva_reparacion_id: repair.id,
                nuevaReparacionId: repair.id,
                fecha_resolucion: now,
                fechaResolucion: now,
                ultima_modificacion: now,
                deleted: 0
            };
            await db.saveReclamacionRma(updated);
            // Si la sincronización está activa, lanzar push en segundo plano
            try { if (window.syncManager && typeof window.syncManager.sync === 'function') setTimeout(() => window.syncManager.sync(true).catch(() => {}), 1500); } catch (e) { /* noop */ }
            return { ok: true, repairId: repair.id, claimId };
        }

        /**
         * Rechaza reclamación (Android rejectClaim).
         */
        async rejectClaim(claimId, motivo = null, opts = {}) {
            const now = nowOr(opts.now);
            const claim = await this.getClaim(claimId);
            if (!claim) return false;
            if (normalizeEstado(claim.estado) !== 'ABIERTA') return false;
            const adminId = opts.adminId !== undefined ? opts.adminId : await this.getCurrentActorId();
            const updated = {
                ...claim,
                estado: 'RECHAZADA',
                admin_aprobacion: adminId,
                adminAprobacion: adminId,
                motivo: motivo ? String(motivo).trim() : (claim.motivo || null),
                fecha_resolucion: now,
                fechaResolucion: now,
                ultima_modificacion: now,
                deleted: 0
            };
            await db.saveReclamacionRma(updated);
            try { if (window.syncManager && typeof window.syncManager.sync === 'function') setTimeout(() => window.syncManager.sync(true).catch(() => {}), 1500); } catch (e) { /* noop */ }
            return true;
        }

        /**
         * Recupera aprobaciones interrumpidas (Android recoverInterruptedApprovals).
         */
        async recoverInterruptedApprovals(opts = {}) {
            const now = nowOr(opts.now);
            const claims = await this.getAllClaims();
            let recovered = 0;
            for (const claim of claims) {
                if (normalizeEstado(claim.estado) !== 'APROBADA') continue;
                if (claim.nueva_reparacion_id || claim.nuevaReparacionId) {
                    // Ya tiene reparación; solo normalizar estado
                    const upd = { ...claim, estado: 'NUEVA_REPARACION_CREADA', fecha_resolucion: claim.fecha_resolucion || now, ultima_modificacion: now };
                    await db.saveReclamacionRma(upd);
                    recovered++;
                    continue;
                }
                const original = normalizeRepairLocal(await db.getReparacion(claim.reparacion_original_id || claim.reparacionOriginalId));
                if (!original) continue;
                let repair = await this.getActiveGarantiaRepairForOriginal(original.id);
                if (!repair) {
                    try { repair = await this._createFreeRepair(original, claim, now); }
                    catch (e) { repair = await this.getActiveGarantiaRepairForOriginal(original.id); }
                }
                if (!repair) continue;
                await db.saveReclamacionRma({
                    ...claim,
                    estado: 'NUEVA_REPARACION_CREADA',
                    nueva_reparacion_id: repair.id,
                    nuevaReparacionId: repair.id,
                    fecha_resolucion: claim.fecha_resolucion || now,
                    fechaResolucion: claim.fecha_resolucion || claim.fechaResolucion || now,
                    ultima_modificacion: now
                });
                recovered++;
            }
            // Caso extra: reclamación NUEVA_REPARACION_CREADA apuntando a reparación ya entregada
            for (const claim of claims) {
                if (normalizeEstado(claim.estado) !== 'NUEVA_REPARACION_CREADA') continue;
                const repId = claim.nueva_reparacion_id || claim.nuevaReparacionId;
                if (!repId) continue;
                const rep = normalizeRepairLocal(await db.getReparacion(repId));
                if (rep && isDelivered(rep)) {
                    await db.saveReclamacionRma({
                        ...claim,
                        estado: 'RESUELTA',
                        fecha_resolucion: claim.fecha_resolucion || rep.fecha_entrega || now,
                        fechaResolucion: claim.fecha_resolucion || claim.fechaResolucion || rep.fecha_entrega || now,
                        ultima_modificacion: now
                    });
                }
            }
            return recovered;
        }

        /**
         * Al entregar una reparación (Android deliverReparacion): persiste fecha_entrega/fecha_fin_garantia
         * y si es reparación gratuita vinculada a reclamación, la marca RESUELTA.
         * Devuelve reparación actualizada (sin guardar si opts.persist === false).
         */
        async applyDelivery(repair, opts = {}) {
            const now = nowOr(opts.deliveryTime ?? opts.now);
            const r = normalizeRepairLocal({ ...repair });
            const fechaEntrega = toMs(r.fecha_entrega) || now;
            const meses = Number(r.garantia_meses);
            const fechaFin = this.computeFechaFinGarantia(fechaEntrega, meses);
            const updated = {
                ...r,
                estado: 'entregado',
                fecha_entrega: fechaEntrega,
                fecha_fin_garantia: fechaFin,
                fechaFinGarantia: fechaFin,
                ultima_modificacion: now
            };
            if (opts.persist !== false && updated.id) {
                await db.saveReparacion(updated);
            }
            if (updated.reparacion_original_id || updated.reparacionOriginalId) {
                const claim = await this.getClaimByNuevaReparacion(updated.id);
                if (claim && normalizeEstado(claim.estado) !== 'RESUELTA') {
                    await db.saveReclamacionRma({
                        ...claim,
                        estado: 'RESUELTA',
                        fecha_resolucion: now,
                        fechaResolucion: now,
                        ultima_modificacion: now
                    });
                }
            }
            return updated;
        }

        // ── WhatsApp (WC-7) ──
        approvalMessage(clientName, deviceModel, claimId) {
            return `Hola ${clientName || ''}, su reclamación de garantía (${claimId || ''}) para ${deviceModel || ''} ha sido APROBADA. ` +
                'Hemos creado una reparación gratuita y nos pondremos en contacto para coordinar la entrega.';
        }
        rejectionMessage(clientName, deviceModel, claimId, motivo) {
            return `Hola ${clientName || ''}, su reclamación de garantía (${claimId || ''}) para ${deviceModel || ''} ha sido RECHAZADA. ` +
                `Motivo: ${motivo || ''}. Contacte con el taller para más información.`;
        }
        openWhatsApp(phone, message) {
            let clean = String(phone || '').replace(/\D/g, '').replace(/^00+/, '');
            if (!clean) return false;
            // Si es un móvil español de 9 dígitos sin prefijo, añadir 34 (paridad WhatsAppHelper Android)
            if (/^[6-9]\d{8}$/.test(clean)) clean = '34' + clean;
            const url = window.buildWhatsAppUrl ? window.buildWhatsAppUrl(clean, message || '') : `https://wa.me/${clean}?text=${encodeURIComponent(message || '')}`;
            try {
                if (window.api && window.api.openExternal) window.api.openExternal(url);
                else window.open(url, '_blank');
                return true;
            } catch (e) { return false; }
        }

        /**
         * Llamado tras guardar una reparación: si se entrega una reparación gratuita vinculada,
         * marca la reclamación como RESUELTA (Android deliverReparacion).
         */
        async onRepairSaved(repair) {
            const r = normalizeRepairLocal(repair);
            if (!r || !r.id) return;
            if (String(r.estado || '').toLowerCase() !== 'entregado' && String(r.estado || '').toLowerCase() !== 'entregada') return;
            let current = r;
            if (!toMs(current.fecha_fin_garantia)) {
                const entrega = toMs(current.fecha_entrega) || toMs(current.fecha_creacion);
                const fin = this.computeFechaFinGarantia(entrega, current.garantia_meses);
                if (fin) {
                    const upd = { ...current, fecha_fin_garantia: fin, fechaFinGarantia: fin };
                    try { await db.saveReparacion(upd); current = upd; } catch (e) { /* noop */ }
                }
            }
            const origId = current.reparacion_original_id || current.reparacionOriginalId;
            if (!origId) return;
            const claim = await this.getClaimByNuevaReparacion(current.id);
            if (claim && normalizeEstado(claim.estado) !== 'RESUELTA') {
                const now = Date.now();
                await db.saveReclamacionRma({
                    ...claim,
                    estado: 'RESUELTA',
                    fecha_resolucion: now,
                    fechaResolucion: now,
                    ultima_modificacion: now,
                    deleted: 0
                });
            }
        }

        // ── Datos auxiliares y PDF (WarrantyClaimPdfGenerator) ──
        async getClaimContext(claimId) {
            const claim = await this.getClaim(claimId);
            if (!claim) return null;
            const repair = normalizeRepairLocal(await db.getReparacion(claim.reparacion_original_id || claim.reparacionOriginalId));
            const client = repair && repair.cliente_id ? await db.getCliente(repair.cliente_id).catch(() => null) : null;
            return { claim, repair, client };
        }

        async buildClaimHtml(claim, repair, client) {
            let emisorNombre = 'ReparApp Premium';
            let emisorDir = '';
            let emisorTel = '';
            let emisorCif = '';
            try {
                if (typeof db !== 'undefined') {
                    emisorNombre = (await db.getConfig('company_name')) || emisorNombre;
                    emisorDir = (await db.getConfig('company_address')) || '';
                    emisorTel = (await db.getConfig('company_phone')) || '';
                    emisorCif = (await db.getConfig('company_dni')) || '';
                }
            } catch (e) { /* noop */ }
            const clientName = `${client?.nombre || ''} ${client?.apellidos || client?.apellido || ''}`.trim() || '---';
            const device = `${repair?.marca || ''} ${repair?.modelo || ''}`.trim() || '---';
            const estadoLabel = this.estadoLabel(claim.estado);
            return `
            <div style="font-family:Arial,Helvetica,sans-serif;color:#111827;background:#ffffff;width:794px;padding:26px 32px;box-sizing:border-box;">
                <div style="border-top:5px solid #192a56;padding-top:14px;display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #e5e7eb;padding-bottom:12px;">
                    <div>
                        <div style="font-size:22px;font-weight:800;color:#192a56;">${esc(String(emisorNombre).toUpperCase())}</div>
                        <div style="font-size:9px;font-weight:700;color:#c29d41;letter-spacing:1px;">SERVICE &amp; TECHNOLOGY</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-size:20px;font-weight:800;color:#192a56;">RECLAMACIÓN DE GARANTÍA</div>
                        <div style="font-size:10px;color:#475569;margin-top:3px;">Nº reclamación: ${esc(String(claim.id || '').slice(0, 8).toUpperCase())}</div>
                        <div style="font-size:10px;color:#475569;">Fecha: ${esc(fmtDate(claim.fecha_apertura || claim.fechaApertura))}</div>
                    </div>
                </div>
                <div style="display:flex;gap:20px;margin-top:18px;">
                    <div style="flex:1;background:#f5f6fa;border-radius:10px;padding:12px 14px;">
                        <div style="font-size:9px;font-weight:700;color:#192a56;">CLIENTE</div>
                        <div style="font-size:12px;font-weight:700;margin-top:4px;">${esc(clientName)}</div>
                        <div style="font-size:9px;color:#334155;margin-top:3px;">Teléfono: ${esc(client?.telefono || '---')}</div>
                        <div style="font-size:9px;color:#334155;margin-top:2px;">Dirección: ${esc(client?.direccion || '---')}</div>
                    </div>
                    <div style="flex:1;background:#f5f6fa;border-radius:10px;padding:12px 14px;">
                        <div style="font-size:9px;font-weight:700;color:#192a56;">DISPOSITIVO</div>
                        <div style="font-size:12px;font-weight:700;margin-top:4px;">${esc(device)}</div>
                        <div style="font-size:9px;color:#475569;margin-top:3px;">Estado: <strong>${esc(estadoLabel)}</strong></div>
                        ${claim.fecha_resolucion || claim.fechaResolucion ? `<div style="font-size:9px;color:#475569;margin-top:2px;">Resolución: ${esc(fmtDateTime(claim.fecha_resolucion || claim.fechaResolucion))}</div>` : ''}
                    </div>
                </div>
                ${claim.motivo ? `
                <div style="margin-top:16px;">
                    <div style="font-size:10px;font-weight:700;color:#192a56;">MOTIVO</div>
                    <div style="font-size:11px;margin-top:4px;color:#111827;">${esc(claim.motivo)}</div>
                </div>` : ''}
                ${claim.descripcion ? `
                <div style="margin-top:14px;">
                    <div style="font-size:10px;font-weight:700;color:#192a56;">DESCRIPCIÓN</div>
                    <div style="font-size:11px;margin-top:4px;color:#111827;">${esc(claim.descripcion)}</div>
                </div>` : ''}
                ${claim.nueva_reparacion_id || claim.nuevaReparacionId ? `
                <div style="margin-top:14px;font-size:10px;color:#334155;">Nueva reparación gratuita: <strong>${esc(String(claim.nueva_reparacion_id || claim.nuevaReparacionId).slice(0, 8).toUpperCase())}</strong></div>` : ''}
                <div style="margin-top:28px;border-top:1px solid #e5e7eb;padding-top:10px;font-size:9px;color:#475569;">
                    <strong>TALLER:</strong> ${esc(emisorNombre)}${emisorCif ? ` · CIF: ${esc(emisorCif)}` : ''}${emisorDir ? ` · ${esc(emisorDir)}` : ''}${emisorTel ? ` · Tel: ${esc(emisorTel)}` : ''}
                </div>
            </div>`;
        }

        async exportClaimPdf(claimId) {
            const ctx = await this.getClaimContext(claimId);
            if (!ctx) throw new Error('Reclamación no encontrada');
            const html = await this.buildClaimHtml(ctx.claim, ctx.repair, ctx.client);
            const filename = `Reclamacion_${String(claimId).slice(0, 8)}.pdf`;
            if (window.ReportExporter && typeof window.ReportExporter._renderPdfFromHtml === 'function') {
                await window.ReportExporter._renderPdfFromHtml(html, filename);
                return filename;
            }
            throw new Error('ReportExporter no disponible para generar PDF');
        }
    }

    function nowOr(v) {
        const ms = toMs(v);
        return ms || Date.now();
    }

    window.RmaManager = new RmaManager();
})();
