/**
 * RmaUI — Interfaz de Reclamaciones de Garantía (RMA) paridad Android:
 * ReclamacionesScreen + DetalleReclamacionScreen + ReclamacionesViewModel.
 */
class RmaUI {
    constructor() {
        this.filterEstado = 'ABIERTA';
        this.claims = [];
        this.repairs = [];
        this.clients = [];
        this._listenersBound = false;
        this._recovering = false;
    }

    esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    branchFilter(list) {
        if (!Array.isArray(list)) return [];
        try {
            if (window.sucursalesUI && typeof window.sucursalesUI.filterByBranch === 'function') {
                return window.sucursalesUI.filterByBranch(list) || [];
            }
        } catch (e) { /* noop */ }
        return list;
    }

    toast(msg, type = 'info') {
        if (typeof app !== 'undefined' && app && app.showToast) app.showToast(msg, type);
    }

    async init() {
        window.addEventListener('data-changed', () => {
            if (document.querySelector('#view-reclamaciones.view.active')) this.render();
        });
        window.addEventListener('sync-complete', () => {
            if (document.querySelector('#view-reclamaciones.view.active')) this.render();
        });
        // Recuperación de aprobaciones interrumpidas (WC-4 / Android init VM)
        if (!this._recovering) {
            this._recovering = true;
            try { await window.RmaManager.recoverInterruptedApprovals(); } catch (e) { console.warn('RMA recover:', e); }
        }
    }

