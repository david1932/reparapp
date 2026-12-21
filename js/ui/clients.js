/**
 * Clients UI Module
 * Interfaz de gestión de clientes
 */

class ClientsUI {
    constructor() {
        this.clientes = [];
        this.searchQuery = '';
    }

    /**
     * Inicializa el módulo
     */
    init() {
        // Botón nuevo cliente
        document.getElementById('btn-add-cliente')?.addEventListener('click', () => {
            this.openModal();
        });

        // Búsqueda
        document.getElementById('search-clientes')?.addEventListener('input', (e) => {
            this.searchQuery = e.target.value;
            this.render();
        });

        // Formulario
        document.getElementById('form-cliente')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveCliente();
        });

        // Cerrar modal
        document.querySelectorAll('[data-close-modal="modal-cliente"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeModal());
        });

        // View Mode Toggle
        document.querySelectorAll('#view-clientes .view-mode-toggle button').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.classList.contains('mode-list') ? 'mode-list' :
                    btn.classList.contains('mode-small') ? 'mode-small' : 'mode-large';
                this.setViewMode(mode);
            });
        });

        // Restore saved view mode
        this.setViewMode(localStorage.getItem('clients-view-mode') || 'mode-large');
    }

    setViewMode(mode) {
        // Update grid class
        const grid = document.getElementById('clientes-grid');
        grid.classList.remove('mode-list', 'mode-small', 'mode-large');
        grid.classList.add(mode);

        // Update active button
        document.querySelectorAll('#view-clientes .view-mode-toggle button').forEach(btn => {
            btn.classList.remove('active');
            if (btn.classList.contains(mode)) {
                btn.classList.add('active');
            }
        });

        // Save preference
        localStorage.setItem('clients-view-mode', mode);
    }

    /**
     * Renderiza la lista de clientes
     */
    async render() {
        try {
            // Obtener clientes
            if (this.searchQuery) {
                this.clientes = await db.searchClientes(this.searchQuery);
            } else {
                this.clientes = await db.getAllClientes();
            }

            if (window.sucursalesUI) {
                this.clientes = window.sucursalesUI.filterByBranch(this.clientes);
            }

            // Filter out system clients (Cliente General, Cliente TPV) from the visible list to prevent accidental deletion
            this.clientes = this.clientes.filter(c => {
                const id = String(c.id || '').toUpperCase();
                const name = `${c.nombre || ''} ${c.apellidos || c.apellido || ''}`.trim().toLowerCase();
                const dni = String(c.dni || '').toUpperCase();
                
                const isSystemId = id === 'CLIENTE_GENERAL' || id === 'CLIENTE_TPV';
                const isSystemName = name.includes('cliente general') || name.includes('cliente tpv');
                const isSystemDni = dni === 'TPV' || dni === '00000000T';
                
                return !isSystemId && !isSystemName && !isSystemDni;
            });

            // Ordenar por nombre
            this.clientes.sort((a, b) => a.nombre.localeCompare(b.nombre));

            const grid = document.getElementById('clientes-grid');
            const empty = document.getElementById('empty-clientes');

            if (this.clientes.length === 0) {
                grid.innerHTML = '';
                empty.style.display = 'flex';
                return;
            }

            empty.style.display = 'none';
            grid.innerHTML = this.clientes.map(cliente => this.renderCard(cliente)).join('');

            // Event listeners para acciones
            this.attachCardListeners();
        } catch (error) {
            console.error('Error rendering clients:', error);
            app.showToast(i18n.t('toast_error_loading'), 'error');
        }
    }

    /**
     * Renderiza una tarjeta de cliente
     */
    renderCard(cliente) {
        return `
            <div class="card" data-id="${cliente.id}">
                <!-- Left: Client data -->
                <div style="flex: 1; min-width: 0; text-align: left;">
                    <h3 class="card-title" style="margin: 0 0 4px 0; font-size: 1rem; font-weight: 700; color: var(--text-primary); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">
                        ${this.escapeHtml(cliente.nombre)} ${this.escapeHtml(cliente.apellido || cliente.apellidos || '')}
                    </h3>
                    <div style="display: flex; flex-direction: column; gap: 2px; font-size: 0.9rem; color: var(--text-secondary);">
                        ${cliente.dni ? `
                        <div style="display: flex; align-items: center; gap: 4px;">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 13px; height: 13px; color: var(--text-muted); flex-shrink: 0;">
                                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                            </svg>
                            <span>DNI: ${this.escapeHtml(cliente.dni)}</span>
                        </div>
                        ` : ''}
                        <div style="display: flex; align-items: center; gap: 4px;">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 13px; height: 13px; color: var(--text-muted); flex-shrink: 0;">
                                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
                            </svg>
                            <span>Tel: ${this.escapeHtml(cliente.telefono || 'N/A')}</span>
                        </div>
                        ${cliente.email ? `
                        <div style="display: flex; align-items: center; gap: 4px;">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 13px; height: 13px; color: var(--text-muted); flex-shrink: 0;">
                                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                                <polyline points="22,6 12,13 2,6"></polyline>
                            </svg>
                            <span>${this.escapeHtml(cliente.email)}</span>
                        </div>
                        ` : ''}
                    </div>
                </div>
                <!-- Right: Action buttons -->
                <div style="display: flex; gap: 6px; flex-shrink: 0; align-items: center;">
                    ${(cliente.telefono || '').trim() ? `<button class="btn btn-icon btn-sm" data-action="cli-wa" data-id="${cliente.id}" title="WhatsApp" style="color:#25D366;font-size:1rem;">💬</button>
                    <button class="btn btn-icon btn-sm" data-action="cli-call" data-id="${cliente.id}" title="Llamar" style="font-size:1rem;">📞</button>` : ''}
                    ${(cliente.email || '').trim() ? `<button class="btn btn-icon btn-sm" data-action="cli-email" data-id="${cliente.id}" title="Enviar email" style="font-size:1rem;">📧</button>` : ''}
                    ${(cliente.direccion || '').trim() ? `<button class="btn btn-icon btn-sm" data-action="cli-map" data-id="${cliente.id}" title="Ver en el mapa" style="font-size:1rem;">🗺️</button>` : ''}
                    <button class="btn btn-icon btn-sm btn-edit" data-action="edit" data-id="${cliente.id}" title="${i18n.t('btn_edit')}">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                        </svg>
                    </button>
                    <button class="btn btn-icon btn-sm btn-detail" data-action="detalle" data-id="${cliente.id}" title="Ver detalle">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                            <circle cx="12" cy="12" r="3"></circle>
                        </svg>
                    </button>
                    <button class="btn btn-icon btn-sm btn-delete" data-action="delete" data-id="${cliente.id}" title="${i18n.t('btn_delete')}" style="color: var(--danger);">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        </svg>
                    </button>
                </div>
            </div>
        `;
    }

    /**
     * Adjunta listeners a las tarjetas
     */
    attachCardListeners() {
        // Acciones rápidas de contacto
        document.querySelectorAll('[data-action="cli-wa"],[data-action="cli-call"],[data-action="cli-email"],[data-action="cli-map"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                await this.contactClient(btn.dataset.id, btn.dataset.action.replace('cli-', ''));
            });
        });

        // Editar
        document.querySelectorAll('[data-action="edit"]').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                this.openModal(id);
            });
        });

        // Ver reparaciones
        document.querySelectorAll('[data-action="repairs"]').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                // Navegar a reparaciones y filtrar por cliente
                navigation.navigateTo('reparaciones', { clienteId: id });
            });
        });

        // Detalle cliente
        document.querySelectorAll('[data-action="detalle"]').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                navigation.navigateTo('cliente-detalle', { clienteId: id });
            });
        });

        // Eliminar
        document.querySelectorAll('.btn-delete[data-action="delete"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation(); // Evitar abrir modal
                const id = btn.dataset.id;
                // Loose equality or String conversion to handle potential type mismatch (string vs number)
                const cliente = this.clientes.find(c => String(c.id) === String(id));
                if (cliente) {
                    app.confirmDelete(
                        i18n.t('cli_delete_confirm', { name: cliente.nombre }),
                        i18n.t('cli_delete_warning'),
                        async () => {
                            await this.deleteCliente(id);
                        }
                    );
                } else {
                    console.error('Cliente no encontrado para eliminar:', id);
                    // Fallback para permitir eliminar incluso si no se encuentra en el array local
                    app.confirmDelete(
                        i18n.t('dlg_delete_confirm'),
                        i18n.t('dlg_delete_warning'),
                        async () => {
                            await this.deleteCliente(id);
                        }
                    );
                }
            });
        });

        // Click en la tarjeta para editar (UX improvement)
        document.querySelectorAll('.card[data-id]').forEach(card => {
            card.addEventListener('click', (e) => {
                // Si el click fue en un botón o dentro de un botón, ignorar
                if (e.target.closest('button')) return;

                const id = card.dataset.id;
                this.openModal(id);
            });
            // Añadir cursor pointer
            card.style.cursor = 'pointer';
        });
    }

    async contactClient(id, type) {
        const cliente = await db.getCliente(id).catch(() => null);
        if (!cliente) return;
        const phone = String(cliente.telefono || '').replace(/[^0-9+]/g, '').replace(/^\+/, '');
        if (type === 'call') { if (phone) window.location.href = 'tel:' + phone; return; }
        if (type === 'map') {
            const addr = [cliente.direccion, cliente.cp, cliente.sucursalId && cliente.sucursalId !== 'default' ? '' : ''].filter(Boolean).join(' ');
            if (addr) window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addr), '_blank');
            return;
        }
        if (type === 'wa') {
            const empresa = await db.getConfig('company_name').catch(() => '') || 'el taller';
            const msg = `Hola ${cliente.nombre || ''}, le contactamos desde ${empresa}.`;
            const url = window.buildWhatsAppUrl ? window.buildWhatsAppUrl(phone, msg) : `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
            window.open(url, '_blank');
            return;
        }
        if (type === 'email' && cliente.email) {
            const empresa = await db.getConfig('company_name').catch(() => '') || 'ReparApp';
            const tplSub = await db.getConfig('tpl_email_subject').catch(() => '') || 'Consulta de {CLIENTE} - {EMPRESA}';
            const tplBody = await db.getConfig('tpl_email_body').catch(() => '') || 'Hola {CLIENTE},\n\nLe contactamos desde {EMPRESA}.\n\nSaludos.';
            const nombre = `${cliente.nombre || ''} ${cliente.apellido || cliente.apellidos || ''}`.trim() || 'cliente';
            const subject = String(tplSub).replaceAll('{CLIENTE}', nombre).replaceAll('{EMPRESA}', empresa);
            const body = String(tplBody).replaceAll('{CLIENTE}', nombre).replaceAll('{EMPRESA}', empresa);
            window.location.href = `mailto:${cliente.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        }
    }

    /**
     * Abre el modal de cliente
     */
    async openModal(id = null) {
        const modal = document.getElementById('modal-cliente');
        const title = document.getElementById('modal-cliente-title');
        const form = document.getElementById('form-cliente');

        form.reset();
        document.getElementById('cliente-id').value = '';

        if (id) {
            // Modo edición
            title.textContent = i18n.t('cli_edit_title');
            const cliente = await db.getCliente(id);
            if (cliente) {
                document.getElementById('cliente-id').value = cliente.id;
                document.getElementById('cliente-nombre').value = cliente.nombre || '';
                document.getElementById('cliente-apellido').value = cliente.apellido || cliente.apellidos || '';
                document.getElementById('cliente-tipo-via').value = cliente.tipo_via || cliente.tipoVia || '';
                document.getElementById('cliente-cp').value = cliente.cp || cliente.codigo_postal || '';
                document.getElementById('cliente-telefono').value = cliente.telefono;
                document.getElementById('cliente-email').value = cliente.email || '';
                document.getElementById('cliente-direccion').value = cliente.direccion || '';
                document.getElementById('cliente-dni').value = cliente.dni || '';
                document.getElementById('cliente-notas').value = cliente.notas || '';
            }
        } else {
            title.textContent = i18n.t('mod_client_new');
        }

        modal.classList.add('active');
    }

    /**
     * Cierra el modal de cliente
     */
    closeModal() {
        document.getElementById('modal-cliente').classList.remove('active');
    }

    /**
     * Guarda un cliente
     */
    async saveCliente() {
        try {
            const id = document.getElementById('cliente-id').value;
            const cliente = {
                nombre: document.getElementById('cliente-nombre').value.trim(),
                apellido: document.getElementById('cliente-apellido').value.trim() || null,
                apellidos: document.getElementById('cliente-apellido').value.trim() || null,
                tipo_via: document.getElementById('cliente-tipo-via')?.value || '',
                tipoVia: document.getElementById('cliente-tipo-via')?.value || '',
                cp: document.getElementById('cliente-cp')?.value.trim() || '',
                direccion: document.getElementById('cliente-direccion').value.trim() || null,
                dni: document.getElementById('cliente-dni').value.trim() || null,
                telefono: document.getElementById('cliente-telefono').value.trim(),
                email: document.getElementById('cliente-email').value.trim() || null,
                notas: document.getElementById('cliente-notas').value.trim() || null
            };

            if (id) {
                cliente.id = id;
            }

            await db.saveCliente(cliente);
            this.closeModal();
            await this.render();

            app.showToast(id ? i18n.t('toast_updated') : i18n.t('toast_saved'), 'success');
        } catch (error) {
            console.error('Error saving client:', error);
            app.showToast(i18n.t('toast_error'), 'error');
        }
    }

    /**
     * Elimina un cliente
     */
    async deleteCliente(id) {
        if (id === 'CLIENTE_GENERAL') {
            app.showToast('No se puede eliminar el Cliente General', 'error');
            return;
        }

        try {
            await db.deleteCliente(id);
            await this.render();
            app.showToast(i18n.t('toast_deleted'), 'success');
        } catch (error) {
            console.error('Error deleting client:', error);
            app.showToast(i18n.t('toast_error'), 'error');
        }
    }

    /**
     * Obtiene la etiqueta del tipo de dispositivo
     */
    getDispositivoLabel(dispositivo) {
        if (window.i18n) {
            const keys = {
                'movil': 'dev_movil',
                'tablet': 'dev_tablet',
                'ordenador': 'dev_ordenador',
                'videoconsola': 'dev_videoconsola',
                'otro': 'dev_otro'
            };
            if (keys[dispositivo]) return i18n.t(keys[dispositivo]);
        }

        const labels = {
            'movil': 'Móvil',
            'tablet': 'Tablet',
            'ordenador': 'Ordenador',
            'videoconsola': 'Videoconsola',
            'otro': 'Otro'
        };
        return labels[dispositivo] || dispositivo;
    }

    /**
     * Escapa HTML para prevenir XSS
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text || '';
        return div.innerHTML;
    }
}

// Instancia global
const clientsUI = new ClientsUI();
