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
        const inBranch = (arr) => (window.sucursalesUI ? window.sucursalesUI.filterByBranch(arr) : arr).filter(x => x && !x.deleted);
        this._fullPageReparaciones = inBranch(rawReparaciones);
        this._fullPageFacturas = inBranch(rawFacturas);
        const extraIncome = inBranch(rawExtraIncome);
        const gastos = inBranch(rawGastos);
        const products = inBranch(rawProducts);
        const clientes = inBranch(rawClientes);
        const repItems = inBranch(rawRepItems);
        const users = rawUsers.filter(u => u && !u.deleted);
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
            if (!techBI[k]) techBI[k] = { name: k, total: 0, completed: 0, active: 0, billed: 0, benefit: 0 };
            const t = techBI[k]; t.total++;
            const est = low(r.estado);
            if (est === 'listo' || est === 'entregado') { t.completed++; t.billed += n(r.precio_final ?? r.precioFinal ?? r.precio ?? 0); t.benefit += n(r.mano_obra ?? r.precio ?? 0); }
            if (est !== 'entregado' && est !== 'cancelado') t.active++;
        });
        const techRowsBI = Object.values(techBI).sort((a, b) => b.total - a.total);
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

                <!-- TRAZABILIDAD Y CALIDAD (paridad Android) -->
                <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:8px; padding:15px; margin-bottom:20px;">
                    <div style="font-size:0.8rem; font-weight:700; color:var(--text-secondary); margin-bottom:12px;">🛡️ TRAZABILIDAD Y CALIDAD</div>
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px,1fr)); gap:10px;">
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">GARANTÍAS ACTIVAS</div><div style="font-size:1.15rem; font-weight:800; color:#00ff99;">${activeWarrantiesBI} equipos</div></div>
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">TASA DE REENTRADA</div><div style="font-size:1.15rem; font-weight:800; color:${warrantyRatioBI > 0.1 ? '#ff1744' : '#00ff99'};">${(warrantyRatioBI * 100).toFixed(1)}%</div></div>
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">REPARACIONES EN GARANTÍA</div><div style="font-size:1.15rem; font-weight:800;">${warrantyRepairsBI}</div></div>
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">PIEZAS POR REPARACIÓN</div><div style="font-size:1.15rem; font-weight:800;">${avgPartsPerRepairBI.toFixed(1)} uds</div></div>
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">VENTA CRUZADA</div><div style="font-size:1.15rem; font-weight:800;">${(crossSalesRatioBI * 100).toFixed(0)}% clientes</div></div>
                        <div style="background:rgba(255,255,255,.03); border:1px solid var(--border-color); border-radius:8px; padding:10px;"><div style="font-size:0.72rem; color:var(--text-muted);">TICKET MEDIO</div><div style="font-size:1.15rem; font-weight:800;">${this.formatCurrency(avgTicketBI)}</div></div>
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
                                <option value="consola">${i18n.t('rep_type_console') || 'Consola'}</option>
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

                <!-- Technician performance + workload (paridad Android) -->
                <div style="background:var(--card-bg); border:1px solid var(--border-color); border-radius:8px; padding:15px; margin-bottom:20px;">
                    <h3 style="margin:0 0 10px; font-size:0.95rem;">Rendimiento y carga por técnico</h3>
                    <div style="overflow-x:auto;">
                    <table style="width:100%; border-collapse:collapse; font-size:0.88rem;">
                        <thead><tr style="border-bottom:1px solid var(--border-color);">
                            <th style="padding:8px; text-align:left;">Técnico</th>
                            <th style="padding:8px; text-align:center;">Total</th>
                            <th style="padding:8px; text-align:center;">Completadas</th>
                            <th style="padding:8px; text-align:center;">%</th>
                            <th style="padding:8px; text-align:center;">Activas</th>
                            <th style="padding:8px; text-align:right;">Facturado</th>
                        </tr></thead>
                        <tbody>
                            ${techRowsBI.map(t => '<tr style="border-bottom:1px solid var(--border-color);"><td style="padding:8px;">' + this._esc(t.name) + '</td><td style="padding:8px; text-align:center;">' + t.total + '</td><td style="padding:8px; text-align:center;">' + t.completed + '</td><td style="padding:8px; text-align:center;">' + (t.total ? Math.round(t.completed / t.total * 100) : 0) + '%</td><td style="padding:8px; text-align:center;">' + t.active + '</td><td style="padding:8px; text-align:right;">' + this.formatCurrency(t.billed) + '</td></tr>').join('')}
                        </tbody>
                    </table>
                    </div>
                    <div style="margin-top:14px; padding-top:12px; border-top:1px solid var(--border-color);">
                        <div style="font-size:0.82rem; font-weight:700; color:var(--text-secondary); margin-bottom:8px;">📋 COLA DE TRABAJO (${workQueueBI.length} activas)</div>
                        ${workQueueBI.length === 0 ? '<div style="font-size:0.82rem; color:var(--text-muted);">Sin reparaciones pendientes</div>' : '<div style="overflow-x:auto;"><table style="width:100%; border-collapse:collapse; font-size:0.82rem;"><thead><tr style="border-bottom:1px solid var(--border-color);"><th style="padding:6px; text-align:left;">Cliente</th><th style="padding:6px; text-align:left;">Equipo / Problema</th><th style="padding:6px; text-align:left;">Estado</th><th style="padding:6px; text-align:left;">Técnico</th><th style="padding:6px; text-align:right;">Días</th></tr></thead><tbody>' + workQueueBI.slice(0, 25).map(r => { const dev = (String(r.marca||'') + ' ' + String(r.modelo||'')).trim() || r.problema || 'Reparación'; const days = Math.max(0, Math.floor((Date.now() - n(r.fechaEntrada ?? r.fecha_creacion)) / 86400000)); return '<tr style="border-bottom:1px solid var(--border-color);"><td style="padding:6px;">' + this._esc(clientNameBI[String(r.cliente_id ?? r.clienteId)] || 'Cliente') + '</td><td style="padding:6px;">' + this._esc(dev) + '</td><td style="padding:6px;">' + this._esc(r.estado || '') + '</td><td style="padding:6px;">' + this._esc(techKeyOf(r)) + '</td><td style="padding:6px; text-align:right;">' + days + '</td></tr>'; }).join('') + '</tbody></table></div>'}
                    </div>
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
                </div><!-- /stats-tab-panel-stats -->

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
            const summary = await window.ReportExporter.computeSummary({ start: range.start, end: range.end });
            this.reportSummary = summary;
            container.innerHTML = this._buildReportSummaryHtml(summary, range.label);
        } catch (e) {
            console.error('Error computing report:', e);
            container.innerHTML = `<div style="padding:10px; color:var(--danger); font-size:0.85rem;">Error al calcular el informe: ${this._esc(e.message || e)}</div>`;
        }
    }

    _buildReportSummaryHtml(summary, label) {
        const money = (n) => this.formatCurrency(n);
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
                </div>
                <div style="background:linear-gradient(135deg, rgba(255,0,85,0.18), rgba(128,0,40,0.12)); border:1px solid rgba(255,0,85,0.35); border-radius:8px; padding:12px;">
                    <div style="font-size:0.75rem; color:var(--text-secondary);">GASTOS</div>
                    <div style="font-size:1.35rem; font-weight:800; margin-top:2px;">${money(summary.gastos)}</div>
                    <div style="font-size:0.7rem; color:var(--text-muted); margin-top:2px;">${summary.counts?.gastos ?? 0} registros</div>
                </div>
                <div style="background:linear-gradient(135deg, rgba(157,0,255,0.18), rgba(78,0,128,0.12)); border:1px solid rgba(157,0,255,0.35); border-radius:8px; padding:12px;">
                    <div style="font-size:0.75rem; color:var(--text-secondary);">BENEFICIO NETO</div>
                    <div style="font-size:1.35rem; font-weight:800; margin-top:2px; color:${summary.beneficioNeto >= 0 ? 'var(--electric-cyan)' : 'var(--danger)'};">${money(summary.beneficioNeto)}</div>
                    <div style="font-size:0.7rem; color:var(--text-muted); margin-top:2px;">Ingresos - Gastos</div>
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