    async render() {
        const container = document.getElementById('view-reclamaciones');
        if (!container) return;

        const [allClaims, allRepairs, allClients] = await Promise.all([
            db.getAllReclamacionesRma().catch(() => []),
            db.getAllReparaciones().catch(() => []),
            db.getAllClientes().catch(() => [])
        ]);
        this.claims = this.branchFilter(allClaims).map(c => ({ ...c, estado: String(c.estado || 'ABIERTA').toUpperCase() }));
        this.repairs = this.branchFilter(allRepairs);
        this.clients = allClients;

        // Si el filtro seleccionado no está definido, ABIERTA por defecto (WC-9)
        const filtered = this.claims
            .filter(c => !this.filterEstado || c.estado === this.filterEstado)
            .sort((a, b) => (Number(b.fecha_apertura || b.fechaApertura || 0)) - (Number(a.fecha_apertura || a.fechaApertura || 0)));

        const counts = {};
        for (const st of ['ABIERTA', 'APROBADA', 'RECHAZADA', 'NUEVA_REPARACION_CREADA', 'RESUELTA']) {
            counts[st] = this.claims.filter(c => c.estado === st).length;
        }

        const repairMap = new Map();
        for (const r of this.repairs) repairMap.set(String(r.id), r);

        container.innerHTML = `
            <header class="content-header" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                <h1 class="page-title">🛡️ Reclamaciones de Garantía</h1>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <select id="rma-filter-estado" class="form-input" style="width:auto;height:34px;padding:4px 10px;font-size:0.85rem;">
                        <option value="">Todas</option>
                        <option value="ABIERTA" ${this.filterEstado === 'ABIERTA' ? 'selected' : ''}>Abierta</option>
                        <option value="APROBADA" ${this.filterEstado === 'APROBADA' ? 'selected' : ''}>Aprobada</option>
                        <option value="NUEVA_REPARACION_CREADA" ${this.filterEstado === 'NUEVA_REPARACION_CREADA' ? 'selected' : ''}>Nueva reparación</option>
                        <option value="RECHAZADA" ${this.filterEstado === 'RECHAZADA' ? 'selected' : ''}>Rechazada</option>
                        <option value="RESUELTA" ${this.filterEstado === 'RESUELTA' ? 'selected' : ''}>Resuelta</option>
                    </select>
                    <button id="btn-rma-new" class="btn btn-primary btn-sm">+ Nueva reclamación</button>
                </div>
            </header>
            <div class="content-body" style="padding: var(--spacing-lg);">
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:16px;">
                    ${this._statCard('Abiertas', counts.ABIERTA, '#00e5ff')}
                    ${this._statCard('Nuevas reparaciones', counts.NUEVA_REPARACION_CREADA, '#9d00ff')}
                    ${this._statCard('Resueltas', counts.RESUELTA, '#4caf50')}
                    ${this._statCard('Rechazadas', counts.RECHAZADA, '#ff0055')}
                </div>
                <div id="rma-list" style="display:flex;flex-direction:column;gap:12px;"></div>
            </div>`;

        const list = document.getElementById('rma-list');
        if (filtered.length === 0) {
            list.innerHTML = `<div style="text-align:center;padding:50px 20px;color:var(--text-muted);">
                <div style="font-size:2.5rem;margin-bottom:10px;">🛡️</div>
                <div>No hay reclamaciones${this.filterEstado ? ' en estado ' + this.esc(window.RmaManager.estadoLabel(this.filterEstado)) : ''}.</div>
            </div>`;
        } else {
            list.innerHTML = filtered.map(c => {
                const rep = repairMap.get(String(c.reparacion_original_id || c.reparacionOriginalId));
                const device = `${rep?.marca || ''} ${rep?.modelo || ''}`.trim() || `Reparación ${String(c.reparacion_original_id || '').slice(0, 8)}`;
                const color = this._estadoColor(c.estado);
                return `<div class="card" data-rma-id="${this.esc(c.id)}" style="cursor:pointer;padding:12px 14px;border-left:4px solid ${color};">
                    <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap;">
                        <div>
                            <div style="font-weight:700;font-size:1rem;">${this.esc(device)}</div>
                            <div style="font-size:0.82rem;font-weight:700;color:${color};margin-top:2px;">${this.esc(window.RmaManager.estadoLabel(c.estado))}</div>
                            <div style="font-size:0.78rem;color:var(--text-muted);margin-top:3px;">Apertura: ${this.esc(this._fmtDate(c.fecha_apertura || c.fechaApertura))}</div>
                            ${c.motivo ? `<div style="font-size:0.8rem;color:var(--text-secondary);margin-top:4px;">Motivo: ${this.esc(c.motivo)}</div>` : ''}
                        </div>
                        <div style="display:flex;gap:6px;">
                            <button class="btn btn-secondary btn-sm" data-rma-view="${this.esc(c.id)}">Ver detalle</button>
                        </div>
                    </div>
                </div>`;
            }).join('');
        }

        // Listeners
        const sel = document.getElementById('rma-filter-estado');
        if (sel) sel.addEventListener('change', () => { this.filterEstado = sel.value; this.render(); });
        const btnNew = document.getElementById('btn-rma-new');
        if (btnNew) btnNew.addEventListener('click', () => this.openNewClaimDialog());
        container.querySelectorAll('[data-rma-view]').forEach(btn => {
            btn.addEventListener('click', (e) => { e.stopPropagation(); this.openDetailModal(btn.dataset.rmaView); });
        });
        container.querySelectorAll('[data-rma-id]').forEach(card => {
            card.addEventListener('click', () => this.openDetailModal(card.dataset.rmaId));
        });
    }

    _statCard(label, value, color) {
        return `<div style="background:var(--card-bg);border:1px solid var(--border-color);border-radius:8px;padding:10px 12px;text-align:center;">
            <div style="font-size:1.4rem;font-weight:800;color:${color};">${value}</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">${this.esc(label)}</div>
        </div>`;
    }

    _estadoColor(estado) {
        const map = {
            ABIERTA: '#00e5ff',
            APROBADA: '#39ff14',
            RECHAZADA: '#ff0055',
            NUEVA_REPARACION_CREADA: '#9d00ff',
            RESUELTA: '#4caf50'
        };
        return map[String(estado || '').toUpperCase()] || 'var(--text-muted)';
    }

    _fmtDate(v) {
        if (!v) return '---';
        const d = new Date(Number(v) || v);
        if (isNaN(d.getTime())) return '---';
        return d.toLocaleString('es-ES');
    }

    _eligibleRepairs() {
        const now = Date.now();
        return this.repairs.filter(r => {
            const est = String(r.estado || '').toLowerCase();
            if (est !== 'entregado' && est !== 'entregada') return false;
            const meses = Number(r.garantia_meses ?? r.garantiaMeses ?? 0);
            if (!Number.isFinite(meses) || meses <= 0) return false;
            const end = window.RmaManager.warrantyEndForRepair(r);
            return end && now <= end;
        });
    }

