class RecordatoriosUI {
    constructor() {
        this.items = [];
        this._checkInterval = null;
    }

    async render() {
        const container = document.getElementById('view-recordatorios');
        if (!container) return;

        this.items = await db.getAllRecordatorios();
        container.innerHTML = this.renderHtml();
        this.bindEvents();
        this.startReminderCheck();
    }

    renderHtml() {
        const pendientes = this.items.filter(r => !r.completado);
        const completados = this.items.filter(r => r.completado);

        return `
            <header class="content-header">
                <h1 class="page-title">⏰ Recordatorios</h1>
                <button class="btn btn-primary" id="btn-nuevo-recordatorio">+ Nuevo recordatorio</button>
            </header>
            <div class="content-body" style="padding: var(--spacing-lg);">
                <div style="display:flex; gap:20px; margin-bottom:20px;">
                    <div style="flex:1; padding:15px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:2rem; font-weight:700;">${pendientes.length}</div>
                        <div style="color:var(--text-muted);">Pendientes</div>
                    </div>
                    <div style="flex:1; padding:15px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:2rem; font-weight:700;">${completados.length}</div>
                        <div style="color:var(--text-muted);">Completados</div>
                    </div>
                </div>
                <div style="display:flex; gap:10px; margin-bottom:15px;">
                    <button class="btn btn-sm btn-secondary tab-filter active" data-filter="all">Todos</button>
                    <button class="btn btn-sm btn-secondary tab-filter" data-filter="pending">Pendientes</button>
                    <button class="btn btn-sm btn-secondary tab-filter" data-filter="completed">Completados</button>
                </div>
                <div id="recordatorios-list" style="display:flex; flex-direction:column; gap:8px;">
                    ${this.renderList(pendientes, completados, 'all')}
                </div>
            </div>
        `;
    }

    renderList(pendientes, completados, filter) {
        let items = [];
        if (filter === 'all') items = [...pendientes, ...completados];
        else if (filter === 'pending') items = pendientes;
        else items = completados;

        if (!items.length) {
            return '<div style="text-align:center; padding:40px; color:var(--text-muted);">No hay recordatorios.</div>';
        }

        items.sort((a, b) => (a.fecha || 0) - (b.fecha || 0));

        return items.map(r => {
            const expired = r.fecha && r.fecha <= Date.now() && !r.completado;
            return `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 15px; background:var(--card-bg); border-radius:8px; border:1px solid ${expired ? 'var(--danger)' : 'var(--border-color)'}; ${r.completado ? 'opacity:0.6;' : ''}">
                    <div style="display:flex; align-items:center; gap:12px; flex:1;">
                        <input type="checkbox" ${r.completado ? 'checked' : ''} data-id="${r.id}" style="width:18px; height:18px; cursor:pointer;">
                        <div>
                            <div style="font-weight:600; ${r.completado ? 'text-decoration:line-through;' : ''}">${this.escapeHtml(r.titulo || '')}</div>
                            ${r.descripcion ? `<div style="font-size:12px; color:var(--text-muted);">${this.escapeHtml(r.descripcion)}</div>` : ''}
                            ${r.fecha ? `<div style="font-size:11px; color:${expired ? 'var(--danger)' : 'var(--text-muted)'};">${this.formatDate(r.fecha)}${expired ? ' ⚠️ Vencido' : ''}</div>` : ''}
                        </div>
                    </div>
                    <button class="btn btn-icon btn-sm btn-delete" data-action="delete-rec" data-id="${r.id}" title="Eliminar" style="color:var(--danger);">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        </svg>
                    </button>
                </div>
            `;
        }).join('');
    }

    async bindEvents() {
        document.getElementById('btn-nuevo-recordatorio')?.addEventListener('click', () => this.showCreateModal());

        document.querySelectorAll('.tab-filter').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.tab-filter').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.applyFilter(btn.dataset.filter);
            });
        });

        document.getElementById('recordatorios-list')?.addEventListener('change', async (e) => {
            if (e.target.type === 'checkbox') {
                const id = e.target.dataset.id;
                if (e.target.checked) {
                    await db.completarRecordatorio(id);
                }
                await this.render();
            }
        });

        document.getElementById('recordatorios-list')?.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-action="delete-rec"]');
            if (btn) {
                const id = btn.dataset.id;
                if (confirm('¿Eliminar este recordatorio?')) {
                    await db.deleteRecordatorio(id);
                    await this.render();
                }
            }
        });
    }

    applyFilter(filter) {
        const pendientes = this.items.filter(r => !r.completado);
        const completados = this.items.filter(r => r.completado);
        document.getElementById('recordatorios-list').innerHTML = this.renderList(pendientes, completados, filter);
    }

    showCreateModal() {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.style.display = 'flex';
        overlay.innerHTML = `
            <div class="modal" style="max-width:450px;">
                <div class="modal-header">
                    <h2 class="modal-title">Nuevo recordatorio</h2>
                    <button class="modal-close" id="modal-close-rec">&times;</button>
                </div>
                <div class="modal-body">
                    <label>Título</label>
                    <input type="text" id="rec-titulo" class="form-input" placeholder="Ej: Llamar a cliente" style="width:100%; margin-bottom:10px;">
                    <label>Descripción (opcional)</label>
                    <textarea id="rec-descripcion" class="form-input" rows="2" placeholder="Detalles..." style="width:100%; margin-bottom:10px;"></textarea>
                    <label>Fecha</label>
                    <input type="datetime-local" id="rec-fecha" class="form-input" style="width:100%; margin-bottom:15px;">
                    <div style="display:flex; gap:10px; justify-content:flex-end;">
                        <button class="btn btn-secondary" id="btn-cancel-rec">Cancelar</button>
                        <button class="btn btn-primary" id="btn-save-rec">Guardar</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        const now = new Date();
        now.setHours(now.getHours() + 1);
        document.getElementById('rec-fecha').value = now.toISOString().slice(0, 16);

        document.getElementById('modal-close-rec').onclick = () => overlay.remove();
        document.getElementById('btn-cancel-rec').onclick = () => overlay.remove();
        document.getElementById('btn-save-rec').onclick = async () => {
            const titulo = document.getElementById('rec-titulo').value.trim();
            if (!titulo) return app.showToast('El título es obligatorio', 'error');
            await db.saveRecordatorio({
                titulo,
                descripcion: document.getElementById('rec-descripcion').value.trim(),
                fecha: new Date(document.getElementById('rec-fecha').value).getTime(),
                completado: 0
            });
            overlay.remove();
            await this.render();
            app.showToast('Recordatorio creado', 'success');
        };

        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) overlay.remove();
        });
    }

    startReminderCheck() {
        if (this._checkInterval) clearInterval(this._checkInterval);
        this._checkInterval = setInterval(async () => {
            const pendientes = await db.getRecordatoriosPendientes();
            for (const r of pendientes) {
                if (r._notified) continue;
                r._notified = true;
                if (Notification.permission === 'granted') {
                    new Notification('Recordatorio', { body: r.titulo });
                }
            }
        }, 30000);
        if (Notification.permission === 'default') {
            Notification.requestPermission();
        }
    }

    escapeHtml(text) {
        if (!text) return '';
        return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    formatDate(ts) {
        if (!ts) return 'N/A';
        const d = new Date(ts);
        if (isNaN(d)) return ts;
        return d.toLocaleString('es-ES', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    }
}

window.recordatoriosUI = new RecordatoriosUI();
