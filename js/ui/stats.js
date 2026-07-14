class StatsUI {
    constructor() {
        this.charts = {};
        this.followupCandidates = [];
        this.lowStockProducts = [];
    }

    async init() {
        console.log('📊 StatsUI Initializing...');
        await this.updateDashboard();

        // Period selector
        const periodSel = document.getElementById('metrics-period');
        if (periodSel) {
            periodSel.addEventListener('change', () => {
                const container = document.getElementById('chart-status-metrics');
                if (container) {
                    container.dataset.period = periodSel.value;
                    this.updateDashboard();
                }
            });
        }

        // Listen for sync/data changes to refresh
        window.addEventListener('data-changed', () => this.updateDashboard());
        window.addEventListener('sync-complete', () => this.updateDashboard());
    }

    async updateDashboard() {
        try {
            const reparaciones = await db.getAllReparaciones();
            const facturas = await db.getAllFacturas ? await db.getAllFacturas() : [];
            const extraIncome = await db.getAllIngresosExtra ? await db.getAllIngresosExtra() : [];
            const products = await db.getAllProducts ? await db.getAllProducts() : [];

            this.renderRepairMetrics(reparaciones, facturas, extraIncome);
            this.renderRevenueChart(facturas, extraIncome);
            this.checkFollowups(reparaciones);
            this.checkLowStock(products);
        } catch (e) {
            console.error('Error updating stats:', e);
        }
    }

    renderRepairMetrics(reparaciones, facturas, extraIncome) {
        const container = document.getElementById('chart-status-metrics');
        if (!container) return;

        const periodDays = parseInt(container.dataset.period || '30');
        const now = Date.now();
        const periodStart = now - (periodDays * 24 * 60 * 60 * 1000);
        const prevPeriodStart = periodStart - (periodDays * 24 * 60 * 60 * 1000);

        const completed = reparaciones.filter(r =>
            (r.estado === 'listo' || r.estado === 'entregado') &&
            r.fecha_creacion
        );

        // Current period
        const currentCompleted = completed.filter(r => {
            const end = r.fecha_entrega || r.ultima_modificacion || r.fecha_creacion;
            return end >= periodStart && end <= now;
        });

        // Previous period
        const prevCompleted = completed.filter(r => {
            const end = r.fecha_entrega || r.ultima_modificacion || r.fecha_creacion;
            return end >= prevPeriodStart && end < periodStart;
        });

        // Average repair time (days)
        const calcAvgDays = (list) => {
            if (list.length === 0) return 0;
            const total = list.reduce((sum, r) => {
                const start = r.fecha_creacion;
                const end = r.fecha_entrega || r.ultima_modificacion || start;
                return sum + Math.max(0, (end - start) / (1000 * 60 * 60 * 24));
            }, 0);
            return total / list.length;
        };

        const avgDays = calcAvgDays(currentCompleted);
        const prevAvgDays = calcAvgDays(prevCompleted);

        // Average ticket value
        const allFacturasIncome = [...(facturas || []), ...(extraIncome || [])];
        const currentIncome = allFacturasIncome.filter(f => {
            const d = f.fecha || f.created_at || 0;
            return d >= periodStart && d <= now;
        }).reduce((sum, f) => sum + (parseFloat(f.total) || 0), 0);

        const prevIncome = allFacturasIncome.filter(f => {
            const d = f.fecha || f.created_at || 0;
            return d >= prevPeriodStart && d < periodStart;
        }).reduce((sum, f) => sum + (parseFloat(f.total) || 0), 0);

        const avgTicket = currentCompleted.length > 0 ? currentIncome / currentCompleted.length : 0;
        const prevAvgTicket = prevCompleted.length > 0 ? prevIncome / prevCompleted.length : 0;

        // Trend arrows
        const daysTrend = avgDays > 0 && prevAvgDays > 0
            ? (avgDays < prevAvgDays ? 'good' : avgDays > prevAvgDays ? 'bad' : 'same')
            : 'same';
        const ticketTrend = avgTicket > 0 && prevAvgTicket > 0
            ? (avgTicket > prevAvgTicket ? 'good' : avgTicket < prevAvgTicket ? 'bad' : 'same')
            : 'same';

        const daysColor = daysTrend === 'good' ? 'var(--status-completed)' : daysTrend === 'bad' ? 'var(--status-cancelled, #ff4757)' : 'var(--text-muted)';
        const ticketColor = ticketTrend === 'good' ? 'var(--status-completed)' : ticketTrend === 'bad' ? 'var(--status-cancelled, #ff4757)' : 'var(--text-muted)';

        const daysArrow = daysTrend === 'good' ? '⬇' : daysTrend === 'bad' ? '⬆' : '➡';
        const ticketArrow = ticketTrend === 'good' ? '⬆' : ticketTrend === 'bad' ? '⬇' : '➡';

        const daysDiff = prevAvgDays > 0 ? Math.abs(avgDays - prevAvgDays).toFixed(1) : '—';
        const ticketDiff = prevAvgTicket > 0
            ? this.formatCurrency(Math.abs(avgTicket - prevAvgTicket))
            : '—';

        container.innerHTML = `
            <div style="display:flex; flex-direction:column; height:140px; justify-content:center; gap:8px; padding:0 4px;">
                <div style="display:flex; align-items:center; gap:16px;">
                    <div style="flex:1; text-align:center;">
                        <div style="font-size:2rem; font-weight:700; line-height:1.1;">${avgDays.toFixed(1)}</div>
                        <div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">${i18n.t('dash_avg_days') || 'días promedio'}</div>
                        <div style="font-size:0.75rem; color:${daysColor}; margin-top:1px;">${daysArrow} ${daysDiff}${prevAvgDays > 0 ? '' : ' —'}</div>
                    </div>
                    <div style="width:1px; height:60px; background:rgba(255,255,255,0.08); flex-shrink:0;"></div>
                    <div style="flex:1; text-align:center;">
                        <div style="font-size:2rem; font-weight:700; line-height:1.1;">${this.formatCurrency(avgTicket)}</div>
                        <div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">${i18n.t('dash_avg_ticket') || 'ticket promedio'}</div>
                        <div style="font-size:0.75rem; color:${ticketColor}; margin-top:1px;">${ticketArrow} ${ticketDiff}</div>
                    </div>
                </div>
                <div style="text-align:center; font-size:0.75rem; color:var(--text-muted);">
                    ${currentCompleted.length} ${i18n.t('dash_completed_in_period') || 'completadas en período'}
                    ${periodDays === 30 ? `(30d)` : `(${periodDays}d)`}
                </div>
            </div>
        `;
    }

    renderRevenueChart(facturas, extraIncome = []) {
        const ctx = document.getElementById('chart-revenue');
        if (!ctx) return;

        // Last 6 months
        const labels = [];
        const values = [];
        const now = new Date();

        for (let i = 5; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            labels.push(d.toLocaleString('default', { month: 'short' }));

            const monthFacturas = facturas.filter(f => {
                const fDate = new Date(f.fecha);
                return fDate.getMonth() === d.getMonth() && fDate.getFullYear() === d.getFullYear() && !f.excluded_from_accounting;
            }).reduce((sum, f) => sum + (f.total || 0), 0);

            const monthExtra = extraIncome.filter(i => {
                const iDate = new Date(i.fecha);
                return iDate.getMonth() === d.getMonth() && iDate.getFullYear() === d.getFullYear();
            }).reduce((sum, i) => sum + (i.total || 0), 0);

            values.push(monthFacturas + monthExtra);
        }

        const data = {
            labels,
            datasets: [{
                label: i18n.t('dash_chart_revenue'),
                data: values,
                borderColor: '#00ffc6',
                backgroundColor: 'rgba(0, 255, 198, 0.1)',
                fill: true,
                tension: 0.4,
                pointRadius: 4,
                pointBackgroundColor: '#00ffc6'
            }]
        };

        if (this.charts.revenue) {
            this.charts.revenue.data = data;
            this.charts.revenue.update();
        } else {
            this.charts.revenue = new Chart(ctx, {
                type: 'line',
                data: data,
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#808080' } },
                        x: { grid: { display: false }, ticks: { color: '#808080' } }
                    },
                    plugins: { legend: { display: false } }
                }
            });
        }
    }

    async checkFollowups(reparaciones) {
        const banner = document.getElementById('followup-banner');
        if (!banner) return;

        const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
        const now = Date.now();

        this.followupCandidates = reparaciones.filter(r => {
            const isDelivered = r.estado === 'entregado' || r.estado === 'entregada';
            const deliveredDate = r.ultima_modificacion || r.fecha_creacion;
            const diff = now - deliveredDate;

            // Candidate if delivered > 7 days ago AND not already followed up (we'd need a flag, but for now we filter)
            return isDelivered && diff > SEVEN_DAYS && diff < (SEVEN_DAYS * 4); // Within a month
        });

        if (this.followupCandidates.length > 0) {
            banner.style.display = 'flex';
        } else {
            banner.style.display = 'none';
        }
    }

    async checkLowStock(products) {
        const banner = document.getElementById('stock-alert-banner');
        if (!banner) return;

        this.lowStockProducts = products.filter(p => {
            if (p.type === 'service') return false;
            const stock = parseInt(p.stock) || 0;
            const min = parseInt(p.minStock || p.stock_min || p.stock_minimo) || 2;
            return stock <= min;
        });

        if (this.lowStockProducts.length > 0) {
            banner.style.display = 'flex';
            const msg = document.getElementById('stock-alert-msg');
            if (msg) msg.textContent = `Atención: Hay ${this.lowStockProducts.length} productos bajo mínimos.`;
        } else {
            banner.style.display = 'none';
        }
    }

    async showFollowupList() {
        if (this.followupCandidates.length === 0) return;

        const count = this.followupCandidates.length;

        let html = `
            <div style="max-height: 400px; overflow-y: auto; padding: 10px;">
                <p style="margin-bottom: 20px; color: var(--text-secondary);">Equipos entregados hace más de 7 días. Pulsa el icono para enviar un mensaje de cortesía.</p>
                <table style="width: 100%; border-collapse: collapse;">
                    <thead>
                        <tr style="text-align: left; border-bottom: 1px solid rgba(255,255,255,0.1);">
                            <th style="padding: 10px;">Cliente</th>
                            <th style="padding: 10px;">Equipo</th>
                            <th style="padding: 10px; text-align: center;">WhatsApp</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        for (const rep of this.followupCandidates) {
            const cliente = await db.getCliente(rep.cliente_id);
            const nombreCli = cliente ? `${cliente.nombre} ${cliente.apellido || ''}` : 'Cliente desconocido';
            const telefono = cliente ? cliente.telefono : '';

            html += `
                <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                    <td style="padding: 10px;">${nombreCli}</td>
                    <td style="padding: 10px;">${rep.marca} ${rep.modelo}</td>
                    <td style="padding: 10px; text-align: center;">
                        <button class="btn btn-sm btn-success" style="background: #25D366; border: none;"
                            onclick="window.statsUI.sendFollowupMessage('${telefono}', '${nombreCli}', '${rep.marca} ${rep.modelo}')">
                            <svg style="width: 14px; height: 14px; fill: white;" viewBox="0 0 24 24"><path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.588-5.946 0-6.556 5.332-11.891 11.891-11.891 3.181 0 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.481 8.403 0 6.556-5.332 11.891-11.891 11.891-2.011 0-3.978-.511-5.719-1.48L0 .057zM12.043 2.1c-5.421 0-9.834 4.413-9.834 9.834 0 2.126.671 4.104 1.815 5.733l-1.099 4.01 4.137-1.085c1.558.915 3.321 1.398 5.122 1.398h.001c5.42 0 9.833-4.413 9.833-9.834 0-2.627-1.022-5.101-2.876-6.958L12.043 2.1zm5.385 13.43c-.295-.148-1.743-.86-2.012-.958-.268-.098-.463-.148-.658.148-.195.298-.755.958-.927 1.15-.172.193-.344.218-.639.071-.295-.148-1.243-.458-2.37-1.465-.873-.78-1.464-1.745-1.635-2.041-.172-.297-.018-.458.13-.605.132-.132.296-.345.443-.518.148-.172.197-.297.296-.495.097-.198.05-.37-.024-.518-.076-.148-.658-1.587-.901-2.174-.237-.573-.478-.495-.66-.505l-.56-.01c-.195 0-.512.073-.78.37-.268.297-1.025 1.013-1.025 2.47s1.06 2.87 1.208 3.07c.148.196 2.083 3.179 5.045 4.462.705.305 1.255.487 1.683.623.708.226 1.353.194 1.861.118.571-.085 1.743-.712 1.99-1.402.246-.688.246-1.278.172-1.402-.074-.124-.268-.193-.564-.343l.001.001z"/></svg>
                        </button>
                    </td>
                </tr>
            `;
        }

        html += `
                    </tbody>
                </table>
            </div>
        `;

        if (window.utilsUI && window.utilsUI.showModal) {
            window.utilsUI.showModal('Seguimiento de Calidad', html);
        } else {
            // Fallback to a simple container if utilsUI is not ready
            const modal = document.createElement('div');
            modal.style = "position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background: var(--glass-bg); backdrop-filter: blur(10px); padding:25px; border-radius:15px; border:1px solid rgba(255,255,255,0.1); z-index:10000; box-shadow:0 10px 40px rgba(0,0,0,0.5); width: 500px; max-width: 90vw;";
            modal.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">
                    <h3 style="margin:0;">Seguimiento de Calidad</h3>
                    <button onclick="this.parentElement.parentElement.remove()" style="background:none; border:none; color:white; font-size:20px; cursor:pointer;">&times;</button>
                </div>
                ${html}
            `;
            document.body.appendChild(modal);
        }
    }

    async renderFullPage() {
        const container = document.getElementById('view-stats');
        if (!container) return;

        this._fullPageReparaciones = await db.getAllReparaciones();
        this._fullPageFacturas = await db.getAllFacturas ? await db.getAllFacturas() : [];
        const extraIncome = await db.getAllIngresosExtra ? await db.getAllIngresosExtra() : [];
        const products = await db.getAllProducts ? await db.getAllProducts() : [];
        const clientes = await db.getAllClientes ? await db.getAllClientes() : [];

        const reparaciones = this._fullPageReparaciones;
        const facturas = this._fullPageFacturas;

        // Build repair type categories from ALL facturas' lineas conceptos
        this._repairTypeCategories = new Set();
        for (const fac of facturas) {
            const cat = this._getFacturaCategory(fac);
            if (cat) this._repairTypeCategories.add(cat);
        }

        // Collect unique technicians
        const tecnicos = [...new Set(reparaciones.map(r => r.tecnico || r.tecnico_asignado || 'Sin asignar').filter(Boolean))].sort();

        const totalIngresos = facturas.reduce((s, f) => s + (f.total || 0), 0) + extraIncome.reduce((s, i) => s + (i.total || 0), 0);
        const totalReparaciones = reparaciones.length;
        const completadas = reparaciones.filter(r => r.estado === 'entregado' || r.estado === 'entregada').length;
        const pendientes = reparaciones.filter(r => r.estado !== 'entregado' && r.estado !== 'entregada' && r.estado !== 'cancelado').length;

        // Technician performance
        const techMap = {};
        reparaciones.forEach(r => {
            const tech = r.tecnico || r.tecnico_asignado || 'Sin asignar';
            if (!techMap[tech]) techMap[tech] = { total: 0, completadas: 0 };
            techMap[tech].total++;
            if (r.estado === 'entregado' || r.estado === 'entregada') techMap[tech].completadas++;
        });

        // Device distribution
        const deviceMap = {};
        reparaciones.forEach(r => {
            const d = r.dispositivo || 'Otro';
            deviceMap[d] = (deviceMap[d] || 0) + 1;
        });

        // Build tipo options from repairTypeMap
        const tipoOptions = [...this._repairTypeCategories].sort().map(k =>
            `<option value="${k}">${i18n.t('prob_' + k) || k}</option>`
        ).join('');

        const filterStyle = 'font-size:0.8rem; padding:3px 4px; height:30px; border:none; border-bottom:1px solid rgba(255,255,255,0.12); background:transparent; color:#e0e0e0;';

        container.innerHTML = `
            <header class="content-header">
                <h1 class="page-title">📊 Estadísticas y Reportes</h1>
            </header>
            <div class="content-body" style="padding: var(--spacing-lg);">

                <!-- KPIs -->
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px,1fr)); gap:12px; margin-bottom:20px;">
                    <div class="kpi-card" style="padding:15px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.8rem; font-weight:700;">${totalReparaciones}</div>
                        <div style="color:var(--text-muted); font-size:0.85rem;">Reparaciones totales</div>
                    </div>
                    <div class="kpi-card" style="padding:15px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.8rem; font-weight:700; color:var(--status-completed);">${completadas}</div>
                        <div style="color:var(--text-muted); font-size:0.85rem;">Completadas</div>
                    </div>
                    <div class="kpi-card" style="padding:15px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.8rem; font-weight:700; color:var(--status-pending);">${pendientes}</div>
                        <div style="color:var(--text-muted); font-size:0.85rem;">Pendientes</div>
                    </div>
                    <div class="kpi-card" style="padding:15px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.8rem; font-weight:700; color:var(--primary);">${this.formatCurrency(totalIngresos)}</div>
                        <div style="color:var(--text-muted); font-size:0.85rem;">Ingresos totales</div>
                    </div>
                    <div class="kpi-card" style="padding:15px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.8rem; font-weight:700; color:var(--primary);">${this.formatCurrency(totalReparaciones ? totalIngresos / totalReparaciones : 0)}</div>
                        <div style="color:var(--text-muted); font-size:0.85rem;">Promedio por reparación</div>
                    </div>
                    <div class="kpi-card" style="padding:15px; background:var(--card-bg); border-radius:8px; text-align:center;">
                        <div style="font-size:1.8rem; font-weight:700;">${clientes.length}</div>
                        <div style="color:var(--text-muted); font-size:0.85rem;">Clientes registrados</div>
                    </div>
                </div>

                <!-- Charts row -->
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-bottom:20px;">
                    <div style="background:var(--card-bg); border-radius:8px; padding:15px;">
                        <h3 style="margin:0 0 8px; font-size:0.95rem;">Distribución por tipo de reparación</h3>
                        <div class="filter-row" style="display:grid; grid-template-columns:repeat(4,1fr); gap:4px; margin-bottom:10px;">
                            <div><label style="font-size:0.85rem;color:#c0c0c0;display:block;margin-bottom:4px;">${i18n.t('filter_date') || 'Fechas'}</label>
                            <select id="filter-stats-periodo" style="${filterStyle};width:100%;">
                                <option value="today">${i18n.t('period_today') || 'Hoy'}</option>
                                <option value="7d">${i18n.t('period_7d') || 'Últimos 7 días'}</option>
                                <option value="30d">${i18n.t('period_30d') || 'Últimos 30 días'}</option>
                                <option value="all" selected>${i18n.t('period_all') || 'Todo'}</option>
                                <option value="90d">${i18n.t('period_90d') || 'Últimos 90 días'}</option>
                                <option value="this_month">${i18n.t('period_this_month') || 'Este mes'}</option>
                                <option value="prev_month">${i18n.t('period_prev_month') || 'Mes pasado'}</option>
                                <option value="this_year">${i18n.t('period_this_year') || 'Este año'}</option>
                            </select></div>
                            <div><label style="font-size:0.85rem;color:#c0c0c0;display:block;margin-bottom:4px;">${i18n.t('filter_device') || 'Dispositivo'}</label>
                            <select id="filter-stats-dispositivo" style="${filterStyle};width:100%;">
                                <option value="">${i18n.t('filter_all_devices') || 'Todos'}</option>
                                <option value="movil">${i18n.t('rep_type_mobile') || 'Móvil'}</option>
                                <option value="tablet">${i18n.t('rep_type_tablet') || 'Tablet'}</option>
                                <option value="ordenador">${i18n.t('rep_type_pc') || 'Ordenador'}</option>
                                <option value="videoconsola">${i18n.t('rep_type_console') || 'Consola'}</option>
                                <option value="otro">${i18n.t('rep_type_other') || 'Otro'}</option>
                            </select></div>
                            <div><label style="font-size:0.85rem;color:#c0c0c0;display:block;margin-bottom:4px;">${i18n.t('filter_type') || 'Tipo'}</label>
                            <select id="filter-stats-tipo" style="${filterStyle};width:100%;">
                                <option value="">${i18n.t('filter_all_types') || 'Todos'}</option>
                                ${tipoOptions}
                            </select></div>
                            <div><label style="font-size:0.85rem;color:#c0c0c0;display:block;margin-bottom:4px;">${i18n.t('filter_technician') || 'Técnico'}</label>
                            <select id="filter-stats-tecnico" style="${filterStyle};width:100%;">
                                <option value="">${i18n.t('filter_all_technicians') || 'Todos'}</option>

                            </select></div>
                        </div>
                        <div style="height:200px;"><canvas id="stats-chart-status"></canvas></div>
                    </div>
                    <div style="background:var(--card-bg); border-radius:8px; padding:15px;">
                        <h3 style="margin:0 0 10px; font-size:0.95rem;">Ingresos mensuales</h3>
                        <div style="height:200px;"><canvas id="stats-chart-revenue"></canvas></div>
                    </div>
                </div>

                <!-- Technician performance -->
                <div style="background:var(--card-bg); border-radius:8px; padding:15px; margin-bottom:20px;">
                    <h3 style="margin:0 0 10px; font-size:0.95rem;">Rendimiento por técnico</h3>
                    <table style="width:100%; border-collapse:collapse; font-size:0.9rem;">
                        <thead>
                            <tr style="border-bottom:1px solid var(--border-color);">
                                <th style="padding:8px; text-align:left;">Técnico</th>
                                <th style="padding:8px; text-align:center;">Total</th>
                                <th style="padding:8px; text-align:center;">Completadas</th>
                                <th style="padding:8px; text-align:center;">%</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${Object.entries(techMap).sort((a,b) => b[1].total - a[1].total).map(([tech, data]) => `
                                <tr style="border-bottom:1px solid var(--border-color);">
                                    <td style="padding:8px;">${tech}</td>
                                    <td style="padding:8px; text-align:center;">${data.total}</td>
                                    <td style="padding:8px; text-align:center;">${data.completadas}</td>
                                    <td style="padding:8px; text-align:center;">${data.total ? Math.round(data.completadas / data.total * 100) : 0}%</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>

                <!-- Device distribution -->
                <div style="background:var(--card-bg); border-radius:8px; padding:15px; margin-bottom:20px;">
                    <h3 style="margin:0 0 10px; font-size:0.95rem;">Distribución por tipo de dispositivo</h3>
                    <table style="width:100%; border-collapse:collapse; font-size:0.9rem;">
                        <thead>
                            <tr style="border-bottom:1px solid var(--border-color);">
                                <th style="padding:8px; text-align:left;">Tipo</th>
                                <th style="padding:8px; text-align:center;">Cantidad</th>
                                <th style="padding:8px; text-align:center;">%</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${Object.entries(deviceMap).sort((a,b) => b[1] - a[1]).map(([device, count]) => `
                                <tr style="border-bottom:1px solid var(--border-color);">
                                    <td style="padding:8px;">${device}</td>
                                    <td style="padding:8px; text-align:center;">${count}</td>
                                    <td style="padding:8px; text-align:center;">${totalReparaciones ? Math.round(count / totalReparaciones * 100) : 0}%</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>

                <!-- Top products -->
                <div style="background:var(--card-bg); border-radius:8px; padding:15px; margin-bottom:20px;">
                    <h3 style="margin:0 0 10px; font-size:0.95rem;">Productos destacados</h3>
                    <p style="color:var(--text-muted); font-size:0.85rem;">
                        ${products.length} productos en inventario.
                        ${products.filter(p => p.type !== 'service' && (parseInt(p.stock)||0) <= (parseInt(p.minStock)||2)).length} bajo mínimos.
                    </p>
                </div>
            </div>
        `;

        // Wire filter listeners
        const filterIds = ['filter-stats-dispositivo', 'filter-stats-tipo', 'filter-stats-tecnico', 'filter-stats-periodo'];
        for (const id of filterIds) {
            const el = document.getElementById(id);
            if (el) el.addEventListener('change', () => this._refreshCharts());
        }

        // Render charts
        setTimeout(() => {
            this._refreshCharts();
            this.renderRevenueChartForStats(facturas, extraIncome);
        }, 50);
    }

    _refreshCharts() {
        if (!this._fullPageFacturas) return;

        const dispositivo = document.getElementById('filter-stats-dispositivo')?.value || '';
        const tipo = document.getElementById('filter-stats-tipo')?.value || '';
        const tecnico = document.getElementById('filter-stats-tecnico')?.value || '';
        const periodo = document.getElementById('filter-stats-periodo')?.value || 'all';

        // Calculate date range from period
        const now = new Date();
        let desde, hasta;
        switch (periodo) {
            case 'today':
                desde = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
                hasta = desde + 86400000;
                break;
            case '7d':
                hasta = now.getTime() + 86400000;
                desde = hasta - 7 * 86400000;
                break;
            case '30d':
                hasta = now.getTime() + 86400000;
                desde = hasta - 30 * 86400000;
                break;
            case '90d':
                hasta = now.getTime() + 86400000;
                desde = hasta - 90 * 86400000;
                break;
            case 'this_month':
                desde = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
                hasta = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
                break;
            case 'prev_month':
                desde = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
                hasta = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
                break;
            case 'this_year':
                desde = new Date(now.getFullYear(), 0, 1).getTime();
                hasta = new Date(now.getFullYear() + 1, 0, 1).getTime();
                break;
            default: // 'all'
                desde = 0;
                hasta = Infinity;
        }

        // Filter reparaciones by dispositivo and tecnico to get valid reparacion_ids
        let filteredReps = this._fullPageReparaciones;
        if (dispositivo) filteredReps = filteredReps.filter(r => (r.dispositivo || '') === dispositivo);
        if (tecnico) filteredReps = filteredReps.filter(r => (r.tecnico || r.tecnico_asignado || 'Sin asignar') === tecnico);
        const validRepIds = new Set(filteredReps.map(r => r.id));
        const hasDeviceOrTechFilter = dispositivo || tecnico;

        // Filter facturas: by period, by reparacion_id (if device/tech filter active), by tipo
        let filtered = this._fullPageFacturas.filter(f => {
            const fd = f.fecha || f.fecha_creacion || 0;
            if (fd < desde || fd >= hasta) return false;
            if (hasDeviceOrTechFilter) {
                if (!f.reparacion_id || !validRepIds.has(f.reparacion_id)) return false;
            }
            if (tipo) {
                const cat = this._getFacturaCategory(f);
                if (cat !== tipo) return false;
            }
            return true;
        });

        this.renderRepairTypeChart(filtered);
    }

    categorizeConcepto(concepto) {
        const c = (concepto || '').toLowerCase();
        if (/pantalla|display|cristal|touch|vidrio|lcd|oled/i.test(c)) return 'pantalla';
        if (/bater[ií]a|battery|pila/i.test(c)) return 'bateria';
        if (/(^|[^a-z])carga|charging|conector.carga|flex.carga|pin.carga/i.test(c)) return 'carga';
        if (/software|windows|formateo|instalaci[oó]n|virus|linux|recovery|drivers|malware/i.test(c)) return 'software';
        if (/placa|motherboard|board|soldadura|microsoldadura|bga/i.test(c)) return 'placa';
        if (/joystick|stick|anal[oó]gico|drift/i.test(c)) return 'joystick';
        if (/teclado|keyboard/i.test(c)) return 'teclado';
        if (/altavoz|speaker|micr[oó]fono|auricular|audio|bocin/i.test(c)) return 'audio';
        if (/c[aá]mara|camera|lente|flash/i.test(c)) return 'camara';
        if (/wifi|bluetooth|antena|señal/i.test(c)) return 'wifi';
        if (/bot[oó]n|button|power|volume|home|tecla/i.test(c)) return 'botones';
        if (/conector|jack|usb|hdmi|flex|pin(?!\s*carga)/i.test(c)) return 'conectores';
        if (/diagn[oó]stico|revisi[oó]n|limpieza|mantenimiento/i.test(c)) return 'diagnostico';
        return null;
    }

    _getFacturaCategory(factura) {
        let lineas = factura.lineas || factura.items || [];
        if (lineas.length === 0 && typeof factura.itemsJson === 'string') {
            try {
                const parsed = JSON.parse(factura.itemsJson);
                if (Array.isArray(parsed)) lineas = parsed;
            } catch (e) {}
        }
        for (const linea of lineas) {
            const texts = [linea.concepto, linea.descripcion, linea.description, linea.nombre].filter(Boolean);
            for (const t of texts) {
                const cat = this.categorizeConcepto(t);
                if (cat) return cat;
            }
        }
        return null;
    }

    renderRepairTypeChart(facturas) {
        const ctx = document.getElementById('stats-chart-status');
        if (!ctx) return;

        if (this._statsStatusChart) { this._statsStatusChart.destroy(); this._statsStatusChart = null; }

        const counts = {};
        facturas.forEach(f => {
            const cat = this._getFacturaCategory(f);
            if (cat) counts[cat] = (counts[cat] || 0) + 1;
        });

        const labels = Object.keys(counts).sort();
        const values = labels.map(k => counts[k]);
        const total = values.reduce((a, b) => a + b, 0);

        if (total === 0) {
            ctx.style.display = 'none';
            let emptyEl = ctx.parentElement.querySelector('.chart-empty-msg');
            if (!emptyEl) {
                emptyEl = document.createElement('div');
                emptyEl.className = 'chart-empty-msg';
                emptyEl.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:0.9rem;';
                emptyEl.textContent = 'Sin facturas con estos filtros';
                ctx.parentElement.style.position = 'relative';
                ctx.parentElement.appendChild(emptyEl);
            }
            emptyEl.style.display = 'flex';
            return;
        }

        const emptyEl = ctx.parentElement.querySelector('.chart-empty-msg');
        if (emptyEl) emptyEl.style.display = 'none';
        ctx.style.display = 'block';

        const colorMap = {
            pantalla: '#e74c3c',
            bateria: '#f1c40f',
            carga: '#8e44ad',
            software: '#3498db',
            placa: '#2980b9',
            joystick: '#1abc9c',
            teclado: '#e67e22',
            audio: '#e91e63',
            camara: '#00bcd4',
            wifi: '#2c3e50',
            botones: '#d4ac0d',
            conectores: '#95a5a6',
            diagnostico: '#795548'
        };

        this._statsStatusChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: labels.map(k => i18n.t('prob_' + k) || k),
                datasets: [{ data: values, backgroundColor: labels.map(k => colorMap[k] || '#95a5a6'), borderWidth: 0 }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'bottom', labels: { color: '#a0a0a0', usePointStyle: true, padding: 12 } }
                },
                cutout: '65%'
            }
        });
    }

    renderRevenueChartForStats(facturas, extraIncome) {
        const ctx = document.getElementById('stats-chart-revenue');
        if (!ctx) return;
        const labels = [];
        const values = [];
        const now = new Date();
        for (let i = 5; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            labels.push(d.toLocaleString('default', { month: 'short' }));
            const mF = facturas.filter(f => { const fd = new Date(f.fecha); return fd.getMonth() === d.getMonth() && fd.getFullYear() === d.getFullYear() && !f.excluded_from_accounting; }).reduce((s, f) => s + (f.total || 0), 0);
            const mE = extraIncome.filter(i => { const id = new Date(i.fecha); return id.getMonth() === d.getMonth() && id.getFullYear() === d.getFullYear(); }).reduce((s, i) => s + (i.total || 0), 0);
            values.push(mF + mE);
        }
        new Chart(ctx, {
            type: 'line',
            data: { labels, datasets: [{ label: i18n.t('dash_chart_revenue'), data: values, borderColor: '#00ffc6', backgroundColor: 'rgba(0,255,198,0.1)', fill: true, tension: 0.4, pointRadius: 4, pointBackgroundColor: '#00ffc6' }] },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#808080' } }, x: { grid: { display: false }, ticks: { color: '#808080' } } }, plugins: { legend: { display: false } } }
        });
    }

    formatCurrency(amount) {
        return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount || 0);
    }

    sendFollowupMessage(telefono, cliente, dispositivo) {
        if (!telefono) {
            app.showToast('Error: El cliente no tiene teléfono.', 'error');
            return;
        }

        const template = i18n.t('tpl_default_delivery') || "Hola {CLIENTE}, hace 7 días reparamos tu {DISPOSITIVO}. ¿Todo va bien? ¡Gracias!";
        const message = template
            .replace(/{CLIENTE}/g, cliente)
            .replace(/{DISPOSITIVO}/g, dispositivo);

        const cleanPhone = telefono.replace(/\s+/g, '').replace(/[^\d+]/g, '');
        window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`, '_blank');
        app.showToast('Abriendo WhatsApp...', 'success');
    }
}

// Inyectar en el sistema
window.statsUI = new StatsUI();