    /**
     * Desde botón de una reparación entregada con garantía.
     */
    async openClaimForRepair(repairId) {
        const state = await window.RmaManager.getClaimEntryState(repairId);
        if (state === 'RECLAMACION_ACTIVA') {
            const active = await window.RmaManager.getActiveClaimForRepair(repairId);
            if (active) return this.openDetailModal(active.id);
            this.toast('La reparación ya tiene una reclamación activa', 'warning');
            return;
        }
        if (state === 'EXPIRADA') { this.toast('La garantía ha expirado', 'error'); return; }
        if (state === 'HIDDEN') { this.toast('La reparación aún no está entregada o no tiene garantía', 'warning'); return; }
        return this.openNewClaimDialog(repairId);
    }

    /**
     * Sección de reclamación dentro del modal de Detalle de Reparación (Android ReclamarGarantiaSection).
     */
    async renderClaimEntryForRepair(repair, container) {
        if (!container) return;
        if (!window.RmaManager || !repair) { container.innerHTML = ''; return; }
        try {
            const state = await window.RmaManager.getClaimEntryState(repair.id);
            if (state === 'HIDDEN') { container.innerHTML = ''; return; }
            if (state === 'READY') {
                container.innerHTML = `<div style="background:var(--bg-secondary);border:1px solid rgba(57,255,20,0.4);border-radius:8px;padding:12px;">
                    <div style="font-size:0.88rem;margin-bottom:10px;">¿El dispositivo presenta una avería dentro del periodo de garantía?</div>
                    <button type="button" class="btn btn-primary btn-sm" id="btn-rma-claim-from-repair" style="width:100%;justify-content:center;background:#39ff14;color:#001100;">🛡️ Reclamar garantía</button>
                </div>`;
                document.getElementById('btn-rma-claim-from-repair')?.addEventListener('click', () => { this.openClaimForRepair(repair.id); });
            } else if (state === 'EXPIRADA') {
                container.innerHTML = `<div style="background:rgba(255,152,0,0.1);border:1px solid rgba(255,152,0,0.35);border-radius:8px;padding:10px 12px;font-size:0.85rem;color:#ffb74d;">⚠️ La garantía de esta reparación ha expirado.</div>`;
            } else if (state === 'RECLAMACION_ACTIVA') {
                const active = await window.RmaManager.getActiveClaimForRepair(repair.id);
                container.innerHTML = `<div style="background:var(--bg-secondary);border:1px solid rgba(0,229,255,0.35);border-radius:8px;padding:12px;">
                    <div style="font-size:0.88rem;margin-bottom:10px;">Ya existe una reclamación activa para esta reparación.</div>
                    <button type="button" class="btn btn-primary btn-sm" id="btn-rma-view-from-repair" style="width:100%;justify-content:center;">🛡️ Ver reclamación</button>
                </div>`;
                document.getElementById('btn-rma-view-from-repair')?.addEventListener('click', () => { if (active) this.openDetailModal(active.id); });
            } else {
                container.innerHTML = '';
            }
        } catch (e) { console.warn('RMA section error:', e); container.innerHTML = ''; }
    }

