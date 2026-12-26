/**
 * Appointments UI Module — Gestión de Citas y Calendario
 * Best of Windows + Android: calendar grid, list view, estados, duración, filtros, conversión
 */

class AppointmentsUI {
    constructor() {
        this.currentDate = new Date();
        this.allCitas = [];
        this.clients = [];
        this.activeFilter = 'todas';
        this.currentView = 'calendar'; // 'calendar' | 'list'
    }

    async init() {
        await this.render();

        document.getElementById('prev-month')?.addEventListener('click', () => this.changeMonth(-1));
        document.getElementById('next-month')?.addEventListener('click', () => this.changeMonth(1));
        document.getElementById('today-btn')?.addEventListener('click', () => {
            this.currentDate = new Date();
            this.render();
        });
        document.getElementById('btn-add-cita')?.addEventListener('click', () => this.openModal());
        document.getElementById('form-cita')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveCita();
        });
        document.querySelectorAll('[data-close-modal="modal-cita"]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.getElementById('modal-cita').classList.remove('active');
            });
        });
        document.getElementById('btn-cita-delete')?.addEventListener('click', () => {
            const id = document.getElementById('cita-id').value;
            if (id) this.deleteCita(id);
        });

        // View toggle
        document.getElementById('btn-view-toggle')?.addEventListener('click', () => {
            this.currentView = this.currentView === 'calendar' ? 'list' : 'calendar';
            document.getElementById('btn-view-toggle').querySelector('span').textContent =
                this.currentView === 'calendar' ? 'Lista' : 'Calendario';
            const gridEl = document.getElementById('calendar-grid');
            const listEl = document.getElementById('citas-list-view');
            if (gridEl) gridEl.style.display = this.currentView === 'calendar' ? 'grid' : 'none';
            if (listEl) listEl.style.display = this.currentView === 'list' ? 'block' : 'none';
            if (this.currentView === 'list') this.renderListView();
        });

        // Filter tabs
        document.querySelectorAll('.cita-filter-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                this.activeFilter = tab.dataset.filter;
                document.querySelectorAll('.cita-filter-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                this.render();
            });
        });

        // Estado cycle via delegation
        document.getElementById('citas-view-container')?.addEventListener('click', (e) => {
            const btn = e.target.closest('.cita-estado-cycle');
            if (btn) {
                const id = btn.dataset.citaId;
                const current = btn.dataset.estado;
                const next = this.nextEstado(current);
                db.updateCitaEstado(id, next).then(() => {
                    if (window.googleCalendar) {
                        db.getCita(id).then(c => window.googleCalendar.syncAfterSave(c));
                    }
                    this.render();
                    app.renderDashboard();
                });
            }
        });

        // Delete delegation
        document.getElementById('citas-view-container')?.addEventListener('click', (e) => {
            const btn = e.target.closest('.cita-delete-btn');
            if (btn) this.deleteCita(btn.dataset.citaId);
        });

        // Client detail delegation
        document.getElementById('citas-view-container')?.addEventListener('click', (e) => {
            const btn = e.target.closest('.cita-client-btn');
            if (btn && btn.dataset.clientId) {
                navigation.navigateTo('cliente-detalle', { clienteId: btn.dataset.clientId });
            }
        });

        // WhatsApp delegation
        document.getElementById('citas-view-container')?.addEventListener('click', (e) => {
            const btn = e.target.closest('.cita-whatsapp-btn');
            if (btn) {
                const citaId = btn.dataset.citaId;
                db.getCita(citaId).then(cita => this.notifyCitaWhatsApp(cita));
            }
        });

        // Edit button delegation
        document.getElementById('citas-view-container')?.addEventListener('click', (e) => {
            const btn = e.target.closest('.cita-edit-btn');
            if (btn) this.openModal(btn.dataset.citaId);
        });

        // Convert to repair delegation
        document.getElementById('citas-view-container')?.addEventListener('click', (e) => {
            const btn = e.target.closest('.cita-to-repair-btn');
            if (btn) {
                const citaId = btn.dataset.citaId;
                db.getCita(citaId).then(cita => this.convertToRepair(cita));
            }
        });

        // Native picker change listeners
        document.getElementById('cita-fecha-native')?.addEventListener('change', () => this._updateDateTimeDisplay());
        document.getElementById('cita-hora-native')?.addEventListener('change', () => this._updateDateTimeDisplay());

        // Auto-fill telephone when client is selected
        document.getElementById('cita-cliente-select')?.addEventListener('change', async (e) => {
            const clientId = e.target.value;
            const telInput = document.getElementById('cita-telefono');
            if (clientId && telInput) {
                try {
                    const client = await db.getCliente(clientId);
                    if (client && client.telefono) telInput.value = client.telefono;
                } catch (_) {}
            }
        });
    }

    // ===== DATE PICKER MODAL =====
    _openDatePicker() {
        // Remove existing overlay if any
        const old = document.getElementById('cita-date-picker-overlay');
        if (old) old.remove();

        const pickerDate = new Date();
        const native = document.getElementById('cita-fecha-native');
        if (native && native.value) pickerDate.setTime(new Date(native.value + 'T12:00:00').getTime());

        const overlay = document.createElement('div');
        overlay.id = 'cita-date-picker-overlay';
        overlay.className = 'cita-picker-overlay';

        const renderMonth = (dt) => {
            const y = dt.getFullYear(), m = dt.getMonth();
            const monthNames = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
            const dayHeaders = ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
            const first = new Date(y, m, 1);
            const last = new Date(y, m + 1, 0);
            let startDay = first.getDay() - 1;
            if (startDay === -1) startDay = 6;
            const daysInMonth = last.getDate();
            const today = new Date();

            let html = dayHeaders.map(d => `<div class="cpd-header">${d}</div>`).join('');
            for (let i = 0; i < startDay; i++) html += `<div class="cpd-empty"></div>`;
            for (let i = 1; i <= daysInMonth; i++) {
                const isToday = y === today.getFullYear() && m === today.getMonth() && i === today.getDate();
                const isSelected = y === pickerDate.getFullYear() && m === pickerDate.getMonth() && i === pickerDate.getDate();
                html += `<div class="cpd-day${isToday ? ' cpd-today' : ''}${isSelected ? ' cpd-selected' : ''}" data-day="${i}">${i}</div>`;
            }
            return html;
        };

        const buildContent = () => {
            const y = pickerDate.getFullYear(), m = pickerDate.getMonth();
            const monthNames = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
            overlay.innerHTML = `
            <div class="cita-picker-backdrop"></div>
            <div class="cita-picker-card">
                <div class="cpd-nav">
                    <button class="btn-icon" id="cpd-prev">&lsaquo;</button>
                    <span class="cpd-month-year">${monthNames[m]} ${y}</span>
                    <button class="btn-icon" id="cpd-next">&rsaquo;</button>
                    <button class="btn btn-sm" id="cpd-today">Hoy</button>
                </div>
                <div class="cpd-grid" id="cpd-grid">
                    ${renderMonth(pickerDate)}
                </div>
                <div class="cpd-footer">
                    <button class="btn btn-secondary" id="cpd-cancel">Cancelar</button>
                    <button class="btn btn-primary" id="cpd-ok">OK</button>
                </div>
            </div>`;
        };

        buildContent();
        document.body.appendChild(overlay);

        // Events
        overlay.querySelector('#cpd-cancel')?.addEventListener('click', () => overlay.remove());
        overlay.querySelector('#cpd-ok')?.addEventListener('click', () => {
            const sel = overlay.querySelector('.cpd-selected');
            if (sel) {
                const day = parseInt(sel.dataset.day);
                const m = String(pickerDate.getMonth() + 1).padStart(2, '0');
                const d = String(day).padStart(2, '0');
                const val = `${pickerDate.getFullYear()}-${m}-${d}`;
                if (native) native.value = val;
                this._updateDateTimeDisplay();
            }
            overlay.remove();
        });
        overlay.querySelector('#cpd-prev')?.addEventListener('click', () => {
            pickerDate.setMonth(pickerDate.getMonth() - 1);
            buildContent();
            _bindDayClicks();
        });
        overlay.querySelector('#cpd-next')?.addEventListener('click', () => {
            pickerDate.setMonth(pickerDate.getMonth() + 1);
            buildContent();
            _bindDayClicks();
        });
        overlay.querySelector('#cpd-today')?.addEventListener('click', () => {
            const today = new Date();
            pickerDate.setFullYear(today.getFullYear());
            pickerDate.setMonth(today.getMonth());
            pickerDate.setDate(today.getDate());
            buildContent();
            _bindDayClicks();
        });
        overlay.querySelector('.cita-picker-backdrop')?.addEventListener('click', () => overlay.remove());

        const _bindDayClicks = () => {
            overlay.querySelectorAll('.cpd-day').forEach(el => {
                el.addEventListener('click', () => {
                    overlay.querySelectorAll('.cpd-day').forEach(d => d.classList.remove('cpd-selected'));
                    el.classList.add('cpd-selected');
                    const day = parseInt(el.dataset.day);
                    // Keep the month/year, update day
                    const nd = new Date(pickerDate);
                    nd.setDate(day);
                    pickerDate.setTime(nd.getTime());
                    // Immediately apply
                    const m = String(pickerDate.getMonth() + 1).padStart(2, '0');
                    const d = String(pickerDate.getDate()).padStart(2, '0');
                    if (native) native.value = `${pickerDate.getFullYear()}-${m}-${d}`;
                    this._updateDateTimeDisplay();
                    overlay.remove();
                });
            });
        };
        _bindDayClicks();
    }

    // ===== TIME PICKER MODAL (Analog Clock) =====
    _openTimePicker() {
        const old = document.getElementById('cita-time-picker-overlay');
        if (old) old.remove();

        const native = document.getElementById('cita-hora-native');
        let selHour = native && native.value ? parseInt(native.value.split(':')[0]) : new Date().getHours();
        let selMin = native && native.value ? parseInt(native.value.split(':')[1]) : 0;
        let step = 'hour'; // 'hour' | 'minute'

        const overlay = document.createElement('div');
        overlay.id = 'cita-time-picker-overlay';
        overlay.className = 'cita-picker-overlay';

        const buildClock = () => {
            const cx = 110, cy = 110, r = 95;
            let svg = `<svg viewBox="0 0 220 220" class="analog-clock-svg">`;
            svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="2"/>`;
            // Center dot
            svg += `<circle cx="${cx}" cy="${cy}" r="4" fill="var(--electric-blue)"/>`;
            // Hour labels 1–12
            for (let h = 1; h <= 12; h++) {
                const a = (h * 30 - 90) * Math.PI / 180;
                const x = cx + 0.72 * r * Math.cos(a);
                const y = cy + 0.72 * r * Math.sin(a);
                const cls = `clock-label${selHour === h || (selHour === 0 && h === 12) ? ' clock-label-active' : ''}`;
                svg += `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="16" class="${cls}" data-hour="${h}">${h}</text>`;
            }
            // Minute ticks
            for (let m = 0; m < 60; m++) {
                const a = (m * 6 - 90) * Math.PI / 180;
                const isMain = m % 5 === 0;
                const inner = isMain ? 0.82 * r : 0.90 * r;
                const outer = 0.95 * r;
                const cls = `clock-tick${m === selMin ? ' clock-tick-active' : ''}`;
                svg += `<line x1="${cx + inner * Math.cos(a)}" y1="${cy + inner * Math.sin(a)}" x2="${cx + outer * Math.cos(a)}" y2="${cy + outer * Math.sin(a)}" stroke="currentColor" stroke-width="${isMain ? 2.5 : 1}" class="${cls}"/>`;
            }
            // Hour hand
            const hourAngle = (selHour % 12) * 30 - 90;
            const ha = hourAngle * Math.PI / 180;
            svg += `<line x1="${cx}" y1="${cy}" x2="${cx + 0.5 * r * Math.cos(ha)}" y2="${cy + 0.5 * r * Math.sin(ha)}" stroke="var(--electric-blue)" stroke-width="4" stroke-linecap="round"/>`;
            // Minute hand
            const minAngle = selMin * 6 - 90;
            const ma = minAngle * Math.PI / 180;
            svg += `<line x1="${cx}" y1="${cy}" x2="${cx + 0.7 * r * Math.cos(ma)}" y2="${cy + 0.7 * r * Math.sin(ma)}" stroke="var(--electric-blue)" stroke-width="2.5" stroke-linecap="round"/>`;

            svg += `</svg>`;
            return svg;
        };

        const _angleToTime = (event) => {
            const rect = overlay.querySelector('.analog-clock-svg').getBoundingClientRect();
            const svgW = rect.width, svgH = rect.height;
            const scaleX = 220 / svgW, scaleY = 220 / svgH;
            const cxSvg = 110, cySvg = 110;
            const mx = (event.clientX - rect.left) * scaleX - cxSvg;
            const my = (event.clientY - rect.top) * scaleY - cySvg;
            let angle = Math.atan2(my, mx) * 180 / Math.PI + 90;
            if (angle < 0) angle += 360;
            return angle;
        };

        const render = () => {
            overlay.innerHTML = `
            <div class="cita-picker-backdrop"></div>
            <div class="cita-picker-card cita-clock-card">
                <h3 class="cpd-clock-title">Seleccionar Hora</h3>
                <div class="clock-stage">${step === 'hour' ? 'Selecciona la hora' : 'Selecciona los minutos'}</div>
                ${buildClock()}
                <div class="clock-digital">${String(selHour).padStart(2, '0')}:${String(selMin).padStart(2, '0')}</div>
                <div class="cpd-footer">
                    <button class="btn btn-secondary" id="cpc-cancel">Cancelar</button>
                    <button class="btn btn-primary" id="cpc-ok">OK</button>
                </div>
            </div>`;

            // SVG click handler
            const svgEl = overlay.querySelector('.analog-clock-svg');
            svgEl?.addEventListener('click', (e) => {
                const angle = _angleToTime(e);
                if (step === 'hour') {
                    const h = Math.round(angle / 30) % 12;
                    selHour = h === 0 ? 12 : h;
                    step = 'minute';
                } else {
                    selMin = Math.round(angle / 6) % 60;
                    // Auto-confirm after minute selection
                    const val = `${String(selHour).padStart(2, '0')}:${String(selMin).padStart(2, '0')}`;
                    if (native) native.value = val;
                    this._updateDateTimeDisplay();
                    overlay.remove();
                    return;
                }
                render();
                _bindEvents();
            });

            _bindEvents();
        };

        const _bindEvents = () => {
            overlay.querySelector('#cpc-cancel')?.addEventListener('click', () => overlay.remove());
            overlay.querySelector('#cpc-ok')?.addEventListener('click', () => {
                const val = `${String(selHour).padStart(2, '0')}:${String(selMin).padStart(2, '0')}`;
                if (native) native.value = val;
                this._updateDateTimeDisplay();
                overlay.remove();
            });
            overlay.querySelector('.cita-picker-backdrop')?.addEventListener('click', () => overlay.remove());
        };

        render();
        document.body.appendChild(overlay);
    }

    _updateDateTimeDisplay() {
        const nativeDate = document.getElementById('cita-fecha-native');
        const nativeTime = document.getElementById('cita-hora-native');
        const dateText = document.getElementById('cita-fecha-text');
        const timeText = document.getElementById('cita-hora-text');

        if (nativeDate && nativeDate.value) {
            const parts = nativeDate.value.split('-');
            if (parts.length === 3) {
                dateText.textContent = `${parts[2]}/${parts[1]}/${parts[0]}`;
            } else {
                dateText.textContent = nativeDate.value;
            }
        } else {
            const today = new Date();
            const d = String(today.getDate()).padStart(2, '0');
            const m = String(today.getMonth() + 1).padStart(2, '0');
            const y = today.getFullYear();
            dateText.textContent = `${d}/${m}/${y}`;
            nativeDate.value = `${y}-${m}-${d}`;
        }

        if (nativeTime && nativeTime.value) {
            timeText.textContent = nativeTime.value;
        } else {
            const now = new Date();
            now.setMinutes(0);
            now.setHours(now.getHours() + 1);
            const h = String(now.getHours()).padStart(2, '0');
            const m = String(now.getMinutes()).padStart(2, '0');
            timeText.textContent = `${h}:${m}`;
            nativeTime.value = `${h}:${m}`;
        }
    }

    _initDateTimeDefaults() {
        const nativeDate = document.getElementById('cita-fecha-native');
        const nativeTime = document.getElementById('cita-hora-native');
        if (nativeDate && !nativeDate.value) {
            const today = new Date();
            const d = String(today.getDate()).padStart(2, '0');
            const m = String(today.getMonth() + 1).padStart(2, '0');
            const y = today.getFullYear();
            nativeDate.value = `${y}-${m}-${d}`;
        }
        if (nativeTime && !nativeTime.value) {
            const now = new Date();
            now.setMinutes(0);
            now.setHours(now.getHours() + 1);
            const h = String(now.getHours()).padStart(2, '0');
            const m = String(now.getMinutes()).padStart(2, '0');
            nativeTime.value = `${h}:${m}`;
        }
        this._updateDateTimeDisplay();
    }

    nextEstado(current) {
        const order = ['pendiente', 'confirmada', 'completada', 'pendiente'];
        const idx = order.indexOf(current);
        return idx >= 0 ? order[(idx + 1) % 3] : 'pendiente';
    }

    estadoColor(estado) {
        const map = { pendiente: '#FFA726', confirmada: '#42A5F5', completada: '#4CAF50', cancelada: '#ef5350' };
        return map[estado] || '#FFA726';
    }

    estadoLabel(estado) {
        const map = { pendiente: 'Pendiente', confirmada: 'Confirmada', completada: 'Completada', cancelada: 'Cancelada' };
        return map[estado] || estado;
    }

    monthNames = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    dayNames = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

    changeMonth(offset) {
        this.currentDate.setMonth(this.currentDate.getMonth() + offset);
        this.render();
    }

    async render() {
        try {
            const year = this.currentDate.getFullYear();
            const month = this.currentDate.getMonth();
            document.getElementById('calendar-month-year').textContent = `${this.monthNames[month]} ${year}`;

            const allCitas = await db.getAllCitas();
            this.allCitas = allCitas;
            const filtered = this.activeFilter === 'todas' ? allCitas : allCitas.filter(c => c.estado === this.activeFilter);

            this.renderCalendarGrid(year, month, filtered);
            this.renderUpcomingList(filtered);
            if (this.currentView === 'list') this.renderListView();
        } catch (error) {
            console.error('Error rendering appointments:', error);
            app.showToast('Error al cargar citas', 'error');
        }
    }

    renderCalendarGrid(year, month, citas) {
        const grid = document.getElementById('calendar-grid');
        if (!grid) return;

        // Re-add header
        const headerHtml = this.dayNames.map(d => `<div class="calendar-day-header">${d}</div>`).join('');

        const firstDay = new Date(year, month, 1);
        const lastDay = new Date(year, month + 1, 0);
        let startDay = firstDay.getDay() - 1;
        if (startDay === -1) startDay = 6;
        const daysInMonth = lastDay.getDate();
        const today = new Date();
        const isCurrentMonth = today.getMonth() === month && today.getFullYear() === year;

        const monthCitas = citas.filter(c => {
            const d = new Date(c.fecha || c.fechaInicio);
            return d.getMonth() === month && d.getFullYear() === year;
        });

        let html = headerHtml;
        for (let i = 0; i < startDay; i++) {
            html += `<div class="calendar-day empty"></div>`;
        }
        for (let i = 1; i <= daysInMonth; i++) {
            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
            const dayCitas = monthCitas.filter(c => {
                const cd = new Date(c.fecha || c.fechaInicio);
                return cd.getDate() === i;
            });
            const checkDate = new Date(year, month, i).setHours(23, 59, 59);
            const isPast = checkDate < Date.now();
            const isToday = isCurrentMonth && i === today.getDate();

            let cls = 'calendar-day';
            if (isPast) cls += ' past';
            if (isToday) cls += ' today';
            if (dayCitas.length === 0) cls += ' empty-day';

            let pills = '';
            if (dayCitas.length > 0) {
                pills = `<div class="day-pills">`;
                const show = dayCitas.slice(0, 3);
                show.forEach(cita => {
                    const time = cita.hora || (cita.fechaInicio ? new Date(cita.fechaInicio).toTimeString().substring(0, 5) : '--:--');
                    const color = this.estadoColor(cita.estado);
                    const safeId = this.escapeHtml(String(cita.id || ''));
                    const safeTitle = this.escapeHtml(String(cita.cliente_nombre || '') + ' - ' + String(cita.motivo || ''));
                    pills += `<div class="cita-pill" style="border-left: 3px solid ${color}" title="${safeTitle}" data-cita-id="${safeId}" onclick="event.stopPropagation();appointmentsUI.openModal('${safeId}')">
                        ${this.escapeHtml(String(time))} ${this.escapeHtml(String(cita.cliente_nombre || '').split(' ')[0])}
                    </div>`;
                });
                if (dayCitas.length > 3) pills += `<div class="cita-pill more">+${dayCitas.length - 3}</div>`;
                pills += `</div>`;
            }

            html += `<div class="${cls}" data-date="${dateStr}">
                <div class="day-number">${i}</div>
                ${pills}
            </div>`;
        }

        grid.innerHTML = html;

        // Click handlers for grid days
        grid.querySelectorAll('.calendar-day:not(.empty)').forEach(el => {
            el.addEventListener('click', () => {
                const dateStr = el.dataset.date;
                if (dateStr) this.openModal(dateStr);
            });
        });
    }

    renderUpcomingList(citas) {
        const list = document.getElementById('upcoming-citas-list');
        if (!list) return;

        const now = new Date();
        const todayStr = now.toISOString().split('T')[0];
        const upcoming = citas
            .filter(c => (c.fecha || new Date(c.fechaInicio).toISOString().split('T')[0]) >= todayStr)
            .sort((a, b) => {
                const da = new Date(a.fecha || a.fechaInicio).getTime();
                const db = new Date(b.fecha || b.fechaInicio).getTime();
                return da - db;
            })
            .slice(0, 10);

        if (upcoming.length === 0) {
            list.innerHTML = '<p class="text-muted text-center">No hay citas próximas</p>';
            return;
        }

        list.innerHTML = upcoming.map(cita => {
            const date = cita.fecha ? new Date(cita.fecha + 'T' + (cita.hora || '00:00')) : new Date(cita.fechaInicio);
            const isToday = (cita.fecha || date.toISOString().split('T')[0]) === todayStr;
            const dayLabel = isToday ? 'Hoy' : date.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' });
            const time = cita.hora || date.toTimeString().substring(0, 5);
            const color = this.estadoColor(cita.estado);
            return `
            <div class="cita-item" onclick="appointmentsUI.openModal('${this.escapeHtml(String(cita.id || ''))}')">
                <div class="cita-time">
                    <strong>${dayLabel}</strong>
                    <span>${time}</span>
                </div>
                <div class="cita-info">
                    <h4>${this.escapeHtml(cita.cliente_nombre)}</h4>
                    <p>${this.escapeHtml(cita.motivo || '')}</p>
                </div>
                <span class="cita-estado-badge-sm" style="background:${color}22;color:${color}">${this.estadoLabel(cita.estado)}</span>
            </div>`;
        }).join('');
    }

    renderListView() {
        const container = document.getElementById('citas-list-container');
        if (!container) return;

        const all = this.allCitas;
        const filtered = this.activeFilter === 'todas' ? all : all.filter(c => c.estado === this.activeFilter);
        const sorted = [...filtered].sort((a, b) => (a.fechaInicio || 0) - (b.fechaInicio || 0));

        if (sorted.length === 0) {
            container.innerHTML = '<p class="text-muted text-center" style="padding:40px">No hay citas</p>';
            return;
        }

        const grouped = {};
        sorted.forEach(c => {
            const key = c.fecha || new Date(c.fechaInicio).toISOString().split('T')[0];
            if (!grouped[key]) grouped[key] = [];
            grouped[key].push(c);
        });

        const todayStr = new Date().toISOString().split('T')[0];
        const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];

        container.innerHTML = Object.entries(grouped).map(([dateKey, items]) => {
            const d = new Date(dateKey + 'T12:00:00');
            let label = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
            if (dateKey === todayStr) label = `Hoy — ${label}`;
            else if (dateKey === tomorrow) label = `Mañana — ${label}`;
            else label = label.charAt(0).toUpperCase() + label.slice(1);

            return `
            <h3 class="citas-date-group-header">${label}</h3>
            <div class="citas-grid">${items.map(c => this.renderCitaCard(c)).join('')}</div>
            `;
        }).join('');
    }

    renderCitaCard(cita) {
        const time = cita.hora || (cita.fechaInicio ? new Date(cita.fechaInicio).toTimeString().substring(0, 5) : '--:--');
        const color = this.estadoColor(cita.estado);
        const dur = cita.duracionMinutos || '';
        const motivo = cita.motivo || '';
        const notas = cita.notas || '';
        const serv = cita.servicio || '';
        const hasExpand = serv || notas;

        const btns = [
            {
                cls: 'cita-whatsapp-btn',
                title: 'Recordatorio WhatsApp',
                svg: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>'
            },
            {
                cls: 'cita-client-btn',
                title: 'Ver cliente',
                data: cita.cliente_id ? `data-client-id="${cita.cliente_id}"` : '',
                svg: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'
            },
            {
                cls: 'cita-edit-btn',
                title: 'Editar cita',
                svg: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>'
            },
            {
                cls: 'cita-to-repair-btn',
                title: 'Convertir en reparación',
                svg: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>'
            },
            {
                cls: 'cita-delete-btn',
                title: 'Eliminar',
                svg: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'
            }
        ].map(b =>
            `<button class="btn-icon ${b.cls}" data-cita-id="${cita.id}" ${b.data || ''} title="${b.title}"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${b.svg}</svg></button>`
        ).join('');

        return `
        <div class="cita-card" data-cita-id="${cita.id}">
            <div class="cita-card-left">
                <div class="cita-card-time">${time}</div>
                ${dur ? `<div class="cita-card-dur">${dur}min</div>` : ''}
            </div>
            <div class="cita-card-body" onclick="appointmentsUI._toggleCard(this)" data-expanded="false">
                <div class="cita-card-name">${this.escapeHtml(cita.cliente_nombre)}</div>
                <div class="cita-card-detail" style="display:none;margin-top:6px;padding-top:6px;border-top:1px solid var(--border-color);">
                    ${serv ? `<div class="cita-card-serv"><strong>Motivo:</strong> ${this.escapeHtml(serv)}</div>` : ''}
                    ${notas ? `<div class="cita-card-notas" style="margin-top:4px;"><strong>Notas:</strong> ${this.escapeHtml(notas)}</div>` : ''}
                </div>
                ${hasExpand ? `<span class="cita-card-expand-icon" style="font-size:10px;color:var(--text-secondary);display:inline-block;margin-top:4px;">▼ más</span>` : ''}
            </div>
            <div class="cita-card-right">
                <span class="cita-estado-badge" style="background:${color}22;color:${color};border:1px solid ${color}44">
                    ${this.estadoLabel(cita.estado)}
                </span>
                <div class="cita-card-actions" style="display:flex;gap:10px;margin-top:8px;">${btns}</div>
            </div>
        </div>`;
    }

    _toggleCard(el) {
        const detail = el.querySelector('.cita-card-detail');
        const icon = el.querySelector('.cita-card-expand-icon');
        if (!detail) { this.openModal(el.closest('.cita-card')?.dataset.citaId); return; }
        const expanded = el.dataset.expanded === 'true';
        el.dataset.expanded = !expanded;
        detail.style.display = expanded ? 'none' : 'block';
        if (icon) icon.textContent = expanded ? '▼ más' : '▲ menos';
    }

    async openModal(citaIdOrDate = null) {
        const modal = document.getElementById('modal-cita');
        const form = document.getElementById('form-cita');
        form.reset();
        document.getElementById('cita-id').value = '';

        // Load clients for SearchSelect
        const selectCliente = document.getElementById('cita-cliente-select');
        if (selectCliente) {
            try {
                const clients = await db.getAllClientes();
                selectCliente.innerHTML = `<option value="">Seleccionar Cliente...</option>` +
                    clients.map(c => {
                        const apellido = c.apellido || c.apellidos || '';
                        const name = `${c.nombre || ''} ${apellido}`.trim();
                        return `<option value="${c.id}">${this.escapeHtml(name)}</option>`;
                    }).join('');
                if (typeof SearchSelect !== 'undefined') {
                    if (!this.clientSearchWidget) {
                        this.clientSearchWidget = new SearchSelect('cita-cliente-select');
                    } else {
                        this.clientSearchWidget.syncOptionsFromSelect();
                        this.clientSearchWidget.reset();
                    }
                }
            } catch (e) {
                console.error("Error loading clients for appointment", e);
            }
        }

        // Check if we're editing an existing cita
        if (citaIdOrDate && citaIdOrDate.includes('-') && citaIdOrDate.length > 12) {
            const isDate = /^\d{4}-\d{2}-\d{2}$/.test(citaIdOrDate);
            if (!isDate) {
                // UUID — edit mode
                try {
                    const cita = await db.getCita(citaIdOrDate);
                    if (cita) {
                        document.getElementById('cita-id').value = cita.id;
                        document.getElementById('cita-fecha-native').value = cita.fecha || '';
                        document.getElementById('cita-hora-native').value = cita.hora || '';
                        document.getElementById('cita-motivo').value = cita.motivo || '';
                        document.getElementById('cita-notas').value = cita.notas || '';
                        document.getElementById('cita-telefono').value = cita.telefono || '';
                        if (cita.duracionMinutos) document.getElementById('cita-duracion').value = cita.duracionMinutos;
                        if (cita.servicio) document.getElementById('cita-motivo').value = cita.servicio;
                        if (cita.estado) document.getElementById('cita-estado').value = cita.estado;
                        if (selectCliente && cita.cliente_id) {
                            selectCliente.value = cita.cliente_id;
                            if (this.clientSearchWidget) {
                                this.clientSearchWidget.setValue(cita.cliente_nombre);
                            }
                        } else if (selectCliente && cita.cliente_id === null && this.clientSearchWidget) {
                            this.clientSearchWidget.setValue(cita.cliente_nombre);
                        }
                        this._updateDateTimeDisplay();
                        document.querySelector('#modal-cita .modal-title').textContent = 'Editar Cita';
                        document.getElementById('btn-cita-delete').style.display = 'inline-block';
                        modal.classList.add('active');
                        return;
                    }
                } catch (e) {
                    console.error('Error loading cita for edit', e);
                }
            }
            // Date string — new cita with pre-selected date
            if (isDate) {
                document.getElementById('cita-fecha-native').value = citaIdOrDate;
            }
        } else if (citaIdOrDate) {
            document.getElementById('cita-fecha-native').value = citaIdOrDate;
        }

        this._initDateTimeDefaults();
        document.getElementById('cita-duracion').value = 60;
        document.getElementById('cita-estado').value = 'pendiente';
        document.querySelector('#modal-cita .modal-title').textContent = 'Nueva Cita';
        document.getElementById('btn-cita-delete').style.display = 'none';
        modal.classList.add('active');
    }

    async saveCita() {
        const id = document.getElementById('cita-id').value;
        const select = document.getElementById('cita-cliente-select');
        const clientId = select.value;
        let clientName = '';
        if (clientId) {
            clientName = select.options[select.selectedIndex].text;
        } else if (this.clientSearchWidget && this.clientSearchWidget.input.value) {
            clientName = this.clientSearchWidget.input.value;
        }
        if (!clientName) {
            app.showToast('Debes seleccionar un cliente', 'warning');
            return;
        }

        const motivo = document.getElementById('cita-motivo').value;
        const notas = document.getElementById('cita-notas').value;
        const telefono = document.getElementById('cita-telefono').value;
        const fecha = document.getElementById('cita-fecha-native').value;
        const hora = document.getElementById('cita-hora-native').value;
        const duracion = parseInt(document.getElementById('cita-duracion').value) || 60;
        const estado = document.getElementById('cita-estado').value || 'pendiente';

        const fechaInicio = new Date(fecha + 'T' + hora).getTime();
        const fechaFin = fechaInicio + duracion * 60_000;

        const cita = {
            id: id || undefined,
            cliente_nombre: clientName,
            cliente_id: clientId || null,
            telefono: telefono || '',
            fecha,
            hora,
            fechaInicio,
            fechaFin,
            duracionMinutos: duracion,
            motivo,
            servicio: motivo,
            notas,
            estado
        };

        try {
            const saved = await db.saveCita(cita);
            document.getElementById('modal-cita').classList.remove('active');
            this.render();
            app.renderDashboard();
            app.showToast('Cita guardada correctamente', 'success');
            if (window.googleCalendar) window.googleCalendar.syncAfterSave(saved);
        } catch (e) {
            console.error(e);
            app.showToast('Error al guardar cita', 'error');
        }
    }

    async deleteCita(id) {
        app.confirmDelete('Eliminar Cita', '¿Estás seguro?', async () => {
            const cita = await db.getCita(id);
            await db.deleteCita(id);
            document.getElementById('modal-cita').classList.remove('active');
            this.render();
            app.renderDashboard();
            app.showToast('Cita eliminada', 'success');
            if (window.googleCalendar && cita) window.googleCalendar.syncAfterDelete(cita);
        });
    }

    async convertToRepair(cita) {
        app.confirmAction('Convertir en Reparación',
            `¿Crear una reparación para ${this.escapeHtml(cita.cliente_nombre)}?`,
            async () => {
                const repair = {
                    cliente_id: cita.cliente_id || 'public_client',
                    cliente_nombre: cita.cliente_nombre,
                    dispositivo: cita.motivo || cita.servicio || 'Cita programada',
                    problema: cita.notas || cita.motivo || '',
                    estado: 'recibido',
                    fecha_creacion: Date.now()
                };
                const saved = await db.saveReparacion(repair);
                navigation.navigateTo('reparaciones', saved.id);
                app.showToast('Reparación creada desde la cita', 'success');
            }
        );
    }

    async notifyCitaWhatsApp(cita) {
        const time = cita.hora || (cita.fechaInicio ? new Date(cita.fechaInicio).toTimeString().substring(0, 5) : '');
        const date = cita.fecha || new Date(cita.fechaInicio).toLocaleDateString('es-ES');
        const companyName = (await db.getConfig('company_name')) || 'ReparApp';
        const address = (await db.getConfig('company_address')) || (await db.getConfig('company_direccion')) || '';
        const phone = (await db.getConfig('company_phone')) || '';
        const template = (await db.getConfig('tpl_cita_reminder')) || '🔧 Recordatorio: Tienes una cita en {EMPRESA} el {FECHA} a las {HORA}.\n📍 Dirección: {DIRECCION}\n\n👤 Cliente: {CLIENTE}\n📞 Teléfono: {TELEFONO}\n📋 Motivo: {MOTIVO}\n📝 Notas: {NOTAS}';
        const msg = String(template)
            .replaceAll('{EMPRESA}', companyName)
            .replaceAll('{FECHA}', date)
            .replaceAll('{HORA}', time)
            .replaceAll('{DIRECCION}', address)
            .replaceAll('{CLIENTE}', cita.cliente_nombre || 'cliente')
            .replaceAll('{TELEFONO}', cita.telefono || phone || '')
            .replaceAll('{MOTIVO}', cita.motivo || cita.servicio || 'Sin especificar')
            .replaceAll('{NOTAS}', cita.notas || '');
        if (typeof window.sendToWhatsApp === 'function') {
            window.sendToWhatsApp(msg);
        } else if (navigator.share) {
            navigator.share({ title: 'Recordatorio Cita', text: msg });
        } else {
            const url = window.buildWhatsAppUrl ? window.buildWhatsAppUrl('', msg) : `https://wa.me/?text=${encodeURIComponent(msg)}`;
            window.open(url, '_blank');
        }
    }

    escapeHtml(str) {
        if (!str) return '';
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }
}

window.appointmentsUI = new AppointmentsUI();
