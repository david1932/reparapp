class StatsUI {
    constructor() {
        this.charts = {};
        this.followupCandidates = [];
        this.lowStockProducts = [];
        this._statsDeviceFilter = 'all';
        this._statsStrategicFilter = '';
        this._statsIncomeRange = 'week';
        this._statsShowIncomeDetails = false;
        this._statsTechFilter = '';
        this._statsModelSort = 'count';
        this._statsExpandedTechs = new Set();
        this._fullPageExtraIncome = [];
        this._fullPageUsers = [];
        this._fullPageClientNames = {};
        this._statsStatusChart = null;
        this._statsIncomeChart = null;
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
        this.lowStockProducts = (products || []).filter(p => {
            if (p.type === 'service') return false;
            const stock = parseInt(p.stock) || 0;
            const min = parseInt(p.minStock || p.stock_min || p.stock_minimo) || 2;
            return stock <= min;
        });

        const card = document.getElementById('quick-action-stock');
        if (card) {
            const low = this.lowStockProducts.length > 0;
            card.classList.toggle('stock-low', low);
            card.title = low ? `${this.lowStockProducts.length} producto(s) con stock bajo` : '';
        }
    }

    _sendFollowupFromBtn(btn) {
        if (!btn) return;
        this.sendFollowupMessage(btn.dataset.phone || '', btn.dataset.nombre || '', btn.dataset.equipo || '');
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

        const escH = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        for (const rep of this.followupCandidates) {
            const cliente = await db.getCliente(rep.cliente_id);
            const nombreCli = cliente ? `${cliente.nombre} ${cliente.apellido || ''}` : 'Cliente desconocido';
            const telefono = cliente ? cliente.telefono : '';

            html += `
                <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                    <td style="padding: 10px;">${escH(nombreCli)}</td>
                    <td style="padding: 10px;">${escH(rep.marca)} ${escH(rep.modelo)}</td>
                    <td style="padding: 10px; text-align: center;">
                        <button class="btn btn-sm btn-success" style="background: #25D366; border: none;"
                            data-phone="${escH(telefono)}" data-nombre="${escH(nombreCli)}" data-equipo="${escH((rep.marca || '') + ' ' + (rep.modelo || ''))}" onclick="window.statsUI._sendFollowupFromBtn(this)">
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

        const rawReparaciones = await db.getAllReparaciones();
        const rawFacturas = await db.getAllFacturas ? await db.getAllFacturas() : [];
        const rawExtraIncome = await db.getAllIngresosExtra ? await db.getAllIngresosExtra() : [];
        const rawGastos = await db.getAllGastos ? await db.getAllGastos() : [];
        const rawProducts = await db.getAllProducts ? await db.getAllProducts() : [];
        const rawClientes = await db.getAllClientes ? await db.getAllClientes() : [];
        const rawRepItems = await db.getAllReparacionItems ? await db.getAllReparacionItems() : [];
        const rawUsers = await db.getAllUsers ? await db.getAllUsers() : [];
        const rawPresupuestos = await db.getAllPresupuestos ? await db.getAllPresupuestos() : [];
        const rawSucursales = await db.getAllSucursales ? await db.getAllSucursales() : [];
        const rawProveedores = await db.getAllProveedores ? await db.getAllProveedores() : [];
        const rawCajaSessions = await db.getAllCajaSessions ? await db.getAllCajaSessions(9999) : [];
        const inBranch = (arr) => (window.sucursalesUI ? window.sucursalesUI.filterByBranch(arr) : arr).filter(x => x && !x.deleted);
        const normDev = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const matchDeviceFilter = (r) => {
            const f = this._statsDeviceFilter || 'all';
            if (f === 'all') return true;
            const d = normDev(r.dispositivo ?? r.tipoDispositivo ?? r.tipo_dispositivo ?? '');
            if (f === 'movil') return ['movil','mobile','telefono','phone','smartphone'].includes(d);
            if (f === 'tablet') return ['tablet','tableta'].includes(d);
            if (f === 'ordenador') return ['ordenador','pc','portatil','computer','laptop'].includes(d);
            if (f === 'consola') return ['consola','console','videoconsola'].includes(d);
            if (f === 'otro') return !['movil','mobile','telefono','phone','smartphone','tablet','tableta','ordenador','pc','portatil','computer','laptop','consola','console','videoconsola'].includes(d) || !d;
            return true;
        };
        this._fullPageReparaciones = inBranch(rawReparaciones).filter(matchDeviceFilter);
        this._fullPageFacturas = inBranch(rawFacturas);
        const extraIncome = inBranch(rawExtraIncome);
        this._fullPageExtraIncome = extraIncome;
        const gastos = inBranch(rawGastos);
        const products = inBranch(rawProducts);
        const clientes = inBranch(rawClientes);
        const repItems = inBranch(rawRepItems);
        const users = rawUsers.filter(u => u && !u.deleted);
        this._fullPageUsers = users;
        const presupuestos = inBranch(rawPresupuestos || []);
        const reparaciones = this._fullPageReparaciones;
        const facturas = this._fullPageFacturas;

        // ── BI de negocio (paridad Android): rentabilidad, salud, cobros, trazabilidad y equipo ──
        const n = (v) => Number(v) || 0;
        const low = (v) => String(v || '').toLowerCase();
        const nowBI = Date.now();
        const validInvoices = facturas.filter(f => !f.anulada && !String(f.estado || '').toLowerCase().includes('anulada'));
        const workshopKw = ['reparaci','cambio','reemplazo','sustitucion','mano de obra','servicio tecnico','pantalla','bateria','conector','puerto','carga','placa','soldadura','limpieza','diagnostico','presupuesto','instalacion','montaje','desmontaje','cristal','tapa','lente','hdmi','software','formateo','recuperacion','mantenimiento','arreglar','reparar','ajuste','revision','puesta a punto'];
        const tpvKw = ['protector','funda','cristal templado','cargador','cable','auricular','soporte','altavoz bluetooth','tarjeta','memoria','pendrive','raton','teclado'];
        const isTpv = (txt) => tpvKw.some(k => low(txt).includes(k));
        let servicesRevenue = 0, salesRevenue = 0, totalGrossBI = 0;
        validInvoices.forEach(inv => {
            totalGrossBI += n(inv.total);
            const invBase = n(inv.base_imponible ?? inv.baseImponible ?? inv.subtotal ?? inv.base) || (n(inv.total) / 1.21);
            const lines = Array.isArray(inv.lineas) ? inv.lineas : (Array.isArray(inv.items) ? inv.items : []);
            if (!lines.length) {
                if (isTpv(inv.notas)) salesRevenue += invBase; else servicesRevenue += invBase;
            } else {
                const sumLines = lines.reduce((sum, l) => sum + n(l.total ?? (n(l.cantidad ?? l.quantity ?? 1) * n(l.precio ?? l.precio_unitario ?? l.precioUnitario))), 0);
                lines.forEach(l => {
                    const itemTotal = n(l.total ?? (n(l.cantidad ?? l.quantity ?? 1) * n(l.precio ?? l.precio_unitario ?? l.precioUnitario)));
                    const itemBase = sumLines > 0 ? (itemTotal / sumLines) * invBase : 0;
                    if (isTpv(l.descripcion || l.concepto || l.name)) salesRevenue += itemBase; else servicesRevenue += itemBase;
                });
            }
        });
        extraIncome.filter(i => !i.excluido_fiscal && !i.excluidoFiscal).forEach(inc => {
            totalGrossBI += n(inc.total);
            const base = n(inc.base ?? inc.base_imponible ?? inc.importe ?? inc.total);
            if (isTpv(inc.concepto)) salesRevenue += base; else servicesRevenue += base;
        });
        let totalExpensesBI = 0, totalExpensesGrossBI = 0;
        gastos.filter(g => !g.excluido_fiscal && !g.excluidoFiscal).forEach(g => {
            totalExpensesBI += n(g.base ?? g.base_imponible ?? g.baseImponible ?? g.total);
            totalExpensesGrossBI += n(g.total ?? g.base ?? g.base_imponible);
        });
        const totalNetRevenueBI = servicesRevenue + salesRevenue;
        const netProfitBI = totalNetRevenueBI - totalExpensesBI;
        const profitMarginBI = totalNetRevenueBI > 0 ? (netProfitBI / totalNetRevenueBI) * 100 : 0;
        let healthBI = { key: 'starting', icon: '⚪', title: 'Iniciando', trend: 'Comienza a registrar datos', color: '#94a3b8' };
        if (totalGrossBI > 0 || totalExpensesGrossBI > 0) {
            if (totalGrossBI > totalExpensesGrossBI * 1.5) healthBI = { key: 'excellent', icon: '🚀', title: 'Excelente', trend: 'Tus ingresos duplican los gastos', color: '#39ff14' };
            else if (totalGrossBI > totalExpensesGrossBI) healthBI = { key: 'good', icon: '📈', title: 'Bueno', trend: 'Estás en fase de crecimiento', color: '#00ff99' };
            else healthBI = { key: 'attention', icon: '⚠️', title: 'Atención', trend: 'Los gastos superan los ingresos', color: '#ffb300' };
        }
        const completedTurnaround = reparaciones.filter(r => low(r.estado) === 'listo' && n(r.fecha_entrega ?? r.fechaEntrega ?? r.fecha_finalizacion) > 0);
        const avgTurnaroundBI = completedTurnaround.length
            ? completedTurnaround.reduce((sum, r) => sum + Math.max(0, n(r.fecha_entrega ?? r.fechaEntrega ?? r.fecha_finalizacion) - n(r.fechaEntrada ?? r.fecha_creacion ?? r.fechaCreacion)), 0) / completedTurnaround.length / 86400000
            : 0;
        const paymentMap = { Efectivo: 0, Tarjeta: 0, Bizum: 0, Transferencia: 0, Otros: 0 };
        validInvoices.forEach(inv => {
            const txt = low((inv.metodo_pago || inv.metodoPago || '') + ' ' + (inv.notas || ''));
            const key = txt.includes('efectivo') ? 'Efectivo' : txt.includes('tarjeta') ? 'Tarjeta' : txt.includes('bizum') ? 'Bizum' : txt.includes('transferencia') ? 'Transferencia' : 'Otros';
            paymentMap[key] += n(inv.total);
        });
        const deliveredBI = reparaciones.filter(r => low(r.estado) === 'entregado').length;
        const activeWarrantiesBI = reparaciones.filter(r => low(r.estado) === 'entregado' && n(r.fecha_fin_garantia ?? r.fechaFinGarantia) > nowBI).length;
        const warrantyRepairsBI = reparaciones.filter(r => low(r.estado) === 'garantia').length;
        const warrantyRatioBI = deliveredBI > 0 ? (warrantyRepairsBI / deliveredBI) : 0;
        const repairsWithPartsBI = reparaciones.filter(r => repItems.some(it => String(it.reparacionId ?? it.reparacion_id) === String(r.id))).length;
        const avgPartsPerRepairBI = reparaciones.length ? repItems.length / reparaciones.length : 0;
        const repairClientsBI = new Set(reparaciones.map(r => String(r.cliente_id ?? r.clienteId ?? '')).filter(Boolean));
        const directClientsBI = new Set(validInvoices.filter(f => !(f.reparacion_id ?? f.reparacionId)).map(f => String(f.cliente_id ?? f.clienteId ?? '')).filter(Boolean));
        const crossClientsBI = [...repairClientsBI].filter(id => directClientsBI.has(id)).length;
        const crossSalesRatioBI = repairClientsBI.size ? crossClientsBI / repairClientsBI.size : 0;
        const avgTicketBI = validInvoices.length ? validInvoices.reduce((sum, f) => sum + n(f.total), 0) / validInvoices.length : 0;
        const deviceGroups = {};
        reparaciones.forEach(r => {
            const name = (String(r.marca || '').trim() + ' ' + String(r.modelo || '').trim()).trim() || 'Sin modelo';
            if (!deviceGroups[name]) deviceGroups[name] = { name, count: 0, amount: 0 };
            deviceGroups[name].count++;
            deviceGroups[name].amount += n(r.precio_final ?? r.precioFinal ?? r.precio ?? r.mano_obra ?? 0);
        });
        const topDevicesBI = Object.values(deviceGroups).sort((a, b) => b.count - a.count).slice(0, 10);
        const userMapBI = {}; users.forEach(u => { userMapBI[String(u.id)] = u.nombre || u.name || ('Usuario ' + u.id); if (u.cloud_id) userMapBI[String(u.cloud_id)] = u.nombre || u.name || ('Usuario ' + u.id); });
        const techKeyOf = (r) => {
            const tid = r.tecnico_id ?? r.tecnicoId ?? r.assigned_to_id ?? null;
            if (tid && userMapBI[String(tid)]) return userMapBI[String(tid)];
            if (r.tecnico || r.tecnico_asignado) return r.tecnico || r.tecnico_asignado;
            return tid ? ('Téc. #' + tid) : 'Sin asignar';
        };
        const techBI = {};
        reparaciones.forEach(r => {
            const k = techKeyOf(r);
            if (!techBI[k]) techBI[k] = { name: k, total: 0, completed: 0, active: 0, billed: 0, benefit: 0, labor: 0, daysSum: 0, daysCount: 0, warranty: 0 };
            const t = techBI[k]; t.total++;
            const est = low(r.estado);
            if (est === 'listo' || est === 'entregado') {
                t.completed++;
                t.billed += n(r.precio_final ?? r.precioFinal ?? r.precio ?? 0);
                t.benefit += n(r.mano_obra ?? r.precio ?? 0);
                t.labor += n(r.mano_obra ?? r.precio ?? r.precio_final ?? r.precioFinal ?? 0);
                const st = n(r.fechaEntrada ?? r.fecha_entrada ?? r.fecha_creacion ?? r.fechaCreacion);
                const en = n(r.fecha_entrega ?? r.fechaEntrega ?? r.fecha_finalizacion ?? r.fechaFinalizacion);
                if (st && en && en >= st) { t.daysSum += (en - st) / 86400000; t.daysCount++; }
            }
            if (est === 'garantia') t.warranty++;
            if (est !== 'entregado' && est !== 'cancelado') t.active++;
        });
        const techRowsBI = Object.values(techBI).sort((a, b) => b.total - a.total).map(t => ({ ...t, avgDays: t.daysCount ? t.daysSum / t.daysCount : 0 }));
        const clientNameBI = {}; clientes.forEach(c => { clientNameBI[String(c.id)] = (String(c.nombre || '') + ' ' + String(c.apellido || c.apellidos || '')).trim() || 'Cliente'; });
        const workQueueBI = reparaciones.filter(r => low(r.estado) !== 'entregado' && low(r.estado) !== 'cancelado').sort((a, b) => n(b.fechaEntrada ?? b.fecha_creacion) - n(a.fechaEntrada ?? a.fecha_creacion));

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

        // ── FASE 1: RENTABILIDAD REAL (facturas y reparaciones) ──
        const toMs = (v) => { if (v === null || v === undefined || v === '') return 0; if (typeof v === 'number') return v; const t = new Date(v).getTime(); return Number.isFinite(t) ? t : (Number(v) || 0); };
        const productCostByName = new Map();
        products.forEach(p => {
            const nm = String(p.nombre || p.name || '').trim().toLowerCase();
            const c = n(p.precioCompra ?? p.precio_compra ?? p.cost);
            if (nm && c > 0) productCostByName.set(nm, c);
        });
        const partsCostByRep = {};
        (repItems || []).forEach(it => {
            const rid = String(it.reparacionId ?? it.reparacion_id ?? '');
            if (!rid) return;
            const qty = n(it.cantidad ?? it.qty) || 1;
            let unit = n(it.costeUnitario ?? it.coste_unitario ?? it.coste ?? it.costo);
            if (!unit) {
                const nm = String(it.concepto || it.descripcion || it.nombre || '').trim().toLowerCase();
                unit = productCostByName.get(nm) || 0;
            }
            partsCostByRep[rid] = (partsCostByRep[rid] || 0) + unit * qty;
        });
        const invoiceRevBase = (f) => n(f.base_imponible ?? f.baseImponible ?? f.subtotal ?? f.base) || (n(f.total) / 1.21);
        const invoiceCostOf = (f) => {
            if (f.costeTotalRepuestos !== undefined && f.costeTotalRepuestos !== null) return n(f.costeTotalRepuestos);
            let sum = 0;
            const lines = Array.isArray(f.lineas) ? f.lineas : (Array.isArray(f.items) ? f.items : []);
            lines.forEach(l => {
                const qty = n(l.cantidad ?? l.quantity) || 1;
                let unit = n(l.costeUnitario ?? l.coste_unitario ?? l.coste);
                if (!unit) unit = productCostByName.get(String(l.concepto || l.descripcion || l.nombre || '').trim().toLowerCase()) || 0;
                sum += unit * qty;
            });
            return sum;
        };
        const invoicesByRep = new Map();
        let totalInvRev = 0, totalInvCost = 0, lossInvoiceCount = 0, marginedInvoiceCount = 0;
        validInvoices.forEach(f => {
            const rev = invoiceRevBase(f);
            const cost = invoiceCostOf(f);
            const margin = (f.margenNeto !== undefined && f.margenNeto !== null) ? n(f.margenNeto) : (rev - cost);
            totalInvRev += rev; totalInvCost += cost; marginedInvoiceCount++;
            if (margin < 0) lossInvoiceCount++;
            const rid = String(f.reparacion_id ?? f.reparacionId ?? '');
            if (rid) {
                if (!invoicesByRep.has(rid)) invoicesByRep.set(rid, { rev: 0, cost: 0 });
                const agg = invoicesByRep.get(rid); agg.rev += rev; agg.cost += cost;
            }
        });
        const totalInvMargin = totalInvRev - totalInvCost;
        const invMarginPct = totalInvRev > 0 ? (totalInvMargin / totalInvRev * 100) : 0;
        const repairMargins = [];
        reparaciones.forEach(r => {
            const rid = String(r.id || '');
            const linked = invoicesByRep.get(rid);
            let rev = 0, cost = 0, source = 'Factura';
            if (linked) { rev = linked.rev; cost = linked.cost; }
            else {
                rev = n(r.precio_final ?? r.precioFinal ?? r.precio ?? r.mano_obra ?? r.manoObra);
                cost = partsCostByRep[rid] || 0;
                source = 'Estimado';
            }
            const margin = rev - cost;
            if (rev > 0 || cost > 0) repairMargins.push({ id: rid, name: ((String(r.marca || '') + ' ' + String(r.modelo || '')).trim()) || r.dispositivo || 'Reparación', client: clientNameBI[String(r.cliente_id ?? r.clienteId)] || 'Cliente', rev, cost, margin, source });
        });
        const lossRepairs = repairMargins.filter(x => x.margin < 0).sort((a, b) => a.margin - b.margin);
        const topProfitRepairs = repairMargins.slice().sort((a, b) => b.margin - a.margin).slice(0, 5);
        const avgRepairMargin = repairMargins.length ? repairMargins.reduce((sum, x) => sum + x.margin, 0) / repairMargins.length : 0;

        // ── FASE 2: PRESUPUESTOS Y CONVERSIÓN ──
        const bCounts = { total: presupuestos.length, pendiente: 0, aprobado: 0, convertido: 0, rechazado: 0 };
        let bTotalValue = 0, bApprovedValue = 0, bRejectedValue = 0, bPendingValue = 0;
        const bDecisionDays = [];
        presupuestos.forEach(p => {
            const est = String(p.estado || 'pendiente').toLowerCase();
            if (est in bCounts) bCounts[est]++;
            const val = n(p.total) || (Array.isArray(p.lineas) ? p.lineas.reduce((sum, l) => sum + (n(l.cantidad) || 1) * n(l.precio), 0) : 0);
            bTotalValue += val;
            if (est === 'aprobado' || est === 'convertido') bApprovedValue += val;
            else if (est === 'rechazado') bRejectedValue += val;
            else if (est === 'pendiente') bPendingValue += val;
            if (est === 'aprobado' || est === 'convertido' || est === 'rechazado') {
                const f0 = toMs(p.fecha ?? p.fecha_creacion), f1 = toMs(p.ultima_modificacion);
                if (f0 && f1 && f1 >= f0) bDecisionDays.push((f1 - f0) / 86400000);
            }
        });
        const bAccepted = bCounts.aprobado + bCounts.convertido;
        const bResolved = bAccepted + bCounts.rechazado;
        const bConversion = bResolved > 0 ? (bAccepted / bResolved * 100) : 0;
        const bAvgTicket = bCounts.total > 0 ? (bTotalValue / bCounts.total) : 0;
        const bAvgDecision = bDecisionDays.length ? (bDecisionDays.reduce((a, b) => a + b, 0) / bDecisionDays.length) : 0;

        // ── FASE 3: TIEMPOS Y CUELLOS DE BOTELLA ──
        const activeRepairsBI = reparaciones.filter(r => !['entregado', 'entregada', 'cancelado', 'cancelada'].includes(low(r.estado)));
        const stateStatsBI = {};
        activeRepairsBI.forEach(r => {
            const st = low(r.estado) || 'recibido';
            const ref = toMs(r.ultima_modificacion ?? r.ultimaModificacion ?? r.fecha_creacion ?? r.fechaEntrada);
            const age = ref ? Math.max(0, (nowBI - ref) / 86400000) : 0;
            if (!stateStatsBI[st]) stateStatsBI[st] = { count: 0, sumAge: 0 };
            stateStatsBI[st].count++; stateStatsBI[st].sumAge += age;
        });
        const overdueRepairsBI = activeRepairsBI.filter(r => {
            if (low(r.estado) === 'listo') return false;
            const due = toMs(r.fecha_estimada ?? r.fechaEstimada ?? r.fecha_entrega ?? r.fechaEntrega);
            return due > 100000000000 && due < nowBI;
        });
        const stuckRepairsBI = activeRepairsBI.filter(r => {
            const ref = toMs(r.ultima_modificacion ?? r.fecha_creacion ?? r.fechaEntrada);
            return ref && (nowBI - ref) > 7 * 86400000;
        });
        const oldestActiveBI = activeRepairsBI.map(r => {
            const ref = toMs(r.ultima_modificacion ?? r.fecha_creacion ?? r.fechaEntrada);
            return { r, age: ref ? Math.max(0, (nowBI - ref) / 86400000) : 0 };
        }).sort((a, b) => b.age - a.age).slice(0, 6);
        const avgActiveAgeBI = activeRepairsBI.length ? activeRepairsBI.reduce((sum, r) => { const ref = toMs(r.ultima_modificacion ?? r.fecha_creacion ?? r.fechaEntrada); return sum + (ref ? Math.max(0, (nowBI - ref) / 86400000) : 0); }, 0) / activeRepairsBI.length : 0;

        // ── FASE 4: GARANTÍAS: COSTE Y REINCIDENCIA POR MODELO ──
        let warrantyCostBI = 0;
        const warrantyRepairsList = reparaciones.filter(r => low(r.estado) === 'garantia');
        warrantyRepairsList.forEach(r => {
            const rid = String(r.id || '');
            warrantyCostBI += (partsCostByRep[rid] || 0);
            // coste estimado de la reparación original si consta (pérdida de margen)
            warrantyCostBI += Math.max(0, n(r.costo_garantia ?? r.costoGarantia ?? 0));
        });
        const modelRepStats = {};
        reparaciones.forEach(r => {
            const name = ((String(r.marca || '') + ' ' + String(r.modelo || '')).trim()) || r.dispositivo || 'Sin modelo';
            if (!modelRepStats[name]) modelRepStats[name] = { total: 0, warranty: 0 };
            modelRepStats[name].total++;
            if (low(r.estado) === 'garantia') modelRepStats[name].warranty++;
        });
        const topWarrantyModelsBI = Object.entries(modelRepStats).filter(([, x]) => x.warranty > 0).map(([name, x]) => ({ name, total: x.total, warranty: x.warranty, rate: x.total ? x.warranty / x.total * 100 : 0 })).sort((a, b) => b.warranty - a.warranty || b.rate - a.rate).slice(0, 5);
        const techWarrantyTotal = Object.values(techBI).reduce((sum, t) => sum + (t.warranty || 0), 0);


        // ── FASE 5: INVENTARIO, PROVEEDORES Y ROTACIÓN ──
        const prodNameKey = (v) => String(v || '').trim().toLowerCase();
        const salesByProduct = {};
        const salesAdd = (name, qty, ms) => {
            const k = prodNameKey(name);
            if (!k) return;
            if (!salesByProduct[k]) salesByProduct[k] = { qty30: 0, qty60: 0, qty90: 0, qtyAll: 0, lastSale: 0 };
            const x = salesByProduct[k];
            x.qtyAll += qty; if (ms) x.lastSale = Math.max(x.lastSale, ms);
            if (ms && nowBI - ms <= 30 * 86400000) x.qty30 += qty;
            if (ms && nowBI - ms <= 60 * 86400000) x.qty60 += qty;
            if (ms && nowBI - ms <= 90 * 86400000) x.qty90 += qty;
        };
        validInvoices.forEach(f => {
            const ms = toMs(f.fecha ?? f.fecha_creacion ?? f.fechaCreacion);
            const lines = Array.isArray(f.lineas) ? f.lineas : (Array.isArray(f.items) ? f.items : []);
            lines.forEach(l => {
                const name = l.concepto || l.descripcion || l.nombre || '';
                const qty = n(l.cantidad ?? l.quantity) || 1;
                if (name) salesAdd(name, qty, ms);
            });
        });
        const invProducts = products.filter(p => p && p.type !== 'service' && !p.deleted);
        let stockValueBI = 0, lowStockCountBI = 0, totalStockUnitsBI = 0, deadStockValueBI = 0;
        const productRowsBI = invProducts.map(p => {
            const name = p.nombre || p.name || '';
            const k = prodNameKey(name);
            const stock = n(p.stock ?? p.cantidad);
            const cost = n(p.costo ?? p.cost ?? p.precioCompra ?? p.precio_compra);
            const price = n(p.precio ?? p.price ?? p.pvp ?? p.precioVenta);
            const minStock = n(p.minStock ?? p.stock_minimo ?? p.stockMinimo ?? 2);
            const sales = salesByProduct[k] || { qty30: 0, qty60: 0, qty90: 0, qtyAll: 0, lastSale: 0 };
            const value = stock * cost;
            stockValueBI += value; totalStockUnitsBI += Math.max(0, stock);
            if (stock <= minStock) lowStockCountBI++;
            const dead = stock > 0 && !sales.qty90;
            if (dead) deadStockValueBI += value;
            return { name, stock, cost, price, minStock, proveedorId: p.proveedor_id || p.proveedorId || '', category: p.category || p.categoria || '', sales, value, dead, marginPct: price > 0 ? ((price - cost) / price * 100) : 0, marginTotal30: (price - cost) * (sales.qty30 || 0) };
        });
        const deadStockListBI = productRowsBI.filter(x => x.dead && x.stock > 0).sort((a, b) => b.value - a.value).slice(0, 5);
        const topMarginProductsBI = productRowsBI.filter(x => x.sales.qty30 > 0 || x.sales.qtyAll > 0).sort((a, b) => b.marginTotal30 - a.marginTotal30).slice(0, 5);
        const soldUnits30BI = productRowsBI.reduce((sum, p) => sum + (p.sales.qty30 || 0), 0);
        const rotation30BI = totalStockUnitsBI > 0 ? (soldUnits30BI / totalStockUnitsBI) : 0;
        const provMapBI = new Map();
        (rawProveedores || []).filter(p => p && !p.deleted).forEach(p => provMapBI.set(String(p.id), { name: p.nombre || p.name || 'Proveedor', value: 0, products: 0 }));
        productRowsBI.forEach(p => {
            const pid = p.proveedorId || '';
            if (pid && provMapBI.has(String(pid))) { const x = provMapBI.get(String(pid)); x.value += p.value; x.products++; }
        });
        const topProvidersBI = [...provMapBI.values()].filter(x => x.products > 0).sort((a, b) => b.value - a.value).slice(0, 5);
        const providerCountBI = provMapBI.size;

        // ── FASE 6: CLIENTES, LTV E INACTIVOS ──
        const clientAgg = new Map();
        const ensureClientAgg = (id) => {
            const k = String(id || '');
            if (!k) return null;
            if (!clientAgg.has(k)) clientAgg.set(k, { id: k, name: clientNameBI[k] || 'Cliente', spent: 0, purchases: 0, repairs: 0, lastActivity: 0, invoices: 0 });
            return clientAgg.get(k);
        };
        validInvoices.forEach(f => {
            const cid = f.cliente_id ?? f.clienteId ?? '';
            const agg = ensureClientAgg(cid);
            if (!agg) return;
            const total = n(f.total ?? f.base_imponible ?? f.base);
            agg.spent += total; agg.purchases++; agg.invoices++;
            agg.lastActivity = Math.max(agg.lastActivity, toMs(f.fecha ?? f.fecha_creacion ?? f.fechaCreacion));
        });
        reparaciones.forEach(r => {
            const cid = r.cliente_id ?? r.clienteId ?? '';
            const agg = ensureClientAgg(cid);
            if (!agg) return;
            agg.repairs++;
            agg.lastActivity = Math.max(agg.lastActivity, toMs(r.fecha_creacion ?? r.fechaEntrada ?? r.ultima_modificacion));
        });
        const allClientsList = clientes.filter(c => c && !c.deleted);
        const newClients30BI = allClientsList.filter(c => { const t = toMs(c.fecha_creacion ?? c.created_at); return t && nowBI - t <= 30 * 86400000; }).length;
        const clientAggList = [...clientAgg.values()];
        const recurringClientsBI = clientAggList.filter(c => (c.purchases + c.repairs) >= 2).length;
        const spendingClients = clientAggList.filter(c => c.spent > 0);
        const ltvAvgBI = spendingClients.length ? spendingClients.reduce((s, c) => s + c.spent, 0) / spendingClients.length : 0;
        const inactiveClientsBI = clientAggList.filter(c => c.lastActivity > 0 && nowBI - c.lastActivity > 180 * 86400000).sort((a, b) => b.spent - a.spent);
        const topClientsBI = clientAggList.slice().sort((a, b) => b.spent - a.spent).slice(0, 5);

        // ── FASE 8: METAS DEL MES ──
        let goals = { sales: 0, repairs: 0, profit: 0 };
        try {
            const rawGoals = await db.getConfig('stats_monthly_goals');
            if (rawGoals) goals = { ...goals, ...(typeof rawGoals === 'string' ? JSON.parse(rawGoals) : rawGoals) };
        } catch (_) {}
        const monthStart = new Date(nowBI ? new Date(nowBI) : new Date()).setDate(1);
        const mNow = new Date(nowBI || Date.now());
        const mStart = new Date(mNow.getFullYear(), mNow.getMonth(), 1).getTime();
        const mEnd = new Date(mNow.getFullYear(), mNow.getMonth() + 1, 1).getTime();
        const monthSalesBI = validInvoices.filter(f => { const ms = toMs(f.fecha ?? f.fecha_creacion ?? f.fechaCreacion); return ms >= mStart && ms < mEnd; }).reduce((sum, f) => sum + invoiceRevBase(f), 0);
        const monthExpensesBI = gastos.filter(g => !g.excluido_fiscal && !g.excluidoFiscal && !g.excluded_from_accounting).filter(g => { const ms = toMs(g.fecha ?? g.fecha_creacion ?? g.fechaCreacion); return ms >= mStart && ms < mEnd; }).reduce((sum, g) => sum + n(g.base ?? g.base_imponible ?? g.total), 0);
        const monthProfitBI = monthSalesBI - monthExpensesBI;
        const monthRepairsBI = reparaciones.filter(r => { const ms = toMs(r.fecha_creacion ?? r.fechaEntrada); return ms >= mStart && ms < mEnd; }).length;

        // ── FASE 9: COMPARATIVA POR SUCURSAL ──
        const sucMap = new Map();
        (rawSucursales || []).filter(x => x && !x.deleted).forEach(su => sucMap.set(String(su.id), su.nombre || su.name || 'Sucursal'));
        const branchAgg = new Map();
        const ensureBranch = (sid, fallbackName) => {
            const id = String(sid || 'default');
            if (!branchAgg.has(id)) branchAgg.set(id, { id, name: sucMap.get(id) || fallbackName || (id === 'default' ? 'Principal' : id), revenue: 0, repairs: 0, expenses: 0, invoices: 0 });
            return branchAgg.get(id);
        };
        validInvoices.forEach(f => {
            const b = ensureBranch(f.sucursal_id ?? f.sucursalId ?? 'default');
            b.revenue += invoiceRevBase(f); b.invoices++;
        });
        reparaciones.forEach(r => { const b = ensureBranch(r.sucursal_id ?? r.sucursalId ?? 'default'); b.repairs++; });
        gastos.filter(g => !g.excluido_fiscal && !g.excluidoFiscal && !g.excluded_from_accounting).forEach(g => { const b = ensureBranch(g.sucursal_id ?? g.sucursalId ?? 'default'); b.expenses += n(g.base ?? g.base_imponible ?? g.total); });
        const branchRowsBI = [...branchAgg.values()].sort((a, b) => b.revenue - a.revenue);
        const showBranchesBI = branchRowsBI.length > 1;

        // ── FASE 10: CAJA, DESCUADRES Y RECTIFICATIVAS ──
        const closedSessionsBI = inBranch(rawCajaSessions || []).filter(cs => cs && (String(cs.estado || '').toUpperCase() === 'CERRADA' || (cs.diferencia !== null && cs.diferencia !== undefined)));
        const cashDiffTotalBI = closedSessionsBI.reduce((sum, cs) => sum + n(cs.diferencia), 0);
        const cashDiffCountBI = closedSessionsBI.filter(cs => Math.abs(n(cs.diferencia)) > 0.01).length;
        const rectificativasBI = facturas.filter(f => ['FR','RECTIFICATIVA','RECTIFICACION','R'].includes(String(f.tipo_documento || f.tipoDocumento || f.tipo || '').toUpperCase()) || f.rectificada === true || f.rectificada === 1);

        // ── PUNTO 5: MARCA / MODELO / AVERÍAS / TIPO DE DISPOSITIVO ──
        const marginById = new Map();
        repairMargins.forEach(x => marginById.set(String(x.id), x));
        const faultLabels = { pantalla: 'Pantalla', bateria: 'Batería', carga: 'Puerto de carga', software: 'Software', placa: 'Placa base', joystick: 'Joystick / Mando', teclado: 'Teclado', audio: 'Audio / Altavoz', camara: 'Cámara', wifi: 'WiFi / Antena', botones: 'Botones', conectores: 'Conectores / HDMI', diagnostico: 'Diagnóstico / Limpieza', otros: 'Otros' };
        const faultColors = { pantalla: '#e74c3c', bateria: '#f1c40f', carga: '#8e44ad', software: '#3498db', placa: '#2980b9', joystick: '#1abc9c', teclado: '#e67e22', audio: '#e91e63', camara: '#00bcd4', wifi: '#2c3e50', botones: '#d4ac0d', conectores: '#95a5a6', diagnostico: '#795548', otros: '#64748b' };
        const getFaultCategory = (r) => {
            const txt = [r.problema, r.descripcion, r.solucion, r.notas].filter(Boolean).join(' ');
            return this.categorizeConcepto(txt) || 'otros';
        };
        const getDeviceFamily = (r) => {
            const d = normDev(r.dispositivo ?? r.tipoDispositivo ?? r.tipo_dispositivo ?? '');
            if (['movil','mobile','telefono','phone','smartphone'].includes(d)) return 'Móvil';
            if (['tablet','tableta'].includes(d)) return 'Tablet';
            if (['ordenador','pc','portatil','computer','laptop'].includes(d)) return 'Ordenador';
            if (['consola','console','videoconsola'].includes(d)) return 'Consola';
            return 'Otro';
        };
        const modelAgg = {};
        const faultAgg = {};
        const deviceFamilyAgg = {};
        reparaciones.forEach(r => {
            const modelName = ((String(r.marca || '') + ' ' + String(r.modelo || '')).trim()) || r.dispositivo || 'Sin modelo';
            const m = marginById.get(String(r.id)) || { rev: 0, cost: partsCostByRep[String(r.id || '')] || 0, margin: 0 - (partsCostByRep[String(r.id || '')] || 0) };
            const cat = getFaultCategory(r);
            const fam = getDeviceFamily(r);
            const est = low(r.estado);
            const completed = est === 'listo' || est === 'entregado' || est === 'entregada';
            const warranty = est === 'garantia';
            const stMs = toMs(r.fechaEntrada ?? r.fecha_entrada ?? r.fecha_creacion ?? r.fechaCreacion);
            const enMs = toMs(r.fecha_entrega ?? r.fechaEntrega ?? r.fecha_finalizacion ?? r.fechaFinalizacion);
            const days = (completed && stMs && enMs && enMs >= stMs) ? (enMs - stMs) / 86400000 : 0;
            if (!modelAgg[modelName]) modelAgg[modelName] = { model: modelName, total: 0, completed: 0, warranty: 0, revenue: 0, cost: 0, margin: 0, daysSum: 0, daysCount: 0, faults: {} };
            const mx = modelAgg[modelName];
            mx.total++; if (completed) mx.completed++; if (warranty) mx.warranty++;
            mx.revenue += m.rev || 0; mx.cost += m.cost || 0; mx.margin += m.margin || 0;
            if (days > 0) { mx.daysSum += days; mx.daysCount++; }
            mx.faults[cat] = (mx.faults[cat] || 0) + 1;

            if (!faultAgg[cat]) faultAgg[cat] = { cat, count: 0, revenue: 0 };
            faultAgg[cat].count++; faultAgg[cat].revenue += m.rev || 0;

            if (!deviceFamilyAgg[fam]) deviceFamilyAgg[fam] = { family: fam, total: 0, revenue: 0, cost: 0, margin: 0, warranty: 0, daysSum: 0, daysCount: 0 };
            const df = deviceFamilyAgg[fam];
            df.total++; df.revenue += m.rev || 0; df.cost += m.cost || 0; df.margin += m.margin || 0;
            if (warranty) df.warranty++;
            if (days > 0) { df.daysSum += days; df.daysCount++; }
        });
        const modelRowsAllBI = Object.values(modelAgg).map(x => {
            const entries = Object.entries(x.faults).sort((a, b) => b[1] - a[1]);
            const topFault = entries.length ? faultLabels[entries[0][0]] || entries[0][0] : '-';
            const totalRev = x.revenue;
            return { ...x, avgDays: x.daysCount ? x.daysSum / x.daysCount : 0, warrantyRate: x.total ? (x.warranty / x.total * 100) : 0, marginPct: totalRev > 0 ? x.margin / totalRev * 100 : 0, topFault };
        });
        const modelSort = this._statsModelSort || 'count';
        const modelRowsBI = modelRowsAllBI.slice().sort((a, b) => {
            if (modelSort === 'margin') return b.margin - a.margin;
            if (modelSort === 'revenue') return b.revenue - a.revenue;
            if (modelSort === 'warranty') return b.warrantyRate - a.warrantyRate || b.warranty - a.warranty;
            if (modelSort === 'profitability') return b.marginPct - a.marginPct;
            return b.total - a.total;
        }).slice(0, 15);
        const faultRowsBI = Object.values(faultAgg).sort((a, b) => b.count - a.count).slice(0, 10);
        const faultTotalBI = Object.values(faultAgg).reduce((sum, x) => sum + x.count, 0);
        const deviceFamilyRowsBI = Object.values(deviceFamilyAgg).map(x => ({ ...x, avgDays: x.daysCount ? x.daysSum / x.daysCount : 0, warrantyRate: x.total ? x.warranty / x.total * 100 : 0, avgTicket: x.total ? x.revenue / x.total : 0 })).sort((a, b) => b.total - a.total);
        const problemModelsBI = modelRowsAllBI.filter(x => (x.warranty >= 1 && x.warrantyRate >= 10) || (x.margin < 0)).sort((a, b) => b.warrantyRate - a.warrantyRate || a.margin - b.margin).slice(0, 6);
        const modelSortOptionsHtml = [['count', 'Más reparaciones'], ['revenue', 'Mayor ingreso'], ['margin', 'Mayor margen'], ['profitability', 'Mejor % margen'], ['warranty', 'Más reincidencia']].map(([val, label]) => `<option value="${val}" ${modelSort === val ? 'selected' : ''}>${label}</option>`).join('');

        const modelosHtml = `
            <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px; margin-bottom:20px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
                    <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px;">🔎 RENTABILIDAD POR MARCA / MODELO</div>
                    <select id="stats-model-sort" class="form-input" style="width:auto;min-width:190px;padding:6px 10px;font-size:0.8rem;">${modelSortOptionsHtml}</select>
                </div>
                ${modelRowsBI.length === 0 ? '<div style="font-size:0.85rem;color:var(--text-muted);">Sin reparaciones con este filtro</div>' : `
                <div style="overflow-x:auto;">
                    <table style="width:100%;border-collapse:collapse;font-size:0.82rem;">
                        <thead><tr style="border-bottom:1px solid var(--border-color);color:var(--text-secondary);">
                            <th style="padding:8px;text-align:left;">Modelo</th>
                            <th style="padding:8px;text-align:center;">Rep.</th>
                            <th style="padding:8px;text-align:right;">Ingresos</th>
                            <th style="padding:8px;text-align:right;">Coste</th>
                            <th style="padding:8px;text-align:right;">Margen</th>
                            <th style="padding:8px;text-align:center;">Tiempo</th>
                            <th style="padding:8px;text-align:center;">Garantías</th>
                            <th style="padding:8px;text-align:left;">Avería común</th>
                        </tr></thead>
                        <tbody>
                        ${modelRowsBI.map(m => '<tr style="border-bottom:1px solid rgba(255,255,255,.05);"><td style="padding:8px;font-weight:700;">' + this._esc(m.model) + '</td><td style="padding:8px;text-align:center;">' + m.total + '</td><td style="padding:8px;text-align:right;">' + this.formatCurrency(m.revenue) + '</td><td style="padding:8px;text-align:right;">' + this.formatCurrency(m.cost) + '</td><td style="padding:8px;text-align:right;font-weight:700;color:' + (m.margin >= 0 ? '#39ff14' : '#ff4757') + ';">' + this.formatCurrency(m.margin) + '<div style="font-size:0.68rem;color:var(--text-muted);font-weight:400;">' + m.marginPct.toFixed(0) + '%</div></td><td style="padding:8px;text-align:center;">' + m.avgDays.toFixed(1) + ' d</td><td style="padding:8px;text-align:center;color:' + (m.warrantyRate >= 10 ? '#ff4757' : m.warranty > 0 ? '#ffb300' : 'var(--text-muted)') + ';">' + m.warranty + ' (' + m.warrantyRate.toFixed(0) + '%)</td><td style="padding:8px;">' + this._esc(m.topFault) + '</td></tr>').join('')}
                        </tbody>
                    </table>
                </div>`}
            </div>`;

        const averiasHtml = `
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:20px;margin-bottom:20px;">
                <div style="background:var(--card-bg);border:1px solid var(--border-color);border-radius:10px;padding:16px;">
                    <div style="font-size:0.8rem;font-weight:800;color:var(--text-secondary);letter-spacing:.5px;margin-bottom:12px;">🛠️ AVERÍAS MÁS COMUNES</div>
                    ${faultRowsBI.length === 0 ? '<div style="font-size:0.85rem;color:var(--text-muted);">Sin datos de averías</div>' : faultRowsBI.map(f => { const pct = faultTotalBI ? Math.round(f.count / faultTotalBI * 100) : 0; const color = faultColors[f.cat] || '#00f0ff'; return '<div style="margin-bottom:9px;"><div style="display:flex;justify-content:space-between;font-size:0.8rem;"><span>' + this._esc(faultLabels[f.cat] || f.cat) + '</span><b>' + f.count + ' (' + pct + '%)</b></div><div style="height:6px;background:rgba(148,163,184,.15);border-radius:3px;margin-top:3px;overflow:hidden;"><div style="height:100%;width:' + pct + '%;background:' + color + ';border-radius:3px;"></div></div></div>'; }).join('')}
                </div>
                <div style="background:var(--card-bg);border:1px solid var(--border-color);border-radius:10px;padding:16px;">
                    <div style="font-size:0.8rem;font-weight:800;color:var(--text-secondary);letter-spacing:.5px;margin-bottom:12px;">⚠️ MODELOS A VIGILAR</div>
                    ${problemModelsBI.length === 0 ? '<div style="font-size:0.82rem;color:#39ff14;">✅ Ningún modelo con reincidencia alta ni márgenes negativos</div>' : problemModelsBI.map(m => '<div style="padding:7px 0;border-bottom:1px solid rgba(255,255,255,.05);"><div style="display:flex;justify-content:space-between;font-size:0.82rem;font-weight:700;"><span>' + this._esc(m.model) + '</span><span style="color:#ff4757;">' + (m.warrantyRate >= 10 ? 'Reincidencia ' + m.warrantyRate.toFixed(0) + '%' : 'Margen ' + this.formatCurrency(m.margin)) + '</span></div><div style="font-size:0.72rem;color:var(--text-muted);">' + m.total + ' reparaciones · ' + (m.warranty ? m.warranty + ' garantía(s)' : 'sin garantías') + ' · margen ' + this.formatCurrency(m.margin) + '</div></div>').join('')}
                </div>
            </div>`;

        const tiposHtml = `
            <div style="background:var(--card-bg);border:1px solid var(--border-color);border-radius:10px;padding:16px;margin-bottom:20px;">
                <div style="font-size:0.8rem;font-weight:800;color:var(--text-secondary);letter-spacing:.5px;margin-bottom:12px;">📱 RENTABILIDAD POR TIPO DE DISPOSITIVO</div>
                <div style="overflow-x:auto;">
                    <table style="width:100%;border-collapse:collapse;font-size:0.84rem;">
                        <thead><tr style="border-bottom:1px solid var(--border-color);color:var(--text-secondary);">
                            <th style="padding:8px;text-align:left;">Tipo</th><th style="padding:8px;text-align:center;">Reparaciones</th><th style="padding:8px;text-align:right;">Ingresos</th><th style="padding:8px;text-align:right;">Margen</th><th style="padding:8px;text-align:right;">Ticket medio</th><th style="padding:8px;text-align:center;">Tiempo medio</th><th style="padding:8px;text-align:center;">Garantías</th>
                        </tr></thead>
                        <tbody>
                            ${deviceFamilyRowsBI.length === 0 ? '<tr><td colspan="7" style="padding:12px;text-align:center;color:var(--text-muted);">Sin datos</td></tr>' : deviceFamilyRowsBI.map(d => '<tr style="border-bottom:1px solid rgba(255,255,255,.05);"><td style="padding:8px;font-weight:700;">' + this._esc(d.family) + '</td><td style="padding:8px;text-align:center;">' + d.total + '</td><td style="padding:8px;text-align:right;">' + this.formatCurrency(d.revenue) + '</td><td style="padding:8px;text-align:right;font-weight:700;color:' + (d.margin >= 0 ? '#39ff14' : '#ff4757') + ';">' + this.formatCurrency(d.margin) + '</td><td style="padding:8px;text-align:right;">' + this.formatCurrency(d.avgTicket) + '</td><td style="padding:8px;text-align:center;">' + d.avgDays.toFixed(1) + ' d</td><td style="padding:8px;text-align:center;color:' + (d.warrantyRate >= 10 ? '#ff4757' : 'var(--text-muted)') + ';">' + d.warranty + ' (' + d.warrantyRate.toFixed(0) + '%)</td></tr>').join('')}
                        </tbody>
                    </table>
                </div>
            </div>`;

        const deviceTabs = [
            ['all', 'Todos'], ['movil', 'Móviles'], ['tablet', 'Tablets'],
            ['ordenador', 'Ordenadores'], ['consola', 'Consolas'], ['otro', 'Otros']
        ];
        const deviceTabsHtml = deviceTabs.map(([val, label]) =>
            `<button type="button" class="btn ${(this._statsDeviceFilter || 'all') === val ? 'btn-primary' : 'btn-secondary'}" onclick="window.statsUI && window.statsUI.switchStatsDeviceFilter('${val}')">${label}</button>`
        ).join('');

        const strategicOptions = [
            ['', 'VISIÓN GLOBAL (MODELOS)'], ['pantalla', 'Pantalla'], ['bateria', 'Batería'],
            ['carga', 'Puerto Carga'], ['placa', 'Placa Base'], ['software', 'Software'],
            ['hdmi', 'HDMI'], ['limpieza', 'Limpieza']
        ];
        const strategicOptionsHtml = strategicOptions.map(([val, label]) =>
            `<option value="${val}" ${this._statsStrategicFilter === val ? 'selected' : ''}>${label}</option>`
        ).join('');

        const incomeRanges = [['week', '7 DÍAS'], ['month', '1 MES'], ['year', '1 AÑO'], ['prev_year', 'AÑO ANTERIOR']];
        const incomeRangeOptionsHtml = incomeRanges.map(([val, label]) =>
            `<option value="${val}" ${this._statsIncomeRange === val ? 'selected' : ''}>${label}</option>`
        ).join('');

        const techFilter = this._statsTechFilter || '';
        const techFilterOptionsHtml = '<option value="">Todos los técnicos</option>' + techRowsBI.map(t =>
            `<option value="${this._esc(t.name)}" ${techFilter === t.name ? 'selected' : ''}>${this._esc(t.name)}</option>`
        ).join('');
        const techRowsDisplay = techFilter ? techRowsBI.filter(t => t.name === techFilter) : techRowsBI;
        const statusColors = { recibido: '#ffb300', pendiente: '#ffb300', diagnostico: '#9d00ff', en_proceso: '#00a8ff', en_reparacion: '#00d4ff', reparando: '#00d4ff', listo: '#39ff14', entregado: '#00ff99', garantia: '#ff6d00', cancelado: '#ff1744' };
        const techCardsHtml = techRowsDisplay.length === 0 ? '<div style="padding:16px;text-align:center;color:var(--text-muted);font-size:0.85rem;">Sin técnicos con reparaciones</div>' : techRowsDisplay.map(t => {
            const expanded = this._statsExpandedTechs.has(t.name);
            const activeReps = workQueueBI.filter(r => techKeyOf(r) === t.name);
            const activeHtml = activeReps.length === 0
                ? '<div style="font-size:0.8rem;color:var(--text-muted);padding:8px 0;">Sin tareas activas</div>'
                : activeReps.map(r => {
                    const dev = ((String(r.marca || '') + ' ' + String(r.modelo || '')).trim()) || r.dispositivo || r.problema || 'Reparación';
                    const est = low(r.estado);
                    const color = statusColors[est] || '#94a3b8';
                    const start = n(r.fechaEntrada ?? r.fecha_entrada ?? r.fecha_creacion ?? r.fechaCreacion);
                    const days = start ? Math.max(0, Math.floor((Date.now() - start) / 86400000)) : 0;
                    const daysLabel = days === 0 ? 'Hoy' : days === 1 ? 'Ayer' : ('Hace ' + days + ' días');
                    const client = clientNameBI[String(r.cliente_id ?? r.clienteId)] || 'Cliente';
                    return `<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;margin-top:8px;border:1px solid ${color}44;border-left:4px solid ${color};border-radius:8px;background:rgba(255,255,255,0.025);flex-wrap:wrap;">
                        <div style="flex:1;min-width:170px;">
                            <div style="font-weight:700;font-size:0.86rem;">${this._esc(dev)} <span style="font-size:0.72rem;font-weight:600;color:${color};margin-left:6px;text-transform:uppercase;">${this._esc(r.estado || '')}</span></div>
                            <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:2px;">${this._esc(client)} · ${this._esc(r.problema || r.descripcion || '')}</div>
                        </div>
                        <div style="font-size:0.75rem;color:var(--text-muted);white-space:nowrap;">${daysLabel}</div>
                        <button type="button" class="btn btn-secondary" data-stats-reassign="${this._esc(String(r.id || ''))}" style="white-space:nowrap;padding:6px 12px;">Reasignar</button>
                    </div>`;
                }).join('');
            return `<div class="stats-tech-card" data-tech-card="${this._esc(t.name)}" style="border:1px solid var(--border-color);border-radius:10px;background:rgba(255,255,255,0.02);margin-bottom:10px;overflow:hidden;">
                <button type="button" data-tech-toggle="${this._esc(t.name)}" style="width:100%;display:flex;align-items:center;gap:12px;padding:12px 14px;background:transparent;border:none;cursor:pointer;color:inherit;text-align:left;">
                    <span style="width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;color:var(--cyber-cyan);background:rgba(0,240,255,0.12);border:1px solid rgba(0,240,255,0.25);flex-shrink:0;">${this._esc((t.name || 'T').charAt(0).toUpperCase())}</span>
                    <span style="flex:1;min-width:120px;">
                        <span style="display:block;font-weight:700;font-size:0.9rem;">${this._esc(t.name)}</span>
                        <span style="display:block;font-size:0.74rem;color:var(--text-secondary);margin-top:2px;">${t.total} reparaciones · ${t.completed} completadas · ${t.active} activas</span>
                    </span>
                    <span style="text-align:right;font-size:0.76rem;color:var(--text-secondary);white-space:nowrap;">
                        <span style="display:block;color:${t.active > 0 ? '#ffb300' : '#39ff14'};font-weight:700;">${t.active} ${t.active === 1 ? 'tarea' : 'tareas'}</span>
                        <span style="display:block;">Mano obra: ${this.formatCurrency(t.labor)}</span>
                        <span style="display:block;">Media: ${t.avgDays.toFixed(1)} días</span>
                    </span>
                    <span data-tech-arrow="${this._esc(t.name)}" style="color:var(--cyber-cyan);font-size:0.8rem;flex-shrink:0;">${expanded ? '▲' : '▼'}</span>
                </button>
                <div data-tech-body="${this._esc(t.name)}" style="display:${expanded ? 'block' : 'none'};padding:0 14px 14px;border-top:1px solid var(--border-color);">
                    <div style="display:flex;gap:14px;flex-wrap:wrap;padding:10px 0;font-size:0.78rem;color:var(--text-secondary);">
                        <span>Total: <b style="color:var(--text-primary);">${t.total}</b></span>
                        <span>Completadas: <b style="color:var(--status-completed);">${t.completed}</b></span>
                        <span>Activas: <b style="color:var(--status-pending);">${t.active}</b></span>
                        <span>Facturado: <b style="color:var(--text-primary);">${this.formatCurrency(t.billed)}</b></span>
                        <span>Mano de obra: <b style="color:var(--text-primary);">${this.formatCurrency(t.labor)}</b></span>
                        <span>Tiempo medio: <b style="color:var(--text-primary);">${t.avgDays.toFixed(1)} días</b></span>
                        <span>Éxito: <b style="color:#39ff14;">${t.total ? Math.round(t.completed / t.total * 100) : 0}%</b></span>
                        <span>Garantías: <b style="color:${t.warranty > 0 ? '#ff4757' : '#39ff14'};">${t.warranty || 0}</b></span>
                    </div>
                    ${activeHtml}
                </div>
            </div>`;
        }).join('');
        // ── HTML Rentabilidad / Presupuestos / Cuellos de botella ──
        const rentabilidadHtml = `
            <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px;">
                <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px; margin-bottom:12px;">💶 RENTABILIDAD REAL</div>
                <div style="display:grid; grid-template-columns:repeat(2,1fr); gap:10px; margin-bottom:12px;">
                    <div style="background:rgba(0,240,255,.06); border:1px solid rgba(0,240,255,.25); border-radius:8px; padding:10px;">
                        <div style="font-size:0.68rem; color:var(--text-muted);">INGRESOS BASE</div>
                        <div style="font-size:1.2rem; font-weight:800;">${this.formatCurrency(totalInvRev)}</div>
                    </div>
                    <div style="background:rgba(255,0,85,.06); border:1px solid rgba(255,0,85,.25); border-radius:8px; padding:10px;">
                        <div style="font-size:0.68rem; color:var(--text-muted);">COSTE REPUESTOS</div>
                        <div style="font-size:1.2rem; font-weight:800; color:#ff4757;">${this.formatCurrency(totalInvCost)}</div>
                    </div>
                    <div style="background:rgba(57,255,20,.06); border:1px solid rgba(57,255,20,.25); border-radius:8px; padding:10px;">
                        <div style="font-size:0.68rem; color:var(--text-muted);">MARGEN BRUTO</div>
                        <div style="font-size:1.2rem; font-weight:800; color:${totalInvMargin >= 0 ? '#39ff14' : '#ff4757'};">${this.formatCurrency(totalInvMargin)}</div>
                    </div>
                    <div style="background:rgba(157,0,255,.06); border:1px solid rgba(157,0,255,.25); border-radius:8px; padding:10px;">
                        <div style="font-size:0.68rem; color:var(--text-muted);">MARGEN MEDIO / %</div>
                        <div style="font-size:1.2rem; font-weight:800;">${this.formatCurrency(avgRepairMargin)} · ${invMarginPct.toFixed(1)}%</div>
                    </div>
                </div>
                <div style="font-size:0.78rem; color:var(--text-secondary); margin-bottom:8px;">Facturas con pérdidas: <b style="color:${lossInvoiceCount ? '#ff4757' : '#39ff14'};">${lossInvoiceCount}</b> · Reparaciones en pérdidas: <b style="color:${lossRepairs.length ? '#ff4757' : '#39ff14'};">${lossRepairs.length}</b></div>
                ${lossRepairs.length ? '<div style="font-size:0.72rem;color:var(--text-muted);margin:6px 0 4px;">Reparaciones con margen negativo (coste piezas > ingreso):</div>' + lossRepairs.slice(0, 5).map(x => '<div style="display:flex;justify-content:space-between;gap:8px;font-size:0.78rem;padding:4px 0;border-bottom:1px solid rgba(255,255,255,.05);"><span>' + this._esc(x.name) + ' · ' + this._esc(x.client) + '</span><b style="color:#ff4757;white-space:nowrap;">' + this.formatCurrency(x.margin) + '</b></div>').join('') : '<div style="font-size:0.78rem;color:#39ff14;">✅ Ninguna reparación en pérdidas</div>'}
                <div style="font-size:0.68rem; color:var(--text-muted); margin-top:8px;">Coste de repuestos calculado desde facturas/almacén; no incluye coste de mano de obra.</div>
            </div>`;
        const presupuestosHtml = `
            <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px;">
                <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px; margin-bottom:12px;">📋 PRESUPUESTOS Y CONVERSIÓN</div>
                <div style="display:grid; grid-template-columns:repeat(2,1fr); gap:10px; margin-bottom:12px;">
                    <div style="background:rgba(0,240,255,.06); border:1px solid rgba(0,240,255,.25); border-radius:8px; padding:10px;">
                        <div style="font-size:0.68rem; color:var(--text-muted);">CONVERSIÓN</div>
                        <div style="font-size:1.2rem; font-weight:800; color:#00f0ff;">${bConversion.toFixed(1)}%</div>
                    </div>
                    <div style="background:rgba(255,184,0,.06); border:1px solid rgba(255,184,0,.25); border-radius:8px; padding:10px;">
                        <div style="font-size:0.68rem; color:var(--text-muted);">IMPORTE APROBADO</div>
                        <div style="font-size:1.2rem; font-weight:800; color:#ffb300;">${this.formatCurrency(bApprovedValue)}</div>
                    </div>
                    <div style="background:rgba(57,255,20,.06); border:1px solid rgba(57,255,20,.25); border-radius:8px; padding:10px;">
                        <div style="font-size:0.68rem; color:var(--text-muted);">PRESUPUESTO MEDIO</div>
                        <div style="font-size:1.2rem; font-weight:800;">${this.formatCurrency(bAvgTicket)}</div>
                    </div>
                    <div style="background:rgba(148,163,184,.08); border:1px solid var(--border-color); border-radius:8px; padding:10px;">
                        <div style="font-size:0.68rem; color:var(--text-muted);">TIEMPO DECISIÓN</div>
                        <div style="font-size:1.2rem; font-weight:800;">${bAvgDecision.toFixed(1)} días</div>
                    </div>
                </div>
                ${[['pendiente','Pendientes','#ffb300',bCounts.pendiente],['aprobado','Aprobados','#39ff14',bCounts.aprobado],['convertido','Convertidos','#00f0ff',bCounts.convertido],['rechazado','Rechazados','#ff4757',bCounts.rechazado]].map(([key,label,color,count]) => {
                    const pct = bCounts.total ? Math.round(count / bCounts.total * 100) : 0;
                    return '<div style="margin-bottom:7px;"><div style="display:flex;justify-content:space-between;font-size:0.78rem;"><span>' + label + '</span><b style="color:' + color + ';">' + count + ' (' + pct + '%)</b></div><div style="height:5px;background:rgba(148,163,184,.15);border-radius:3px;margin-top:3px;overflow:hidden;"><div style="height:100%;width:' + pct + '%;background:' + color + ';border-radius:3px;"></div></div></div>';
                }).join('')}
                <div style="font-size:0.7rem;color:var(--text-muted);margin-top:8px;">Total presupuestos: ${bCounts.total} · Valor total: ${this.formatCurrency(bTotalValue)} · Rechazado: ${this.formatCurrency(bRejectedValue)}</div>
            </div>`;
        const stateLabelMap = { recibido: 'Recibido', pendiente: 'Pendiente', diagnostico: 'Diagnóstico', en_proceso: 'En proceso', en_reparacion: 'Reparando', reparando: 'Reparando', listo: 'Listo', garantia: 'Garantía' };
        const cuellosHtml = `
            <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px; margin-bottom:20px;">
                <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px; margin-bottom:12px;">⏱️ TIEMPOS Y CUELLOS DE BOTELLA</div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:10px; margin-bottom:14px;">
                    <div style="background:rgba(0,240,255,.06);border:1px solid rgba(0,240,255,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">REPARACIONES ACTIVAS</div><div style="font-size:1.3rem;font-weight:800;">${activeRepairsBI.length}</div></div>
                    <div style="background:rgba(255,184,0,.06);border:1px solid rgba(255,184,0,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">TIEMPO MEDIO EN ESTADO</div><div style="font-size:1.3rem;font-weight:800;color:#ffb300;">${avgActiveAgeBI.toFixed(1)} días</div></div>
                    <div style="background:rgba(255,71,87,.06);border:1px solid rgba(255,71,87,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">FUERA DE PLAZO</div><div style="font-size:1.3rem;font-weight:800;color:${overdueRepairsBI.length ? '#ff4757' : '#39ff14'};">${overdueRepairsBI.length}</div></div>
                    <div style="background:rgba(157,0,255,.06);border:1px solid rgba(157,0,255,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">PARADAS &gt; 7 DÍAS</div><div style="font-size:1.3rem;font-weight:800;color:${stuckRepairsBI.length ? '#ff4757' : '#39ff14'};">${stuckRepairsBI.length}</div></div>
                </div>
                <div style="display:grid; grid-template-columns:1fr 1.3fr; gap:16px;" class="stats-bottleneck-grid">
                    <div>
                        <div style="font-size:0.76rem;color:var(--text-secondary);margin-bottom:6px;">Reparaciones por estado actual</div>
                        ${Object.keys(stateStatsBI).length === 0 ? '<div style="font-size:0.8rem;color:var(--text-muted);">Sin reparaciones activas</div>' : Object.entries(stateStatsBI).sort((a,b)=>b[1].count-a[1].count).map(([st,x]) => '<div style="display:flex;justify-content:space-between;font-size:0.8rem;padding:5px 0;border-bottom:1px solid rgba(255,255,255,.05);"><span>' + (stateLabelMap[st] || st) + '</span><span><b>' + x.count + '</b> · ' + (x.count ? (x.sumAge / x.count).toFixed(1) : '0') + ' días</span></div>').join('')}
                    </div>
                    <div>
                        <div style="font-size:0.76rem;color:var(--text-secondary);margin-bottom:6px;">Reparaciones activas más antiguas</div>
                        ${oldestActiveBI.length === 0 ? '<div style="font-size:0.8rem;color:var(--text-muted);">Sin reparaciones activas</div>' : oldestActiveBI.map(({r,age}) => {
                            const dev = ((String(r.marca || '') + ' ' + String(r.modelo || '')).trim()) || r.dispositivo || 'Reparación';
                            const client = clientNameBI[String(r.cliente_id ?? r.clienteId)] || 'Cliente';
                            return '<div style="display:flex;justify-content:space-between;gap:8px;font-size:0.78rem;padding:5px 0;border-bottom:1px solid rgba(255,255,255,.05);"><span>' + this._esc(dev) + ' · ' + this._esc(client) + ' · <span style="color:var(--text-muted);">' + this._esc(r.estado || '') + '</span></span><b style="color:' + (age > 7 ? '#ff4757' : '#ffb300') + ';white-space:nowrap;">' + age.toFixed(1) + ' d</b></div>';
                        }).join('')}
                    </div>
                </div>
            </div>`;
        const warrantyModelsHtml = topWarrantyModelsBI.length ? '<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border-color);"><div style="font-size:0.74rem;font-weight:700;color:var(--text-secondary);margin-bottom:6px;">Reincidencia por modelo</div>' + topWarrantyModelsBI.map(m => '<div style="display:flex;justify-content:space-between;font-size:0.78rem;padding:4px 0;border-bottom:1px solid rgba(255,255,255,.05);"><span>' + this._esc(m.name) + '</span><b style="color:#ff4757;">' + m.warranty + ' garantía(s) · ' + m.rate.toFixed(0) + '%</b></div>').join('') + '</div>' : '';

        const inventarioHtml = `
            <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px;">
                <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px; margin-bottom:12px;">📦 INVENTARIO Y STOCK</div>
                <div style="display:grid; grid-template-columns:repeat(2,1fr); gap:10px; margin-bottom:12px;">
                    <div style="background:rgba(0,240,255,.06);border:1px solid rgba(0,240,255,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">VALOR DEL STOCK</div><div style="font-size:1.2rem;font-weight:800;">${this.formatCurrency(stockValueBI)}</div></div>
                    <div style="background:rgba(255,0,85,.06);border:1px solid rgba(255,0,85,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">STOCK MUERTO (90D)</div><div style="font-size:1.2rem;font-weight:800;color:${deadStockListBI.length ? '#ff4757' : '#39ff14'};">${this.formatCurrency(deadStockValueBI)} · ${productRowsBI.filter(x => x.dead && x.stock > 0).length} refs</div></div>
                    <div style="background:rgba(255,184,0,.06);border:1px solid rgba(255,184,0,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">REFERENCIAS ACTIVAS</div><div style="font-size:1.2rem;font-weight:800;">${productRowsBI.length} · ${lowStockCountBI} bajo mínimo</div></div>
                    <div style="background:rgba(57,255,20,.06);border:1px solid rgba(57,255,20,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">ROTACIÓN 30D</div><div style="font-size:1.2rem;font-weight:800;">${rotation30BI.toFixed(2)}x</div></div>
                </div>
                <div style="font-size:0.76rem;color:var(--text-secondary);margin-bottom:4px;">Productos con más margen (30 días)</div>
                ${topMarginProductsBI.length === 0 ? '<div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:8px;">Sin ventas en los últimos 30 días</div>' : topMarginProductsBI.map(p => '<div style="display:flex;justify-content:space-between;font-size:0.78rem;padding:4px 0;border-bottom:1px solid rgba(255,255,255,.05);"><span>' + this._esc(p.name) + ' · ' + p.sales.qty30 + ' uds</span><b style="color:#39ff14;white-space:nowrap;">' + this.formatCurrency(p.marginTotal30) + '</b></div>').join('')}
                ${deadStockListBI.length ? '<div style="font-size:0.76rem;color:var(--text-secondary);margin:10px 0 4px;">Stock muerto sin ventas en 90 días</div>' + deadStockListBI.map(p => '<div style="display:flex;justify-content:space-between;font-size:0.78rem;padding:4px 0;border-bottom:1px solid rgba(255,255,255,.05);"><span>' + this._esc(p.name) + ' · ' + p.stock + ' uds</span><b style="color:#ff4757;white-space:nowrap;">' + this.formatCurrency(p.value) + '</b></div>').join('') : ''}
                <div style="font-size:0.7rem;color:var(--text-muted);margin-top:10px;">Proveedores: ${providerCountBI}${topProvidersBI.length ? ' · Mayor stock: ' + this._esc(topProvidersBI[0].name) + ' (' + this.formatCurrency(topProvidersBI[0].value) + ')' : ''}</div>
            </div>`;
        const clientesHtml = `
            <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px;">
                <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px; margin-bottom:12px;">👥 CLIENTES Y FIDELIZACIÓN</div>
                <div style="display:grid; grid-template-columns:repeat(2,1fr); gap:10px; margin-bottom:12px;">
                    <div style="background:rgba(0,240,255,.06);border:1px solid rgba(0,240,255,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">CLIENTES TOTALES</div><div style="font-size:1.2rem;font-weight:800;">${allClientsList.length}</div><div style="font-size:0.66rem;color:var(--text-muted);">+${newClients30BI} nuevos (30d)</div></div>
                    <div style="background:rgba(57,255,20,.06);border:1px solid rgba(57,255,20,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">LTV MEDIO</div><div style="font-size:1.2rem;font-weight:800;">${this.formatCurrency(ltvAvgBI)}</div></div>
                    <div style="background:rgba(157,0,255,.06);border:1px solid rgba(157,0,255,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">RECURRENTES</div><div style="font-size:1.2rem;font-weight:800;">${recurringClientsBI}</div></div>
                    <div style="background:rgba(255,184,0,.06);border:1px solid rgba(255,184,0,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">INACTIVOS &gt; 180D</div><div style="font-size:1.2rem;font-weight:800;color:${inactiveClientsBI.length ? '#ffb300' : '#39ff14'};">${inactiveClientsBI.length}</div></div>
                </div>
                <div style="font-size:0.76rem;color:var(--text-secondary);margin-bottom:4px;">Top clientes por gasto</div>
                ${topClientsBI.length === 0 ? '<div style="font-size:0.78rem;color:var(--text-muted);">Sin actividad de clientes</div>' : topClientsBI.map(c => '<div style="display:flex;justify-content:space-between;font-size:0.78rem;padding:4px 0;border-bottom:1px solid rgba(255,255,255,.05);"><span>' + this._esc(c.name) + '</span><b style="color:#39ff14;white-space:nowrap;">' + this.formatCurrency(c.spent) + '</b></div>').join('')}
            </div>`;
        const goalPct = (val, goal) => goal > 0 ? Math.min(100, Math.max(0, val / goal * 100)) : 0;
        const objsBar = (label, val, goal, color, money = false) => {
            const numVal = Number(val) || 0, numGoal = Number(goal) || 0;
            const rawPct = numGoal > 0 ? (numVal / numGoal * 100) : 0;
            const barPct = Math.min(100, Math.max(0, rawPct));
            const fmt = (x) => money ? this.formatCurrency(x) : String(x);
            return '<div style="margin-bottom:10px;"><div style="display:flex;justify-content:space-between;font-size:0.82rem;"><span>' + label + '</span><b style="color:' + color + ';">' + (numGoal > 0 ? rawPct.toFixed(0) + '%' : 'Sin meta') + '</b></div><div style="height:7px;background:rgba(148,163,184,.15);border-radius:4px;margin-top:4px;overflow:hidden;"><div style="height:100%;width:' + barPct + '%;background:' + color + ';border-radius:4px;"></div></div><div style="font-size:0.72rem;color:var(--text-muted);margin-top:3px;">Actual: ' + fmt(numVal) + ' · Meta: ' + fmt(numGoal) + '</div></div>';
        };
        const objetivosHtml = `
            <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px; margin-bottom:20px;">
                <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px; margin-bottom:12px;">🎯 OBJETIVOS DEL MES</div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(230px,1fr)); gap:16px;">
                    <div>
                        ${objsBar('Ventas del mes', monthSalesBI, goals.sales || 0, '#00f0ff', true)}
                        <label style="font-size:0.74rem;color:var(--text-muted);">Meta ventas (€)</label>
                        <input type="number" id="goal-sales-input" class="form-input" value="${Number(goals.sales) || 0}" min="0" step="10" style="width:100%;margin-top:4px;">
                    </div>
                    <div>
                        ${objsBar('Reparaciones del mes', monthRepairsBI, goals.repairs || 0, '#ffb300')}
                        <label style="font-size:0.74rem;color:var(--text-muted);">Meta reparaciones</label>
                        <input type="number" id="goal-repairs-input" class="form-input" value="${Number(goals.repairs) || 0}" min="0" step="1" style="width:100%;margin-top:4px;">
                    </div>
                    <div>
                        ${objsBar('Beneficio del mes', monthProfitBI, goals.profit || 0, '#39ff14', true)}
                        <label style="font-size:0.74rem;color:var(--text-muted);">Meta beneficio (€)</label>
                        <input type="number" id="goal-profit-input" class="form-input" value="${Number(goals.profit) || 0}" min="0" step="10" style="width:100%;margin-top:4px;">
                    </div>
                </div>
                <div style="text-align:right;margin-top:12px;">
                    <button type="button" id="btn-stats-save-goals" class="btn btn-primary" style="padding:8px 16px;">Guardar metas</button>
                </div>
            </div>`;
        const sucursalesHtml = showBranchesBI ? `
            <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px; margin-bottom:20px;">
                <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px; margin-bottom:12px;">🏢 COMPARATIVA POR SUCURSAL</div>
                <div style="overflow-x:auto;">
                    <table style="width:100%; border-collapse:collapse; font-size:0.84rem;">
                        <thead><tr style="border-bottom:1px solid var(--border-color); color:var(--text-secondary);">
                            <th style="padding:8px; text-align:left;">Sucursal</th><th style="padding:8px; text-align:center;">Reparaciones</th><th style="padding:8px; text-align:right;">Ingresos</th><th style="padding:8px; text-align:right;">Gastos</th><th style="padding:8px; text-align:right;">Beneficio</th><th style="padding:8px; text-align:right;">Ticket medio</th>
                        </tr></thead>
                        <tbody>
                            ${branchRowsBI.map(b => '<tr style="border-bottom:1px solid rgba(255,255,255,.05);"><td style="padding:8px;font-weight:700;">' + this._esc(b.name) + '</td><td style="padding:8px;text-align:center;">' + b.repairs + '</td><td style="padding:8px;text-align:right;">' + this.formatCurrency(b.revenue) + '</td><td style="padding:8px;text-align:right;">' + this.formatCurrency(b.expenses) + '</td><td style="padding:8px;text-align:right;font-weight:700;color:' + ((b.revenue - b.expenses) >= 0 ? '#39ff14' : '#ff4757') + ';">' + this.formatCurrency(b.revenue - b.expenses) + '</td><td style="padding:8px;text-align:right;">' + this.formatCurrency(b.invoices ? b.revenue / b.invoices : 0) + '</td></tr>').join('')}
                        </tbody>
                    </table>
                </div>
            </div>` : '';
        const cajaHtml = `
            <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px; margin-bottom:20px;">
                <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px; margin-bottom:12px;">💰 CAJA Y TPV</div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:10px;">
                    <div style="background:rgba(0,240,255,.06);border:1px solid rgba(0,240,255,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">SESIONES CERRADAS</div><div style="font-size:1.2rem;font-weight:800;">${closedSessionsBI.length}</div></div>
                    <div style="background:rgba(255,184,0,.06);border:1px solid rgba(255,184,0,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">DESCUADRE TOTAL</div><div style="font-size:1.2rem;font-weight:800;color:${Math.abs(cashDiffTotalBI) > 0.01 ? '#ffb300' : '#39ff14'};">${this.formatCurrency(cashDiffTotalBI)}</div></div>
                    <div style="background:rgba(255,71,87,.06);border:1px solid rgba(255,71,87,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">ARQUEOS CON DIFERENCIA</div><div style="font-size:1.2rem;font-weight:800;color:${cashDiffCountBI ? '#ff4757' : '#39ff14'};">${cashDiffCountBI}</div></div>
                    <div style="background:rgba(157,0,255,.06);border:1px solid rgba(157,0,255,.25);border-radius:8px;padding:10px;"><div style="font-size:0.68rem;color:var(--text-muted);">RECTIFICATIVAS / DEVOLUCIONES</div><div style="font-size:1.2rem;font-weight:800;">${rectificativasBI.length}</div></div>
                </div>
            </div>`;

        const reassignTechOptionsHtml = users.map(u => `<option value="${this._esc(String(u.id || ''))}">${this._esc(u.nombre || u.name || 'Técnico')}</option>`).join('') || '<option value="">Sin técnicos disponibles</option>';

        container.innerHTML = `
            <header class="content-header" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                <h1 class="page-title">📊 Estadísticas y Reportes</h1>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button id="btn-report-pdf" class="btn btn-secondary btn-sm">📄 Exportar PDF</button>
                    <button id="btn-report-xlsx" class="btn btn-secondary btn-sm">📊 Exportar Excel</button>
                    <button id="btn-report-business" class="btn btn-secondary btn-sm">📈 Informe Empresarial PDF</button>
                </div>
            </header>
            <div class="content-body" style="padding: var(--spacing-lg);">

                <div style="display:flex; gap:8px; margin-bottom:16px; border-bottom:1px solid var(--border-color); padding-bottom:10px;">
                    <button type="button" class="btn btn-primary" id="stats-tab-btn-stats" onclick="window.statsUI && window.statsUI.switchStatsTab('stats')">Estadísticas</button>
                    <button type="button" class="btn btn-secondary" id="stats-tab-btn-insights" onclick="window.statsUI && window.statsUI.switchStatsTab('insights')">Insights</button>
                </div>

                <div id="stats-tab-panel-stats">
                <!-- Filtro por tipo de dispositivo (paridad Android) -->
                <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:18px;">
                    ${deviceTabsHtml}
                </div>

                <!-- INFORME DE RENDIMIENTO (paridad Android ReportsScreen) -->
                <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:8px; padding:14px 16px; margin-bottom:20px;">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <label style="font-size:0.85rem; color:var(--text-secondary);">Período:</label>
                        <select id="report-range-select" class="form-input" style="width:auto; height:32px; padding:2px 8px; font-size:0.85rem;">
                            <option value="DAY">Hoy</option>
                            <option value="WEEK">Esta Semana</option>
                            <option value="MONTH" selected>Este Mes</option>
                            <option value="YEAR">Este Año</option>
                            <option value="CUSTOM">Personalizado</option>
                        </select>
                        <span id="report-custom-range" style="display:none; align-items:center; gap:6px;">
                            <input type="date" id="report-custom-start" class="form-input" style="width:auto; height:32px; padding:2px 6px; font-size:0.82rem;">
                            <span style="color:var(--text-muted);">—</span>
                            <input type="date" id="report-custom-end" class="form-input" style="width:auto; height:32px; padding:2px 6px; font-size:0.82rem;">
                        </span>
                        <button id="btn-report-refresh" class="btn btn-secondary btn-sm">🔄 Actualizar</button>
                        <span id="report-range-label" style="margin-left:auto; font-size:0.8rem; color:var(--text-muted);"></span>
                    </div>
                    <div id="report-summary-container" style="margin-top:14px;">
                        <div style="padding:10px; color:var(--text-muted); font-size:0.85rem;">Calculando informe...</div>
                    </div>
                </div>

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

                <!-- SALUD FINANCIERA Y RENTABILIDAD (paridad Android) -->
                <div style="background:var(--card-bg); border:1px solid ${healthBI.color}55; border-left:4px solid ${healthBI.color}; border-radius:10px; padding:16px 18px; margin-bottom:20px;">
                    <div style="display:flex; align-items:center; gap:10px; margin-bottom:6px;">
                        <span style="font-size:1.4rem;">${healthBI.icon}</span>
                        <div>
                            <div style="font-size:0.78rem; color:var(--text-muted); font-weight:700; letter-spacing:.5px;">SALUD FINANCIERA DEL NEGOCIO</div>
                            <div style="font-size:1.25rem; font-weight:800; color:${healthBI.color};">${healthBI.title}</div>
                            <div style="font-size:0.85rem; color:var(--text-secondary);">${healthBI.trend}</div>
                        </div>
                    </div>
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px,1fr)); gap:10px; margin-top:12px;">
                        <div style="background:rgba(0,255,153,.08); border:1px solid rgba(0,255,153,.25); border-radius:8px; padding:12px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; min-height:58px; box-sizing:border-box;"><div style="font-size:0.86rem; font-weight:700; color:var(--text-secondary); letter-spacing:.3px; line-height:1.2;">BENEFICIO NETO</div><div style="font-size:1.45rem; font-weight:800; color:#39ff14; text-align:right; white-space:nowrap; line-height:1.1;">${this.formatCurrency(netProfitBI)}</div></div>
                        <div style="background:rgba(0,240,255,.08); border:1px solid rgba(0,240,255,.25); border-radius:8px; padding:12px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; min-height:58px; box-sizing:border-box;"><div style="font-size:0.86rem; font-weight:700; color:var(--text-secondary); letter-spacing:.3px; line-height:1.2;">MARGEN REAL</div><div style="font-size:1.45rem; font-weight:800; color:#00f0ff; text-align:right; white-space:nowrap; line-height:1.1;">${profitMarginBI.toFixed(1)}%</div></div>
                        <div style="background:rgba(255,214,0,.08); border:1px solid rgba(255,214,0,.25); border-radius:8px; padding:12px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; min-height:58px; box-sizing:border-box;"><div style="font-size:0.86rem; font-weight:700; color:var(--text-secondary); letter-spacing:.3px; line-height:1.2;">INGRESOS TALLER / SERVICIOS</div><div style="font-size:1.45rem; font-weight:800; color:#ffd600; text-align:right; white-space:nowrap; line-height:1.1;">${this.formatCurrency(servicesRevenue)}</div></div>
                        <div style="background:rgba(255,23,68,.08); border:1px solid rgba(255,23,68,.25); border-radius:8px; padding:12px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; min-height:58px; box-sizing:border-box;"><div style="font-size:0.86rem; font-weight:700; color:var(--text-secondary); letter-spacing:.3px; line-height:1.2;">VENTAS MOSTRADOR / TPV</div><div style="font-size:1.45rem; font-weight:800; color:#ff1744; text-align:right; white-space:nowrap; line-height:1.1;">${this.formatCurrency(salesRevenue)}</div></div>
                    </div>
                </div>

                <!-- TIEMPO MEDIO Y MÉTODOS DE PAGO -->
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-bottom:20px;">
                    <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:8px; padding:15px;">
                        <div style="font-size:0.8rem; font-weight:700; color:var(--text-secondary); margin-bottom:10px;">⏳ TIEMPO MEDIO DE REPARACIÓN</div>
                        <div style="font-size:2rem; font-weight:800; line-height:1.1;">${avgTurnaroundBI.toFixed(1)} <span style="font-size:0.9rem; color:var(--text-muted);">días</span></div>
                        <div style="font-size:0.78rem; color:var(--text-muted); margin-top:4px;">${completedTurnaround.length} reparaciones completadas con fecha</div>
                    </div>
                    <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:8px; padding:15px;">
                        <div style="font-size:0.8rem; font-weight:700; color:var(--text-secondary); margin-bottom:10px;">💳 MÉTODOS DE PAGO</div>
                        ${(() => {
                            const totalPay = Object.values(paymentMap).reduce((a, b) => a + b, 0);
                            const cols = { Efectivo: '#39ff14', Tarjeta: '#00f0ff', Bizum: '#ffd600', Transferencia: '#ff1744', Otros: '#94a3b8' };
                            return Object.entries(paymentMap).map(([m, v]) => {
                                const p = totalPay > 0 ? (v / totalPay) * 100 : 0;
                                return '<div style="margin-bottom:8px;"><div style="display:flex; justify-content:space-between; font-size:0.82rem;"><span>' + m + '</span><strong>' + this.formatCurrency(v) + ' (' + p.toFixed(0) + '%)</strong></div><div style="height:6px; background:rgba(148,163,184,.15); border-radius:3px; margin-top:3px; overflow:hidden;"><div style="height:100%; width:' + p.toFixed(0) + '%; background:' + (cols[m] || '#94a3b8') + '; border-radius:3px;"></div></div></div>';
                            }).join('');
                        })()}
                    </div>
                </div>

                <!-- RENTABILIDAD REAL + PRESUPUESTOS -->
                <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(340px,1fr)); gap:20px; margin-bottom:20px;">
                    ${rentabilidadHtml}
                    ${presupuestosHtml}
                </div>

                ${cuellosHtml}

                <!-- TRAZABILIDAD Y CALIDAD (paridad Android) -->
                <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:8px; padding:15px; margin-bottom:20px;">
                    <div style="font-size:0.8rem; font-weight:700; color:var(--text-secondary); margin-bottom:12px;">🛡️ TRAZABILIDAD Y CALIDAD</div>
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px,1fr)); gap:10px;">
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">GARANTÍAS ACTIVAS</div><div style="font-size:1.15rem; font-weight:800; color:#00ff99;">${activeWarrantiesBI} equipos</div></div>
                        <div style="background:rgba(255,255,255,.03); border:1px solid ${warrantyRatioBI > 0.05 ? 'rgba(255,23,68,.45)' : 'var(--border-color)'}; border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">TASA DE REENTRADA</div><div style="font-size:1.15rem; font-weight:800; color:${warrantyRatioBI > 0.05 ? '#ff1744' : '#00ff99'};">${(warrantyRatioBI * 100).toFixed(1)}%</div>${warrantyRatioBI > 0.05 ? '<div style="font-size:0.62rem;font-weight:800;color:#ff1744;letter-spacing:.5px;margin-top:2px;">⚠ ALERTA CALIDAD</div>' : ''}</div>
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">REPARACIONES EN GARANTÍA</div><div style="font-size:1.15rem; font-weight:800;">${warrantyRepairsBI}</div></div>
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">PIEZAS POR REPARACIÓN</div><div style="font-size:1.15rem; font-weight:800;">${avgPartsPerRepairBI.toFixed(1)} uds</div></div>
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">VENTA CRUZADA</div><div style="font-size:1.15rem; font-weight:800;">${(crossSalesRatioBI * 100).toFixed(0)}% clientes</div></div>
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">TICKET MEDIO</div><div style="font-size:1.15rem; font-weight:800;">${this.formatCurrency(avgTicketBI)}</div></div>
                        <div style="background:rgba(255,0,85,.06); border:1px solid rgba(255,0,85,.25); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">COSTE GARANTÍAS</div><div style="font-size:1.15rem; font-weight:800; color:${warrantyCostBI > 0 ? '#ff4757' : '#39ff14'};">${this.formatCurrency(warrantyCostBI)}</div></div>
                    </div>
                    ${warrantyModelsHtml}
                </div>

                <!-- ANÁLISIS ESTRATÉGICO (paridad Android) -->
                <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px; margin-bottom:20px;">
                    <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px; margin-bottom:12px;">📊 ANÁLISIS ESTRATÉGICO</div>
                    <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-bottom:14px;">
                        <label style="font-size:0.82rem; color:var(--text-secondary);">¿Qué quieres analizar?</label>
                        <select id="stats-strategic-filter" class="form-input" style="flex:1; min-width:200px; max-width:360px;">
                            ${strategicOptionsHtml}
                        </select>
                    </div>
                    <div style="position:relative; height:240px;">
                        <canvas id="stats-chart-status"></canvas>
                        <div id="stats-strategic-empty" style="display:none; position:absolute; inset:0; align-items:center; justify-content:center; color:var(--text-muted); font-size:0.88rem;">Sin datos para este filtro</div>
                        <div id="stats-strategic-total" style="position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); text-align:center; pointer-events:none; display:none;">
                            <div id="stats-strategic-total-num" style="font-size:1.25rem; font-weight:800; color:var(--text-primary);"></div>
                            <div style="font-size:0.62rem; color:var(--text-muted); letter-spacing:.6px;">TOTAL PERÍODO</div>
                        </div>
                    </div>
                </div>

                <!-- FLUJO DE INGRESOS (paridad Android) -->
                <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px; margin-bottom:20px;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; margin-bottom:10px;">
                        <div>
                            <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px;">📈 FLUJO DE INGRESOS</div>
                            <div style="font-size:0.72rem; color:var(--text-muted); margin-top:2px;">Facturas y otros ingresos</div>
                        </div>
                        <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
                            <select id="stats-income-range" class="form-input" style="width:auto; min-width:140px; padding:6px 10px; font-size:0.82rem;">
                                ${incomeRangeOptionsHtml}
                            </select>
                            <div style="text-align:right;">
                                <div id="stats-income-total" style="font-size:1.25rem; font-weight:800; color:var(--text-primary);">0,00 €</div>
                                <div style="font-size:0.62rem; color:var(--text-muted); letter-spacing:.6px;">TOTAL PERÍODO</div>
                            </div>
                        </div>
                    </div>
                    <div style="position:relative; height:230px;"><canvas id="stats-chart-revenue"></canvas></div>
                    <div style="text-align:center; margin-top:10px;">
                        <button type="button" id="btn-stats-income-details" class="btn btn-secondary" style="padding:6px 14px; font-size:0.78rem;">+ DETALLES</button>
                    </div>
                    <div id="stats-income-details" style="display:none; margin-top:10px; border-top:1px solid var(--border-color); padding-top:10px; max-height:260px; overflow-y:auto;"></div>
                </div>

                <!-- RENDIMIENTO DEL EQUIPO (paridad Android) -->
                <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:10px; padding:16px; margin-bottom:20px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:12px;">
                        <div style="font-size:0.8rem; font-weight:800; color:var(--text-secondary); letter-spacing:.5px;">👥 RENDIMIENTO DEL EQUIPO</div>
                        <select id="filter-stats-tecnico" class="form-input" style="width:auto; min-width:190px; padding:6px 10px; font-size:0.82rem;">
                            ${techFilterOptionsHtml}
                        </select>
                    </div>
                    ${techCardsHtml}
                </div>

                ${modelosHtml}
                ${averiasHtml}
                ${tiposHtml}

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

                <!-- Top devices + inventory summary -->
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-bottom:20px;">
                    <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:8px; padding:15px;">
                        <h3 style="margin:0 0 10px; font-size:0.95rem;">Top dispositivos / modelos</h3>
                        ${topDevicesBI.length === 0 ? '<p style="color:var(--text-muted); font-size:0.85rem;">Sin datos</p>' : '<div style="overflow-x:auto;"><table style="width:100%; border-collapse:collapse; font-size:0.86rem;"><thead><tr style="border-bottom:1px solid var(--border-color);"><th style="padding:6px; text-align:left;">Modelo</th><th style="padding:6px; text-align:center;">Reparaciones</th><th style="padding:6px; text-align:right;">Importe</th></tr></thead><tbody>' + topDevicesBI.map(d => '<tr style="border-bottom:1px solid var(--border-color);"><td style="padding:6px;">' + this._esc(d.name) + '</td><td style="padding:6px; text-align:center;">' + d.count + '</td><td style="padding:6px; text-align:right;">' + this.formatCurrency(d.amount) + '</td></tr>').join('') + '</tbody></table></div>'}
                    </div>
                    <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:8px; padding:15px;">
                        <h3 style="margin:0 0 10px; font-size:0.95rem;">Resumen de inventario</h3>
                        <p style="color:var(--text-muted); font-size:0.85rem;">${products.length} productos en inventario. ${products.filter(p => p.type !== 'service' && (parseInt(p.stock ?? p.cantidad)||0) <= (parseInt(p.minStock ?? p.stock_minimo)||2)).length} bajo mínimos.</p>
                    </div>
                </div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(340px,1fr)); gap:20px; margin-bottom:20px;">
                    ${inventarioHtml}
                    ${clientesHtml}
                </div>
                ${objetivosHtml}
                ${sucursalesHtml}
                ${cajaHtml}
                </div><!-- /stats-tab-panel-stats -->

                <!-- Modal reasignar reparación -->
                <div class="modal-overlay" id="stats-reassign-modal" style="z-index:9500;">
                    <div class="modal" style="max-width:430px;">
                        <div class="modal-header">
                            <h2 class="modal-title" style="margin:0;">Reasignar reparación</h2>
                            <button type="button" class="modal-close" id="stats-reassign-cancel">×</button>
                        </div>
                        <div class="modal-body">
                            <input type="hidden" id="stats-reassign-repair-id">
                            <p id="stats-reassign-label" style="font-size:0.85rem;color:var(--text-secondary);margin:0 0 12px;"></p>
                            <label style="display:block;font-size:0.82rem;color:var(--text-secondary);margin-bottom:6px;">Selecciona el nuevo técnico</label>
                            <select id="stats-reassign-tech" class="form-input" style="width:100%;">
                                ${reassignTechOptionsHtml}
                            </select>
                        </div>
                        <div class="modal-footer" style="display:flex;justify-content:flex-end;gap:8px;padding:14px 18px;border-top:1px solid var(--border-color);">
                            <button type="button" class="btn btn-secondary" id="stats-reassign-cancel-btn">Cancelar</button>
                            <button type="button" class="btn btn-primary" id="stats-reassign-confirm">Reasignar</button>
                        </div>
                    </div>
                </div>

                <div id="stats-tab-panel-insights" style="display:none;">
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:14px;">
                        <h2 style="margin:0; font-size:1.2rem;">Smart Insights</h2>
                        <button type="button" id="btn-export-forecast-csv" class="btn btn-secondary" onclick="window.insightsUI && window.insightsUI.exportForecastCsv()">Exportar CSV</button>
                    </div>
                    <div id="insights-cards-container" style="display:flex; flex-direction:column; gap:12px; margin-bottom:20px;"></div>
                    <div class="glass-panel" style="padding:16px;">
                        <h3 class="section-title" style="margin:0 0 12px;">Pronóstico de Compras</h3>
                        <div style="overflow-x:auto;">
                            <table style="width:100%; border-collapse:collapse; font-size:0.85rem;">
                                <thead>
                                    <tr style="border-bottom:1px solid var(--border-color); text-align:left;">
                                        <th style="padding:8px;">Producto</th>
                                        <th style="padding:8px;">SKU</th>
                                        <th style="padding:8px; text-align:center;">Stock</th>
                                        <th style="padding:8px; text-align:center;">Mín.</th>
                                        <th style="padding:8px; text-align:center;">En Rep.</th>
                                        <th style="padding:8px; text-align:center;">Comprar</th>
                                        <th style="padding:8px; text-align:right;">Coste Ud.</th>
                                        <th style="padding:8px; text-align:right;">Total</th>
                                    </tr>
                                </thead>
                                <tbody id="forecast-table-body"></tbody>
                            </table>
                        </div>
                        <div id="empty-forecast" style="display:none; padding:20px; text-align:center; color:var(--text-muted);">Sin necesidades de compra detectadas.</div>
                        <div id="forecast-total-summary" style="margin-top:12px; text-align:right; font-weight:700; color:var(--electric-cyan);"></div>
                    </div>
                    <div class="glass-panel" style="padding:16px;margin-top:16px;">
                        <h3 class="section-title" style="margin:0 0 10px;">Pedidos a Proveedores</h3>
                        <div id="supplier-orders-container"></div>
                    </div>
                </div>
            </div>
        `;

        // ── Informe de rendimiento (paridad Android) ──
        this._initReportControls();

        // Análisis estratégico
        document.getElementById('stats-strategic-filter')?.addEventListener('change', (e) => {
            this._statsStrategicFilter = e.target.value || '';
            this._renderStrategicChart();
        });
        // Flujo de ingresos
        document.getElementById('stats-income-range')?.addEventListener('change', (e) => {
            this._statsIncomeRange = e.target.value || 'week';
            this._renderIncomeFlow();
        });
        document.getElementById('btn-stats-income-details')?.addEventListener('click', () => {
            this._statsShowIncomeDetails = !this._statsShowIncomeDetails;
            this._renderIncomeFlow();
        });
        // Filtro de técnico de la sección Equipo
        document.getElementById('filter-stats-tecnico')?.addEventListener('change', (e) => {
            this._statsTechFilter = e.target.value || '';
            this.renderFullPage();
        });
        // Expansión de tarjetas de técnico
        container.querySelectorAll('[data-tech-toggle]').forEach(btn => {
            btn.addEventListener('click', () => {
                const name = btn.dataset.techToggle;
                if (this._statsExpandedTechs.has(name)) this._statsExpandedTechs.delete(name); else this._statsExpandedTechs.add(name);
                const body = container.querySelector('[data-tech-body="' + CSS.escape(name) + '"]');
                const arrow = btn.querySelector('[data-tech-arrow]');
                const open = this._statsExpandedTechs.has(name);
                if (body) body.style.display = open ? 'block' : 'none';
                if (arrow) arrow.textContent = open ? '▲' : '▼';
            });
        });
        // Reasignar reparación
        container.querySelectorAll('[data-stats-reassign]').forEach(btn => {
            btn.addEventListener('click', () => this._openStatsReassignModal(btn.dataset.statsReassign));
        });
        const closeReassignModal = () => document.getElementById('stats-reassign-modal')?.classList.remove('active');
        document.getElementById('stats-reassign-cancel')?.addEventListener('click', closeReassignModal);
        document.getElementById('stats-reassign-cancel-btn')?.addEventListener('click', closeReassignModal);
        document.getElementById('stats-reassign-confirm')?.addEventListener('click', async () => {
            const repairId = document.getElementById('stats-reassign-repair-id')?.value || '';
            const techId = document.getElementById('stats-reassign-tech')?.value || '';
            await this._reassignStatsRepair(repairId, techId);
        });

        // Ordenar tabla de modelos
        document.getElementById('stats-model-sort')?.addEventListener('change', (e) => {
            this._statsModelSort = e.target.value || 'count';
            this.renderFullPage();
        });
        // Guardar metas mensuales
        document.getElementById('btn-stats-save-goals')?.addEventListener('click', async () => {
            try {
                const goals = {
                    sales: Math.max(0, Number(document.getElementById('goal-sales-input')?.value) || 0),
                    repairs: Math.max(0, Number(document.getElementById('goal-repairs-input')?.value) || 0),
                    profit: Math.max(0, Number(document.getElementById('goal-profit-input')?.value) || 0)
                };
                await db.saveConfig('stats_monthly_goals', JSON.stringify(goals));
                if (window.app?.showToast) app.showToast('Objetivos guardados', 'success');
                await this.renderFullPage();
            } catch (e) { if (window.app?.showToast) app.showToast('Error guardando objetivos: ' + (e.message || e), 'error'); }
        });

        // Render charts
        setTimeout(() => {
            this._renderStrategicChart();
            this._renderIncomeFlow();
        }, 50);
    }

    async switchStatsTab(tab) {
        const isInsights = tab === 'insights';
        const statsPanel = document.getElementById('stats-tab-panel-stats');
        const insightsPanel = document.getElementById('stats-tab-panel-insights');
        const btnStats = document.getElementById('stats-tab-btn-stats');
        const btnInsights = document.getElementById('stats-tab-btn-insights');
        if (statsPanel) statsPanel.style.display = isInsights ? 'none' : 'block';
        if (insightsPanel) insightsPanel.style.display = isInsights ? 'block' : 'none';
        if (btnStats) {
            btnStats.classList.toggle('btn-primary', !isInsights);
            btnStats.classList.toggle('btn-secondary', isInsights);
        }
        if (btnInsights) {
            btnInsights.classList.toggle('btn-primary', isInsights);
            btnInsights.classList.toggle('btn-secondary', !isInsights);
        }
        if (isInsights) {
            try { if (window.insightsUI) await window.insightsUI.render(); } catch (e) { console.error('Error rendering insights tab:', e); }
        } else {
            try { this._refreshCharts(); } catch (_) {}
        }
    }

    async switchStatsDeviceFilter(type) {
        this._statsDeviceFilter = type || 'all';
        await this.renderFullPage();
    }

    _normalizeStatsText(v) {
        return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    _renderStrategicChart() {
        const ctx = document.getElementById('stats-chart-status');
        if (!ctx) return;
        if (this._statsStatusChart) { try { this._statsStatusChart.destroy(); } catch (_) {} this._statsStatusChart = null; }
        const emptyEl = document.getElementById('stats-strategic-empty');
        const totalEl = document.getElementById('stats-strategic-total');
        const totalNum = document.getElementById('stats-strategic-total-num');
        const repairs = this._fullPageReparaciones || [];
        const q = this._normalizeStatsText(this._statsStrategicFilter);
        const filtered = !q ? repairs : repairs.filter(r => {
            const hay = this._normalizeStatsText([r.problema, r.descripcion, r.solucion, r.marca, r.modelo].filter(Boolean).join(' '));
            return hay.includes(q);
        });
        const groups = {};
        filtered.forEach(r => {
            const name = (((String(r.marca || '') + ' ' + String(r.modelo || '')).trim()) || r.dispositivo || 'Sin modelo');
            groups[name] = (groups[name] || 0) + 1;
        });
        const top = Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 7);
        const total = filtered.length;
        if (!top.length) {
            ctx.style.display = 'none';
            if (emptyEl) emptyEl.style.display = 'flex';
            if (totalEl) totalEl.style.display = 'none';
            return;
        }
        ctx.style.display = 'block';
        if (emptyEl) emptyEl.style.display = 'none';
        if (totalEl) { totalEl.style.display = 'block'; if (totalNum) totalNum.textContent = String(total); }
        const colors = ['#00E5FF', '#FFD600', '#FF1744', '#76FF03', '#D500F9', '#64FFDA', '#FF6D00'];
        this._statsStatusChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: top.map(([name]) => name.length > 18 ? name.slice(0, 18) + '…' : name),
                datasets: [{ data: top.map(([, count]) => count), backgroundColor: top.map((_, i) => colors[i] || '#94a3b8'), borderWidth: 0 }]
            },
            options: {
                responsive: true, maintainAspectRatio: false, cutout: '62%',
                plugins: {
                    legend: { position: 'right', labels: { color: '#a0a0a0', usePointStyle: true, padding: 12, boxWidth: 8 } },
                    tooltip: { callbacks: { label: (c) => ' ' + c.label + ': ' + c.raw + ' (' + (total ? Math.round(c.raw / total * 100) : 0) + '%)' } }
                }
            }
        });
    }

    _statsToMillis(v) {
        if (v === null || v === undefined || v === '') return 0;
        if (typeof v === 'number') return v;
        if (/^\d+$/.test(String(v))) return Number(v);
        const t = new Date(v).getTime();
        return Number.isFinite(t) ? t : 0;
    }

    _renderIncomeFlow() {
        const ctx = document.getElementById('stats-chart-revenue');
        if (!ctx) return;
        if (this._statsIncomeChart) { try { this._statsIncomeChart.destroy(); } catch (_) {} this._statsIncomeChart = null; }
        const range = this._statsIncomeRange || 'week';
        const invoices = (this._fullPageFacturas || []).filter(f => !f.anulada && !String(f.estado || '').toLowerCase().includes('anulada') && !f.excluded_from_accounting && !f.excluido_fiscal && !f.excluidoFiscal);
        const extras = (this._fullPageExtraIncome || []).filter(i => !i.excluido_fiscal && !i.excluidoFiscal && !i.excluded_from_accounting);
        const entries = [];
        invoices.forEach(f => entries.push({ ms: this._statsToMillis(f.fecha ?? f.fecha_creacion ?? f.fechaCreacion), total: Number(f.total) || 0 }));
        extras.forEach(i => entries.push({ ms: this._statsToMillis(i.fecha ?? i.fecha_creacion), total: Number(i.total ?? i.importe ?? i.base) || 0 }));
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const labels = [], values = [];
        const sumRange = (start, end) => entries.filter(e => e.ms >= start && e.ms < end).reduce((s, e) => s + e.total, 0);
        if (range === 'week') {
            for (let i = 6; i >= 0; i--) {
                const d = new Date(todayStart - i * 86400000);
                const start = d.getTime(), end = start + 86400000;
                labels.push(d.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '').toUpperCase());
                values.push(sumRange(start, end));
            }
        } else if (range === 'month') {
            for (let i = 0; i < 6; i++) {
                const start = todayStart - (29 - i * 5) * 86400000;
                const end = start + 5 * 86400000;
                labels.push('D' + (i * 5 + 1) + '-' + (i * 5 + 5));
                values.push(sumRange(start, end));
            }
        } else {
            const year = range === 'prev_year' ? now.getFullYear() - 1 : now.getFullYear();
            for (let m = 0; m < 12; m++) {
                const start = new Date(year, m, 1).getTime();
                const end = new Date(year, m + 1, 1).getTime();
                labels.push(new Date(year, m, 1).toLocaleDateString('es-ES', { month: 'short' }).replace('.', '').toUpperCase());
                values.push(sumRange(start, end));
            }
        }
        const total = values.reduce((a, b) => a + b, 0);
        const totalEl = document.getElementById('stats-income-total');
        if (totalEl) totalEl.textContent = this.formatCurrency(total);
        const maxVal = Math.max(...values, 1);
        this._statsIncomeChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels,
                datasets: [{
                    data: values,
                    backgroundColor: values.map(v => v >= maxVal * 0.8 && v > 0 ? 'rgba(57,255,20,0.7)' : 'rgba(0,240,255,0.55)'),
                    borderColor: values.map(v => v >= maxVal * 0.8 && v > 0 ? '#39ff14' : '#00f0ff'),
                    borderWidth: 1,
                    borderRadius: 5
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ' ' + this.formatCurrency(Number(c.raw) || 0) } } },
                scales: {
                    y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.06)' }, ticks: { color: '#808080', callback: (v) => this.formatCurrency(Number(v) || 0) } },
                    x: { grid: { display: false }, ticks: { color: '#808080', maxRotation: 0, autoSkip: true } }
                }
            }
        });
        const details = document.getElementById('stats-income-details');
        const toggleBtn = document.getElementById('btn-stats-income-details');
        const show = !!this._statsShowIncomeDetails;
        if (details) {
            details.style.display = show ? 'block' : 'none';
            details.innerHTML = labels.map((label, i) => `<div style="display:flex;justify-content:space-between;padding:6px 2px;border-bottom:1px solid rgba(255,255,255,0.05);font-size:0.82rem;"><span style="color:var(--text-secondary);"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${values[i] > 0 ? 'var(--cyber-cyan)' : 'rgba(148,163,184,0.3)'};margin-right:8px;"></span>${this._esc(label)}</span><span style="font-weight:700;color:${values[i] > 0 ? '#39ff14' : 'var(--text-muted)'};">${this.formatCurrency(values[i])}</span></div>`).join('');
        }
        if (toggleBtn) toggleBtn.textContent = show ? 'OCULTAR DETALLES' : '+ DETALLES';
    }

    _openStatsReassignModal(repairId) {
        const modal = document.getElementById('stats-reassign-modal');
        if (!modal) return;
        const rep = (this._fullPageReparaciones || []).find(r => String(r.id) === String(repairId));
        const label = document.getElementById('stats-reassign-label');
        if (label) {
            const dev = rep ? (((String(rep.marca || '') + ' ' + String(rep.modelo || '')).trim()) || rep.dispositivo || rep.problema || 'Reparación') : '';
            label.textContent = 'Selecciona el nuevo técnico para: ' + dev;
        }
        const idEl = document.getElementById('stats-reassign-repair-id');
        if (idEl) idEl.value = repairId || '';
        const sel = document.getElementById('stats-reassign-tech');
        if (sel && rep) {
            const currentTech = rep.assigned_to_id ?? rep.tecnico_id ?? rep.tecnicoId ?? '';
            if (currentTech && [...sel.options].some(o => String(o.value) === String(currentTech))) sel.value = String(currentTech);
        }
        modal.classList.add('active');
    }

    async _reassignStatsRepair(repairId, techId) {
        try {
            if (!repairId || !techId) return;
            const rep = await db.getReparacion(repairId);
            if (!rep) throw new Error('Reparación no encontrada');
            const user = (this._fullPageUsers || []).find(u => String(u.id) === String(techId) || String(u.cloud_id || '') === String(techId));
            if (!user) throw new Error('Técnico no encontrado');
            rep.assigned_to_id = user.id;
            rep.assigned_to_name = user.nombre || user.name || '';
            if ('tecnico_id' in rep || 'tecnicoId' in rep || rep.tecnico !== undefined) {
                rep.tecnico_id = user.cloud_id || user.id;
                rep.tecnicoId = user.cloud_id || user.id;
                rep.tecnico = user.nombre || user.name || '';
            }
            if ('tecnico_asignado' in rep) rep.tecnico_asignado = user.nombre || user.name || '';
            rep.ultima_modificacion = Date.now();
            await db.saveReparacion(rep);
            document.getElementById('stats-reassign-modal')?.classList.remove('active');
            if (window.app?.showToast) app.showToast('Reparación reasignada a ' + (user.nombre || user.name || 'técnico'), 'success');
            await this.renderFullPage();
        } catch (e) {
            console.error('Error reasignando reparación:', e);
            if (window.app?.showToast) app.showToast('No se pudo reasignar: ' + (e.message || e), 'error');
        }
    }

    _esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    _initReportControls() {
        const sel = document.getElementById('report-range-select');
        const startInput = document.getElementById('report-custom-start');
        const endInput = document.getElementById('report-custom-end');
        const customWrap = document.getElementById('report-custom-range');
        if (!sel) return;

        // Rango personalizado por defecto: últimos 30 días
        const today = new Date();
        const toInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (startInput && !startInput.value) startInput.value = toInput(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29));
        if (endInput && !endInput.value) endInput.value = toInput(today);

        const syncCustomVisibility = () => {
            if (customWrap) customWrap.style.display = sel.value === 'CUSTOM' ? 'inline-flex' : 'none';
        };
        sel.addEventListener('change', () => {
            syncCustomVisibility();
            this.refreshReport();
        });
        if (startInput) startInput.addEventListener('change', () => { if (sel.value === 'CUSTOM') this.refreshReport(); });
        if (endInput) endInput.addEventListener('change', () => { if (sel.value === 'CUSTOM') this.refreshReport(); });
        document.getElementById('btn-report-refresh')?.addEventListener('click', () => this.refreshReport());
        document.getElementById('btn-report-pdf')?.addEventListener('click', () => this.exportReport('pdf'));
        document.getElementById('btn-report-xlsx')?.addEventListener('click', () => this.exportReport('xlsx'));
        document.getElementById('btn-report-business')?.addEventListener('click', () => this.exportReport('business'));
        syncCustomVisibility();
        this.refreshReport();
    }

    _getReportRange() {
        const range = document.getElementById('report-range-select')?.value || 'MONTH';
        const cs = document.getElementById('report-custom-start')?.value || null;
        const ce = document.getElementById('report-custom-end')?.value || null;
        if (window.ReportExporter && typeof window.ReportExporter.getDateRange === 'function') {
            return window.ReportExporter.getDateRange(range, cs, ce);
        }
        const now = Date.now();
        return { start: now - 30 * 86400000, end: now, label: 'Personalizado' };
    }

    async refreshReport() {
        const container = document.getElementById('report-summary-container');
        if (!container) return;
        const labelEl = document.getElementById('report-range-label');
        const range = this._getReportRange();
        if (labelEl) labelEl.textContent = range.label;
        this.reportRange = range;
        this.reportLabel = range.label;
        if (!window.ReportExporter) {
            container.innerHTML = '<div style="padding:10px;color:var(--text-muted);font-size:0.85rem;">Módulo de reportes no cargado.</div>';
            return;
        }
        container.innerHTML = '<div style="padding:10px; color:var(--text-muted); font-size:0.85rem;">Calculando informe...</div>';
        try {
            const prevRange = this._getPreviousReportRange(range);
            let prevSummary = null;
            try {
                prevSummary = await window.ReportExporter.computeSummary({ start: prevRange.start, end: prevRange.end });
            } catch (_) { prevSummary = null; }
            const summary = await window.ReportExporter.computeSummary({ start: range.start, end: range.end });
            this.reportSummary = summary;
            this._prevReportSummary = prevSummary;
            container.innerHTML = this._buildReportSummaryHtml(summary, range.label, prevSummary);
        } catch (e) {
            console.error('Error computing report:', e);
            container.innerHTML = `<div style="padding:10px; color:var(--danger); font-size:0.85rem;">Error al calcular el informe: ${this._esc(e.message || e)}</div>`;
        }
    }

    _getPreviousReportRange(range) {
        const sel = String(document.getElementById('report-range-select')?.value || 'MONTH').toUpperCase();
        const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
        const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
        if (sel === 'DAY') {
            const d = new Date(range.start); d.setDate(d.getDate() - 1);
            return { start: startOfDay(d), end: endOfDay(d) };
        }
        if (sel === 'WEEK') {
            const s = new Date(range.start); s.setDate(s.getDate() - 7);
            const e = new Date(range.end); e.setDate(e.getDate() - 7);
            return { start: startOfDay(s), end: endOfDay(e) };
        }
        if (sel === 'YEAR') {
            const y = new Date(range.start).getFullYear() - 1;
            return { start: new Date(y, 0, 1, 0, 0, 0, 0).getTime(), end: new Date(y, 11, 31, 23, 59, 59, 999).getTime() };
        }
        if (sel === 'CUSTOM') {
            const duration = Math.max(86400000, range.end - range.start);
            const prevEnd = range.start - 1;
            return { start: prevEnd - duration + 1, end: prevEnd };
        }
        // MONTH (por defecto): mes natural anterior
        const s = new Date(range.start);
        const prevStart = new Date(s.getFullYear(), s.getMonth() - 1, 1, 0, 0, 0, 0);
        const prevEnd = new Date(prevStart.getFullYear(), prevStart.getMonth() + 1, 0, 23, 59, 59, 999);
        return { start: prevStart.getTime(), end: prevEnd.getTime() };
    }

    _buildReportSummaryHtml(summary, label, prevSummary = null) {
        const money = (n) => this.formatCurrency(n);
        const deltaHtml = (cur, prev) => {
            if (!prevSummary) return '';
            const c = Number(cur) || 0, p = Number(prev) || 0;
            if (p === 0 && c === 0) return '<div style="font-size:0.68rem;color:var(--text-muted);margin-top:2px;">Sin cambios vs periodo anterior</div>';
            if (p === 0) return '<div style="font-size:0.68rem;color:#39ff14;margin-top:2px;font-weight:700;">▲ Nuevo vs periodo anterior</div>';
            const d = (c - p) / Math.abs(p) * 100;
            const color = d >= 0 ? '#39ff14' : '#ff4757';
            const arrow = d >= 0 ? '▲' : '▼';
            return '<div style="font-size:0.68rem;color:' + color + ';margin-top:2px;font-weight:700;">' + arrow + ' ' + Math.abs(d).toFixed(1) + '% vs periodo anterior</div>';
        };
        const pct = (part, total) => total > 0 ? Math.max(0, Math.min(1, part / total)) : 0;
        const bar = (ratio, color) => `<div style="height:6px; background:rgba(148,163,184,0.15); border-radius:3px; overflow:hidden; margin-top:4px;"><div style="height:100%; width:${Math.round(ratio * 100)}%; background:${color}; border-radius:3px;"></div></div>`;
        const section = (title, icon, body) => `
            <div style="background:var(--bg-secondary); border:1px solid var(--border-color); border-radius:8px; padding:12px;">
                <div style="font-size:0.9rem; font-weight:700; color:#c084fc; margin-bottom:10px; display:flex; align-items:center; gap:6px;">${icon} ${this._esc(title)}</div>
                ${body}
            </div>`;
        const empty = '<div style="font-size:0.82rem; color:var(--text-muted); padding:6px 0;">Sin datos en el período</div>';

        const techBody = (summary.tecnicoStats || []).length
            ? summary.tecnicoStats.map(t => {
                const name = t.tecnicoNombre ? `${t.tecnicoNombre} (#${t.tecnicoId})` : `Técnico #${t.tecnicoId}`;
                const r = pct(t.totalBeneficio, summary.ingresosTotales);
                return `<div style="margin-bottom:8px;">
                    <div style="display:flex; justify-content:space-between; font-size:0.83rem; gap:8px;">
                        <span>${this._esc(name)}</span><strong>${money(t.totalBeneficio)}</strong>
                    </div>${bar(r, 'var(--electric-cyan)')}
                </div>`;
            }).join('') : empty;

        const maxRepCount = Math.max(1, ...(summary.reparacionStats || []).map(r => r.count || 0));
        const repBody = (summary.reparacionStats || []).length
            ? summary.reparacionStats.map(r => {
                const title = `${r.marca || ''} ${r.modelo || ''}`.trim() || 'Sin modelo';
                return `<div style="margin-bottom:8px;">
                    <div style="display:flex; justify-content:space-between; font-size:0.83rem; gap:8px;">
                        <span>${this._esc(title)}</span>
                        <span style="background:rgba(255,0,85,0.18); color:#fff; border-radius:6px; padding:1px 8px; font-weight:700;">${parseInt(r.count) || 0}</span>
                    </div>${bar(pct(r.count, maxRepCount), '#ff0055')}
                </div>`;
            }).join('') : empty;

        const totalSold = (summary.productoStats || []).reduce((s, p) => s + (Number(p.totalSold) || 0), 0);
        const maxSoldPct = Math.max(0.0001, ...(summary.productoStats || []).map(p => pct(p.totalSold, totalSold)));
        const prodBody = (summary.productoStats || []).length
            ? summary.productoStats.map(p => {
                const ratio = pct(p.totalSold, totalSold) / maxSoldPct;
                const sold = Number(p.totalSold) || 0;
                const soldText = Number.isInteger(sold) ? String(sold) : sold.toFixed(1);
                return `<div style="margin-bottom:8px;">
                    <div style="display:flex; justify-content:space-between; font-size:0.83rem; gap:8px;">
                        <span>${this._esc(p.concepto || 'Sin nombre')}</span>
                        <span style="background:rgba(57,255,20,0.14); border-radius:6px; padding:1px 8px; font-weight:700;">${this._esc(soldText)} uds</span>
                    </div>${bar(ratio, '#39ff14')}
                </div>`;
            }).join('') : empty;

        const totalEstados = (summary.estadoStats || []).reduce((s, e) => s + (Number(e.count) || 0), 0);
        const estColors = { ENTREGADO: '#4caf50', LISTO: '#4caf50', RECIBIDO: '#2196f3', CANCELADO: '#f44336', EN_PROCESO: '#9c27b0', EN_DIAGNOSTICO: '#ff9800', REPARANDO: '#00bcd4', GARANTIA: '#ff9800' };
        const estBody = (summary.estadoStats || []).length
            ? summary.estadoStats.map(e => {
                const color = estColors[String(e.estado || '').toUpperCase()] || '#94a3b8';
                return `<div style="margin-bottom:8px;">
                    <div style="display:flex; justify-content:space-between; font-size:0.83rem; gap:8px;">
                        <span>${this._esc(e.label || e.estado)}</span><strong>${parseInt(e.count) || 0}</strong>
                    </div>${bar(pct(e.count, totalEstados), color)}
                </div>`;
            }).join('') : empty;

        return `
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:12px; margin-bottom:14px;">
                <div style="background:linear-gradient(135deg, rgba(0,240,255,0.18), rgba(0,128,128,0.12)); border:1px solid rgba(0,240,255,0.35); border-radius:8px; padding:12px;">
                    <div style="font-size:0.75rem; color:var(--text-secondary);">INGRESOS (${this._esc(label)})</div>
                    <div style="font-size:1.35rem; font-weight:800; margin-top:2px;">${money(summary.ingresosTotales)}</div>
                    <div style="font-size:0.7rem; color:var(--text-muted); margin-top:2px;">Facturas ${money(summary.ingresosFacturas)} · Varios ${money(summary.ingresosVarios)}</div>
                    ${deltaHtml(summary.ingresosTotales, prevSummary?.ingresosTotales)}
                </div>
                <div style="background:linear-gradient(135deg, rgba(255,0,85,0.18), rgba(128,0,40,0.12)); border:1px solid rgba(255,0,85,0.35); border-radius:8px; padding:12px;">
                    <div style="font-size:0.75rem; color:var(--text-secondary);">GASTOS</div>
                    <div style="font-size:1.35rem; font-weight:800; margin-top:2px;">${money(summary.gastos)}</div>
                    <div style="font-size:0.7rem; color:var(--text-muted); margin-top:2px;">${summary.counts?.gastos ?? 0} registros</div>
                    ${deltaHtml(summary.gastos, prevSummary?.gastos)}
                </div>
                <div style="background:linear-gradient(135deg, rgba(157,0,255,0.18), rgba(78,0,128,0.12)); border:1px solid rgba(157,0,255,0.35); border-radius:8px; padding:12px;">
                    <div style="font-size:0.75rem; color:var(--text-secondary);">BENEFICIO NETO</div>
                    <div style="font-size:1.35rem; font-weight:800; margin-top:2px; color:${summary.beneficioNeto >= 0 ? 'var(--electric-cyan)' : 'var(--danger)'};">${money(summary.beneficioNeto)}</div>
                    <div style="font-size:0.7rem; color:var(--text-muted); margin-top:2px;">Ingresos - Gastos</div>
                    ${deltaHtml(summary.beneficioNeto, prevSummary?.beneficioNeto)}
                </div>
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:12px;">
                ${section('Beneficio por técnico', '🔧', techBody)}
                ${section('Reparaciones más frecuentes', '🛠️', repBody)}
                ${section('Productos más vendidos', '🛒', prodBody)}
                ${section('Distribución por estado', '📊', estBody)}
            </div>`;
    }

    async exportReport(type) {
        if (type === 'business') {
            if (!window.ReportExporter) return;
            try {
                if (typeof app !== 'undefined' && app.showToast) app.showToast('Generando Informe Empresarial...', 'info');
                const label = this.reportLabel || this._getReportRange().label;
                await window.ReportExporter.exportBusinessPdf(label);
                if (typeof app !== 'undefined' && app.showToast) app.showToast('Informe Empresarial PDF exportado', 'success');
            } catch (e) {
                console.error('Error exporting business report:', e);
                if (typeof app !== 'undefined' && app.showToast) app.showToast('Error al exportar: ' + (e.message || e), 'error');
            }
            return;
        }
        if (!window.ReportExporter) return;
        if (!this.reportSummary) await this.refreshReport();
        if (!this.reportSummary) return;
        const label = this.reportLabel || this._getReportRange().label;
        try {
            if (typeof app !== 'undefined' && app.showToast) app.showToast(type === 'pdf' ? 'Generando PDF...' : 'Generando Excel...', 'info');
            if (type === 'pdf') {
                await window.ReportExporter.exportPdf(this.reportSummary, label);
            } else {
                await window.ReportExporter.exportXlsx(this.reportSummary, label);
            }
            if (typeof app !== 'undefined' && app.showToast) app.showToast(type === 'pdf' ? 'PDF exportado' : 'Excel exportado', 'success');
        } catch (e) {
            console.error('Error exporting report:', e);
            if (typeof app !== 'undefined' && app.showToast) app.showToast('Error al exportar: ' + (e.message || e), 'error');
        }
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
        if (dispositivo) filteredReps = filteredReps.filter(r => {
            const d = String(r.dispositivo || '').toLowerCase();
            if (dispositivo === 'consola') return d === 'consola' || d === 'videoconsola' || d === 'console';
            if (dispositivo === 'ordenador') return d === 'ordenador' || d === 'pc' || d === 'portatil';
            if (dispositivo === 'movil') return d === 'movil' || d === 'mobile' || d === 'telefono';
            return d === dispositivo;
        });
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
        if (/\bhdmi\b/i.test(c)) return 'conectores';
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
        const _waUrl = window.buildWhatsAppUrl ? window.buildWhatsAppUrl(cleanPhone, message) : `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
        window.open(_waUrl, '_blank');
        app.showToast('Abriendo WhatsApp...', 'success');
    }
}

// Inyectar en el sistema
window.statsUI = new StatsUI();