    async openNewClaimDialog(preselectRepairId = null) {
        // Cargar siempre datos frescos (puede abrirse desde el modal de reparación sin haber visitado esta vista)
        try {
            const [allRepairs, allClients] = await Promise.all([
                db.getAllReparaciones().catch(() => []),
                db.getAllClientes().catch(() => [])
            ]);
            this.repairs = this.branchFilter(allRepairs);
            this.clients = allClients;
        } catch (e) { /* usar caché previa */ }
        const eligible = this._eligibleRepairs();
        if (eligible.length === 0) {
            this.toast('No hay reparaciones entregadas con garantía activa', 'warning');
            return;
        }
        const repairMap = new Map(this.repairs.map(r => [String(r.id), r]));
        const options = eligible.map(r => {
            const cli = this.clients.find(c => String(c.id) === String(r.cliente_id || r.clienteId));
            const cliName = cli ? `${cli.nombre || ''} ${cli.apellidos || cli.apellido || ''}`.trim() : '';
            const label = `${r.marca || ''} ${r.modelo || ''}`.trim() + (cliName ? ` — ${cliName}` : '') + ` (${String(r.id).slice(0, 8)})`;
            return `<option value="${this.esc(r.id)}" ${String(r.id) === String(preselectRepairId) ? 'selected' : ''}>${this.esc(label)}</option>`;
        }).join('');

        this._openModal('rma-new-claim-modal', 'Nueva reclamación de garantía', `
            <div style="display:flex;flex-direction:column;gap:12px;">
                <div>
                    <label class="form-label">Reparación entregada con garantía activa</label>
                    <select id="rma-new-repair" class="form-input">${options}</select>
                </div>
                <div>
                    <label class="form-label">Motivo (opcional)</label>
                    <input id="rma-new-motivo" class="form-input" type="text" placeholder="Ej.: pantalla con fallo táctil">
                </div>
                <div>
                    <label class="form-label">Descripción (opcional)</label>
                    <textarea id="rma-new-descripcion" class="form-input" rows="3" placeholder="Describe brevemente la avería"></textarea>
                </div>
                <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
                    <button type="button" class="btn btn-secondary" onclick="document.getElementById('rma-new-claim-modal').remove()">Cancelar</button>
                    <button type="button" id="rma-new-submit" class="btn btn-primary">Crear reclamación</button>
                </div>
            </div>`);

        const submit = document.getElementById('rma-new-submit');
        const errorMap = {
            NO_ENTREGADA: 'La reparación aún no está entregada',
            EXPIRADA: 'La garantía ha expirado',
            RECLAMACION_ACTIVA: 'La reparación ya tiene una reclamación activa'
        };
        submit.addEventListener('click', async () => {
            const repairId = document.getElementById('rma-new-repair')?.value;
            const motivo = document.getElementById('rma-new-motivo')?.value?.trim() || null;
            const descripcion = document.getElementById('rma-new-descripcion')?.value?.trim() || null;
            if (!repairId) return;
            submit.disabled = true;
            try {
                const res = await window.RmaManager.openClaim(repairId, { motivo, descripcion });
                if (res.ok) {
                    this._closeModal('rma-new-claim-modal');
                    this.toast('Reclamación creada correctamente', 'success');
                    await this.render();
                    this.openDetailModal(res.claimId);
                    try { window.syncManager && window.syncManager.sync(true).catch(() => {}); } catch (e) { /* noop */ }
                } else {
                    this.toast(errorMap[res.reason] || 'No se pudo crear la reclamación', 'error');
                    submit.disabled = false;
                    if (res.reason === 'RECLAMACION_ACTIVA' && res.existingClaimId) {
                        this._closeModal('rma-new-claim-modal');
                        this.openDetailModal(res.existingClaimId);
                    }
                }
            } catch (e) {
                console.error(e);
                this.toast('Error al crear reclamación: ' + (e.message || e), 'error');
                submit.disabled = false;
            }
        });
    }

