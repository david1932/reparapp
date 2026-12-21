/**
 * Repairs UI Module
 * Interfaz de gestión de reparaciones
 */

class RepairsUI {
    constructor() {
        this.reparaciones = [];
        this.clientes = [];
        this.searchQuery = '';
        this.filterEstado = '';
        this.filterClienteId = null;
        this.filterDispositivo = '';
        this.filterDesde = '';
        this.filterHasta = '';
        this.templates = null;
        this.usedParts = []; // Current repair parts
        this.repairPhotos = []; // Current repair photos (base64; alineadas con repairPhotoDriveIds)
        this.repairPhotoDriveIds = []; // Drive file ID por cada slot de repairPhotos (null si pendiente)
        this.removedPhotoDriveIds = []; // Drive IDs de fotos eliminadas en esta edición
        this.partsSearchWidget = null;
        this.allProducts = []; // Cache for search
        this.stream = null; // Camera stream
        this.patternSequence = []; // Current pattern lock dot sequence
        this.patternLockInitialized = false;
        this.itemsPerPage = 20;
        this.displayedCount = 20;
    }

    /**
     * Inicializa el módulo
     */
    init() {
        // Botón nueva reparación
        document.getElementById('btn-add-reparacion')?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            // Cerrar teclado si estuviera abierto
            if (document.activeElement && document.activeElement.tagName !== 'BODY') {
                document.activeElement.blur();
            }
            this.openModal();
        });

        // Búsqueda
        document.getElementById('search-reparaciones')?.addEventListener('input', (e) => {
            this.searchQuery = e.target.value;
            this.displayedCount = this.itemsPerPage; // Reset pagination on search
            this.render();
        });

        // Filtro de estado
        document.getElementById('filter-estado')?.addEventListener('change', (e) => {
            this.filterEstado = e.target.value;
            this.displayedCount = this.itemsPerPage; // Reset pagination on filter
            this.render();
        });

        // Filtro cliente
        document.getElementById('filter-rep-cliente')?.addEventListener('change', (e) => {
            this.filterClienteId = e.target.value || null;
            this.displayedCount = this.itemsPerPage;
            this.render();
        });

        // Filtro dispositivo
        document.getElementById('filter-rep-dispositivo')?.addEventListener('change', (e) => {
            this.filterDispositivo = e.target.value;
            this.displayedCount = this.itemsPerPage;
            this.render();
        });

        // Filtro fecha desde
        document.getElementById('filter-rep-desde')?.addEventListener('change', (e) => {
            this.filterDesde = e.target.value;
            this.displayedCount = this.itemsPerPage;
            this.render();
        });

        // Filtro fecha hasta
        document.getElementById('filter-rep-hasta')?.addEventListener('change', (e) => {
            this.filterHasta = e.target.value;
            this.displayedCount = this.itemsPerPage;
            this.render();
        });

        // Formulario (Submit)
        document.getElementById('form-reparacion')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveReparacion();
        });

        // Recalcular precio total al cambiar mano de obra
        document.getElementById('reparacion-precio')?.addEventListener('input', () => {
            this.recalculateTotalPrice();
        });

        // Cerrar modal
        document.querySelectorAll('[data-close-modal="modal-reparacion"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeModal());
        });

        // Firma del técnico (canvas)
        this._setupTechSignature();

        // View Mode Toggle
        document.querySelectorAll('#view-reparaciones .view-mode-toggle button').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.classList.contains('mode-list') ? 'mode-list' :
                    btn.classList.contains('mode-small') ? 'mode-small' : 'mode-large';
                this.setViewMode(mode);
            });
        });

        // Restore saved view mode
        this.setViewMode(localStorage.getItem('repairs-view-mode') || 'mode-large');

        // Signature Pad initialization (two pads: entry + pickup)
        this._sig = {};
        this.setupSignaturePad('entry');
        this.setupSignaturePad('pickup');

        // Pattern Lock initialization
        this.setupPatternLock();

        // RGPD Checkbox toggle — enable both signature pads when accepted
        document.getElementById('rgpd-accept-checkbox')?.addEventListener('change', (e) => {
            document.querySelectorAll('#signature-canvas-area-entry, #signature-canvas-area-pickup').forEach(el => {
                if (e.target.checked) {
                    el.style.opacity = '1';
                    el.style.pointerEvents = 'auto';
                } else {
                    el.style.opacity = '0.3';
                    el.style.pointerEvents = 'none';
                }
            });
        });

        // Botones Limpiar Firma (delegated)
        document.addEventListener('click', (e) => {
            const btn = e.target.closest('.btn-sig-clear');
            if (btn) {
                const type = btn.dataset.sigType;
                this.clearSignature(type);
            }
        });

        // Botones Firma Local (delegated)
        document.addEventListener('click', (e) => {
            const btn = e.target.closest('.btn-sig-local');
            if (btn) {
                const type = btn.dataset.sigType;
                this.startLocalSignature(type);
            }
        });

        // Botones Cancelar QR (delegated)
        document.addEventListener('click', (e) => {
            const btn = e.target.closest('.btn-sig-cancel-qr');
            if (btn) {
                const container = btn.closest('.sig-qr-container');
                if (container) container.style.display = 'none';
            }
        });

        // Parts Search initialization
        this.initPartsSearch();
    }

    setViewMode(mode) {
        // Update grid class
        const grid = document.getElementById('reparaciones-grid');
        grid.classList.remove('mode-list', 'mode-small', 'mode-large');
        grid.classList.add(mode);

        // Update active button
        document.querySelectorAll('#view-reparaciones .view-mode-toggle button').forEach(btn => {
            btn.classList.remove('active');
            if (btn.classList.contains(mode)) {
                btn.classList.add('active');
            }
        });

        // Save preference
        localStorage.setItem('repairs-view-mode', mode);
    }

    populateClienteFilter() {
        const select = document.getElementById('filter-rep-cliente');
        if (!select || select.dataset.populated) return;
        select.dataset.populated = '1';
        const currentVal = select.value;
        select.innerHTML = '<option value="">Todos los clientes</option>';
        (this.clientes || []).forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.id;
            opt.textContent = c.nombre + (c.apellido ? ' ' + c.apellido : '');
            select.appendChild(opt);
        });
        select.value = currentVal;
    }

    clearFilters() {
        this.filterEstado = '';
        this.filterClienteId = null;
        this.filterDispositivo = '';
        this.filterDesde = '';
        this.filterHasta = '';
        document.getElementById('filter-estado') && (document.getElementById('filter-estado').value = '');
        document.getElementById('filter-rep-cliente') && (document.getElementById('filter-rep-cliente').value = '');
        document.getElementById('filter-rep-dispositivo') && (document.getElementById('filter-rep-dispositivo').value = '');
        document.getElementById('filter-rep-desde') && (document.getElementById('filter-rep-desde').value = '');
        document.getElementById('filter-rep-hasta') && (document.getElementById('filter-rep-hasta').value = '');
        this.searchQuery = '';
        const searchInput = document.getElementById('search-reparaciones');
        if (searchInput) searchInput.value = '';
        this.displayedCount = this.itemsPerPage;
        this.render();
    }

    applyFilters(repairs) {
        if (window.sucursalesUI) {
            repairs = window.sucursalesUI.filterByBranch(repairs);
        }
        if (this.filterClienteId) {
            repairs = repairs.filter(r => r.cliente_id === this.filterClienteId);
        }
        if (this.filterDispositivo) {
            repairs = repairs.filter(r => (r.dispositivo || '').toLowerCase() === this.filterDispositivo.toLowerCase());
        }
        if (this.filterDesde) {
            const desde = new Date(this.filterDesde).getTime();
            if (!isNaN(desde)) {
                repairs = repairs.filter(r => (r.fecha_creacion || 0) >= desde);
            }
        }
        if (this.filterHasta) {
            const hasta = new Date(this.filterHasta).getTime() + 86400000; // end of day
            if (!isNaN(hasta)) {
                repairs = repairs.filter(r => (r.fecha_creacion || 0) <= hasta);
            }
        }
        return repairs;
    }




    /**
     * Renderiza la lista de reparaciones
     * @param {Object} params - Parámetros opcionales (ej: { clienteId: '...' })
     */
    async render(params = null) {
        try {
            // Manejar filtro por cliente
            if (params && params.clienteId) {
                this.filterClienteId = params.clienteId;
                // Mostrar indicador de filtro (opcional)
                const cliente = await db.getCliente(this.filterClienteId);
                if (cliente) {
                    app.showToast(i18n.t('rep_filtering_client', { name: cliente.nombre }), 'info');
                }
            } else if (params === null) {
                // Si params es explícitamente null (navegación menú), limpiar filtro
                this.filterClienteId = null;
            }

            // Obtener clientes para referencia
            this.clientes = await db.getAllClientes();

            // Obtener reparaciones
            this.reparaciones = await db.searchReparaciones(this.searchQuery, this.filterEstado || null);

            // Cargar plantillas WhatsApp (Safely)
            try {
                this.templates = {
                    pendiente: await db.getConfig('tpl_pendiente'),
                    entregado: await db.getConfig('tpl_entregado'),
                    entregado_domicilio: await db.getConfig('tpl_entregado_domicilio')
                };

                // AUTO-FIX: Corregir URLs locales hardcodeadas por error
                for (const key in this.templates) {
                    if (this.templates[key] && this.templates[key].includes('127.0.0.1')) {
                        console.log(`Fixing template ${key}: Removing localhost`);
                        // Reemplazar URL completa si es posible, o just el dominio
                        this.templates[key] = this.templates[key]
                            .replace(/http:\/\/127\.0\.0\.1:\d+\/tracking\.html\?id=/g, '{URL}')
                            .replace(/http:\/\/127\.0\.0\.1:\d+/g, '{URL}');

                        // Guardar corrección para el futuro
                        await db.saveConfig(`tpl_${key}`, this.templates[key]);
                    }
                }
            } catch (e) {
                console.warn('Could not load templates, using defaults', e);
                this.templates = {}; // Fallback to empty to trigger defaults in renderCard
            }

            // Get Tracking URL with robust fallback/fix
            let tUrl = await db.getConfig('tracking_url');

            // AUTO-FIX: Si no hay URL, es local, o de algún dominio antiguo, usar la nueva de Cloudflare Pages (reparapp-premium.pages.dev/tracking)
            if (!tUrl || tUrl.includes('127.0.0.1') || tUrl.includes('localhost') || tUrl.includes('reparapp-gestion') || tUrl.includes('david1932.github.io') || tUrl.includes('reparapp.pages.dev') || tUrl.includes('reparappremium.es')) {
                console.warn('Tracking URL antigua o local detectada:', tUrl);
                tUrl = 'https://reparapp-premium.pages.dev/tracking';
                await db.saveConfig('tracking_url', tUrl);
                console.log('Tracking URL corregida automáticamente a:', tUrl);
            }

            // AUTO-FIX: Si la URL no incluye /tracking.html ni /track.html y no es la URL estándar de reparapp.pages.dev/tracking, añadirlo
            if (tUrl && !tUrl.includes('tracking.html') && !tUrl.includes('track.html') && !tUrl.includes('tracking/') && !tUrl.includes('track/') && !tUrl.endsWith('/tracking')) {
                tUrl = tUrl.replace(/\/+$/, '') + '/tracking.html';
                await db.saveConfig('tracking_url', tUrl);
                console.log('Tracking URL corregida (faltaba /tracking.html):', tUrl);
            }

            this.trackingUrl = tUrl;

            // Poblar filtro cliente
            this.populateClienteFilter();

            // Aplicar filtros adicionales (cliente, dispositivo, fecha)
            this.reparaciones = this.applyFilters(this.reparaciones);

            // MIGRACIÓN DE ESTADOS ANTIGUOS (On-the-fly)
            let needsSave = false;
            for (let r of this.reparaciones) {
                const oldState = r.estado;
                // Mapping table
                if (oldState === 'pendiente') r.estado = 'recibido';
                else if (oldState === 'presupuesto') r.estado = 'diagnostico';
                else if (oldState === 'esperando_pieza' || oldState === 'reparando') r.estado = 'en_reparacion';
                else if (oldState === 'reparado' || oldState === 'completada') r.estado = 'listo';
                else if (oldState === 'en proceso') r.estado = 'en_proceso';
                else if (oldState === 'en reparacion') r.estado = 'en_reparacion';

                if (oldState !== r.estado) {
                    needsSave = true;
                    await db.saveReparacion(r);
                }
            }
            if (needsSave) {
                // Refresh if data migrated to ensure filters work
                this.reparaciones = await db.searchReparaciones(this.searchQuery, this.filterEstado || null);
                this.reparaciones = this.applyFilters(this.reparaciones);
            }

            // Ordenar por fecha de creación (más recientes primero)
            this.reparaciones.sort((a, b) => b.fecha_creacion - a.fecha_creacion);

            const grid = document.getElementById('reparaciones-grid');
            const empty = document.getElementById('empty-reparaciones');

            if (this.reparaciones.length === 0) {
                grid.innerHTML = '';
                empty.style.display = 'flex';
                return;
            }

            empty.style.display = 'none';

            // PAGINACIÓN: Cortar la lista según lo que queremos mostrar
            const toShow = this.reparaciones.slice(0, this.displayedCount);
            grid.innerHTML = toShow.map(rep => this.renderCard(rep)).join('');

            // Añadir botón "Cargar más" si hay más elementos
            if (this.reparaciones.length > this.displayedCount) {
                const loadMoreBtn = document.createElement('button');
                loadMoreBtn.className = 'btn-load-more';
                loadMoreBtn.style = 'grid-column: 1 / -1; margin-top: 20px; padding: 15px; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--accent); border-radius: var(--radius-md); cursor: pointer; transition: all 0.2s;';
                loadMoreBtn.textContent = i18n.t('rep_load_more', { count: this.reparaciones.length - this.displayedCount });
                loadMoreBtn.onclick = () => {
                    this.displayedCount += this.itemsPerPage;
                    this.render();
                };
                grid.appendChild(loadMoreBtn);
            }

            // Event listeners para acciones
            this.attachCardListeners();
        } catch (error) {
            console.error('Error rendering repairs:', error);
            if (error.message && error.message.includes('searchReparaciones')) {
                app.showToast(i18n.t('rep_error_search') + ': ' + error.message, 'error');
            } else if (error.message && error.message.includes('getAllClientes')) {
                app.showToast(i18n.t('rep_error_clients') + ': ' + error.message, 'error');
            } else {
                app.showToast(i18n.t('rep_error_general') + ': ' + (error.message || error), 'error');
            }
        }
    }

    /**
     * Obtiene el nombre del cliente por ID
     */
    getClienteName(clienteId) {
        const cliente = this.clientes.find(c => String(c.id) === String(clienteId));
        if (!cliente) return i18n.t('cliente_desconocido');
        const apellido = cliente.apellido || cliente.apellidos || '';
        return `${cliente.nombre || ''} ${apellido}`.trim();
    }

    /**
     * Obtiene el teléfono del cliente por ID
     */
    getClientePhone(clienteId) {
        const cliente = this.clientes.find(c => c.id === clienteId);
        return cliente ? cliente.telefono : null;
    }

    /**
     * Obtiene el badge de estado
     */
    getStatusBadge(estado) {
        const statusMap = {
            'recibido': { class: 'pending', text: i18n.t('status_received') },
            'diagnostico': { class: 'in-progress', text: i18n.t('status_diagnosing') },
            'en_proceso': { class: 'in-progress', text: i18n.t('status_in_progress') },
            'en_reparacion': { class: 'in-progress', text: i18n.t('status_repairing') },
            'listo': { class: 'completed', text: i18n.t('status_ready') },
            'entregado': { class: 'completed', text: i18n.t('status_delivered') },
            'garantia': { class: 'completed', text: i18n.t('status_warranty') },
            'cancelado': { class: 'cancelled', text: i18n.t('status_cancelled') },

            // Space-separated key versions just in case
            'en proceso': { class: 'in-progress', text: i18n.t('status_in_progress') },
            'en reparacion': { class: 'in-progress', text: i18n.t('status_repairing') },

            // Fallbacks for transition/legacy
            'pendiente': { class: 'pending', text: i18n.t('status_received') },
            'presupuesto': { class: 'in-progress', text: i18n.t('status_diagnosing') },
            'reparando': { class: 'in-progress', text: i18n.t('status_repairing') },
            'esperando_pieza': { class: 'in-progress', text: i18n.t('status_repairing') },
            'reparado': { class: 'completed', text: i18n.t('status_ready') },
            'completada': { class: 'completed', text: i18n.t('status_ready') }
        };
        const status = statusMap[estado] || statusMap.recibido;

        return `<span class="status-badge ${status.class}">${status.text}</span>`;
    }

    /**
     * Formatea precio
     */
    formatPrice(precio) {
        return app.formatPrice(precio);
    }

    /**
     * Formatea fecha
     */
    formatDate(timestamp) {
        return new Date(timestamp).toLocaleDateString(i18n.currentLocale || 'es-ES', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        });
    }

    /**
     * Obtiene la etiqueta del tipo de dispositivo
     */
    getDispositivoLabel(dispositivo) {
        if (window.i18n) {
            const keys = {
                'movil': 'rep_type_mobile',
                'tablet': 'rep_type_tablet',
                'ordenador': 'rep_type_pc',
                'videoconsola': 'rep_type_console',
                'otro': 'rep_type_other'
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
     * Renderiza una tarjeta de reparación
     */
    _canClaimWarranty(reparacion) {
        if (!reparacion) return false;
        const estado = String(reparacion.estado || '').toLowerCase();
        if (estado !== 'entregado' && estado !== 'entregada') return false;
        const meses = Number(reparacion.garantia_meses ?? reparacion.garantiaMeses ?? 0);
        if (!Number.isFinite(meses) || meses <= 0) return false;
        const end = window.RmaManager && window.RmaManager.warrantyEndForRepair
            ? window.RmaManager.warrantyEndForRepair(reparacion)
            : (reparacion.fecha_fin_garantia || null);
        return end && Date.now() <= Number(end);
    }

    renderCard(reparacion) {
        const cliente = this.clientes.find(c => String(c.id) === String(reparacion.cliente_id));
        const apellido = cliente ? (cliente.apellido || cliente.apellidos || '') : '';
        const clienteName = cliente ? `${cliente.nombre || ''} ${apellido}`.trim() : i18n.t('cliente_desconocido');
        const clientePhone = cliente ? cliente.telefono || '' : '';
        const clienteDni = cliente ? cliente.dni || '' : '';

        let trackUrl = '';
        if (this.trackingUrl) {
            const separator = this.trackingUrl.includes('?') ? '&' : '?';
            trackUrl = `${this.trackingUrl}${separator}id=${reparacion.id}`;

            // UNIVERSAL TRACKING: Enviar credenciales (Base64) para que el hosting central funcione
            const sUrl = window.supabaseClient?.url;
            const sKey = window.supabaseClient?.anonKey;
            if (sUrl && sKey && sUrl !== '' && sKey !== '') {
                try {
                    // Usar encodeURIComponent para evitar que caracteres + y / rompan la URL
                    const uEncoded = encodeURIComponent(btoa(sUrl));
                    const kEncoded = encodeURIComponent(btoa(sKey));
                    trackUrl += `&u=${uEncoded}&k=${kEncoded}`;
                } catch (e) {
                    console.warn('Could not encode credentials for tracking URL');
                }
            }
        }

        let whatsappLink = '';

        if (clientePhone) {
            let message = '';
            const status = reparacion.estado;

            const price = this.formatPrice(reparacion.precio_final || reparacion.precio);
            const dispositivo = `${this.getDispositivoLabel(reparacion.dispositivo)} ${reparacion.marca || ''} ${reparacion.modelo || ''}`.trim();

            // Defaults (fallback)
            const defaults = {
                pendiente: i18n.t('tpl_default_reception'),
                entregado: i18n.t('tpl_default_delivery')
            };

            // Select template: reception for received/pending, delivery for all other statuses
            let template = '';
            if (['recibido', 'pendiente'].includes(status)) {
                template = this.templates?.pendiente || defaults.pendiente;
            } else {
                template = this.templates?.entregado || defaults.entregado;
            }

            // NEW: Prepare Advanced Variables
            const imei = reparacion.imei || i18n.t('label_not_available') || 'N/A';
            const repuestosNum = (reparacion.parts || []).map(p => p.name).join(', ') || i18n.t('label_none') || 'Ninguno';

            // Checklist Summary
            let checklistSummary = '';
            if (reparacion.checklist) {
                const checked = Object.entries(reparacion.checklist)
                    .filter(([_, val]) => val === true)
                    .map(([key, _]) => `✅ ${i18n.t('check_' + key) || key}`)
                    .join(', ');
                const failed = Object.entries(reparacion.checklist)
                    .filter(([_, val]) => val === false)
                    .map(([key, _]) => `❌ ${i18n.t('check_' + key) || key}`)
                    .join(', ');
                checklistSummary = [checked, failed].filter(s => s).join('\n');
            }

            // Android-compatible variables
            const modelo = reparacion.modelo || reparacion.dispositivo || '';
            const problema = reparacion.problema || reparacion.descripcion || '';
            const solucion = reparacion.solucion || '';
            const fechaAdmision = reparacion.fecha_creacion ? new Date(reparacion.fecha_creacion).toLocaleDateString() : '';
            const fechaEntrega = reparacion.fecha_entrega ? new Date(reparacion.fecha_entrega).toLocaleDateString() : '';
            const notas = reparacion.notas || '';
            const contrasena = reparacion.contrasena || reparacion.pin || '';

            // Replace variables
            message = template
                .replace(/{CLIENTE}/g, clienteName)
                .replace(/{DISPOSITIVO}/g, dispositivo)
                .replace(/{MODELO}/g, modelo)
                .replace(/{PRECIO}/g, price)
                .replace(/{TOTAL}/g, price)
                .replace(/{URL}/g, trackUrl)
                .replace(/{TRACKING_LINK}/g, trackUrl)
                .replace(/{IMEI}/g, imei)
                .replace(/{SN}/g, imei)
                .replace(/{REPUESTOS}/g, repuestosNum)
                .replace(/{PIEZAS}/g, repuestosNum)
                .replace(/{CHECKLIST}/g, checklistSummary)
                .replace(/{PROBLEMA}/g, problema)
                .replace(/{SOLUCION}/g, solucion)
                .replace(/{FECHA_ADMISION}/g, fechaAdmision)
                .replace(/{FECHA_ENTREGA}/g, fechaEntrega)
                .replace(/{NOTAS}/g, notas)
                .replace(/{CONTRASENA}/g, contrasena);

            // FINAL SAFETY CHECK: FORCE REPLACE LOCALHOST IF IT SLIPPED THROUGH
            if (message.includes('127.0.0.1') || message.includes('localhost')) {
                const currentTracking = this.trackingUrl || 'https://reparapp-premium.pages.dev/tracking';
                message = message
                    .replace(/http:\/\/127\.0\.0\.1:\d+\/(?:tracking|track)\.html\?id=/g, `${currentTracking}?id=`)
                    .replace(/http:\/\/127\.0\.0\.1:\d+/g, currentTracking);
            }

            const cleanPhone = clientePhone.replace(/\D/g, ''); // Remove non-digits
            // Basic check for Spain (34) if missing
            const finalPhone = cleanPhone.startsWith('34') || cleanPhone.length > 9 ? cleanPhone : `34${cleanPhone}`;

            whatsappLink = window.buildWhatsAppUrl ? window.buildWhatsAppUrl(finalPhone, message) : `https://wa.me/${finalPhone}?text=${encodeURIComponent(message)}`;
        }

        return `
            <div class="card repair-card-v2" data-id="${reparacion.id}">
                <!-- Visible client data -->
                <div class="card-visible-info" style="padding: 10px 12px 6px 12px; display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; cursor: pointer; user-select: none; width: 100%;">
                    <div style="flex: 1; min-width: 0; text-align: left;">
                        <h3 class="card-title" style="margin: 0 0 4px 0; font-size: 1rem; font-weight: 700; color: var(--text-primary); text-overflow: ellipsis; overflow: hidden; white-space: nowrap; text-align: left;">
                            ${this.escapeHtml(clienteName)}
                        </h3>
                        <div style="display: flex; flex-direction: column; gap: 2px; font-size: 0.9rem; color: var(--text-secondary); text-align: left;">
                            <div style="display: flex; align-items: center; gap: 4px; text-align: left;">
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 13px; height: 13px; color: var(--text-muted); flex-shrink: 0;">
                                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                                </svg>
                                <span style="text-align: left;">DNI: ${this.escapeHtml(clienteDni || 'N/A')}</span>
                            </div>
                            <div style="display: flex; align-items: center; gap: 4px; text-align: left;">
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 13px; height: 13px; color: var(--text-muted); flex-shrink: 0;">
                                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
                                </svg>
                                <span style="text-align: left;">Tel: ${this.escapeHtml(clientePhone || 'N/A')}</span>
                            </div>
                            <!-- Botón + Detalles para expandir info de reparación -->
                            <div style="margin-top: 4px;">
                                <span class="btn-toggle-details" style="cursor: pointer; font-size: 0.8rem; font-weight: 700; color: var(--electric-cyan); user-select: none; display: inline-flex; align-items: center; gap: 4px;">
                                    + Detalles
                                </span>
                            </div>
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0; justify-content: flex-end;">
                        ${this.getStatusBadge(reparacion.estado)}
                    </div>
                </div>

                <!-- Collapsible details and options -->
                <div class="card-collapsible-info" style="display: none; border-top: 1px dashed var(--border-color); padding: 10px 12px; background: rgba(255,255,255,0.01); width: 100%;">
                    <div class="repair-details-container" style="padding: 0; margin-bottom: 0; display: flex; flex-direction: column; gap: 4px; align-items: flex-start; text-align: left; width: 100%;">
                        
                        <div style="display: flex; justify-content: space-between; font-size: 0.75rem; color: var(--text-muted); margin-bottom: 2px; width: 100%; text-align: left;">
                            <span>Fecha: ${this.formatDate(reparacion.fecha_creacion)}</span>
                            ${reparacion.assigned_to_name ? `<span>👤 ${this.escapeHtml(reparacion.assigned_to_name)}</span>` : ''}
                        </div>

                        ${reparacion.dispositivo ? `
                        <div class="card-info" style="margin-bottom: 2px; display: flex; align-items: center; gap: 6px; text-align: left; width: 100%;">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 12px; height: 12px; flex-shrink: 0;">
                                <rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect>
                                <line x1="12" y1="18" x2="12.01" y2="18"></line>
                            </svg>
                            <span style="font-weight: 600; font-size: 0.8rem;">${this.getDispositivoLabel(reparacion.dispositivo)}${reparacion.marca ? ' - ' + this.escapeHtml(reparacion.marca) : ''}${reparacion.modelo ? ' ' + this.escapeHtml(reparacion.modelo) : ''}</span>
                        </div>
                        ` : ''}

                        ${reparacion.imei ? `
                        <div class="card-info" style="margin-bottom: 2px; font-size: 0.75rem; opacity: 0.8; display: flex; align-items: center; gap: 6px; text-align: left; width: 100%;">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 12px; height: 12px; flex-shrink: 0;">
                                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
                                <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
                                <line x1="12" y1="22.08" x2="12" y2="12"></line>
                            </svg>
                            <span>IMEI/SN: ${this.escapeHtml(reparacion.imei)}</span>
                        </div>
                        ` : ''}

                        ${reparacion.fecha_fin_garantia ? (() => {
                            const now = Date.now();
                            const diasRestantes = Math.floor((reparacion.fecha_fin_garantia - now) / (24 * 60 * 60 * 1000));
                            const garantiaActiva = diasRestantes > 0;
                            return `
                            <div class="card-info" style="margin-bottom: 2px; font-size: 0.75rem; display: flex; align-items: center; gap: 6px; text-align: left; width: 100%; color: ${garantiaActiva ? 'var(--electric-cyan)' : 'var(--status-rejected, #d32f2f)'};">
                                <span>🛡️ Garantía expira: ${new Date(reparacion.fecha_fin_garantia).toLocaleDateString()} (${garantiaActiva ? diasRestantes + ' días' : 'expirada'})</span>
                            </div>`;
                        })() : ''}

                        <p style="color: var(--text-secondary); margin: 0; font-size: 0.8rem; text-align: left; width: 100%;">
                            <strong>${i18n.t('label_problem') || 'Problema'}:</strong> ${this.escapeHtml(reparacion.problema || reparacion.descripcion)}
                        </p>
                        
                        ${reparacion.solucion ? `
                        <p style="color: var(--electric-cyan); margin: 0; font-size: 0.8rem; text-align: left; width: 100%;">
                            <strong>${i18n.t('label_solution') || 'Solución'}:</strong> ${this.escapeHtml(reparacion.solucion)}
                        </p>
                        ` : ''}

                        <div style="margin-top: 2px; text-align: left; width: 100%; display: flex; flex-wrap: wrap; gap: 4px;">
                            ${(reparacion.firmaEntrada || reparacion.firma_entrada) ? `
                            <div style="display: inline-flex; align-items: center; gap: 3px; font-size: 0.7rem; color: var(--electric-blue); background: rgba(30, 144, 255, 0.1); padding: 2px 6px; border-radius: 4px;">
                                📥 Recepción ✍️
                            </div>
                            ` : ''}
                            ${(reparacion.firmaRecogida || reparacion.firma_recogida) ? `
                            <div style="display: inline-flex; align-items: center; gap: 3px; font-size: 0.7rem; color: var(--status-completed); background: rgba(0, 255, 198, 0.08); padding: 2px 6px; border-radius: 4px;">
                                📤 Entrega ✍️
                            </div>
                            ` : ''}
                            ${(!reparacion.firmaEntrada && !reparacion.firma_entrada && !reparacion.firmaRecogida && !reparacion.firma_recogida) ? `
                            <div style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.7rem; color: var(--text-muted); background: rgba(255, 255, 255, 0.03); padding: 2px 6px; border-radius: 4px;">
                                ⚠️ Sin firmas
                            </div>
                            ` : ''}
                        </div>
                    </div>
                </div>

                <!-- Action buttons and Price - ALWAYS visible at the bottom -->
                <div class="card-footer" style="display: flex; flex-wrap: wrap; gap: 6px; justify-content: space-between; border-top: 1px solid var(--border-color); padding: 8px 12px; align-items: center; margin-top: auto; width: 100%;">
                    <div class="price" style="font-size: 1rem; font-weight: 800; margin: 0;">${this.formatPrice(reparacion.precio_final || reparacion.precio)}</div>
                    <div style="display: flex; gap: 6px;">
                        <button class="btn btn-icon btn-sm btn-copy-link" data-action="copy-link" data-id="${reparacion.id}" title="Copiar Enlace Seguimiento">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                            </svg>
                        </button>

                        <button class="btn btn-icon btn-sm btn-whatsapp-pro" data-action="whatsapp-pro" data-id="${reparacion.id}" title="Enviar WhatsApp (Pro)" style="color: #25D366;">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px; height:18px;">
                                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 1 1-7.6-13.1 8.38 8.38 0 0 1 3.8.9L21 3z"></path>
                            </svg>
                        </button>

                        <button class="btn btn-icon btn-sm btn-print" data-action="print" data-id="${reparacion.id}" title="Imprimir Ticket">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <polyline points="6 9 6 2 18 2 18 9"></polyline>
                                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                                <rect x="6" y="14" width="12" height="8"></rect>
                            </svg>
                        </button>

                        <button class="btn btn-icon btn-sm btn-print-label" data-action="print-label" data-id="${reparacion.id}" title="Imprimir Etiqueta" style="color: var(--electric-cyan);">
                            <span class="material-icons" style="font-size: 16px;">label</span>
                        </button>

                        ${this._canClaimWarranty(reparacion) ? `


                        <button class="btn btn-icon btn-sm btn-claim-warranty" data-action="claim-warranty" data-id="${reparacion.id}" title="Reclamar garantía" style="color: #39ff14;">🛡️</button>


                        ` : ''}

                        ${(reparacion.photos && reparacion.photos.length) ? '<button class="btn btn-icon btn-sm btn-photos-pdf" data-action="photos-pdf" data-id="' + reparacion.id + '" title="PDF de fotos">📷</button>' : ''}

                        <button class="btn btn-icon btn-sm btn-convert" data-action="convert" data-id="${reparacion.id}" title="Convertir Documento" style="color: #FF9800;">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
                                <polyline points="17 1 21 5 17 9"></polyline>
                                <path d="M3 11V9a4 4 0 0 1 4-4h14"></path>
                                <polyline points="7 23 3 19 7 15"></polyline>
                                <path d="M21 13v2a4 4 0 0 1-4 4H3"></path>
                            </svg>
                        </button>

                        <button class="btn btn-icon btn-sm btn-view" data-action="view" data-id="${reparacion.id}" title="Ver detalle" style="color: var(--electric-blue);">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                                <circle cx="12" cy="12" r="3"></circle>
                            </svg>
                        </button>

                        <button class="btn btn-icon btn-sm btn-edit" data-action="edit" data-id="${reparacion.id}" title="Editar">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                                <path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                            </svg>
                        </button>

                        <button class="btn btn-icon btn-sm btn-delete" data-action="delete" data-id="${reparacion.id}" title="Eliminar">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <polyline points="3 6 5 6 21 6"></polyline>
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                            </svg>
                        </button>
                    </div>
                </div>
            </div>
        `;
    }

    /**
     * Edita una reparación
     */
    async editReparacion(id) {
        this.openModal(id);
    }

    /**
     * Copia el enlace de seguimiento
     * Primero sube la reparación a Supabase para garantizar que el enlace funcione
     */
    async copyTrackingLink(id) {
        const reparacion = this.reparaciones.find(r => r.id === id);
        if (!reparacion) return;

        // 1. Push repair to Supabase FIRST (like Android does)
        try {
            if (window.supabaseClient?.isConfigured) {
                window.app.showToast('☁️ Subiendo reparación a la nube...', 'info');

                let licenseKey = '';
                if (window.licenseManager && window.licenseManager.licenseData) {
                    licenseKey = window.licenseManager.licenseData.licenseKey || '';
                }
                if (licenseKey === 'REDACTED_OWNER_TOKEN') {
                    licenseKey = 'REDACTED_TENANT_KEY';
                }

                let sucursalId = await db.getConfig('sucursal_id');
                if (!sucursalId || sucursalId === 'default') {
                    sucursalId = 'default';
                }

                // Push client first (foreign key dependency)
                const cliente = this.clientes.find(c => c.id === reparacion.cliente_id);
                if (cliente) {
                    const clientPayload = {
                        id: cliente.id,
                        nombre: (cliente.nombre || '') + (cliente.apellido ? ' ' + cliente.apellido : ''),
                        telefono: cliente.telefono || '',
                        email: cliente.email || '',
                        direccion: cliente.direccion || '',
                        notas: cliente.notas || '',
                        dni: cliente.dni || '',
                        sucursal_id: sucursalId,
                        licencia_key: licenseKey,
                        fecha_creacion: new Date(cliente.fecha_creacion || Date.now()).getTime(),
                        ultima_modificacion: Date.now()
                    };
                    await supabaseClient.upsertCliente(clientPayload);
                }

                // Push repair
                const repairPayload = {
                    id: reparacion.id,
                    cliente_id: reparacion.cliente_id,
                    problema: reparacion.problema || reparacion.descripcion || 'Sin descripción',
                    estado: localToCloudStatus(reparacion.estado || 'pendiente'),
                    precio: reparacion.precio || 0,
                    precio_final: reparacion.precio_final || null,
                    sucursal_id: sucursalId,
                    licencia_key: licenseKey,
                    fecha_creacion: new Date(reparacion.fecha_creacion || Date.now()).getTime(),
                    ultima_modificacion: Date.now()
                };
                if (reparacion.marca) repairPayload.marca = reparacion.marca;
                if (reparacion.modelo) repairPayload.modelo = reparacion.modelo;
                if (reparacion.imei) {
                    repairPayload.imei = reparacion.imei;
                    repairPayload.imei_serial = reparacion.imei;
                }
                if (reparacion.solucion) repairPayload.solucion = reparacion.solucion;
                if (reparacion.pin) repairPayload.contrasena = reparacion.pin;
                if (reparacion.contrasena) repairPayload.contrasena = reparacion.contrasena;
                if (reparacion.dispositivo) repairPayload.dispositivo = reparacion.dispositivo;
                if (reparacion.garantia_meses !== undefined) repairPayload.garantia_meses = reparacion.garantia_meses;
                if (reparacion.signature) {
                    repairPayload.signature = reparacion.signature;
                    if (['listo', 'entregado'].includes(reparacion.estado)) {
                        repairPayload.firma_recogida = reparacion.signature;
                    } else {
                        repairPayload.firma_entrada = reparacion.signature;
                    }
                }
                if (reparacion.checklist) repairPayload.checklist = reparacion.checklist;
                if (reparacion.parts) repairPayload.parts = reparacion.parts;

                // Google Drive fields
                if (reparacion.fotosDriveIds?.length) repairPayload.fotos_drive_ids = reparacion.fotosDriveIds;
                if (reparacion.driveFolderId) repairPayload.drive_folder_id = reparacion.driveFolderId;
                if (reparacion.driveSyncStatus) repairPayload.drive_sync_status = reparacion.driveSyncStatus;
                if (reparacion.firmaEntradaDriveId) repairPayload.firma_entrada_drive_id = reparacion.firmaEntradaDriveId;
                if (reparacion.firmaRecogidaDriveId) repairPayload.firma_recogida_drive_id = reparacion.firmaRecogidaDriveId;

                // Signature & RGPD Data
                if (reparacion.signatureStrokes) repairPayload.signatureStrokes = reparacion.signatureStrokes;
                if (reparacion.rgpd_accepted) {
                    repairPayload.rgpd_accepted = reparacion.rgpd_accepted;
                    repairPayload.rgpd_accepted_date = reparacion.rgpd_accepted_date || reparacion.fecha_creacion;
                }

                await supabaseClient.upsertReparacion(repairPayload);
                console.log('✅ Reparación subida a la nube para tracking');
            }
        } catch (e) {
            console.error('Error pushing repair for tracking:', e);
            // Continue anyway — still copy the link
        }

        // 2. Build and copy the tracking link
        let trackUrl = this.trackingUrl || 'https://reparapp-premium.pages.dev/tracking';
        const separator = trackUrl.includes('?') ? '&' : '?';
        trackUrl += `${separator}id=${reparacion.id}`;

        // UNIVERSAL TRACKING: Enviar credenciales (Base64) para que el hosting funcione dinámicamente
        const sUrl = window.supabaseClient?.url;
        const sKey = window.supabaseClient?.anonKey;
        if (sUrl && sKey && sUrl !== '' && sKey !== '') {
            try {
                const uEncoded = encodeURIComponent(btoa(sUrl));
                const kEncoded = encodeURIComponent(btoa(sKey));
                trackUrl += `&u=${uEncoded}&k=${kEncoded}`;
            } catch (e) {
                console.warn('Could not encode credentials for tracking URL');
            }
        }

        try {
            await navigator.clipboard.writeText(trackUrl);
            if (window.supabaseClient?.isConfigured) {
                window.app.showToast('📋 Enlace copiado ✅ (Datos sincronizados)', 'success');
            } else {
                window.app.showToast('📋 Enlace copiado (⚠️ Conecta la nube para que funcione)', 'warning');
            }
        } catch (err) {
            console.error('Error al copiar:', err);
        }
    }

    /**
     * Adjunta listeners a las tarjetas
     */
    attachCardListeners() {
        // Cambiar estado
        document.querySelectorAll('[data-action="status"]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.id;
                await this.cycleStatus(id);
            });
        });

        // Copiar Enlace
        document.querySelectorAll('[data-action="copy-link"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.copyTrackingLink(btn.dataset.id);
            });
        });

        // WhatsApp Pro
        document.querySelectorAll('[data-action="whatsapp-pro"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.sendWhatsAppPro(btn.dataset.id);
            });
        });

        // Ver detalle
        document.querySelectorAll('[data-action="view"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openModal(btn.dataset.id);
            });
        });

        // Editar
        document.querySelectorAll('[data-action="edit"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                this.openModal(id);
            });
        });

        // Imprimir: selector de formatos Android (Ticket 80, Adhesivo 60x40, Mini 58, A4, Resguardo A5)
        document.querySelectorAll('[data-action="print"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                try {
                    if (window.AndroidPrintTemplates) {
                        await window.AndroidPrintTemplates.openRepairDialog(id);
                    } else {
                        const reparacion = await db.getReparacion(id);
                        if (reparacion) {
                            const cliente = await db.getCliente(reparacion.cliente_id);
                            if (window.printer) window.printer.printRepairTicket(reparacion, cliente);
                        }
                    }
                } catch (error) {
                    console.error('Error printing ticket:', error);
                    app.showToast('Error crítico al imprimir: ' + error.message, 'error');
                }
            });
        });

        // Imprimir Etiqueta: mismo selector de formatos Android
        document.querySelectorAll('[data-action="print-label"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                try {
                    if (window.AndroidPrintTemplates) {
                        await window.AndroidPrintTemplates.openRepairDialog(id);
                    } else {
                        const reparacion = await db.getReparacion(id);
                        if (reparacion) {
                            const cliente = await db.getCliente(reparacion.cliente_id);
                            if (window.printer && window.printer.printLabel) window.printer.printLabel(reparacion, cliente);
                        }
                    }
                } catch (error) {
                    console.error('Error printing label:', error);
                    app.showToast('Error al imprimir etiqueta: ' + error.message, 'error');
                }
            });
        });

        // Convertir Documento
        document.querySelectorAll('[data-action="convert"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                this.showConversionOptions(id);
            });
        });

        // PDF de fotos de reparación
        document.querySelectorAll('[data-action="photos-pdf"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                try {
                    const rep = await db.getReparacion(btn.dataset.id);
                    if (!rep) return;
                    const cli = rep.cliente_id ? await db.getCliente(rep.cliente_id).catch(() => null) : null;
                    if (!window.ReportExporter) return;
                    app.showToast('Generando PDF de fotos...', 'info');
                    await window.ReportExporter.exportRepairPhotosPdf(rep, cli, rep.photos || []);
                    app.showToast('PDF de fotos exportado', 'success');
                } catch (err) {
                    console.error('Photos PDF error:', err);
                    app.showToast('Error al generar PDF de fotos: ' + (err.message || err), 'error');
                }
            });
        });

        // Reclamar garantía (RMA)

        document.querySelectorAll('[data-action="claim-warranty"]').forEach(btn => {

            btn.addEventListener('click', (e) => {

                e.stopPropagation();

                if (window.rmaUI) window.rmaUI.openClaimForRepair(btn.dataset.id);

            });

        });

        
        

        // Eliminar
        document.querySelectorAll('[data-action="delete"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                app.confirmDelete(
                    i18n.t('rep_delete_confirm'),
                    i18n.t('dlg_delete_warning'),
                    async () => {
                        await this.deleteReparacion(id);
                    }
                );
            });
        });

        // Click en "+ Detalles" para expandir/colapsar los detalles de la reparación
        document.querySelectorAll('.card[data-id]').forEach(card => {
            const toggleBtn = card.querySelector('.btn-toggle-details');
            if (toggleBtn) {
                toggleBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const collapsible = card.querySelector('.card-collapsible-info');
                    if (collapsible) {
                        const isHidden = collapsible.style.display === 'none';
                        collapsible.style.display = isHidden ? 'block' : 'none';
                        toggleBtn.textContent = isHidden ? '- Detalles' : '+ Detalles';
                    }
                });
            }
        });
    }

    /**
     * Cicla el estado de una reparación
     */
    async cycleStatus(id) {
        try {
            const reparacion = await db.getReparacion(id);
            if (!reparacion) return;

            // Updated status flow
            const estados = ['recibido', 'diagnostico', 'en_proceso', 'en_reparacion', 'listo', 'entregado', 'garantia', 'cancelado'];

            // Handle legacy statuses mapping
            if (reparacion.estado === 'pendiente') reparacion.estado = 'recibido';
            if (reparacion.estado === 'presupuesto') reparacion.estado = 'diagnostico';
            if (reparacion.estado === 'reparando') reparacion.estado = 'en_reparacion';
            if (reparacion.estado === 'esperando_pieza') reparacion.estado = 'en_reparacion';
            if (reparacion.estado === 'reparado') reparacion.estado = 'listo';
            if (reparacion.estado === 'en proceso') reparacion.estado = 'en_proceso';
            if (reparacion.estado === 'en reparacion') reparacion.estado = 'en_reparacion';

            let currentIndex = estados.indexOf(reparacion.estado);
            if (currentIndex === -1) currentIndex = 0; // Default to start if unknown

            const nextIndex = (currentIndex + 1) % estados.length;
            reparacion.estado = estados[nextIndex];

            // Auto-set modification date
            reparacion.ultima_modificacion = Date.now();

            await db.saveReparacion(reparacion);
            await this.render();

            app.showToast(`Estado: ${this.getStatusBadge(reparacion.estado).replace(/<[^>]*>/g, '')} `, 'info');
        } catch (error) {
            console.error('Error cycling status:', error);
            app.showToast('Error al cambiar estado', 'error');
        }
    }

    /**
     * Abre el modal de reparación
     */
    async openModal(id = null) {
        try {
            const modal = document.getElementById('modal-reparacion');
            const title = document.getElementById('modal-reparacion-title');
            const form = document.getElementById('form-reparacion');
            const selectCliente = document.getElementById('reparacion-cliente');
            const selectTecnico = document.getElementById('reparacion-tecnico');

            // Force Blur Logic
            if (document.activeElement && document.activeElement.tagName !== 'BODY') {
                document.activeElement.blur();
            }

            // Show modal immediately
            modal.classList.add('active');

            form.reset();
            document.getElementById('reparacion-id').value = '';

            // Show loading state in select
            selectCliente.innerHTML = `<option value="">${i18n.t('loading_clients')}</option>`;

            // Load Data Asynchronously
            try {
                const clientes = await db.getAllClientes();
                const users = await db.getAllUsers(); // Get technicians

                selectCliente.innerHTML = `<option value="">${i18n.t('rep_sel_client')}</option>` +
                    clientes.map(c => `<option value="${c.id}">${this.escapeHtml(c.nombre)} ${this.escapeHtml(c.apellido || '')}</option>`).join('');

                // Initialize SearchSelect
                if (typeof SearchSelect !== 'undefined') {
                    if (!this.clientSearchWidget) {
                        this.clientSearchWidget = new SearchSelect('reparacion-cliente');
                    } else {
                        this.clientSearchWidget.syncOptionsFromSelect();
                    }
                }

                // Populate Technicians
                if (selectTecnico) {
                    selectTecnico.innerHTML = `<option value="">${i18n.t('rep_tech_none')}</option>` +
                        users.map(u => `<option value="${u.id}">${this.escapeHtml(u.nombre)} (${u.role === 'admin' ? i18n.t('role_admin') : i18n.t('role_tech')})</option>`).join('');
                }

                if (id) {
                    // Modo edición
                    const reparacion = await db.getReparacion(id);
                    if (reparacion) {
                        document.getElementById('reparacion-id').value = reparacion.id;
                        document.getElementById('reparacion-cliente').value = reparacion.cliente_id;

                        if (this.clientSearchWidget) {
                            this.clientSearchWidget.setValue(reparacion.cliente_id);
                        }

                        document.getElementById('reparacion-dispositivo').value = reparacion.dispositivo || '';
                        document.getElementById('reparacion-marca').value = reparacion.marca || '';
                        document.getElementById('reparacion-modelo').value = reparacion.modelo || '';
                        document.getElementById('reparacion-imei').value = reparacion.imei || '';
                        document.getElementById('reparacion-problema').value = reparacion.problema || reparacion.descripcion || '';
                        document.getElementById('reparacion-solucion').value = reparacion.solucion || '';
                        document.getElementById('reparacion-estado').value = reparacion.estado;
                        document.getElementById('reparacion-precio').value = reparacion.precio || '';
                        document.getElementById('reparacion-precio-final').value = reparacion.precio_final || '';
                        document.getElementById('reparacion-fecha-entrega').value = reparacion.fecha_entrega ? new Date(reparacion.fecha_entrega).toISOString().split('T')[0] : '';
                        document.getElementById('reparacion-fecha-estimada').value = reparacion.fecha_estimada ? new Date(reparacion.fecha_estimada).toISOString().split('T')[0] : '';
                        document.getElementById('reparacion-pin').value = reparacion.pin || '';
                        document.getElementById('reparacion-notas').value = reparacion.notas || '';
                        const colorEl = document.getElementById('reparacion-color');
                        if (colorEl) colorEl.value = reparacion.color || '';
                        const presMaxEl = document.getElementById('reparacion-presupuesto-max');
                        if (presMaxEl) presMaxEl.value = reparacion.presupuesto_maximo_autorizado ?? reparacion.presupuestoMaximoAutorizado ?? '';
                        const accEl = document.getElementById('reparacion-accesorios');
                        if (accEl) {
                            const rawAcc = reparacion.accesorios_entregados ?? reparacion.accesoriosEntregados ?? '';
                            let accList = [];
                            try {
                                const parsed = typeof rawAcc === 'string' && rawAcc.trim().startsWith('[') ? JSON.parse(rawAcc) : JSON.parse(rawAcc || '[]');
                                if (Array.isArray(parsed)) accList = parsed.map(String);
                                else if (parsed && typeof parsed === 'object') accList = Object.keys(parsed).filter(k => parsed[k]).map(k => k === 'otros' ? String(parsed[k]) : k);
                            } catch (_) { accList = String(rawAcc || '').split(',').map(x => x.trim()).filter(Boolean); }
                            const checks = document.querySelectorAll('.rep-acc-chk');
                            const unmatched = [];
                            checks.forEach(chk => {
                                const isMatch = accList.some(a => a.toLowerCase() === chk.value.toLowerCase());
                                chk.checked = isMatch;
                            });
                            accList.forEach(a => {
                                if (!Array.from(checks).some(chk => chk.value.toLowerCase() === a.toLowerCase())) unmatched.push(a);
                            });
                            accEl.value = unmatched.join(', ');
                        }
                        }
                        document.getElementById('reparacion-garantia-meses').value = reparacion.garantia_meses !== undefined ? reparacion.garantia_meses : 3;
                        if (selectTecnico) selectTecnico.value = reparacion.assigned_to_id || '';
                    } else {
                    title.textContent = i18n.t('mod_repair_new');
                    document.getElementById('reparacion-garantia-meses').value = 3; // Default 3 months
                    if (this.clientSearchWidget) this.clientSearchWidget.reset();
                }

                // Load Checklist states
                const currentRep = id ? await db.getReparacion(id) : null;
                const checklist = currentRep?.checklist || {};
                const checklistContainer = document.getElementById('reparacion-checklist');
                if (checklistContainer) {
                    checklistContainer.querySelectorAll('input[type="checkbox"]').forEach(chk => {
                        chk.checked = !!checklist[chk.value];
                    });
                }

                // Clear/Load Signatures & Pattern
                this.clearSignature('entry');
                this.clearSignature('pickup');
                this.clearPattern();
                this.loadTechSignature(currentRep?.firmaTecnico || currentRep?.firma_tecnico || null);

                // Helper to load a signature into a pad
                const loadSigToPad = (type, dataUrl, strokes) => {
                    const stateKey = '_sig_' + type;
                    const state = this[stateKey];
                    if (!state || !dataUrl) return;

                    state.lastSignatureImageBase64 = dataUrl;
                    const img = new Image();
                    img.onload = () => {
                        state.lastSignatureImage = img;
                        if (state.redraw) state.redraw();
                    };
                    img.src = dataUrl;

                    if (strokes && strokes.length > 0) {
                        state.allStrokes = strokes;
                        setTimeout(() => {
                            if (state.redraw) state.redraw();
                        }, 150);
                    }

                    const statusEl = document.getElementById('sig-status-' + type);
                    if (statusEl) statusEl.textContent = '✔ Firmado';

                    // Resize the canvas
                    setTimeout(() => {
                        if (state.resize) state.resize();
                    }, 300);
                };

                const isDeliveredModal = ['listo', 'entregado'].includes(currentRep?.estado);
                const sigRawModal = currentRep?.signature || currentRep?.signature_url || currentRep?.firma_url;
                const entrySigModal = currentRep?.firmaEntrada || currentRep?.firma_entrada || (!isDeliveredModal ? sigRawModal : null);
                const pickupSigModal = currentRep?.firmaRecogida || currentRep?.firma_recogida || (isDeliveredModal ? sigRawModal : null);

                loadSigToPad('entry', entrySigModal, currentRep?.signatureStrokesEntry || (!isDeliveredModal ? currentRep?.signatureStrokes : null));
                loadSigToPad('pickup', pickupSigModal, currentRep?.signatureStrokesPickup || (isDeliveredModal ? currentRep?.signatureStrokes : null));

                // Load Pattern Lock data
                if (currentRep?.patron_puntos && currentRep.patron_puntos.length > 0) {
                    this.patternSequence = [...currentRep.patron_puntos];
                    const patternToggle = document.getElementById('pattern-lock-toggle');
                    const patternContainer = document.getElementById('pattern-lock-container');
                    if (patternToggle) patternToggle.checked = true;
                    if (patternContainer) patternContainer.style.display = 'block';
                    setTimeout(() => {
                        if (typeof this.redrawPattern === 'function') {
                            this.redrawPattern();
                        }
                    }, 250);
                }

                // Load Used Parts
                this.usedParts = currentRep?.parts || [];
                await this.initPartsSearch();
                this.renderUsedParts();
                // Sección Copiloto Técnico IA
                const copilotSection = document.getElementById('copiloto-tecnico-section');
                if (copilotSection) {
                    copilotSection.innerHTML = '';
                    if (currentRep && window.aiUI && typeof window.aiUI.renderCopilotForRepair === 'function') {
                        await window.aiUI.renderCopilotForRepair(currentRep, copilotSection);
                    }
                }

                // Sección RMA (reclamar garantía) para reparación entregada
                const rmaSection = document.getElementById('reparacion-rma-section');
                if (rmaSection) {
                    rmaSection.innerHTML = '';
                    if (currentRep && window.rmaUI && typeof window.rmaUI.renderClaimEntryForRepair === 'function') {
                        await window.rmaUI.renderClaimEntryForRepair(currentRep, rmaSection);
                    }
                }

                // Load Photos (array alineado con fotosDriveIds; null = pendiente de descargar)
                this.repairPhotos = Array.isArray(currentRep?.photos) ? currentRep.photos.slice() : [];
                this.repairPhotoDriveIds = Array.isArray(currentRep?.fotosDriveIds) ? currentRep.fotosDriveIds.slice() : [];
                this.removedPhotoDriveIds = [];
                this._normalizeRepairPhotoArrays();
                this.renderPhotos();

                // ── Google Drive: descargar fotos si faltan ──
                if (currentRep?.fotosDriveIds?.length > 0 && window.googleDriveManager?.isConnected()) {
                    this.downloadPhotosFromDrive(currentRep).catch(e => console.error('Drive download error:', e));
                }

                // ── Google Drive: descargar firmas si faltan ──
                if (window.googleDriveManager?.isConnected() &&
                    ((currentRep?.firmaEntradaDriveId && !currentRep?.firmaEntrada && !currentRep?.firma_entrada) ||
                     (currentRep?.firmaRecogidaDriveId && !currentRep?.firmaRecogida && !currentRep?.firma_recogida))) {
                    this.downloadSignaturesFromDrive(currentRep).catch(e => console.error('Drive signature download error:', e));
                }

                // Attach Paste Listener
                this._pasteHandler = (e) => this.handlePaste(e);
                window.addEventListener('paste', this._pasteHandler);

                // Reset RGPD checkbox and signature areas
                const rgpdCheckbox = document.getElementById('rgpd-accept-checkbox');
                if (rgpdCheckbox) {
                    rgpdCheckbox.checked = false;
                    document.querySelectorAll('#signature-canvas-area-entry, #signature-canvas-area-pickup').forEach(el => {
                        el.style.opacity = '0.3';
                        el.style.pointerEvents = 'none';
                    });
                    const hasSig = !!(currentRep?.firmaEntrada || currentRep?.firma_entrada || currentRep?.firmaRecogida || currentRep?.firma_recogida || currentRep?.signature);
                    if (id && currentRep && (currentRep.rgpd_accepted || hasSig)) {
                        rgpdCheckbox.checked = true;
                        document.querySelectorAll('#signature-canvas-area-entry, #signature-canvas-area-pickup').forEach(el => {
                            el.style.opacity = '1';
                            el.style.pointerEvents = 'auto';
                        });
                    }
                }
            } catch (dataError) {
                console.error('Error loading data for modal:', dataError);
                selectCliente.innerHTML = `<option value="">${i18n.t('err_loading_clients')}</option>`;
            }

        } catch (error) {
            console.error('Error opening repair modal:', error);
            document.getElementById('modal-reparacion').classList.remove('active');
            app.showInfoModal({
                type: 'error',
                title: i18n.t('app_error_title'),
                message: i18n.t('app_error_modal_repair') + error.message
            });
        }
    }

    /**
     * Cierra el modal de reparación
     */
    closeModal() {
        document.getElementById('modal-reparacion').classList.remove('active');

        // Remove Paste Listener
        if (this._pasteHandler) {
            window.removeEventListener('paste', this._pasteHandler);
            this._pasteHandler = null;
        }
    }

    /**
     * Guarda una reparación
     */
    _setupTechSignature() {
        const canvas = document.getElementById('firma-tecnico-canvas');
        if (!canvas || this._techSigSetup) return;
        this._techSigSetup = true;
        const ctx = canvas.getContext('2d');
        let drawing = false;
        const pos = (e) => {
            const r = canvas.getBoundingClientRect();
            const t = e.touches && e.touches[0] ? e.touches[0] : e;
            return { x: (t.clientX - r.left) * (canvas.width / r.width), y: (t.clientY - r.top) * (canvas.height / r.height) };
        };
        const start = (e) => { e.preventDefault(); drawing = true; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); this._techSigHasInk = true; const st = document.getElementById('firma-tecnico-status'); if (st) st.textContent = 'Firmado'; };
        const move = (e) => { if (!drawing) return; e.preventDefault(); const p = pos(e); ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#111827'; ctx.lineTo(p.x, p.y); ctx.stroke(); };
        const end = () => { drawing = false; };
        canvas.addEventListener('mousedown', start);
        canvas.addEventListener('mousemove', move);
        window.addEventListener('mouseup', end);
        canvas.addEventListener('touchstart', start, { passive: false });
        canvas.addEventListener('touchmove', move, { passive: false });
        canvas.addEventListener('touchend', end);
        document.getElementById('btn-clear-firma-tecnico')?.addEventListener('click', () => this.loadTechSignature(null));
    }

    loadTechSignature(dataUrl) {
        const canvas = document.getElementById('firma-tecnico-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        this._techSigHasInk = false;
        const st = document.getElementById('firma-tecnico-status');
        if (st) st.textContent = 'Sin firmar';
        if (!dataUrl) return;
        const img = new Image();
        img.onload = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            this._techSigHasInk = true;
            if (st) st.textContent = 'Firmado';
        };
        img.src = dataUrl;
    }

    getTechSignatureData() {
        if (!this._techSigHasInk) return null;
        const canvas = document.getElementById('firma-tecnico-canvas');
        if (!canvas) return null;
        try { return canvas.toDataURL('image/png'); } catch (_) { return null; }
    }

    async saveReparacion() {
        try {
            const id = document.getElementById('reparacion-id').value;
            // ...
            const precioFinalInput = document.getElementById('reparacion-precio-final');

            const checklist = {};
            document.querySelectorAll('#reparacion-checklist input[type="checkbox"]').forEach(chk => {
                checklist[chk.value] = chk.checked;
            });

            const reparacion = {
                cliente_id: document.getElementById('reparacion-cliente').value,
                dispositivo: document.getElementById('reparacion-dispositivo').value || null,
                marca: document.getElementById('reparacion-marca').value.trim() || null,
                modelo: document.getElementById('reparacion-modelo').value.trim() || null,
                imei: document.getElementById('reparacion-imei').value.trim() || null,
                problema: document.getElementById('reparacion-problema').value.trim(),
                descripcion: document.getElementById('reparacion-problema').value.trim(),
                solucion: document.getElementById('reparacion-solucion').value.trim() || null,
                estado: document.getElementById('reparacion-estado').value,
                precio: parseFloat(document.getElementById('reparacion-precio').value) || 0,
                precio_final: precioFinalInput ? (parseFloat(precioFinalInput.value) || null) : null,
                fecha_entrega: document.getElementById('reparacion-fecha-entrega').value ? new Date(document.getElementById('reparacion-fecha-entrega').value).getTime() : null,
                fecha_estimada: document.getElementById('reparacion-fecha-estimada')?.value ? new Date(document.getElementById('reparacion-fecha-estimada').value).getTime() : null,
                pin: document.getElementById('reparacion-pin').value.trim() || null,
                notas: document.getElementById('reparacion-notas').value.trim() || null,
                color: (document.getElementById('reparacion-color')?.value || '').trim() || null,
                presupuesto_maximo_autorizado: (() => {
                    const v = (document.getElementById('reparacion-presupuesto-max')?.value || '').replace(',', '.').trim();
                    if (!v) return null;
                    const n = parseFloat(v);
                    return Number.isFinite(n) ? n : null;
                })(),
                accesorios_entregados: (() => {
                    const checked = Array.from(document.querySelectorAll('.rep-acc-chk:checked')).map(c => c.value);
                    const raw = (document.getElementById('reparacion-accesorios')?.value || '').trim();
                    const extra = raw ? raw.split(',').map(s => s.trim()).filter(Boolean) : [];
                    const parts = Array.from(new Set([...checked, ...extra]));
                    if (!parts.length) return null;
                    const obj = {};
                    parts.forEach(p => { obj[p.toLowerCase().replace(/\s+/g, '_')] = true; });
                    return JSON.stringify(obj);
                })(),
                firmaTecnico: this.getTechSignatureData(),
                firma_tecnico: this.getTechSignatureData(),
                checklist: checklist,
                parts: this.usedParts, // Save parts list
                photos: this.repairPhotos, // Save photos
                firmaEntrada: this.getSignatureData('entry'), // Entry signature DataURL
                firmaRecogida: this.getSignatureData('pickup'), // Pickup signature DataURL
                signature: this.getSignatureData('pickup') || this.getSignatureData('entry'), // Backward compat
                signatureStrokesEntry: this._sig_entry?.allStrokes?.length > 0 ? this._sig_entry.allStrokes : null,
                signatureStrokesPickup: this._sig_pickup?.allStrokes?.length > 0 ? this._sig_pickup.allStrokes : null,
                signatureStrokes: this._sig_pickup?.allStrokes?.length > 0 ? this._sig_pickup.allStrokes : (this._sig_entry?.allStrokes?.length > 0 ? this._sig_entry.allStrokes : null),
                patron_puntos: this.patternSequence && this.patternSequence.length >= 2 ? [...this.patternSequence] : null,
                patron_puntos_image: this.getPatternImage(),
                rgpd_accepted: document.getElementById('rgpd-accept-checkbox')?.checked || false,
                rgpd_accepted_date: document.getElementById('rgpd-accept-checkbox')?.checked ? new Date().toISOString() : null,
                assigned_to_id: document.getElementById('reparacion-tecnico')?.value || null,
                garantia_meses: parseInt(document.getElementById('reparacion-garantia-meses').value) || 0
            };

            // Calcular fecha_fin_garantia automáticamente (Android deliverReparacion)
            const garantiaMeses = reparacion.garantia_meses || 0;
            let fechaEntrega = reparacion.fecha_entrega;
            if ((reparacion.estado === 'entregado' || reparacion.estado === 'entregada') && !fechaEntrega) {
                fechaEntrega = Date.now();
                reparacion.fecha_entrega = fechaEntrega;
            }
            if (garantiaMeses > 0 && fechaEntrega) {
                reparacion.fecha_fin_garantia = fechaEntrega + (garantiaMeses * 30 * 24 * 60 * 60 * 1000);
            } else {
                reparacion.fecha_fin_garantia = null;
            }

            // Detect status change to "Listo" or "Entregado" to deduct stock if not already done
            const oldRep = id ? await db.getReparacion(id) : null;
            const isClosing = (reparacion.estado === 'listo' || reparacion.estado === 'entregado') && (!oldRep || (oldRep.estado !== 'listo' && oldRep.estado !== 'entregado' && !oldRep.stock_deducted));

            // If already deducted, keep the flag
            if (oldRep && oldRep.stock_deducted) {
                reparacion.stock_deducted = true;
            }

            // Get Technician Name for cache
            if (reparacion.assigned_to_id) {
                const selectTecnico = document.getElementById('reparacion-tecnico');
                if (selectTecnico && selectTecnico.selectedIndex !== -1) {
                    const selectedOption = selectTecnico.options[selectTecnico.selectedIndex];
                    if (selectedOption) {
                        // Remove role info from name which is in parenthesis or brackets
                        reparacion.assigned_to_name = selectedOption.text.split('(')[0].split('[')[0].trim();
                    } else {
                        reparacion.assigned_to_name = null;
                    }
                } else {
                    reparacion.assigned_to_name = null;
                }
            } else {
                reparacion.assigned_to_name = null;
            }

            if (!reparacion.cliente_id) {
                app.showToast(i18n.t('toast_err_select_client'), 'error');
                return;
            }

            if (id) {
                reparacion.id = id;
            }

            const savedRep = await db.saveReparacion(reparacion);

            if (window.RmaManager && typeof window.RmaManager.onRepairSaved === 'function') {

                try { await window.RmaManager.onRepairSaved(savedRep); } catch (e) { console.warn('RMA onRepairSaved:', e); }

            }

            // Deduct stock if completing for the first time
            if (isClosing && reparacion.parts && reparacion.parts.length > 0 && !reparacion.stock_deducted) {
                await this.deductPartsStock(reparacion.parts, reparacion.id);
                reparacion.stock_deducted = true;
                // Update the document with the flag
                await db.saveReparacion(reparacion);
            }

            // ── Fotos: reconciliar con Google Drive (subir nuevas, borrar eliminadas) ──
            const sucursalId = await db.getConfig('sucursal_id') || 'default';
            let needsSave = false;
            try {
                if (await this._syncRepairPhotosToDrive(savedRep, sucursalId)) needsSave = true;
            } catch (e) {
                console.error('Error sync photos to Drive:', e);
            }

            // ── Google Drive: subir firmas (solo si no tienen Drive ID aún) ──
            if (window.googleDriveManager && window.googleDriveManager.isConnected()) {
                const firmaEntrada = reparacion.firmaEntrada || reparacion.firma_entrada || reparacion.signature;
                const firmaRecogida = reparacion.firmaRecogida || reparacion.firma_recogida;
                const needEntrySig = firmaEntrada && !savedRep.firmaEntradaDriveId;
                const needPickupSig = firmaRecogida && !savedRep.firmaRecogidaDriveId;
                if (needEntrySig || needPickupSig) {
                    try {
                        const sigResult = await window.googleDriveManager.uploadSignaturesToDrive(
                            sucursalId, savedRep.id,
                            needEntrySig ? firmaEntrada : null,
                            needPickupSig ? firmaRecogida : null
                        );
                        if (sigResult) {
                            if (sigResult.firmaEntradaDriveId) savedRep.firmaEntradaDriveId = sigResult.firmaEntradaDriveId;
                            if (sigResult.firmaRecogidaDriveId) savedRep.firmaRecogidaDriveId = sigResult.firmaRecogidaDriveId;
                            if (sigResult.folderId && !savedRep.driveFolderId) savedRep.driveFolderId = sigResult.folderId;
                            savedRep.driveSyncStatus = 'synced';
                            needsSave = true;
                        }
                    } catch (e) {
                        console.error('Error syncing signatures to Drive:', e);
                    }
                }
            }

            if (needsSave) await db.saveReparacion(savedRep);

            this.closeModal();
            await this.render();

            app.showToast(id ? i18n.t('toast_updated') : i18n.t('toast_saved'), 'success');
            if (window.SoundManager) SoundManager.playRepair();
        } catch (error) {
            console.error('Error saving repair:', error);
            app.showToast(i18n.t('toast_err_save_repair', { error: error.message }), 'error');
            if (window.SoundManager) SoundManager.playError();
        }
    }

    /**
     * Elimina una reparación
     */
    async deleteReparacion(id) {
        try {
            // Limpiar en Google Drive la carpeta/fotos/firmas de la reparación (si hay Drive conectado)
            try {
                const rec = await db.getReparacion(id);
                if (rec && window.googleDriveManager && window.googleDriveManager.isConnected()) {
                    if (rec.driveFolderId) {
                        await window.googleDriveManager.deleteRepairFolder(rec.driveFolderId);
                    } else {
                        const mediaIds = [...(rec.fotosDriveIds || []), rec.firmaEntradaDriveId, rec.firmaRecogidaDriveId].filter(Boolean);
                        for (const fid of mediaIds) {
                            try { await window.googleDriveManager.deleteFile(fid); } catch (e) { console.warn('Drive delete file:', fid, e && e.message); }
                        }
                    }
                }
            } catch (e) {
                console.warn('No se pudo limpiar Drive al borrar la reparación:', e && e.message);
            }
            await db.deleteReparacion(id);
            await this.render();
            app.showToast(i18n.t('toast_deleted'), 'success');
        } catch (error) {
            console.error('Error deleting repair:', error);
            app.showToast(i18n.t('toast_err_delete_repair'), 'error');
            if (window.SoundManager) SoundManager.playError();
        }
    }

    /**
     * Signature Pad Logic (parameterized by type: 'entry' or 'pickup')
     */
    setupSignaturePad(type) {
        const canvasId = 'sig-pad-' + type;
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;

        const stateKey = '_sig_' + type;
        if (this[stateKey]?.initialized) {
            this.clearSignature(type);
            return;
        }

        const state = {
            canvas,
            ctx: canvas.getContext('2d'),
            allStrokes: [],
            lastSignatureImage: null,
            lastSignatureImageBase64: null,
            signatureChanged: false,
            initialized: false,
            redraw: null,
            resize: null,
            currentStroke: [],
            isDrawing: false
        };
        this[stateKey] = state;

        const ctx = state.ctx;

        const applyStyles = () => {
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#000000';
        };

        const redrawAll = () => {
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.restore();

            if (state.lastSignatureImage) {
                ctx.save();
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.drawImage(state.lastSignatureImage, 0, 0, canvas.width, canvas.height);
                ctx.restore();
            }

            applyStyles();

            const drawStroke = (stroke) => {
                if (stroke.length < 2) return;
                ctx.beginPath();
                ctx.moveTo(stroke[0].x, stroke[0].y);
                let i;
                for (i = 1; i < stroke.length - 2; i++) {
                    const xc = (stroke[i].x + stroke[i + 1].x) / 2;
                    const yc = (stroke[i].y + stroke[i + 1].y) / 2;
                    ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, xc, yc);
                }
                if (i < stroke.length - 1) {
                    ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, stroke[i + 1].x, stroke[i + 1].y);
                }
                ctx.stroke();
            };

            state.allStrokes.forEach(drawStroke);
            if (state.currentStroke && state.currentStroke.length > 0) drawStroke(state.currentStroke);
        };

        state.redraw = redrawAll;

        const resizeCanvas = () => {
            const ratio = window.devicePixelRatio || 1;
            const container = canvas.parentElement;
            if (!container) return;
            const width = container.clientWidth;
            const height = 150;
            if (width === 0) return;
            if (canvas.width !== width * ratio) {
                canvas.width = width * ratio;
                canvas.height = height * ratio;
                ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
                redrawAll();
            }
        };

        state.resize = resizeCanvas;
        window.addEventListener('resize', resizeCanvas);
        setTimeout(resizeCanvas, 300);

        const getPos = (e) => {
            const rect = canvas.getBoundingClientRect();
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            return { x: clientX - rect.left, y: clientY - rect.top };
        };

        const startDrawing = (e) => {
            state.isDrawing = true;
            state.currentStroke = [getPos(e)];
            redrawAll();
        };

        const draw = (e) => {
            if (!state.isDrawing) return;
            e.preventDefault();
            state.currentStroke.push(getPos(e));
            redrawAll();
        };

        const stopDrawing = () => {
            if (state.isDrawing && state.currentStroke.length > 1) {
                state.allStrokes.push([...state.currentStroke]);
            }
            state.isDrawing = false;
            state.currentStroke = [];
            redrawAll();
        };

        canvas.addEventListener('mousedown', startDrawing);
        canvas.addEventListener('mousemove', draw);
        window.addEventListener('mouseup', stopDrawing);

        canvas.addEventListener('touchstart', (e) => {
            if (e.target === canvas) { e.preventDefault(); startDrawing(e); }
        }, { passive: false });
        canvas.addEventListener('touchmove', (e) => {
            if (e.target === canvas) { e.preventDefault(); draw(e); }
        }, { passive: false });
        canvas.addEventListener('touchend', stopDrawing);

        // Listen for signatures from local server (WiFi)
        if (window.api?.signature) {
            window.api.signature.onReceived((data) => {
                const currentId = document.getElementById('reparacion-id')?.value;
                if (data && data.id === currentId) {
                    this.handleSignatureResult(data);
                }
            });
        }

        state.initialized = true;
    }

    /**
     * Clear Signature by type ('entry' or 'pickup')
     */
    clearSignature(type) {
        const stateKey = '_sig_' + type;
        const state = this[stateKey];
        if (!state) return;

        state.allStrokes = [];
        state.lastSignatureImage = null;
        state.lastSignatureImageBase64 = null;
        state.signatureChanged = true;

        if (state.redraw) state.redraw();

        state.canvas.style.background = '#ffffff';

        const statusEl = document.getElementById('sig-status-' + type);
        if (statusEl) statusEl.textContent = 'Sin firmar';
    }

    getSignatureData(type) {
        const stateKey = '_sig_' + type;
        const state = this[stateKey];
        if (!state || !state.canvas) return null;

        const ctx = state.canvas.getContext('2d');
        const pixels = ctx.getImageData(0, 0, state.canvas.width, state.canvas.height).data;
        const isEmpty = !Array.from(pixels).some(channel => channel !== 0);

        if (isEmpty) return state.lastSignatureImageBase64 || null;
        return state.canvas.toDataURL();
    }

    async handleSignatureResult(data) {
        if (!data) return;

        const currentIdValue = document.getElementById('reparacion-id')?.value;
        if (data.id !== currentIdValue) {
            console.warn('ID mismatch in handleSignatureResult:', data.id, '!=', currentIdValue);
            return;
        }

        const sigType = data.sigType || 'pickup';
        const stateKey = '_sig_' + sigType;
        const state = this[stateKey];
        if (!state) return;

        const qrContainer = document.getElementById('sig-qr-' + sigType);
        if (qrContainer) qrContainer.style.display = 'none';

        if (data.signature) {
            const canvas = state.canvas;
            const img = new Image();
            img.onload = () => {
                state.lastSignatureImage = img;

                if (data.signatureStrokes && data.canvasWidth && data.canvasHeight) {
                    const logicalWidth = canvas.width / (window.devicePixelRatio || 1);
                    const logicalHeight = canvas.height / (window.devicePixelRatio || 1);
                    const scaleX = logicalWidth / data.canvasWidth;
                    const scaleY = logicalHeight / data.canvasHeight;
                    state.allStrokes = data.signatureStrokes.map(stroke =>
                        stroke.map(p => ({ x: p.x * scaleX, y: p.y * scaleY }))
                    );
                } else {
                    state.allStrokes = data.signatureStrokes || [];
                }

                if (state.redraw) state.redraw();
                state.signatureChanged = true;
                canvas.style.background = '#ffffff';

                const statusEl = document.getElementById('sig-status-' + sigType);
                if (statusEl) statusEl.textContent = '✔ Firmado';

                const rgpdCheck = document.getElementById('rgpd-accept-checkbox');
                if (rgpdCheck && !rgpdCheck.checked) {
                    rgpdCheck.checked = true;
                    document.querySelectorAll('#signature-canvas-area-entry, #signature-canvas-area-pickup').forEach(el => {
                        el.style.opacity = '1';
                        el.style.pointerEvents = 'auto';
                    });
                }

                if (typeof app !== 'undefined' && app.showToast) {
                    app.showToast(i18n.t('toast_sig_received'), 'success');
                }
            };
            img.onerror = () => console.error('Signature image load error');
            img.src = data.signature;
        }

        if (data.patron_puntos && data.patron_puntos.length >= 2) {
            this.patternSequence = [...data.patron_puntos];
            const patternToggle = document.getElementById('pattern-lock-toggle');
            const patternContainer = document.getElementById('pattern-lock-container');
            if (patternToggle) patternToggle.checked = true;
            if (patternContainer) patternContainer.style.display = 'block';
            setTimeout(() => {
                if (typeof this.redrawPattern === 'function') this.redrawPattern();
            }, 200);
        }
    }

    async startLocalSignature(type) {
        const qrContainer = document.getElementById('sig-qr-' + type);
        const qrContent = qrContainer?.querySelector('.sig-qr-content');
        if (!qrContainer || !qrContent) return;

        if (!window.api?.signature) {
            app.showToast(i18n.t('toast_sig_not_available'), 'error');
            return;
        }

        let id = document.getElementById('reparacion-id').value;
        if (!id) {
            id = window.crypto?.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
            document.getElementById('reparacion-id').value = id;
        }

        qrContainer.style.display = 'block';
        qrContent.innerHTML = `<div style="padding: 20px;">${i18n.t('rep_starting_local_server')}</div>`;

        try {
            const port = await window.api.signature.startServer();
            const ip = await window.api.signature.getLocalIp();

            const signUrl = `http://${ip}:${port}/remote_sign.html?id=${id}&local=true&sigType=${type}`;
            const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(signUrl)}`;

            qrContent.innerHTML = `
                <div style="margin-bottom: 10px; color: var(--status-success); font-size: 0.8rem; font-weight: bold;">📶 MODO OFFLINE (WiFi)</div>
                <img src="${qrImgUrl}" alt="QR Signature" style="display: block; width: 180px; height: 180px; margin: 0 auto;">
                <div style="font-size: 0.7rem; margin-top: 10px; opacity: 0.7;">IP: ${ip}:${port}</div>
            `;

            app.showToast(i18n.t('toast_sig_server_started'), 'info');
        } catch (e) {
            console.error('Local signature error:', e);
            qrContent.innerHTML = `<div style="color: var(--danger); padding: 10px;">${i18n.t('rep_local_server_error')}<br>${e.message}</div>`;
        }
    }

    stopRemoteSignaturePolling() {
        if (this.remoteSignInterval) {
            clearInterval(this.remoteSignInterval);
            this.remoteSignInterval = null;
        }
    }

    /**
     * Pattern Lock Logic - Visual dot pattern for device unlock
     */
    setupPatternLock() {
        const canvas = document.getElementById('pattern-lock-canvas');
        if (!canvas) return;

        if (this.patternLockInitialized) {
            return;
        }

        const ctx = canvas.getContext('2d');
        const padding = 40;
        const spacing = 80;
        const dotRadius = 14;
        const hitRadius = 32;

        // 3x3 grid dot positions
        const dots = [];
        for (let row = 0; row < 3; row++) {
            for (let col = 0; col < 3; col++) {
                dots.push({
                    x: padding + col * spacing,
                    y: padding + row * spacing,
                    index: row * 3 + col
                });
            }
        }

        let isDrawing = false;
        let currentPos = null;

        const redrawPattern = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            // Draw connecting lines between selected dots
            if (this.patternSequence.length > 1) {
                ctx.beginPath();
                ctx.strokeStyle = 'rgba(168, 85, 247, 0.85)';
                ctx.lineWidth = 5;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.shadowColor = 'rgba(168, 85, 247, 0.5)';
                ctx.shadowBlur = 8;

                const first = dots[this.patternSequence[0]];
                ctx.moveTo(first.x, first.y);
                for (let i = 1; i < this.patternSequence.length; i++) {
                    const dot = dots[this.patternSequence[i]];
                    ctx.lineTo(dot.x, dot.y);
                }
                ctx.stroke();
                ctx.shadowBlur = 0;
            }

            // Draw dashed line to cursor while dragging
            if (isDrawing && currentPos && this.patternSequence.length > 0) {
                const last = dots[this.patternSequence[this.patternSequence.length - 1]];
                ctx.beginPath();
                ctx.strokeStyle = 'rgba(168, 85, 247, 0.35)';
                ctx.lineWidth = 3;
                ctx.setLineDash([6, 4]);
                ctx.moveTo(last.x, last.y);
                ctx.lineTo(currentPos.x, currentPos.y);
                ctx.stroke();
                ctx.setLineDash([]);
            }

            // Draw dots
            dots.forEach((dot) => {
                const isActive = this.patternSequence.includes(dot.index);
                const orderIdx = this.patternSequence.indexOf(dot.index);

                if (isActive) {
                    // Outer glow ring
                    ctx.beginPath();
                    ctx.arc(dot.x, dot.y, dotRadius + 10, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(168, 85, 247, 0.12)';
                    ctx.fill();

                    // Active circle with gradient
                    ctx.beginPath();
                    ctx.arc(dot.x, dot.y, dotRadius, 0, Math.PI * 2);
                    const grad = ctx.createRadialGradient(dot.x, dot.y, 2, dot.x, dot.y, dotRadius);
                    grad.addColorStop(0, 'rgba(200, 140, 255, 1)');
                    grad.addColorStop(1, 'rgba(168, 85, 247, 0.9)');
                    ctx.fillStyle = grad;
                    ctx.fill();

                    // Order number (white on purple)
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
                    ctx.font = 'bold 11px Outfit, sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(String(orderIdx + 1), dot.x, dot.y);
                } else {
                    // Inactive outer ring
                    ctx.beginPath();
                    ctx.arc(dot.x, dot.y, dotRadius, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(168, 85, 247, 0.08)';
                    ctx.fill();
                    ctx.strokeStyle = 'rgba(168, 85, 247, 0.35)';
                    ctx.lineWidth = 2;
                    ctx.stroke();

                    // Center dot
                    ctx.beginPath();
                    ctx.arc(dot.x, dot.y, 4, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(168, 85, 247, 0.45)';
                    ctx.fill();
                }
            });

            // Update status text
            const statusEl = document.getElementById('pattern-lock-status');
            if (statusEl) {
                if (this.patternSequence.length >= 2) {
                    statusEl.textContent = `✅ Patrón: ${this.patternSequence.length} puntos`;
                    statusEl.style.color = 'var(--electric-purple)';
                } else if (this.patternSequence.length === 1) {
                    statusEl.textContent = 'Conecta más puntos...';
                    statusEl.style.color = 'var(--text-secondary)';
                } else {
                    statusEl.textContent = 'Sin patrón';
                    statusEl.style.color = 'var(--text-tertiary)';
                }
            }
        };

        this.redrawPattern = redrawPattern;

        const getPos = (e) => {
            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / rect.width;
            const scaleY = canvas.height / rect.height;
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            return {
                x: (clientX - rect.left) * scaleX,
                y: (clientY - rect.top) * scaleY
            };
        };

        const findDot = (pos) => {
            for (const dot of dots) {
                const dx = pos.x - dot.x;
                const dy = pos.y - dot.y;
                if (Math.sqrt(dx * dx + dy * dy) <= hitRadius) {
                    return dot;
                }
            }
            return null;
        };

        const startPattern = (e) => {
            const pos = getPos(e);
            const dot = findDot(pos);
            if (dot) {
                this.patternSequence = [dot.index];
                isDrawing = true;
                currentPos = pos;
                redrawPattern();
            }
        };

        const movePattern = (e) => {
            if (!isDrawing) return;
            e.preventDefault();
            const pos = getPos(e);
            currentPos = pos;
            const dot = findDot(pos);
            if (dot && !this.patternSequence.includes(dot.index)) {
                this.patternSequence.push(dot.index);
            }
            redrawPattern();
        };

        const stopPattern = () => {
            if (!isDrawing) return;
            isDrawing = false;
            currentPos = null;
            if (this.patternSequence.length < 2) {
                this.patternSequence = [];
            }
            redrawPattern();
        };

        // Mouse events
        canvas.addEventListener('mousedown', startPattern);
        canvas.addEventListener('mousemove', movePattern);
        window.addEventListener('mouseup', stopPattern);

        // Touch events
        canvas.addEventListener('touchstart', (e) => {
            if (e.target === canvas) { e.preventDefault(); startPattern(e); }
        }, { passive: false });
        canvas.addEventListener('touchmove', (e) => {
            if (e.target === canvas) { e.preventDefault(); movePattern(e); }
        }, { passive: false });
        canvas.addEventListener('touchend', stopPattern);

        // Toggle visibility handler
        document.getElementById('pattern-lock-toggle')?.addEventListener('change', (e) => {
            const container = document.getElementById('pattern-lock-container');
            if (container) {
                if (e.target.checked) {
                    container.style.display = 'block';
                    setTimeout(() => redrawPattern(), 100);
                } else {
                    container.style.display = 'none';
                    this.patternSequence = [];
                    redrawPattern();
                }
            }
        });

        // Clear pattern button
        document.getElementById('btn-clear-pattern')?.addEventListener('click', () => {
            this.patternSequence = [];
            redrawPattern();
        });

        redrawPattern();
        this.patternLockInitialized = true;
    }

    /**
     * Clear Pattern Lock data and UI
     */
    clearPattern() {
        this.patternSequence = [];
        const toggle = document.getElementById('pattern-lock-toggle');
        const container = document.getElementById('pattern-lock-container');
        if (toggle) toggle.checked = false;
        if (container) container.style.display = 'none';
        if (typeof this.redrawPattern === 'function') {
            this.redrawPattern();
        }
    }

    /**
     * Get Pattern Lock canvas as DataURL image
     */
    getPatternImage() {
        if (!this.patternSequence || this.patternSequence.length < 2) return null;
        const canvas = document.getElementById('pattern-lock-canvas');
        if (!canvas) return null;
        return canvas.toDataURL('image/png');
    }

    /**
     * Parts Management Logic
     */
    async initPartsSearch() {
        const container = document.getElementById('repair-parts-search-container');
        if (!container) return;

        // Clear existing widget if any to avoid duplicates
        container.innerHTML = '';

        // Create hidden select for SearchSelect widget
        const select = document.createElement('select');
        select.id = 'repair-parts-select';
        select.style.display = 'none';
        container.appendChild(select);

        // Fetch products
        this.allProducts = await db.getAllProducts();
        const options = this.allProducts
            .filter(p => !p.oculto) // Filter out hidden products
            .map(p => ({
                value: p.id,
                text: `${p.nombre} (${p.marca || ''}) - ${app.formatPrice(p.precio_venta)} [Stock: ${p.stock || 0}]`
            }));

        this.partsSearchWidget = new SearchSelect('repair-parts-select', {
            placeholder: i18n.t('rep_parts_search_placeholder'),
            onSelect: (productId) => {
                if (productId) {
                    this.addPart(productId);
                    if (this.partsSearchWidget) this.partsSearchWidget.reset();
                }
            }
        });
        this.partsSearchWidget.setOptions(options);
    }

    addPart(productId) {
        const product = this.allProducts.find(p => p.id === productId);
        if (!product) return;

        // Check if already added
        const existing = this.usedParts.find(p => p.id === productId);
        if (existing) {
            existing.cantidad++;
        } else {
            this.usedParts.push({
                id: product.id,
                nombre: product.nombre,
                precio: product.precio_venta,
                cantidad: 1,
                sn: ''
            });
        }

        this.renderUsedParts();
    }

    removePart(index) {
        this.usedParts.splice(index, 1);
        this.renderUsedParts();
    }

    renderUsedParts() {
        const tbody = document.getElementById('repair-parts-body');
        if (!tbody) return;

        tbody.innerHTML = '';
        let totalParts = 0;

        this.usedParts.forEach((part, index) => {
            totalParts += (part.precio * part.cantidad);
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td style="padding: 8px;">${this.escapeHtml(part.nombre)}</td>
                <td style="padding: 8px;">
                    <input type="text" class="form-input" style="font-size: 0.75rem; padding: 4px; background: rgba(0,0,0,0.2);" 
                        value="${this.escapeHtml(part.sn || '')}" 
                        onchange="repUI.updatePartSN(${index}, this.value)" 
                        placeholder="${i18n.t('rep_parts_sn_placeholder')}">
                </td>
                <td style="text-align: center; padding: 8px;">
                    <div style="display: flex; align-items: center; justify-content: center; gap: 5px;">
                        <button type="button" class="btn-qty" onclick="repUI.updatePartQty(${index}, -1)">-</button>
                        <span>${part.cantidad}</span>
                        <button type="button" class="btn-qty" onclick="repUI.updatePartQty(${index}, 1)">+</button>
                    </div>
                </td>
                <td style="text-align: right; padding: 8px;">${app.formatPrice(part.precio * part.cantidad)}</td>
                <td style="text-align: center; padding: 8px;">
                    <button type="button" class="btn-delete-item" onclick="repUI.removePart(${index})">×</button>
                </td>
`;
            tbody.appendChild(tr);
        });

        // Update total if price final input is available and we want to auto-suggest
        // For now, let's just make sure the user sees the parts cost.
        if (this.usedParts.length > 0) {
            const footerRow = document.createElement('tr');
            footerRow.innerHTML = `
                <td colspan="3" style="text-align: right; font-weight: bold; padding: 8px;">${i18n.t('rep_parts_total')}:</td>
                <td style="text-align: right; font-weight: bold; color: var(--warning); padding: 8px;">${app.formatPrice(totalParts)}</td>
                <td></td>
`;
            tbody.appendChild(footerRow);
        }

        // Recalculate total price (Mano de Obra + Repuestos)
        this.recalculateTotalPrice();
    }

    /**
     * Recalcula el Precio Total = Mano de Obra + Repuestos
     * Matches Android behavior: manoObra -> precio, precioTotal -> precio_final
     */
    recalculateTotalPrice() {
        const manoDeObra = parseFloat(document.getElementById('reparacion-precio')?.value) || 0;
        let totalParts = 0;
        if (this.usedParts && this.usedParts.length > 0) {
            this.usedParts.forEach(part => {
                totalParts += (part.precio * part.cantidad);
            });
        }
        const precioTotal = manoDeObra + totalParts;
        const precioFinalInput = document.getElementById('reparacion-precio-final');
        if (precioFinalInput) {
            precioFinalInput.value = precioTotal > 0 ? precioTotal.toFixed(2) : '';
        }
    }

    updatePartSN(index, value) {
        const part = this.usedParts[index];
        if (part) {
            part.sn = value;
            // No need to re-render everything to avoid losing focus if editing, 
            // usedParts is updated by reference.
        }
    }

    updatePartQty(index, delta) {
        const part = this.usedParts[index];
        if (part) {
            part.cantidad = Math.max(1, part.cantidad + delta);
            this.renderUsedParts();
        }
    }

    async deductPartsStock(parts, repairId) {
        for (const part of parts) {
            try {
                const product = await db.getProduct(part.id);
                if (product && product.type !== 'service') {
                    const newStock = (product.stock || 0) - part.cantidad;
                    await db.saveProduct({
                        ...product,
                        stock: newStock
                    });

                    // Register movement (session-based)
                    const activeSession = await db.getActiveSession();
                    if (activeSession) {
                        await db.addCajaMovimiento({
                            sesionId: activeSession.id,
                            tipo: 'RETIRO',
                            cantidad: 0,
                            concepto: i18n.t('rep_part_use_concept', { id: repairId.substring(0, 8), name: part.nombre, qty: part.cantidad }),
                            fecha: Date.now()
                        });
                    }
                }
            } catch (err) {
                console.error('Error deducting stock for part', part, err);
            }
        }
    }

    /* --- SECCIÓN DE FOTOS --- */
    async startCamera() {
        const video = document.getElementById('repair-video');
        const preview = document.getElementById('repair-camera-preview');
        try {
            this.stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: "environment" }
            });
            if (video) video.srcObject = this.stream;
            if (preview) preview.style.display = 'block';
        } catch (err) {
            console.error("Error accessing camera", err);
            app.showToast(i18n.t('rep_camera_error'), 'error');
        }
    }

    stopCamera() {
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        const preview = document.getElementById('repair-camera-preview');
        if (preview) preview.style.display = 'none';
    }

    capturePhoto() {
        const video = document.getElementById('repair-video');
        const canvas = document.getElementById('repair-photo-canvas');
        if (!video || !canvas) return;

        const ctx = canvas.getContext('2d');

        if (video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

            const base64 = canvas.toDataURL('image/jpeg', 0.8);
            this._addRepairPhoto(base64);
            this.renderPhotos();
            this.stopCamera();
        }
    }

    handlePhotoUpload(files) {
        Array.from(files).forEach(file => {
            const reader = new FileReader();
            reader.onload = (e) => {
                this._addRepairPhoto(e.target.result);
                this.renderPhotos();
            };
            reader.readAsDataURL(file);
        });
    }

    /**
     * Maneja el pegado de imágenes desde el portapapeles (Puente WhatsApp)
     */
    handlePaste(event) {
        // Solo actuar si el modal está abierto y no estamos escribiendo en un textarea/input (opcional, pero útil)
        const active = document.activeElement;
        if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) {
            // Si el usuario está escribiendo una nota, quizás quiere pegar texto, no interceptamos
            // Pero si es una imagen, sí la queremos.
        }

        const items = (event.clipboardData || event.originalEvent?.clipboardData)?.items;
        if (!items) return;

        for (const item of items) {
            if (item.type.indexOf('image') !== -1) {
                const blob = item.getAsFile();
                if (!blob) continue;

                const reader = new FileReader();
                reader.onload = (e) => {
                    this._addRepairPhoto(e.target.result);
                    this.renderPhotos();
                    app.showToast(i18n.t('rep_photo_pasted'), 'success');
                };
                reader.readAsDataURL(blob);
            }
        }
    }

    _normalizeRepairPhotoArrays() {
        if (!Array.isArray(this.repairPhotos)) this.repairPhotos = [];
        if (!Array.isArray(this.repairPhotoDriveIds)) this.repairPhotoDriveIds = [];
        if (!Array.isArray(this.removedPhotoDriveIds)) this.removedPhotoDriveIds = [];
        const n = Math.max(this.repairPhotos.length, this.repairPhotoDriveIds.length);
        for (let i = 0; i < n; i++) {
            if (this.repairPhotos[i] === undefined) this.repairPhotos[i] = null;
            if (this.repairPhotoDriveIds[i] === undefined) this.repairPhotoDriveIds[i] = null;
        }
    }

    _addRepairPhoto(dataUrl) {
        this._normalizeRepairPhotoArrays();
        this.repairPhotos.push(dataUrl);
        this.repairPhotoDriveIds.push(null);
    }

    _replaceRepairPhoto(index, dataUrl) {
        this._normalizeRepairPhotoArrays();
        const oldId = this.repairPhotoDriveIds[index];
        if (oldId) {
            this.removedPhotoDriveIds.push(oldId);
            this.repairPhotoDriveIds[index] = null;
        }
        this.repairPhotos[index] = dataUrl;
    }

    removePhoto(index) {
        this._normalizeRepairPhotoArrays();
        const removedId = this.repairPhotoDriveIds[index];
        if (removedId) this.removedPhotoDriveIds.push(removedId);
        this.repairPhotos.splice(index, 1);
        this.repairPhotoDriveIds.splice(index, 1);
        this.renderPhotos();
    }

    renderPhotos() {
        const gallery = document.getElementById('repair-photo-gallery');
        if (!gallery) return;

        gallery.innerHTML = this.repairPhotos.map((photo, index) => {
            if (!photo) return '';
            return `
            <div style="position: relative; aspect-ratio: 1; border-radius: 8px; overflow: hidden; border: 1px solid var(--border-color); background: #000;">
                <img src="${photo}" style="width: 100%; height: 100%; object-fit: cover; cursor: pointer;" onclick="repUI.viewPhoto(${index})">
                <button type="button" onclick="repUI.removePhoto(${index})" 
                    style="position: absolute; top: 4px; right: 4px; background: rgba(255, 71, 87, 0.9); color: white; border: none; border-radius: 50%; width: 22px; height: 22px; font-size: 14px; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 4px rgba(0,0,0,0.3); z-index: 5;">&times;</button>
                <button type="button" onclick="repUI.openPhotoEditor(${index})" 
                    style="position: absolute; bottom: 4px; right: 4px; background: rgba(30, 144, 255, 0.9); color: white; border: none; border-radius: 50%; width: 22px; height: 22px; font-size: 12px; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 4px rgba(0,0,0,0.3); z-index: 5;" title="Editar">✏️</button>
            </div>`;
        }).join('');
    }

    /**
     * Sincroniza altas/bajas/ediciones de fotos con Google Drive y actualiza savedRep.
     * Devuelve true si savedRep cambió y debe persistirse.
     */
    async _syncRepairPhotosToDrive(savedRep, sucursalId) {
        if (!savedRep) return false;
        this._normalizeRepairPhotoArrays();
        let needsSave = false;
        const gd = window.googleDriveManager;
        const connected = !!(gd && typeof gd.isConnected === 'function' && gd.isConnected());

        // Borrados pendientes (de esta edición o de ediciones anteriores sin Drive)
        const pendingDelete = [...new Set([...(savedRep.pendingDriveDeleteIds || []), ...this.removedPhotoDriveIds].filter(Boolean))];
        if (pendingDelete.length) {
            if (connected) {
                for (const id of pendingDelete) {
                    try { await gd.deleteFile(id); } catch (e) { console.warn('No se pudo borrar foto de Drive:', id, e && e.message); }
                }
                savedRep.pendingDriveDeleteIds = [];
                this.removedPhotoDriveIds = [];
                needsSave = true;
            } else {
                savedRep.pendingDriveDeleteIds = pendingDelete;
                this.removedPhotoDriveIds = [];
                needsSave = true;
            }
        }

        // Subir fotos nuevas o editadas (slot con foto local pero sin Drive ID)
        if (connected) {
            const missingIdx = [];
            for (let i = 0; i < this.repairPhotos.length; i++) {
                if (this.repairPhotos[i] && !this.repairPhotoDriveIds[i]) missingIdx.push(i);
            }
            if (missingIdx.length) {
                try {
                    const folders = await gd.ensureRepairFolderStructure(sucursalId, savedRep.id);
                    const folderId = savedRep.driveFolderId || folders?.repairFolderId;
                    if (folderId && !savedRep.driveFolderId) { savedRep.driveFolderId = folderId; needsSave = true; }
                    for (const i of missingIdx) {
                        try {
                            const up = await gd.uploadRepairPhoto(
                                this.repairPhotos[i],
                                `foto_${Date.now()}_${i}.jpg`,
                                folderId,
                                savedRep.id,
                                sucursalId
                            );
                            if (up && up.id) {
                                this.repairPhotoDriveIds[i] = up.id;
                                needsSave = true;
                            }
                        } catch (e) { console.error('Error subiendo foto a Drive:', e); }
                    }
                    if (this.repairPhotoDriveIds.some(Boolean)) {
                        savedRep.driveSyncStatus = 'synced';
                        needsSave = true;
                    }
                } catch (e) { console.error('Error preparando carpeta de Drive:', e); }
            }
        }

        // Compactar slots vacíos y reflejar arrays alineados en savedRep
        const finalPhotos = [];
        const finalIds = [];
        const n = Math.max(this.repairPhotos.length, this.repairPhotoDriveIds.length);
        let compacted = false;
        for (let i = 0; i < n; i++) {
            const ph = this.repairPhotos[i] || null;
            const id = this.repairPhotoDriveIds[i] || null;
            if (!ph && !id) { compacted = true; continue; }
            finalPhotos.push(ph);
            finalIds.push(id);
        }
        const prevPhotos = JSON.stringify(savedRep.photos || []);
        const prevIds = JSON.stringify((savedRep.fotosDriveIds || []).map(x => x || null));
        this.repairPhotos = finalPhotos;
        this.repairPhotoDriveIds = finalIds;
        const nextPhotos = JSON.stringify(finalPhotos);
        const nextIds = JSON.stringify(finalIds);
        if (compacted || prevPhotos !== nextPhotos || prevIds !== nextIds) needsSave = true;
        savedRep.photos = finalPhotos;
        savedRep.fotosDriveIds = finalIds;
        savedRep.fotosIniciales = finalPhotos
            .map((ph, i) => finalIds[i] ? ('drive_' + finalIds[i] + '.jpg') : (ph || null))
            .filter(Boolean);
        return needsSave;
    }

    /**
     * Descarga a los slots vacíos las fotos de Drive que falten localmente.
     */
    async downloadPhotosFromDrive(repair) {
        const ids = Array.isArray(repair?.fotosDriveIds) ? repair.fotosDriveIds : (Array.isArray(this.repairPhotoDriveIds) ? this.repairPhotoDriveIds : []);
        if (!Array.isArray(ids) || !ids.some(Boolean)) return;
        this._normalizeRepairPhotoArrays();
        // Si los IDs remotos no coinciden con los locales, realinear conservando fotos por Drive ID
        if (this.repairPhotoDriveIds.length !== ids.length || this.repairPhotoDriveIds.some((id, i) => (id && ids[i] && id !== ids[i]))) {
            const byId = new Map();
            this.repairPhotoDriveIds.forEach((id, i) => { if (id && this.repairPhotos[i]) byId.set(String(id), this.repairPhotos[i]); });
            const oldPhotos = this.repairPhotos;
            this.repairPhotoDriveIds = ids.map(id => id || null);
            this.repairPhotos = ids.map((id, i) => byId.get(String(id)) || oldPhotos[i] || null);
            this._normalizeRepairPhotoArrays();
        } else if (this.repairPhotos.length < ids.length) {
            this._normalizeRepairPhotoArrays();
        }
        const missingIdx = [];
        ids.forEach((id, i) => { if (id && !this.repairPhotos[i]) missingIdx.push(i); });
        if (!missingIdx.length) return;
        try {
            const photos = await window.googleDriveManager.downloadRepairPhotosFromDrive(missingIdx.map(i => ids[i]));
            let added = 0;
            photos.forEach((base64, k) => {
                if (base64) {
                    const i = missingIdx[k];
                    if (i !== undefined) { this.repairPhotos[i] = base64; added++; }
                }
            });
            if (added > 0) {
                this.renderPhotos();
                if (typeof app !== 'undefined') app.showToast(`${added} foto(s) descargadas de Google Drive`, 'info');
            }
        } catch (e) {
            console.error('Error downloading photos from Drive:', e);
        }
    }

    async downloadSignaturesFromDrive(repair) {
        if (!repair) return;
        try {
            let downloaded = false;

            if (repair.firmaEntradaDriveId && !repair.firmaEntrada && !repair.firma_entrada) {
                const base64 = await window.googleDriveManager.downloadSignatureAsBase64(repair.firmaEntradaDriveId);
                if (base64) {
                    repair.firmaEntrada = base64;
                    repair.firma_entrada = base64;
                    this._setSignaturePad('entry', base64);
                    downloaded = true;
                    console.log('Drive: firma entrada descargada on-demand');
                }
            }

            if (repair.firmaRecogidaDriveId && !repair.firmaRecogida && !repair.firma_recogida) {
                const base64 = await window.googleDriveManager.downloadSignatureAsBase64(repair.firmaRecogidaDriveId);
                if (base64) {
                    repair.firmaRecogida = base64;
                    repair.firma_recogida = base64;
                    this._setSignaturePad('pickup', base64);
                    downloaded = true;
                    console.log('Drive: firma recogida descargada on-demand');
                }
            }

            if (downloaded && typeof app !== 'undefined') {
                app.showToast('Firma(s) descargadas de Google Drive', 'info');
            }
        } catch (e) {
            console.error('Error downloading signatures from Drive:', e);
        }
    }

    _setSignaturePad(type, dataUrl) {
        const stateKey = '_sig_' + type;
        const state = this[stateKey];
        if (!state || !dataUrl) return;
        state.lastSignatureImageBase64 = dataUrl;
        const img = new Image();
        img.onload = () => { state.lastSignatureImage = img; if (state.redraw) state.redraw(); };
        img.src = dataUrl;
        const statusEl = document.getElementById('sig-status-' + type);
        if (statusEl) statusEl.textContent = '✔ Firmado';
        setTimeout(() => { if (state.resize) state.resize(); }, 300);
    }

    /**
     * Sube las fotos actuales a Google Drive (llamado manual desde UI)
     */
    async manualSyncToDrive() {
        const sucursalId = await db.getConfig('sucursal_id') || 'default';
        const repairId = document.getElementById('reparacion-id')?.value;
        if (!repairId) {
            app.showToast('No hay reparación abierta para sincronizar', 'warning');
            return;
        }
        const btn = document.getElementById('btn-drive-sync-photos');
        const statusEl = document.getElementById('drive-sync-status');
        if (btn) btn.disabled = true;
        if (statusEl) statusEl.textContent = 'Sincronizando...';
        try {
            let needsSave = false;
            const existing = await db.getReparacion(repairId) || {};
            this._normalizeRepairPhotoArrays();
            if (!this.repairPhotoDriveIds.some(Boolean) && Array.isArray(existing.fotosDriveIds) && existing.fotosDriveIds.length === this.repairPhotos.length) {
                this.repairPhotoDriveIds = existing.fotosDriveIds.slice();
            }
            existing.id = existing.id || repairId;
            existing.photos = this.repairPhotos.slice();
            existing.fotosDriveIds = this.repairPhotoDriveIds.slice();
            if (await this._syncRepairPhotosToDrive(existing, sucursalId)) needsSave = true;

            // Sincronizar firmas (solo si faltan Drive IDs)
            const firmaEntrada = existing.firmaEntrada || existing.firma_entrada || existing.signature;
            const firmaRecogida = existing.firmaRecogida || existing.firma_recogida;
            const needEntrySig = firmaEntrada && !existing.firmaEntradaDriveId;
            const needPickupSig = firmaRecogida && !existing.firmaRecogidaDriveId;
            if (needEntrySig || needPickupSig) {
                const sigResult = await window.googleDriveManager.uploadSignaturesToDrive(
                    sucursalId, repairId,
                    needEntrySig ? firmaEntrada : null,
                    needPickupSig ? firmaRecogida : null
                );
                if (sigResult) {
                    if (sigResult.firmaEntradaDriveId) existing.firmaEntradaDriveId = sigResult.firmaEntradaDriveId;
                    if (sigResult.firmaRecogidaDriveId) existing.firmaRecogidaDriveId = sigResult.firmaRecogidaDriveId;
                    if (sigResult.folderId && !existing.driveFolderId) existing.driveFolderId = sigResult.folderId;
                    existing.driveSyncStatus = 'synced';
                    needsSave = true;
                }
            }

            if (needsSave) {
                await db.saveReparacion(existing);
                if (statusEl) statusEl.textContent = '✔ Sincronizado';
                app.showToast('Datos sincronizados con Google Drive', 'success');
            } else {
                if (statusEl) statusEl.textContent = 'Sin cambios';
                app.showToast('No hay datos nuevos para sincronizar', 'info');
            }
        } catch (e) {
            console.error('Error en sync manual a Drive:', e);
            if (statusEl) statusEl.textContent = '✖ Error';
            app.showToast('Error al sincronizar con Drive: ' + e.message, 'error');
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    viewPhoto(index) {
        const photo = this.repairPhotos[index];
        if (!photo) return;
        let overlay = document.getElementById('modal-photo-viewer');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'modal-photo-viewer';
            overlay.className = 'modal-overlay';
            overlay.style.cssText = 'z-index: 4000; display: flex; align-items: center; justify-content: center;';
            overlay.innerHTML = `
                <div style="position: relative; max-width: 95vw; max-height: 95vh; display: flex; flex-direction: column; align-items: center;">
                    <button type="button" id="pv-close" style="position: absolute; top: -40px; right: 0; background: rgba(0,0,0,0.6); color: #fff; border: none; border-radius: 50%; width: 36px; height: 36px; font-size: 20px; cursor: pointer; z-index: 10; display: flex; align-items: center; justify-content: center;">&times;</button>
                    <img id="pv-image" src="" style="max-width: 100%; max-height: 90vh; border-radius: 8px; box-shadow: 0 8px 40px rgba(0,0,0,0.5); display: block; background: #000;">
                </div>
            `;
            document.body.appendChild(overlay);
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) overlay.classList.remove('active');
            });
            overlay.querySelector('#pv-close').addEventListener('click', () => {
                overlay.classList.remove('active');
            });
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && overlay.classList.contains('active')) {
                    overlay.classList.remove('active');
                }
            });
        }
        overlay.querySelector('#pv-image').src = photo;
        overlay.classList.add('active');
    }

    openPhotoEditor(index) {
        const photo = this.repairPhotos[index];
        if (!photo) return;

        const modal = document.getElementById('modal-photo-editor');
        if (!modal) return;

        const canvas = document.getElementById('photo-editor-canvas');
        const ctx = canvas.getContext('2d');
        
        let isDrawing = false;
        let brushColor = '#ff4757'; 
        let brushSize = 5;
        let undoStack = [];
        
        const img = new Image();
        img.onload = () => {
            canvas.width = img.naturalWidth || 800;
            canvas.height = img.naturalHeight || 600;
            
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            saveState();
        };
        img.src = photo;

        modal.classList.add('active');

        function saveState() {
            if (undoStack.length >= 20) {
                undoStack.shift();
            }
            undoStack.push(canvas.toDataURL());
        }

        const getMousePos = (e) => {
            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / rect.width;
            const scaleY = canvas.height / rect.height;
            
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            
            return {
                x: (clientX - rect.left) * scaleX,
                y: (clientY - rect.top) * scaleY
            };
        };

        const startDrawing = (e) => {
            e.preventDefault();
            isDrawing = true;
            const pos = getMousePos(e);
            
            ctx.beginPath();
            ctx.moveTo(pos.x, pos.y);
            ctx.lineTo(pos.x, pos.y);
            ctx.strokeStyle = brushColor;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.lineWidth = brushSize;
            ctx.stroke();
        };

        const draw = (e) => {
            if (!isDrawing) return;
            e.preventDefault();
            const pos = getMousePos(e);
            ctx.lineTo(pos.x, pos.y);
            ctx.strokeStyle = brushColor;
            ctx.lineWidth = brushSize;
            ctx.stroke();
        };

        const stopDrawing = (e) => {
            if (isDrawing) {
                isDrawing = false;
                ctx.closePath();
                saveState();
            }
        };

        canvas.addEventListener('mousedown', startDrawing);
        canvas.addEventListener('mousemove', draw);
        canvas.addEventListener('mouseup', stopDrawing);
        canvas.addEventListener('mouseleave', stopDrawing);
        
        canvas.addEventListener('touchstart', startDrawing);
        canvas.addEventListener('touchmove', draw);
        canvas.addEventListener('touchend', stopDrawing);

        const colorBtns = modal.querySelectorAll('.pe-color-btn');
        colorBtns.forEach(btn => {
            btn.style.border = btn.dataset.color === brushColor ? '2px solid white' : '2px solid transparent';
            
            btn.onclick = () => {
                colorBtns.forEach(b => b.style.border = '2px solid transparent');
                btn.style.border = '2px solid white';
                const selectedColor = btn.dataset.color;
                
                if (selectedColor === 'eraser') {
                    brushColor = '#ffffff'; // White for eraser tool
                } else {
                    brushColor = selectedColor;
                }
            };
        });

        const sizeInput = document.getElementById('pe-brush-size');
        const sizeVal = document.getElementById('pe-brush-size-val');
        sizeInput.value = brushSize;
        sizeVal.textContent = brushSize + 'px';
        sizeInput.oninput = (e) => {
            brushSize = parseInt(e.target.value);
            sizeVal.textContent = brushSize + 'px';
        };

        const undoBtn = document.getElementById('pe-btn-undo');
        undoBtn.onclick = () => {
            if (undoStack.length > 1) {
                undoStack.pop(); 
                const prevState = undoStack[undoStack.length - 1];
                const prevImg = new Image();
                prevImg.onload = () => {
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(prevImg, 0, 0);
                };
                prevImg.src = prevState;
            } else if (undoStack.length === 1) {
                const prevImg = new Image();
                prevImg.onload = () => {
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(prevImg, 0, 0);
                };
                prevImg.src = undoStack[0];
            }
        };

        const clearBtn = document.getElementById('pe-btn-clear');
        clearBtn.onclick = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            saveState();
        };

        const saveBtn = document.getElementById('pe-btn-save');
        saveBtn.onclick = () => {
            const editedBase64 = canvas.toDataURL('image/jpeg', 0.85);
            this._replaceRepairPhoto(index, editedBase64);
            this.renderPhotos();
            
            cleanup();
            modal.classList.remove('active');
            app.showToast('Imagen editada correctamente', 'success');
        };

        const closeBtns = modal.querySelectorAll('[data-close-modal="modal-photo-editor"]');
        const closeHandler = () => {
            cleanup();
            modal.classList.remove('active');
        };
        closeBtns.forEach(btn => btn.onclick = closeHandler);

        function cleanup() {
            canvas.removeEventListener('mousedown', startDrawing);
            canvas.removeEventListener('mousemove', draw);
            canvas.removeEventListener('mouseup', stopDrawing);
            canvas.removeEventListener('mouseleave', stopDrawing);
            canvas.removeEventListener('touchstart', startDrawing);
            canvas.removeEventListener('touchmove', draw);
            canvas.removeEventListener('touchend', stopDrawing);
        }
    }


    async sendWhatsAppPro(id) {
        const rep = (await db.getReparacion(id)) || this.reparaciones.find(r => r.id === id);
        if (!rep) return;

        const cliente = this.clientes.find(c => c.id === rep.cliente_id) || await db.getCliente(rep.cliente_id);
        if (!cliente || !cliente.telefono) {
            app.showToast('El cliente no tiene teléfono', 'error');
            return;
        }

        // Build tracking URL once
        let trackUrl = this.trackingUrl || 'https://reparapp-premium.pages.dev/tracking';
        const separator = trackUrl.includes('?') ? '&' : '?';
        trackUrl += `${separator}id=${rep.id}`;
        const sUrl = window.supabaseClient?.url;
        const sKey = window.supabaseClient?.anonKey;
        if (sUrl && sKey && sUrl !== '' && sKey !== '') {
            try {
                trackUrl += `&u=${encodeURIComponent(btoa(sUrl))}&k=${encodeURIComponent(btoa(sKey))}`;
            } catch (e) { /* ignore */ }
        }

        const defaults = {
            pendiente: i18n.t('tpl_default_reception'),
            entregado: i18n.t('tpl_default_delivery'),
            entregado_domicilio: i18n.t('tpl_default_delivery_domicilio')
        };
        const templates = this.templates || {};

        const isDelivery = ['listo', 'reparado', 'entregado'].includes(rep.estado);

        if (isDelivery) {
            this._showDeliveryChoice(rep, cliente, trackUrl, defaults, templates);
        } else {
            const template = templates.pendiente || defaults.pendiente;
            const message = this._buildWhatsAppMessage(template, rep, cliente, trackUrl);
            this._sendWhatsAppMessage(message, rep, cliente);
        }
    }

    _showDeliveryChoice(rep, cliente, trackUrl, defaults, templates) {
        const existing = document.getElementById('wa-delivery-choice');
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.id = 'wa-delivery-choice';
        overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.6);z-index:99999;display:flex;align-items:center;justify-content:center;';

        const modal = document.createElement('div');
        modal.style.cssText = 'background:var(--glass-bg, #1a1a2e);backdrop-filter:blur(12px);padding:28px;border-radius:16px;border:1px solid rgba(255,255,255,0.1);max-width:380px;width:90vw;box-shadow:0 20px 60px rgba(0,0,0,0.5);';

        modal.innerHTML = `
            <h3 style="margin:0 0 8px 0;font-size:1.1rem;">Enviar WhatsApp</h3>
            <p style="margin:0 0 18px 0;font-size:0.85rem;color:var(--text-secondary, #aaa);">¿Cómo quiere notificar la entrega a ${cliente.nombre}?</p>
            <button id="wa-choice-taller" class="btn btn-primary" style="width:100%;margin-bottom:10px;justify-content:center;padding:12px;">
                📦 Recogida en taller
            </button>
            <button id="wa-choice-domicilio" class="btn btn-secondary" style="width:100%;justify-content:center;padding:12px;">
                🚚 Entrega a domicilio
            </button>
            <button id="wa-choice-cancel" style="display:block;width:100%;margin-top:12px;background:none;border:none;color:var(--text-secondary, #888);cursor:pointer;font-size:0.8rem;text-align:center;">Cancelar</button>
        `;

        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        const close = () => overlay.remove();

        modal.querySelector('#wa-choice-taller').addEventListener('click', () => {
            close();
            const template = templates.entregado || defaults.entregado;
            const message = this._buildWhatsAppMessage(template, rep, cliente, trackUrl);
            this._sendWhatsAppMessage(message, rep, cliente);
        });

        modal.querySelector('#wa-choice-domicilio').addEventListener('click', () => {
            close();
            const template = templates.entregado_domicilio || defaults.entregado_domicilio;
            const message = this._buildWhatsAppMessage(template, rep, cliente, trackUrl);
            this._sendWhatsAppMessage(message, rep, cliente);
        });

        modal.querySelector('#wa-choice-cancel').addEventListener('click', close);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    }

    _buildWhatsAppMessage(template, rep, cliente, trackUrl) {
        const name = cliente ? cliente.nombre : 'Cliente';
        const dispositivo = `${this.getDispositivoLabel(rep.dispositivo)} ${rep.marca || ''} ${rep.modelo || ''}`.trim();
        const price = this.formatPrice(rep.precio_final || rep.precio);
        const modelo = rep.modelo || rep.dispositivo || '';
        const problema = rep.problema || rep.descripcion || '';
        const solucion = rep.solucion || '';
        const fechaAdmision = rep.fecha_creacion ? new Date(rep.fecha_creacion).toLocaleDateString() : '';
        const fechaEntrega = rep.fecha_entrega ? new Date(rep.fecha_entrega).toLocaleDateString() : '';
        const notas = rep.notas || '';
        const contrasena = rep.contrasena || rep.pin || '';
        const imei = rep.imei || 'N/A';

        let checklistSummary = '';
        if (rep.checklist) {
            const checked = Object.entries(rep.checklist).filter(([_, v]) => v).map(([k]) => `✅ ${i18n.t('check_' + k) || k}`).join(', ');
            const failed = Object.entries(rep.checklist).filter(([_, v]) => v === false).map(([k]) => `❌ ${i18n.t('check_' + k) || k}`).join(', ');
            checklistSummary = [checked, failed].filter(s => s).join('\n');
        }

        return template
            .replace(/{CLIENTE}/g, name)
            .replace(/{DISPOSITIVO}/g, dispositivo)
            .replace(/{MODELO}/g, modelo)
            .replace(/{PRECIO}/g, price)
            .replace(/{TOTAL}/g, price)
            .replace(/{URL}/g, trackUrl)
            .replace(/{TRACKING_LINK}/g, trackUrl)
            .replace(/{IMEI}/g, imei)
            .replace(/{SN}/g, imei)
            .replace(/{PROBLEMA}/g, problema)
            .replace(/{SOLUCION}/g, solucion)
            .replace(/{FECHA_ADMISION}/g, fechaAdmision)
            .replace(/{FECHA_ENTREGA}/g, fechaEntrega)
            .replace(/{NOTAS}/g, notas)
            .replace(/{CONTRASENA}/g, contrasena)
            .replace(/{CHECKLIST}/g, checklistSummary);
    }

    _sendWhatsAppMessage(message, rep, cliente) {
        const phone = cliente ? cliente.telefono : '';
        if (!phone) return;

        const dispositivo = `${this.getDispositivoLabel(rep.dispositivo)} ${rep.marca || ''} ${rep.modelo || ''}`.trim();

        // --- MEDIA SHARING (The "Pro" part) ---
        if (navigator.share && rep.photos && rep.photos.length > 0) {
            (async () => {
                try {
                    const files = [];
                    for (let i = 0; i < Math.min(rep.photos.length, 3); i++) {
                        const res = await fetch(rep.photos[i]);
                        const blob = await res.blob();
                        files.push(new File([blob], `foto_${i + 1}.jpg`, { type: 'image/jpeg' }));
                    }
                    await navigator.share({ title: `Reparación: ${dispositivo}`, text: message, files: files });
                    return;
                } catch (e) {
                    console.warn("Navigator share failed, trying clipboard fallback", e);
                }
                this._copyAndOpenWhatsApp(message, phone, rep);
            })();
            return;
        }

        this._copyAndOpenWhatsApp(message, phone, rep);
    }

    _copyAndOpenWhatsApp(message, phone, rep) {
        // Copy to clipboard
        (async () => {
            try {
                await navigator.clipboard.writeText(message);
                if (rep.photos && rep.photos.length > 0) {
                    app.showToast(i18n.t('rep_wa_processing_photo'), 'info');
                    try {
                        const pngBlob = await this.imgToPngBlob(rep.photos[0]);
                        const item = new ClipboardItem({ "image/png": pngBlob });
                        await navigator.clipboard.write([item]);
                        app.showToast(i18n.t('rep_wa_text_photo_copied'), 'success');
                    } catch (clipErr) {
                        console.error("Image copy failed", clipErr);
                        app.showToast(i18n.t('rep_wa_text_copied'), 'info');
                    }
                } else {
                    app.showToast(i18n.t('rep_wa_msg_copied'), 'success');
                }
            } catch (err) {
                console.error("Clipboard failed", err);
            }
        })();

        const cleanPhone = phone.replace(/\D/g, '');
        const finalPhone = cleanPhone.startsWith('34') || cleanPhone.length > 9 ? cleanPhone : `34${cleanPhone}`;
        const url = window.buildWhatsAppUrl ? window.buildWhatsAppUrl(finalPhone, message) : `https://wa.me/${finalPhone}?text=${encodeURIComponent(message)}`;

        // --- ELECTRON DIRECT BRIDGE ---
        if (window.process && window.process.type === 'renderer') {
            try {
                const { shell } = require('electron');
                shell.openExternal(url);
                return;
            } catch (e) {
                console.error("Electron shell failed", e);
            }
        }
        window.open(url, '_blank');
    }

    /**
     * Convierte cualquier imagen a PNG Blob para el portapapeles
     */
    async imgToPngBlob(url) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'Anonymous';
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.width;
                canvas.height = img.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);
                canvas.toBlob(resolve, 'image/png');
            };
            img.onerror = reject;
            img.src = url;
        });
    }

    /**
     * Escapa HTML para prevenir XSS
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text || '';
        return div.innerHTML;
    }

    /**
     * Muestra la opciones para convertir documento (Orden de Trabajo, Presupuesto, Factura)
     */
    async showConversionOptions(id) {
        try {
            const rep = await db.getReparacion(id);
            if (!rep) {
                app.showToast('Reparación no encontrada', 'error');
                return;
            }
            const cliente = await db.getCliente(rep.cliente_id);

            // Crear y agregar el overlay del modal
            const overlay = document.createElement('div');
            overlay.id = 'conversion-overlay-modal';
            overlay.style.cssText = `
                position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
                background: rgba(0, 0, 0, 0.7); display: flex; align-items: center; justify-content: center;
                z-index: 9999; backdrop-filter: blur(4px);
            `;

            overlay.innerHTML = `
                <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 12px; width: 400px; padding: 25px; box-shadow: var(--shadow-lg); text-align: center;">
                    <h3 style="margin-top: 0; color: white; font-size: 1.2rem; margin-bottom: 10px;">Convertir Documento</h3>
                    <p style="color: var(--text-muted); font-size: 0.85rem; margin-bottom: 20px;">
                        Selecciona el formato al que deseas convertir la reparación de <strong>${this.escapeHtml(rep.dispositivo)}</strong>:
                    </p>
                    
                    <div style="display: flex; flex-direction: column; gap: 10px;">
                        <button id="btn-conv-ot" class="btn btn-primary" style="background: linear-gradient(135deg, #00ffc6, #00b386); color: black; font-weight: bold; justify-content: center;">
                            📄 Orden de Trabajo
                        </button>
                        
                        <button id="btn-conv-pres" class="btn btn-primary" style="background: linear-gradient(135deg, #007bff, #0056b3); color: white; justify-content: center;">
                            💰 Presupuesto
                        </button>
                        
                        <button id="btn-conv-fact" class="btn btn-primary" style="background: linear-gradient(135deg, #FF9800, #F57C00); color: white; justify-content: center;">
                            🧾 Factura
                        </button>
                    </div>

                    <button id="btn-conv-cancel" class="btn btn-secondary" style="margin-top: 20px; width: 100%; justify-content: center;">
                        Cancelar
                    </button>
                </div>
            `;

            document.body.appendChild(overlay);

            // Listeners
            overlay.querySelector('#btn-conv-ot').addEventListener('click', () => {
                window.printer.printWorkOrderPDF(rep, cliente);
                overlay.remove();
            });

            overlay.querySelector('#btn-conv-pres').addEventListener('click', () => {
                window.printer.printBudgetPDF(rep, cliente);
                overlay.remove();
            });

            overlay.querySelector('#btn-conv-fact').addEventListener('click', async () => {
                try {
                    overlay.remove();
                    // Proceder a convertir en Factura
                    const nextNum = await db.generateNextInvoiceNumber();
                    const parts = rep.parts || [];
                    const precioPiezas = parts.reduce((acc, curr) => acc + (curr.cantidad * curr.precio), 0);
                    const total = parseFloat(rep.precio_final) || (parseFloat(rep.precio) || 0) + precioPiezas || precioPiezas || 0;
                    const manoDeObra = Math.max(0, total - precioPiezas);

                    const lineas = [];
                    if (manoDeObra > 0 || parts.length === 0) {
                        lineas.push({
                            concepto: `Mano de obra - Reparación ${rep.dispositivo} ${rep.marca || ''} ${rep.modelo || ''}`,
                            cantidad: 1,
                            precio: manoDeObra
                        });
                    }
                    parts.forEach(p => {
                        lineas.push({
                            concepto: `${p.nombre} (Repuesto)`,
                            cantidad: p.cantidad,
                            precio: p.precio
                        });
                    });

                    const subtotal = total / 1.21;
                    const iva = total - subtotal;

                    const factura = {
                        cliente_id: rep.cliente_id,
                        reparacion_id: rep.id,
                        numero: nextNum,
                        fecha: Date.now(),
                        lineas: lineas,
                        subtotal: subtotal,
                        iva: iva,
                        irpf: 0,
                        impuestos: 21,
                        retencion: 0,
                        tax_label: 'IVA',
                        ret_label: 'IRPF',
                        total: total,
                        notas: `Factura generada automáticamente de la reparación #${rep.id.substring(0, 8).toUpperCase()}`
                    };

                    await db.saveFactura(factura);
                    app.showToast(`Factura ${nextNum} creada con éxito`, 'success');

                    // Cambiar de vista a Facturas y volver a renderizar para mostrarla
                    const navInvoices = document.querySelector('[data-view="facturas"]');
                    if (navInvoices) {
                        navInvoices.click();
                    }
                    if (window.invoicesUI) {
                        await window.invoicesUI.render();
                    }
                } catch (factErr) {
                    console.error('Error al convertir a factura:', factErr);
                    app.showToast('Error al generar la factura: ' + factErr.message, 'error');
                }
            });

            overlay.querySelector('#btn-conv-cancel').addEventListener('click', () => {
                overlay.remove();
            });

            // Cerrar al pulsar fuera del modal
            overlay.addEventListener('click', (ev) => {
                if (ev.target === overlay) overlay.remove();
            });

        } catch (err) {
            console.error('Error opening conversion options:', err);
            app.showToast('Error al abrir convertidor', 'error');
        }
    }

    async openPhotoEditor(imageSource, callback = null) {
        let photoIndex = null;
        if (typeof imageSource === 'number') {
            photoIndex = imageSource;
            imageSource = this.repairPhotos[photoIndex];
        }
        if (!imageSource) return null;
        if (!window.photoEditor) {
            app.showToast('El editor de fotos no está disponible', 'error');
            return null;
        }
        const editedDataUrl = await window.photoEditor.open(imageSource);
        if (editedDataUrl) {
            if (photoIndex !== null) {
                this._replaceRepairPhoto(photoIndex, editedDataUrl);
                this.renderPhotos();
                app.showToast('Imagen editada correctamente', 'success');
            } else if (callback) {
                callback(editedDataUrl);
            }
        }
        return editedDataUrl;
    }
}

// Instancia global
const repairsUI = new RepairsUI();
window.repairsUI = repairsUI;
window.repUI = repairsUI; // Alias fallback
