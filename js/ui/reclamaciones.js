/**
 * Reclamaciones UI Module
 * Gestión de Hojas de Reclamaciones oficiales e incidencias de clientes
 */
class ReclamacionesUI {
    constructor() {
        this.reclamaciones = [];
        this.clientes = [];
        this.searchQuery = '';
        this.filterEstado = '';
    }

    async init() {
        // Event Listeners
        document.getElementById('btn-add-reclamacion')?.addEventListener('click', () => this.openModal());
        document.getElementById('search-reclamaciones')?.addEventListener('input', (e) => {
            this.searchQuery = e.target.value;
            this.render();
        });
        document.getElementById('filter-rec-estado')?.addEventListener('change', (e) => {
            this.filterEstado = e.target.value;
            this.render();
        });
        document.getElementById('form-reclamacion')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveReclamacion();
        });
        document.getElementById('form-resolver-reclamacion')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveResolucion();
        });

        // Close modal buttons
        document.querySelectorAll('[data-close-modal="modal-reclamacion"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeModal());
        });
        document.querySelectorAll('[data-close-modal="modal-resolver-reclamacion"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeResolveModal());
        });
    }

    async render() {
        try {
            this.clientes = await db.getAllClientes();
            this.reclamaciones = await db.getAllReclamaciones();

            // Filtrar búsqueda
            if (this.searchQuery) {
                const q = this.searchQuery.toLowerCase();
                this.reclamaciones = this.reclamaciones.filter(r => {
                    const c = this.clientes.find(cl => cl.id === r.cliente_id);
                    const name = c ? c.nombre.toLowerCase() : '';
                    return (r.numero || '').toLowerCase().includes(q) ||
                           (r.descripcion || '').toLowerCase().includes(q) ||
                           name.includes(q);
                });
            }

            // Filtrar estado
            if (this.filterEstado) {
                this.reclamaciones = this.reclamaciones.filter(r => r.estado === this.filterEstado);
            }

            // Ordenar por fecha reciente
            this.reclamaciones.sort((a, b) => b.fecha - a.fecha);

            const grid = document.getElementById('reclamaciones-grid');
            const empty = document.getElementById('empty-reclamaciones');
            if (!grid) return;

            if (this.reclamaciones.length === 0) {
                grid.innerHTML = '';
                if (empty) empty.style.display = 'flex';
                return;
            }

            if (empty) empty.style.display = 'none';
            grid.innerHTML = this.reclamaciones.map(r => this.renderCard(r)).join('');
            this.attachCardListeners();
        } catch (e) {
            console.error('Error rendering reclamaciones:', e);
        }
    }

    getClienteName(clienteId) {
        const c = this.clientes.find(cl => cl.id === clienteId);
        return c ? `${c.nombre} ${c.apellido || ''}`.trim() : 'Cliente desconocido';
    }

    renderCard(rec) {
        const clienteName = this.getClienteName(rec.cliente_id);
        const fechaStr = new Date(rec.fecha).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });

        let badgeClass = 'pending';
        let estadoLabel = 'PENDIENTE';
        if (rec.estado === 'EN_TRAMITE') { badgeClass = 'in-progress'; estadoLabel = 'EN TRÁMITE'; }
        else if (rec.estado === 'RESUELTA') { badgeClass = 'completed'; estadoLabel = 'RESUELTA'; }
        else if (rec.estado === 'RECHAZADA') { badgeClass = 'cancelled'; estadoLabel = 'RECHAZADA'; }

        return `
            <div class="card" data-id="${rec.id}">
                <div style="flex: 1; min-width: 0; text-align: left;">
                    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
                        <h3 class="card-title" style="margin: 0; font-size: 1rem; font-weight: 700; color: var(--text-primary);">
                            ${rec.numero || 'REC-000'}
                        </h3>
                        <span class="status-badge ${badgeClass}">${estadoLabel}</span>
                    </div>
                    <div style="font-size: 0.9rem; color: var(--text-secondary); margin-bottom: 4px;">
                        <strong>Cliente:</strong> ${this.escapeHtml(clienteName)}
                    </div>
                    <div style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 8px;">
                        <strong>Tipo:</strong> ${rec.tipo || 'SERVICIO'} · Fecha: ${fechaStr}
                    </div>
                    <div style="font-size: 0.85rem; color: var(--text-secondary); background: rgba(255,255,255,0.03); padding: 8px; border-radius: 6px; border-left: 3px solid var(--cyber-pink); max-height: 60px; overflow: hidden; text-overflow: ellipsis;">
                        ${this.escapeHtml(rec.descripcion || 'Sin descripción')}
                    </div>
                    ${rec.respuesta_taller ? `
                        <div style="margin-top: 6px; font-size: 0.8rem; color: var(--status-success); font-style: italic;">
                            ✓ Respuesta: ${this.escapeHtml(rec.respuesta_taller)}
                        </div>
                    ` : ''}
                </div>
                <div style="display: flex; gap: 6px; flex-shrink: 0; align-items: center; margin-top: 10px;">
                    <button class="btn btn-icon btn-sm btn-rec-pdf" data-id="${rec.id}" title="Generar PDF Oficial">
                        📄
                    </button>
                    <button class="btn btn-icon btn-sm btn-rec-resolve" data-id="${rec.id}" title="Resolver / Responder">
                        💬
                    </button>
                    <button class="btn btn-icon btn-sm btn-rec-edit" data-id="${rec.id}" title="Editar">
                        ✏️
                    </button>
                    <button class="btn btn-icon btn-sm btn-rec-delete" data-id="${rec.id}" title="Eliminar" style="color: var(--danger);">
                        🗑️
                    </button>
                </div>
            </div>
        `;
    }

    attachCardListeners() {
        document.querySelectorAll('#reclamaciones-grid .btn-rec-pdf').forEach(btn => {
            btn.addEventListener('click', () => this.generatePDF(btn.dataset.id));
        });
        document.querySelectorAll('#reclamaciones-grid .btn-rec-resolve').forEach(btn => {
            btn.addEventListener('click', () => this.openResolveModal(btn.dataset.id));
        });
        document.querySelectorAll('#reclamaciones-grid .btn-rec-edit').forEach(btn => {
            btn.addEventListener('click', () => this.openModal(btn.dataset.id));
        });
        document.querySelectorAll('#reclamaciones-grid .btn-rec-delete').forEach(btn => {
            btn.addEventListener('click', () => {
                app.confirmDelete(
                    'Eliminar Reclamación',
                    '¿Estás seguro de que deseas eliminar este registro de reclamación?',
                    async () => {
                        await db.deleteReclamacion(btn.dataset.id);
                        await this.render();
                        app.showToast('Reclamación eliminada', 'success');
                    }
                );
            });
        });
    }

    async openModal(id = null) {
        const modal = document.getElementById('modal-reclamacion');
        if (!modal) return;
        const form = document.getElementById('form-reclamacion');
        form.reset();
        document.getElementById('rec-id').value = '';

        // Cargar clientes en el select
        const clientes = await db.getAllClientes();
        const selectCliente = document.getElementById('rec-cliente');
        selectCliente.innerHTML = '<option value="">Seleccione Cliente...</option>' +
            clientes.map(c => `<option value="${c.id}">${this.escapeHtml(c.nombre)} ${this.escapeHtml(c.apellido || '')}</option>`).join('');

        if (id) {
            const rec = await db.getReclamacion(id);
            if (rec) {
                document.getElementById('rec-id').value = rec.id;
                document.getElementById('rec-numero').value = rec.numero || '';
                document.getElementById('rec-cliente').value = rec.cliente_id || '';
                document.getElementById('rec-tipo').value = rec.tipo || 'SERVICIO';
                document.getElementById('rec-descripcion').value = rec.descripcion || '';
                document.getElementById('rec-peticion').value = rec.peticion_cliente || '';
                document.getElementById('rec-estado').value = rec.estado || 'PENDIENTE';
            }
        } else {
            const nextNum = await db.generateNextReclamacionNumber();
            document.getElementById('rec-numero').value = nextNum;
            document.getElementById('rec-estado').value = 'PENDIENTE';
        }

        modal.classList.add('active');
    }

    closeModal() {
        document.getElementById('modal-reclamacion')?.classList.remove('active');
    }

    async saveReclamacion() {
        const id = document.getElementById('rec-id').value;
        const rec = {
            id: id || undefined,
            numero: document.getElementById('rec-numero').value.trim(),
            cliente_id: document.getElementById('rec-cliente').value,
            fecha: Date.now(),
            tipo: document.getElementById('rec-tipo').value,
            descripcion: document.getElementById('rec-descripcion').value.trim(),
            peticion_cliente: document.getElementById('rec-peticion').value.trim(),
            estado: document.getElementById('rec-estado').value
        };

        if (!rec.cliente_id) {
            app.showToast('Seleccione un cliente para la reclamación', 'error');
            return;
        }

        await db.saveReclamacion(rec);
        this.closeModal();
        await this.render();
        app.showToast('Hoja de reclamación guardada', 'success');
    }

    async openResolveModal(id) {
        const rec = await db.getReclamacion(id);
        if (!rec) return;

        document.getElementById('rec-resolve-id').value = rec.id;
        document.getElementById('rec-resolve-estado').value = rec.estado === 'PENDIENTE' ? 'RESUELTA' : rec.estado;
        document.getElementById('rec-resolve-respuesta').value = rec.respuesta_taller || '';

        document.getElementById('modal-resolver-reclamacion')?.classList.add('active');
    }

    closeResolveModal() {
        document.getElementById('modal-resolver-reclamacion')?.classList.remove('active');
    }

    async saveResolucion() {
        const id = document.getElementById('rec-resolve-id').value;
        const rec = await db.getReclamacion(id);
        if (!rec) return;

        rec.estado = document.getElementById('rec-resolve-estado').value;
        rec.respuesta_taller = document.getElementById('rec-resolve-respuesta').value.trim();
        rec.fecha_resolucion = Date.now();

        await db.saveReclamacion(rec);
        this.closeResolveModal();
        await this.render();
        app.showToast('Resolución de reclamación actualizada', 'success');
    }

    async generatePDF(id) {
        const rec = await db.getReclamacion(id);
        if (!rec) return;

        const cliente = await db.getCliente(rec.cliente_id);
        const companyName = (await db.getConfig('company_name')) || 'Mi Empresa de Reparaciones';
        const companyAddress = (await db.getConfig('company_address')) || '';
        const companyDni = (await db.getConfig('company_dni')) || '';
        const companyPhone = (await db.getConfig('company_phone')) || '';

        const html = `
            <!DOCTYPE html>
            <html lang="es">
            <head>
                <meta charset="UTF-8">
                <title>Hoja de Reclamación ${rec.numero}</title>
                <style>
                    body { font-family: 'Segoe UI', Arial, sans-serif; padding: 25px; color: #1e293b; line-height: 1.5; }
                    .header { text-align: center; border-bottom: 3px solid #dc2626; padding-bottom: 15px; margin-bottom: 25px; }
                    .header h1 { color: #dc2626; margin: 0; font-size: 24px; text-transform: uppercase; letter-spacing: 1px; }
                    .header p { margin: 5px 0 0 0; color: #64748b; font-size: 14px; }
                    .box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 15px; margin-bottom: 20px; }
                    .box-title { font-weight: bold; text-transform: uppercase; font-size: 12px; color: #475569; margin-bottom: 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
                    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; }
                    .label { font-weight: bold; color: #334155; }
                    .footer { text-align: center; margin-top: 40px; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 15px; }
                </style>
            </head>
            <body>
                <div class="header">
                    <h1>HOJA OFICIAL DE RECLAMACIÓN</h1>
                    <p>Nº de Expediente: <strong>${rec.numero}</strong> · Fecha: ${new Date(rec.fecha).toLocaleDateString('es-ES')}</p>
                </div>

                <div class="grid-2">
                    <div class="box">
                        <div class="box-title">DATOS DEL ESTABLECIMIENTO</div>
                        <div><span class="label">Empresa:</span> ${this.escapeHtml(companyName)}</div>
                        <div><span class="label">NIF/CIF:</span> ${this.escapeHtml(companyDni)}</div>
                        <div><span class="label">Dirección:</span> ${this.escapeHtml(companyAddress)}</div>
                        <div><span class="label">Teléfono:</span> ${this.escapeHtml(companyPhone)}</div>
                    </div>
                    <div class="box">
                        <div class="box-title">DATOS DEL RECLAMANTE</div>
                        <div><span class="label">Nombre:</span> ${this.escapeHtml(cliente ? cliente.nombre + ' ' + (cliente.apellido || '') : 'Desconocido')}</div>
                        <div><span class="label">DNI/NIF:</span> ${this.escapeHtml(cliente ? cliente.dni || '-' : '-')}</div>
                        <div><span class="label">Teléfono:</span> ${this.escapeHtml(cliente ? cliente.telefono || '-' : '-')}</div>
                        <div><span class="label">Email:</span> ${this.escapeHtml(cliente ? cliente.email || '-' : '-')}</div>
                    </div>
                </div>

                <div class="box">
                    <div class="box-title">MOTIVO DE LA RECLAMACIÓN (${rec.tipo || 'GENERAL'})</div>
                    <p style="white-space: pre-wrap; margin: 5px 0;">${this.escapeHtml(rec.descripcion)}</p>
                </div>

                <div class="box">
                    <div class="box-title">SOLICITUD / PETICIÓN DEL CLIENTE</div>
                    <p style="white-space: pre-wrap; margin: 5px 0;">${this.escapeHtml(rec.peticion_cliente || 'Sin petición específica')}</p>
                </div>

                ${rec.respuesta_taller ? `
                <div class="box" style="border-color: #22c55e; background: #f0fdf4;">
                    <div class="box-title" style="color: #15803d;">RESPUESTA Y ALLEGACIONES DEL ESTABLECIMIENTO (${rec.estado})</div>
                    <p style="white-space: pre-wrap; margin: 5px 0;">${this.escapeHtml(rec.respuesta_taller)}</p>
                    ${rec.fecha_resolucion ? `<div style="font-size: 11px; color: #166534; margin-top: 10px;">Fecha de resolución: ${new Date(rec.fecha_resolucion).toLocaleDateString('es-ES')}</div>` : ''}
                </div>
                ` : ''}

                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 50px; text-align: center;">
                    <div>
                        <div style="border-top: 1px solid #94a3b8; padding-top: 5px; font-size: 12px; color: #475569;">Firma del Reclamante</div>
                    </div>
                    <div>
                        <div style="border-top: 1px solid #94a3b8; padding-top: 5px; font-size: 12px; color: #475569;">Firma y Sello de la Empresa</div>
                    </div>
                </div>

                <div class="footer">
                    Documento expedido de conformidad con la legislación de consumo aplicable.
                </div>
            </body>
            </html>
        `;

        if (window.printer && window.printer.showDocumentPreview) {
            window.printer.showDocumentPreview(html, `Hoja de Reclamación ${rec.numero}`);
        } else {
            const win = window.open('', '_blank');
            win.document.write(html);
            win.document.close();
        }
    }

    escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str || '';
        return div.innerHTML;
    }
}

window.reclamacionesUI = new ReclamacionesUI();