    async openDetailModal(claimId) {
        const ctx = await window.RmaManager.getClaimContext(claimId);
        if (!ctx) { this.toast('Reclamación no encontrada', 'error'); return; }
        const { claim, repair, client } = ctx;
        const isAdmin = await window.RmaManager.isAdmin();
        const estado = String(claim.estado || 'ABIERTA').toUpperCase();
        const color = this._estadoColor(estado);
        const device = `${repair?.marca || ''} ${repair?.modelo || ''}`.trim() || 'Reparación';
        const clientName = `${client?.nombre || ''} ${client?.apellidos || client?.apellido || ''}`.trim() || '---';
        let tecName = '';
        try {
            const users = await db.getAllUsers().catch(() => []);
            if (claim.tecnico_id || claim.tecnicoId) {
                const t = users.find(u => String(u.id) === String(claim.tecnico_id || claim.tecnicoId) || String(u.cloud_id) === String(claim.tecnico_id || claim.tecnicoId));
                tecName = t?.nombre || '';
            }
        } catch (e) { /* noop */ }
        const adminName = claim.admin_aprobacion || claim.adminAprobacion ? `#${this.esc(claim.admin_aprobacion || claim.adminAprobacion)}` : '';

        const html = `
            <div style="display:flex;flex-direction:column;gap:12px;">
                <div style="border-left:4px solid ${color};padding-left:12px;">
                    <div style="font-size:1.1rem;font-weight:800;">${this.esc(device)}</div>
                    <div style="font-size:0.82rem;font-weight:700;color:${color};text-transform:uppercase;letter-spacing:0.5px;margin-top:2px;">${this.esc(window.RmaManager.estadoLabel(estado))}</div>
                    <div style="font-size:0.8rem;color:var(--text-muted);margin-top:3px;">Apertura: ${this.esc(this._fmtDate(claim.fecha_apertura || claim.fechaApertura))}</div>
                    ${claim.fecha_resolucion || claim.fechaResolucion ? `<div style="font-size:0.8rem;color:var(--text-muted);">Resolución: ${this.esc(this._fmtDate(claim.fecha_resolucion || claim.fechaResolucion))}</div>` : ''}
                </div>
                <div style="background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:8px;padding:10px 12px;font-size:0.84rem;">
                    <div><strong>Cliente:</strong> ${this.esc(clientName)} ${client?.telefono ? `· Tel: ${this.esc(client.telefono)}` : ''}</div>
                    <div style="margin-top:3px;"><strong>Reparación original:</strong> ${this.esc(String(claim.reparacion_original_id || claim.reparacionOriginalId || '').slice(0, 8))}</div>
                    ${claim.nueva_reparacion_id || claim.nuevaReparacionId ? `<div style="margin-top:3px;"><strong>Nueva reparación (garantía):</strong> ${this.esc(String(claim.nueva_reparacion_id || claim.nuevaReparacionId).slice(0, 8))}</div>` : ''}
                    ${claim.tecnico_id || claim.tecnicoId ? `<div style="margin-top:3px;"><strong>Técnico:</strong> ${this.esc(tecName || ('#' + (claim.tecnico_id || claim.tecnicoId)))}</div>` : ''}
                    ${adminName ? `<div style="margin-top:3px;"><strong>Administrador:</strong> ${adminName}</div>` : ''}
                </div>
                ${claim.motivo ? `<div><div style="font-size:0.75rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Motivo</div><div style="font-size:0.86rem;margin-top:2px;">${this.esc(claim.motivo)}</div></div>` : ''}
                ${claim.descripcion ? `<div><div style="font-size:0.75rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Descripción</div><div style="font-size:0.86rem;margin-top:2px;">${this.esc(claim.descripcion)}</div></div>` : ''}
                <div id="rma-detail-actions" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
                    <button type="button" class="btn btn-secondary btn-sm" id="rma-btn-pdf">📄 Exportar PDF</button>
                    ${(claim.nueva_reparacion_id || claim.nuevaReparacionId) ? `<button type="button" class="btn btn-secondary btn-sm" id="rma-btn-open-repair">🔧 Ver reparación</button>` : ''}
                    ${!isAdmin && estado === 'ABIERTA' ? '<span style="font-size:0.8rem;color:var(--text-muted);align-self:center;">Solo los administradores pueden aprobar o rechazar reclamaciones</span>' : ''}
                </div>
                ${isAdmin && estado === 'ABIERTA' ? `
                <div style="border-top:1px solid var(--border-color);padding-top:12px;">
                    <div style="display:flex;gap:8px;">
                        <button type="button" class="btn btn-primary" id="rma-btn-approve" style="flex:1;background:#39ff14;color:#001100;justify-content:center;">✓ Aprobar</button>
                        <button type="button" class="btn btn-primary" id="rma-btn-reject" style="flex:1;background:#ff0055;color:#fff;justify-content:center;">✕ Rechazar</button>
                    </div>
                    <div id="rma-reject-box" style="display:none;margin-top:10px;">
                        <label class="form-label">Motivo del rechazo</label>
                        <input id="rma-reject-motivo" class="form-input" type="text" placeholder="Motivo del rechazo">
                        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                            <button type="button" class="btn btn-secondary btn-sm" id="rma-reject-cancel">Cancelar</button>
                            <button type="button" class="btn btn-sm" id="rma-reject-confirm" style="background:#ff0055;color:#fff;">Confirmar rechazo</button>
                        </div>
                    </div>
                </div>` : ''}
                ${(claim.admin_aprobacion || claim.adminAprobacion) && estado !== 'ABIERTA' ? `
                <div style="display:flex;justify-content:flex-end;">
                    <button type="button" class="btn btn-secondary btn-sm" id="rma-btn-wa">📱 Notificar por WhatsApp</button>
                </div>` : ''}
            </div>`;

        this._openModal('rma-detail-modal', 'Detalle de Reclamación', html, '560px');

        document.getElementById('rma-btn-pdf')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget; btn.disabled = true;
            try {
                await window.RmaManager.exportClaimPdf(claim.id);
                this.toast('PDF generado', 'success');
            } catch (err) { console.error(err); this.toast('Error al generar PDF: ' + (err.message || err), 'error'); }
            finally { btn.disabled = false; }
        });
        document.getElementById('rma-btn-open-repair')?.addEventListener('click', () => {
            const repId = claim.nueva_reparacion_id || claim.nuevaReparacionId;
            this._closeModal('rma-detail-modal');
            if (window.repairsUI && repairsUI.openModal) repairsUI.openModal(repId);
        });
        document.getElementById('rma-btn-approve')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget; btn.disabled = true;
            try {
                const res = await window.RmaManager.approveClaim(claim.id);
                if (res && res.ok) {
                    this.toast('Reclamación aprobada', 'success');
                    this._closeModal('rma-detail-modal');
                    await this.render();
                    await this.openDetailModal(claim.id);
                } else {
                    this.toast('No se pudo completar la operación', 'error');
                    btn.disabled = false;
                }
            } catch (err) { console.error(err); this.toast('No se pudo completar la operación', 'error'); btn.disabled = false; }
        });
        document.getElementById('rma-btn-reject')?.addEventListener('click', () => {
            const box = document.getElementById('rma-reject-box');
            if (box) box.style.display = 'block';
            document.getElementById('rma-reject-motivo')?.focus();
        });
        document.getElementById('rma-reject-cancel')?.addEventListener('click', () => {
            const box = document.getElementById('rma-reject-box');
            if (box) box.style.display = 'none';
        });
        document.getElementById('rma-reject-confirm')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget; btn.disabled = true;
            const motivo = document.getElementById('rma-reject-motivo')?.value?.trim() || null;
            try {
                const ok = await window.RmaManager.rejectClaim(claim.id, motivo);
                if (ok) {
                    this.toast('Reclamación rechazada', 'success');
                    this._closeModal('rma-detail-modal');
                    await this.render();
                } else {
                    this.toast('No se pudo completar la operación', 'error');
                    btn.disabled = false;
                }
            } catch (err) { console.error(err); this.toast('No se pudo completar la operación', 'error'); btn.disabled = false; }
        });
        document.getElementById('rma-btn-wa')?.addEventListener('click', () => {
            if (!client?.telefono) { this.toast('El cliente no tiene teléfono', 'warning'); return; }
            const deviceModel = device;
            const msg = estado === 'RECHAZADA'
                ? window.RmaManager.rejectionMessage(clientName, deviceModel, claim.id, claim.motivo)
                : window.RmaManager.approvalMessage(clientName, deviceModel, claim.id);
            window.RmaManager.openWhatsApp(client.telefono, msg);
        });
    }

    _openModal(id, title, bodyHtml, maxWidth = '520px') {
        const existing = document.getElementById(id);
        if (existing) existing.remove();
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.id = id;
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:10020;padding:16px;';
        overlay.innerHTML = `
            <div style="background:var(--bg-primary,#111827);border:1px solid var(--border-color,#374151);border-radius:12px;padding:20px;max-width:${maxWidth};width:100%;max-height:88vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,0.5);">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
                    <h2 style="margin:0;font-size:1.15rem;">${this.esc(title)}</h2>
                    <button type="button" class="btn-rma-close" style="background:none;border:none;font-size:1.5rem;cursor:pointer;color:var(--text-secondary);line-height:1;">&times;</button>
                </div>
                <div>${bodyHtml}</div>
            </div>`;
        document.body.appendChild(overlay);
        overlay.querySelector('.btn-rma-close')?.addEventListener('click', () => overlay.remove());
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    }

    _closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.remove();
    }
}

window.rmaUI = new RmaUI();
