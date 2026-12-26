/**
 * Manager UI Module
 * Gestión Fiscal, Gastos y OCR
 */
class ManagerUI {
    constructor() {
        this.currentYear = new Date().getFullYear();
        this.currentQuarter = this.getQuarter(new Date());
    }

    escapeHtml(text) {
        if (!text) return '';
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    _filterBranchData(list) {
        if (!Array.isArray(list)) return [];
        try {
            if (window.sucursalesUI && typeof window.sucursalesUI.filterByBranch === 'function') {
                return window.sucursalesUI.filterByBranch(list) || [];
            }
        } catch (e) { /* noop */ }
        return list;
    }

    formatDate(ts) {
        try {
            const d = new Date(ts);
            return isNaN(d.getTime()) ? '' : d.toLocaleDateString('es-ES');
        } catch (e) { return ''; }
    }

    async init() {
        this.renderFilters();
        this.setupListeners();
        this.checkAccess(); // Verify PIN on enter
        await this.loadSettings();
        await this.renderDashboard(); // Fix: Load data on startup
    }

    async loadSettings() {
        const accountingMode = await db.getConfig('accounting_mode') || 'spain';
        const annualView = await db.getConfig('gestor_annual_view');
        this.isAnnualView = annualView === true || annualView === 'true';
        const intlToggle = document.getElementById('gestor-intl-mode');
        const reportToggle = document.getElementById('gestor-report-view');

        // Logic sync: if mode is international, force toggle but keep db state
        if (intlToggle) intlToggle.checked = accountingMode === 'international';
        if (reportToggle) reportToggle.checked = this.isAnnualView;

        this.applyInternationalMode(accountingMode === 'international');
    }

    async applyInternationalMode(isIntl) {
        const taxLabel = await db.getConfig('intl_tax_label') || i18n.t('ges_default_tax_label');
        const retLabel = await db.getConfig('intl_ret_label') || i18n.t('ges_default_ret_label');

        const ivaPayLabels = document.querySelectorAll('.label-iva-pay');
        const irpfLabels = document.querySelectorAll('.label-irpf');
        const netResultLabels = document.querySelectorAll('.label-net-result');
        const breakdownLabels = document.querySelectorAll('.label-breakdown');

        ivaPayLabels.forEach(el => {
            el.textContent = isIntl ? `${taxLabel} a Pagar` : i18n.t('ges_tax_iva_pay');
        });

        irpfLabels.forEach(el => {
            el.textContent = isIntl ? retLabel : i18n.t('ges_tax_irpf');
        });

        // Update table headers if visible
        const thIva = document.querySelector('th[data-i18n="ges_th_tax"]');
        if (thIva) thIva.textContent = isIntl ? taxLabel : i18n.t('ges_th_tax');

        netResultLabels.forEach(el => {
            el.textContent = isIntl ? i18n.t('ges_net_result_intl') : i18n.t('ges_net_result');
        });

        breakdownLabels.forEach(el => {
            el.textContent = isIntl ? `${i18n.t('ges_iva_breakdown_intl')} (${taxLabel})` : i18n.t('ges_iva_breakdown');
        });
    }

    async exportMonthData() {
        // Granular selection: show a prompt or just use the current select
        const monthSelect = document.getElementById('export-month-select');
        const month = monthSelect ? parseInt(monthSelect.value) : new Date().getMonth() + 1;
        await this.exportData('month', month);
    }

    async exportQuarterData() {
        const quarter = this.currentQuarter;
        await this.exportData('quarter', quarter);
    }

    async exportYearData() {
        await this.exportData('year', this.currentYear);
    }

    async exportData(periodType, periodValue) {
        try {
            app.showToast('Generando exportación...', 'info');

            const allGastos = this._filterBranchData(await db.getAllGastos());
            const allFacturas = this._filterBranchData(await db.getAllFacturas());
            const allExtra = this._filterBranchData(await db.getAllIngresosExtra());

            let filteredGastos = [];
            let filteredIngresos = [];

            if (periodType === 'month') {
                const month = parseInt(periodValue);
                filteredGastos = allGastos.filter(g => {
                    const d = new Date(g.fecha);
                    return d.getMonth() + 1 === month && d.getFullYear() === this.currentYear;
                });
                filteredIngresos = [
                    ...allFacturas.filter(f => {
                        const d = new Date(f.fecha);
                        return d.getMonth() + 1 === month && d.getFullYear() === this.currentYear && !f.excluded_from_accounting;
                    }),
                    ...allExtra.filter(i => {
                        const d = new Date(i.fecha);
                        return d.getMonth() + 1 === month && d.getFullYear() === this.currentYear;
                    })
                ];
            } else if (periodType === 'quarter') {
                filteredGastos = allGastos.filter(g => g.trimestre === periodValue && g.anio === this.currentYear);
                filteredIngresos = [
                    ...allFacturas.filter(f => f.trimestre === periodValue && f.anio === this.currentYear && !f.excluded_from_accounting),
                    ...allExtra.filter(i => i.trimestre === periodValue && i.anio === this.currentYear)
                ];
            } else {
                filteredGastos = allGastos.filter(g => g.anio === this.currentYear);
                filteredIngresos = [
                    ...allFacturas.filter(f => f.anio === this.currentYear && !f.excluded_from_accounting),
                    ...allExtra.filter(i => i.anio === this.currentYear)
                ];
            }

            const data = {
                periodType,
                periodValue,
                year: this.currentYear,
                gastos: filteredGastos,
                ingresos: filteredIngresos,
                exportDate: new Date().toISOString()
            };

            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `gestor_export_${periodType}_${periodValue}_${this.currentYear}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            app.showToast('Exportación completada', 'success');
        } catch (error) {
            console.error('Export error:', error);
            app.showToast('Error en exportación: ' + error.message, 'error');
        }
    }

    setupListeners() {
        // Tab Switching (Gestor-specific)
        document.querySelectorAll('#gestor-tabs [data-subtab]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                document.querySelectorAll('#gestor-tabs [data-subtab]').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.gestor-subtab').forEach(t => t.style.display = 'none');

                e.target.classList.add('active');
                document.getElementById(e.target.dataset.subtab).style.display = 'block';
            });
        });

        // International Mode Toggle (Simplified, now delegates to Settings for full config)
        const intlToggle = document.getElementById('gestor-intl-mode');
        if (intlToggle) {
            intlToggle.addEventListener('change', async (e) => {
                const isIntl = e.target.checked;
                await db.saveConfig('accounting_mode', isIntl ? 'international' : 'spain');
                this.renderDashboard();
                this.applyInternationalMode(isIntl);
            });
        }

        // Report View Toggle (Monthly/Annual)
        const reportToggle = document.getElementById('gestor-report-view');
        if (reportToggle) {
            reportToggle.addEventListener('change', async (e) => {
                const isAnnual = e.target.checked;
                await db.saveConfig('gestor_annual_view', isAnnual);
                this.updateGestorPeriodChips();
                this.renderDashboard();
            });
        }

        // Export Buttons
        document.getElementById('btn-export-month')?.addEventListener('click', () => this.exportMonthData());
        document.getElementById('btn-export-quarter')?.addEventListener('click', () => this.exportQuarterData());
        document.getElementById('btn-export-year')?.addEventListener('click', () => this.exportYearData());
        document.getElementById('btn-fiscal-balance')?.addEventListener('click', () => this.openBalanceModal());
        document.getElementById('btn-fiscal-amortizaciones')?.addEventListener('click', () => this.setGestorTab('bienes'));

        // Pestañas Gestor (paridad Android: Trimestres / Ingresos / Gastos / Bienes)
        document.querySelectorAll('.gestor-tab').forEach(btn => {
            btn.addEventListener('click', () => this.setGestorTab(btn.dataset.gtab || 'trimestres'));
        });
        document.querySelectorAll('#gestor-period-chips .period-chip').forEach(chip => {
            chip.addEventListener('click', () => this.setGestorPeriod(chip.dataset.period || 'Anual'));
        });
        document.getElementById('btn-add-bien-tab')?.addEventListener('click', () => this.openFixedAssetsModal());
        const savedTab = localStorage.getItem('gestor_active_tab');
        this.setGestorTab(savedTab && ['trimestres','ingresos','gastos','bienes'].includes(savedTab) ? savedTab : 'trimestres');

        // Add Concept Row
        document.getElementById('btn-add-concepto-row')?.addEventListener('click', () => {
            this.addConceptRow();
        });

        // Add Gasto
        document.getElementById('btn-add-gasto')?.addEventListener('click', () => {
            this.openModal();
        });

        // Add Ingreso
        document.getElementById('btn-add-ingreso')?.addEventListener('click', () => {
            this.addManualIncome();
        });

        // Form Gasto
        document.getElementById('form-gasto')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveGasto();
        });

        // Close Modal Gasto
        document.querySelectorAll('[data-close-modal="modal-gasto"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeModal());
        });

        // Form Ingreso
        document.getElementById('form-ingreso')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveIngreso();
        });

        // Close Modal Ingreso
        document.querySelectorAll('[data-close-modal="modal-ingreso"]').forEach(btn => {
            btn.addEventListener('click', () => this.closeIngresoModal());
        });

        // Auto-update Quarter when Ingreso Date changes
        document.getElementById('ingreso-fecha')?.addEventListener('change', (e) => {
            const date = new Date(e.target.value);
            if (!isNaN(date)) {
                document.getElementById('ingreso-trimestre').value = this.getQuarter(date);
                document.getElementById('ingreso-anio').value = date.getFullYear();
            }
        });

        // Auto-calc IVA/IRPF/Total when Ingreso values change
        document.getElementById('ingreso-base')?.addEventListener('input', () => this.calcIngresoBreakdown());
        document.getElementById('ingreso-iva-type')?.addEventListener('change', () => this.calcIngresoBreakdown());
        document.getElementById('ingreso-irpf-type')?.addEventListener('change', () => this.calcIngresoBreakdown());
        document.getElementById('ingreso-total')?.addEventListener('input', () => {
            const totalEl = document.getElementById('ingreso-total');
            const baseEl = document.getElementById('ingreso-base');
            if (!totalEl || !baseEl) return;
            const totalVal = parseFloat(totalEl.value) || 0;
            const ivaRate = parseFloat(document.getElementById('ingreso-iva-type')?.value) || 0;
            const irpfRate = parseFloat(document.getElementById('ingreso-irpf-type')?.value) || 0;
            const divisor = 1 + (ivaRate - irpfRate) / 100;
            if (divisor > 0) baseEl.value = (totalVal / divisor).toFixed(2);
            this.calcIngresoBreakdown(false);
        });
        document.querySelectorAll('.irpf-quick-ingreso').forEach(btn => btn.addEventListener('click', () => {
            const pct = btn.dataset.pct || '0';
            const sel = document.getElementById('ingreso-irpf-type');
            if (sel) sel.value = pct;
            this.calcIngresoBreakdown();
        }));
        document.getElementById('btn-ingreso-attach')?.addEventListener('click', () => document.getElementById('ingreso-doc-file')?.click());
        document.getElementById('ingreso-doc-file')?.addEventListener('change', (e) => {
            const f = e.target.files?.[0];
            if (f) app.showToast('Documento adjunto: ' + f.name, 'success');
        });


        // Auto-calc Base/IVA when Total changes
        document.getElementById('gasto-total')?.addEventListener('input', () => this.calcBreakdown());
        document.getElementById('gasto-iva-type')?.addEventListener('change', () => this.calcBreakdown());

        // Auto-update Quarter when Date changes
        document.getElementById('gasto-fecha')?.addEventListener('change', (e) => {
            const date = new Date(e.target.value);
            if (!isNaN(date)) {
                // Only update if not manually set? better to auto-update always on date change
                document.getElementById('gasto-trimestre').value = this.getQuarter(date);
                document.getElementById('gasto-anio').value = date.getFullYear();
            }
        });

        // OCR Stuff (New UI Logic)
        const btnWebcam = document.getElementById('btn-ocr-webcam');
        if (btnWebcam) {
            btnWebcam.addEventListener('click', (e) => {
                e.preventDefault();
                this.handleWebcamButton();
            });
        }

        // El input file listener se mantiene igual, aunque el botón 'btn-ocr-upload' ahora solo hace click() en él
        document.getElementById('ocr-file-input')?.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                const file = e.target.files[0];
                this.handleOCRFile(file);
            }
        });

        // Filter Changes
        document.getElementById('gestor-quarter')?.addEventListener('change', (e) => {
            this.currentQuarter = e.target.value;
            this.updateGestorPeriodChips();
            this.renderDashboard();
        });
        document.getElementById('gestor-year')?.addEventListener('change', (e) => {
            this.currentYear = parseInt(e.target.value);
            this.renderDashboard();
        });
    }

    setGestorTab(tab) {
        const target = ['trimestres','ingresos','gastos','bienes'].includes(tab) ? tab : 'trimestres';
        document.querySelectorAll('.gestor-tab').forEach(btn => {
            const active = btn.dataset.gtab === target;
            btn.classList.toggle('active', active);
            btn.style.borderBottomColor = active ? '#ffffff' : 'transparent';
            btn.style.color = active ? '#000000' : 'var(--text-secondary)';
            btn.style.fontWeight = active ? '800' : '700';
            btn.style.background = active ? '#ffffff' : 'transparent';
            btn.style.boxShadow = active ? '0 0 12px rgba(255,255,255,0.35)' : 'none';
        });
        document.querySelectorAll('.gestor-tab-panel').forEach(panel => {
            panel.style.display = panel.id === `gestor-tab-${target}` ? 'block' : 'none';
        });
        try { localStorage.setItem('gestor_active_tab', target); } catch (_) {}
        if (target === 'bienes') this.renderBienesTab();
        if (target === 'trimestres') this.renderGestorQuarterCards();
    }

    updateGestorPeriodChips() {
        const annual = !!this.isAnnualView;
        const active = annual ? 'Anual' : String(this.currentQuarter || '1T');
        document.querySelectorAll('#gestor-period-chips .period-chip').forEach(chip => {
            const selected = chip.dataset.period === active;
            chip.classList.toggle('active', selected);
            chip.style.background = selected ? '#ffffff' : '#1A1A2E';
            chip.style.borderColor = selected ? '#ffffff' : 'rgba(0,240,255,0.25)';
            chip.style.color = selected ? '#000000' : '#fff';
            chip.style.fontWeight = selected ? '800' : '700';
            chip.style.boxShadow = selected ? '0 0 10px rgba(255,255,255,0.35)' : 'none';
        });
    }

    async setGestorPeriod(period) {
        try {
            if (period === 'Anual') {
                this.isAnnualView = true;
                await db.saveConfig('gestor_annual_view', true);
            } else {
                this.isAnnualView = false;
                await db.saveConfig('gestor_annual_view', false);
                this.currentQuarter = period;
                const sel = document.getElementById('gestor-quarter');
                if (sel) sel.value = period;
            }
            this.updateGestorPeriodChips();
            await this.renderDashboard();
        } catch (e) { console.warn('setGestorPeriod', e); }
    }

    async renderGestorQuarterCards() {
        const host = document.getElementById('gestor-trimestres-cards');
        if (!host || !window.FiscalEngine) return;
        try {
            const isIntl = (await db.getConfig('accounting_mode') || 'spain') === 'international';
            const taxEntity = await db.getConfig('tax_entity') || 'autonomo';
            const fiscalMode = isIntl ? 'international' : (taxEntity === 'sociedad' ? 'sociedad' : 'autonomo');
            const irpfCfg = parseFloat(await db.getConfig('tax_irpf'));
            const intlYield = parseFloat(await db.getConfig('intl_yield_tax'));
            const irpfRate = fiscalMode === 'sociedad' ? (irpfCfg || 25) : (fiscalMode === 'international' ? (irpfCfg || 20) : 20);
            const yieldTaxRate = fiscalMode === 'sociedad' ? (irpfCfg || 25) : (fiscalMode === 'international' ? (Number.isFinite(intlYield) ? intlYield : 20) : 20);
            const fe = new FiscalEngine();
            const year = this.currentYear;
            const summaries = await fe.calculateYearSummaries(year, fiscalMode, irpfRate, { yieldTaxRate });
            const annual = await fe.calculateAnnualSummary(year, fiscalMode, irpfRate, { yieldTaxRate });
            const fmt = (n) => this.formatPrice(FiscalEngine.round2(n));
            const cardHtml = (s, isAnnual) => {
                const accent = isAnnual ? 'var(--cyber-pink)' : (s.netProfit >= 0 ? 'var(--cyber-green)' : 'var(--danger)');
                const title = isAnnual ? `RESUMEN ANUAL ${s.year}` : `TRIMESTRE ${s.quarter}T ${s.year}`;
                const taxLabel = s.modelo130Exento ? '130 exento' : `${s.mode === 'sociedad' ? 'IS' : fiscalMode === 'international' ? 'Tax2' : 'IRPF 130'} ${fmt(s.model130Result)}`;
                return `<div class="gestor-fiscal-card" data-year="${s.year}" data-quarter="${isAnnual ? 0 : s.quarter}" data-period="${isAnnual ? 'Anual' : s.quarter + 'T'}" style="background:#090919;border:1px solid ${accent};border-radius:10px;padding:14px;cursor:pointer;box-shadow:0 0 12px rgba(0,240,255,.08);">
                    <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;">
                        <div>
                            <div style="font-size:.85rem;font-weight:800;color:var(--cyber-cyan);letter-spacing:.8px;">${title}</div>
                            <div style="font-size:.76rem;color:var(--text-secondary);margin-top:5px;">Ingresos ${fmt(s.income)} · Gastos ${fmt(s.expenses)} · Amortización ${fmt(s.amortizacion || 0)}</div>
                            <div style="font-size:.74rem;color:var(--text-secondary);margin-top:3px;">IVA 303 <b style="color:${s.model303Result >= 0 ? 'var(--cyber-cyan)' : 'var(--cyber-green)'};">${fmt(s.model303Result)}</b> · ${taxLabel}</div>
                        </div>
                        <div style="text-align:right;">
                            <div style="font-size:1.25rem;font-weight:900;color:${accent};">${fmt(s.netProfit)}</div>
                            <div style="font-size:.7rem;color:var(--text-muted);">Resultado · pulsar para detalle</div>
                        </div>
                    </div>
                </div>`;
            };
            const selectedAnnual = !!this.isAnnualView;
            const selectedQ = parseInt(this.currentQuarter, 10) || 1;
            if (selectedAnnual) {
                host.innerHTML = cardHtml(annual, true) + summaries.map(s => cardHtml(s, false)).join('');
            } else {
                const current = summaries.find(s => s.quarter === selectedQ);
                host.innerHTML = current ? cardHtml(current, false) : `<div style="color:var(--text-secondary);text-align:center;padding:20px;">Sin datos para ${selectedQ}T ${year}</div>`;
            }
            host.querySelectorAll('.gestor-fiscal-card').forEach(card => {
                card.addEventListener('click', () => {
                    const y = parseInt(card.dataset.year, 10) || year;
                    const q = parseInt(card.dataset.quarter, 10) || 0;
                    this.openPeriodDetail(y, q);
                });
            });
        } catch (e) { console.warn('renderGestorQuarterCards', e); }
    }

    async openPeriodDetail(year, quarter = 0) {
        try {
            document.getElementById('modal-period-detail')?.remove();
            const y = Number(year) || this.currentYear;
            const qNum = Number(quarter) || 0;
            const isAnnual = qNum === 0;
            const isIntl = (await db.getConfig('accounting_mode') || 'spain') === 'international';
            const taxEntity = await db.getConfig('tax_entity') || 'autonomo';
            const fiscalMode = isIntl ? 'international' : (taxEntity === 'sociedad' ? 'sociedad' : 'autonomo');
            const irpfCfg = parseFloat(await db.getConfig('tax_irpf'));
            const intlYield = parseFloat(await db.getConfig('intl_yield_tax'));
            const irpfRate = fiscalMode === 'sociedad' ? (irpfCfg || 25) : (fiscalMode === 'international' ? (irpfCfg || 20) : 20);
            const yieldTaxRate = fiscalMode === 'sociedad' ? (irpfCfg || 25) : (fiscalMode === 'international' ? (Number.isFinite(intlYield) ? intlYield : 20) : 20);
            const fe = new FiscalEngine();
            const summaries = await fe.calculateYearSummaries(y, fiscalMode, irpfRate, { yieldTaxRate });
            const summary = isAnnual ? await fe.calculateAnnualSummary(y, fiscalMode, irpfRate, { yieldTaxRate }) : summaries.find(s => s.quarter === qNum);
            const fmt = (n) => this.formatPrice(FiscalEngine.round2(n));
            const title = isAnnual ? `RESUMEN ANUAL ${y}` : `${qNum}T ${y}`;
            const [start, end] = isAnnual ? [FiscalEngine.startOfYear(y), FiscalEngine.endOfYear(y)] : [FiscalEngine.startOfQuarter(y, qNum), FiscalEngine.endOfQuarter(y, qNum)];
            const inRange = (d) => { const ms = new Date(d).getTime(); return ms >= start && ms <= end; };
            const allFacturas = this._filterBranchData(await db.getAllFacturas()).filter(f => FiscalEngine.esFacturaComputable(f) && inRange(f.fecha));
            const allExtra = this._filterBranchData(await db.getAllIngresosExtra()).filter(i => !FiscalEngine.isFiscalExcluded(i) && inRange(i.fecha));
            const allGastos = this._filterBranchData(await db.getAllGastos()).filter(g => !FiscalEngine.isFiscalExcluded(g) && inRange(g.fecha));
            const sid = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
            let c303 = null, c130 = null;
            if (!isAnnual) {
                const c3 = await db.getFiscalClosing(sid, y, qNum, '303').catch(() => null);
                const c1 = await db.getFiscalClosing(sid, y, qNum, '130').catch(() => null);
                c303 = c3 && (!c3.reopenedAt || Number(c3.reopenedAt) === 0) ? c3 : null;
                c130 = c1 && (!c1.reopenedAt || Number(c1.reopenedAt) === 0) ? c1 : null;
            }
            const dev303 = c303 ? FiscalEngine.round2((summary?.model303Result || 0) - FiscalEngine.num(c303.importePresentado ?? c303.importe_presentado, 0)) : 0;
            const dev130 = c130 ? FiscalEngine.round2((summary?.model130Result || 0) - FiscalEngine.num(c130.importePresentado ?? c130.importe_presentado, 0)) : 0;
            const hasDev = Math.abs(dev303) >= 0.01 || Math.abs(dev130) >= 0.01;
            const incomesHtml = [
                ...allFacturas.map(f => ({ fecha: f.fecha, ref: f.numero || f.id, nombre: f.cliente_nombre || 'Factura', base: FiscalEngine.baseFactura(f), iva: FiscalEngine.ivaFactura(f), total: FiscalEngine.num(f.total, 0) })),
                ...allExtra.map(i => ({ fecha: i.fecha, ref: i.nfactura || 'Manual', nombre: i.cliente || i.origen || 'Ingreso', base: FiscalEngine.baseIngreso(i), iva: FiscalEngine.ivaIngreso(i), total: FiscalEngine.num(i.total, 0) }))
            ].sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
            const gastosHtml = allGastos.map(g => ({ fecha: g.fecha, nombre: g.proveedor || '', concepto: g.concepto || '', base: FiscalEngine.baseGasto(g), iva: FiscalEngine.ivaGasto(g), total: FiscalEngine.num(g.total, 0) })).sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
            const listIncome = incomesHtml.length ? incomesHtml.map(i => `<div style="display:flex;justify-content:space-between;gap:10px;padding:9px 10px;border-bottom:1px solid var(--border-color);font-size:.82rem;"><div><b>${this.escapeHtml(i.ref)}</b> · ${new Date(i.fecha).toLocaleDateString('es-ES')}<div style="color:var(--text-secondary);font-size:.75rem;">${this.escapeHtml(i.nombre)}</div></div><div style="text-align:right;white-space:nowrap;"><b>${fmt(i.total)}</b><div style="color:var(--text-secondary);font-size:.72rem;">Base ${fmt(i.base)} · IVA ${fmt(i.iva)}</div></div></div>`).join('') : `<div style="padding:18px;color:var(--text-secondary);text-align:center;">Sin ingresos en el periodo</div>`;
            const listGastos = gastosHtml.length ? gastosHtml.map(g => `<div style="display:flex;justify-content:space-between;gap:10px;padding:9px 10px;border-bottom:1px solid var(--border-color);font-size:.82rem;"><div><b>${this.escapeHtml(g.nombre)}</b> · ${new Date(g.fecha).toLocaleDateString('es-ES')}<div style="color:var(--text-secondary);font-size:.75rem;">${this.escapeHtml(String(g.concepto).slice(0, 80))}</div></div><div style="text-align:right;white-space:nowrap;"><b>${fmt(g.total)}</b><div style="color:var(--text-secondary);font-size:.72rem;">Base ${fmt(g.base)} · IVA ${fmt(g.iva)}</div></div></div>`).join('') : `<div style="padding:18px;color:var(--text-secondary);text-align:center;">Sin gastos en el periodo</div>`;
            const overlay = document.createElement('div');
            overlay.id = 'modal-period-detail';
            overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;z-index:10055;padding:14px;';
            overlay.innerHTML = `
                <div style="background:var(--bg-primary);border:1px solid var(--cyber-cyan);border-radius:12px;max-width:820px;width:100%;max-height:90vh;overflow:auto;padding:18px;box-shadow:0 0 25px rgba(0,240,255,.2);">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;">
                        <h3 style="margin:0;color:var(--cyber-cyan);font-size:1.05rem;font-weight:800;letter-spacing:.6px;">${title}</h3>
                        <button type="button" id="detail-close" style="background:none;border:none;color:var(--text-secondary);font-size:1.6rem;line-height:1;cursor:pointer;">&times;</button>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
                        <button type="button" class="btn btn-secondary btn-sm" data-detail-export="csv">📊 Exportar CSV</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-detail-export="events">🧾 CSV Eventos VeriFactu</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-detail-export="annual">📊 Informe anual 390/190 CSV</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-detail-export="pdf">📄 Exportar PDF</button>
                    </div>
                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-bottom:12px;">
                        <div style="background:#090919;border:1px solid rgba(0,240,255,.25);border-radius:8px;padding:10px;"><div style="font-size:.7rem;color:var(--text-secondary);">INGRESOS</div><div style="font-weight:800;color:var(--cyber-green);">${fmt(summary?.income || 0)}</div></div>
                        <div style="background:#090919;border:1px solid rgba(255,0,85,.25);border-radius:8px;padding:10px;"><div style="font-size:.7rem;color:var(--text-secondary);">GASTOS</div><div style="font-weight:800;color:var(--cyber-pink);">${fmt(summary?.expenses || 0)}</div></div>
                        <div style="background:#090919;border:1px solid rgba(57,255,20,.25);border-radius:8px;padding:10px;"><div style="font-size:.7rem;color:var(--text-secondary);">RESULTADO</div><div style="font-weight:800;color:${(summary?.netProfit || 0) >= 0 ? 'var(--cyber-green)' : 'var(--danger)'};">${fmt(summary?.netProfit || 0)}</div></div>
                        <div style="background:#090919;border:1px solid rgba(0,240,255,.25);border-radius:8px;padding:10px;"><div style="font-size:.7rem;color:var(--text-secondary);">IVA 303</div><div style="font-weight:800;color:var(--cyber-cyan);">${fmt(summary?.model303Result || 0)}</div></div>
                        <div style="background:#090919;border:1px solid rgba(255,0,85,.25);border-radius:8px;padding:10px;"><div style="font-size:.7rem;color:var(--text-secondary);">${summary?.modelo130Exento ? '130 EXENTO' : (fiscalMode === 'sociedad' ? 'IS' : 'IRPF 130')}</div><div style="font-weight:800;color:var(--cyber-pink);">${fmt(summary?.model130Result || 0)}</div></div>
                    </div>
                    ${!isAnnual ? `
                    <div style="border:1px solid ${(c303 || c130) ? 'var(--cyber-green)' : 'var(--border-color)'};border-radius:8px;padding:10px 12px;margin-bottom:12px;background:${(c303 || c130) ? 'rgba(57,255,20,.04)' : 'rgba(255,255,255,.02)'};font-size:.8rem;">
                        <div style="font-weight:700;margin-bottom:6px;color:${(c303 || c130) ? 'var(--cyber-green)' : 'var(--text-secondary)'};">${(c303 || c130) ? '✅ Periodo presentado en Hacienda' : '🔒 Periodo pendiente de presentar'}</div>
                        ${c303 ? `<div>303 presentado: <b>${fmt(c303.importePresentado)}</b></div>` : ''}
                        ${c130 ? `<div>130 presentado: <b>${fmt(c130.importePresentado)}</b></div>` : ''}
                        ${(c303?.referencia || c130?.referencia) ? `<div style="color:var(--text-secondary);">Ref: ${this.escapeHtml(c303?.referencia || c130?.referencia)}</div>` : ''}
                        ${hasDev ? `<div style="color:#f59e0b;margin-top:4px;">⚠️ Posible complementaria: 303 ${fmt(dev303)} · 130 ${fmt(dev130)}</div>` : ''}
                        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
                            ${(!c303 && !c130) ? `<button type="button" id="detail-close-period" class="btn btn-sm btn-primary">🔒 Cerrar periodo (303 + 130)</button>` : ''}
                            ${c303 ? `<button type="button" class="btn btn-sm btn-secondary detail-reopen" data-tipo="303">🔓 Reabrir 303</button>` : ''}
                            ${c130 ? `<button type="button" class="btn btn-sm btn-secondary detail-reopen" data-tipo="130">🔓 Reabrir 130</button>` : ''}
                        </div>
                    </div>` : ''}
                    <div style="display:flex;gap:8px;margin-bottom:8px;">
                        <button type="button" id="detail-tab-income" class="btn btn-sm" style="border:1px solid var(--cyber-green);color:var(--cyber-green);background:rgba(57,255,20,.12);">Ingresos (${incomesHtml.length})</button>
                        <button type="button" id="detail-tab-expense" class="btn btn-sm btn-secondary">Gastos (${gastosHtml.length})</button>
                    </div>
                    <div id="detail-income-list" style="max-height:260px;overflow:auto;border:1px solid var(--border-color);border-radius:8px;">${listIncome}</div>
                    <div id="detail-expense-list" style="display:none;max-height:260px;overflow:auto;border:1px solid var(--border-color);border-radius:8px;">${listGastos}</div>
                </div>`;
            document.body.appendChild(overlay);
            const close = () => overlay.remove();
            overlay.querySelector('#detail-close').onclick = close;
            overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
            overlay.querySelector('#detail-tab-income').onclick = () => {
                overlay.querySelector('#detail-income-list').style.display = 'block';
                overlay.querySelector('#detail-expense-list').style.display = 'none';
                overlay.querySelector('#detail-tab-income').style.background = 'rgba(57,255,20,.12)';
                overlay.querySelector('#detail-tab-income').style.color = 'var(--cyber-green)';
                overlay.querySelector('#detail-tab-expense').style.background = 'transparent';
                overlay.querySelector('#detail-tab-expense').style.color = 'var(--text-secondary)';
            };
            overlay.querySelector('#detail-tab-expense').onclick = () => {
                overlay.querySelector('#detail-income-list').style.display = 'none';
                overlay.querySelector('#detail-expense-list').style.display = 'block';
                overlay.querySelector('#detail-tab-expense').style.background = 'rgba(255,0,85,.12)';
                overlay.querySelector('#detail-tab-expense').style.color = 'var(--cyber-pink)';
                overlay.querySelector('#detail-tab-income').style.background = 'transparent';
                overlay.querySelector('#detail-tab-income').style.color = 'var(--text-secondary)';
            };
            overlay.querySelectorAll('[data-detail-export]').forEach(btn => btn.onclick = async () => {
                const type = btn.dataset.detailExport;
                try {
                    if (type === 'csv') await this.exportFiscalCSV(y, qNum);
                    else if (type === 'events') await this.exportEventosVeriFactuCSV(y, qNum);
                    else if (type === 'annual') await this.exportAnnualTaxReportCSV(y);
                    else if (type === 'pdf') await window.ReportExporter.exportFiscalPdf(y, isAnnual ? ('Año ' + y) : (`${qNum}T ${y}`));
                } catch (e) { app.showToast('Error exportando: ' + (e.message || e), 'error'); }
            });
            overlay.querySelector('#detail-close-period')?.addEventListener('click', () => {
                close();
                this.openClosePeriodDialog(y, qNum, summary);
            });
            overlay.querySelectorAll('.detail-reopen').forEach(btn => btn.onclick = async () => {
                const tipo = btn.dataset.tipo;
                const c = tipo === '303' ? c303 : c130;
                if (!c) return;
                const motivo = prompt('Motivo de reapertura (queda registrado):', 'Reapertura para corrección');
                if (motivo === null) return;
                await this.reabrirPeriodoFiscal(c, motivo);
                close();
            });
        } catch (e) {
            console.error('openPeriodDetail', e);
            app.showToast('Error abriendo detalle: ' + (e.message || e), 'error');
        }
    }

    async renderBienesTab() {
        const host = document.getElementById('bienes-list');
        if (!host) return;
        try {
            const year = this.currentYear;
            const allAssets = await db.getAllFixedAssets().catch(() => []);
            const assets = this._filterBranchAssets(allAssets);
            const totalAnio = FiscalEngine.acumuladaAnual(assets, year);
            const yl = document.getElementById('bienes-year-label');
            if (yl) yl.textContent = String(year);
            const totalEl = document.getElementById('bienes-total');
            if (totalEl) totalEl.textContent = this.formatPrice(FiscalEngine.round2(totalAnio));
            if (!assets.length) {
                host.innerHTML = `<div style="text-align:center;padding:28px;color:var(--text-secondary);"><div style="font-size:2rem;margin-bottom:8px;">🏗️</div>Sin bienes registrados</div>`;
                return;
            }
            host.innerHTML = assets.map(a => {
                const cuota = FiscalEngine.cuotaAnual(a, year);
                const adq = new Date(a.fechaAdquisicion).toLocaleDateString('es-ES');
                return `<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;padding:14px;border:1px solid rgba(0,240,255,.25);border-radius:10px;background:#090919;flex-wrap:wrap;">
                    <div style="flex:1;min-width:200px;">
                        <div style="font-weight:800;color:#fff;font-size:.95rem;">${this.escapeHtml(a.nombre || 'Bien')}</div>
                        <div style="font-size:.78rem;color:var(--text-secondary);margin-top:4px;">${this.escapeHtml(a.categoria || 'INFORMATICA')} · ${FiscalEngine.num(a.porcentajeAnual, 25)}% anual</div>
                        <div style="font-size:.78rem;color:var(--text-secondary);">Adquisición: ${this.formatPrice(FiscalEngine.num(a.valorAdquisicion, 0))} · ${adq}</div>
                        ${FiscalEngine.num(a.ivaSoportado, 0) > 0 ? `<div style="font-size:.78rem;color:var(--text-secondary);">IVA 303: ${this.formatPrice(FiscalEngine.num(a.ivaSoportado, 0))}</div>` : ''}
                        <div style="font-size:.84rem;font-weight:700;color:var(--cyber-cyan);margin-top:5px;">Cuota ${year}: ${this.formatPrice(FiscalEngine.round2(cuota))}</div>
                    </div>
                    <button type="button" class="btn btn-sm btn-secondary btn-fa-del-tab" data-id="${this.escapeHtml(a.id)}" style="color:var(--danger);border-color:var(--danger);">🗑️ Eliminar</button>
                </div>`;
            }).join('');
            host.querySelectorAll('.btn-fa-del-tab').forEach(btn => btn.onclick = async () => {
                if (!confirm('¿Eliminar este bien?')) return;
                await db.deleteFixedAsset(btn.dataset.id);
                await this.renderBienesTab();
                await this.renderDashboard();
                app.showToast('Bien eliminado', 'success');
            });
        } catch (e) { console.warn('renderBienesTab', e); }
    }

    // Custom Confirm Dialog
    // Force close any invisible overlay blocking the screen
    forceResetModals() {
        document.querySelectorAll('.modal-overlay').forEach(el => {
            if (!el.classList.contains('active')) {
                el.style.pointerEvents = 'none'; // Ensure invisible overlays are click-through
            }
        });
    }

    // New Sync Method
    async syncIngresos() {
        const btn = document.getElementById('btn-sync-ingresos');
        if (btn) {
            btn.style.transition = 'transform 0.5s';
            btn.style.transform = 'rotate(360deg)';
        }

        // Force refresh data
        await this.renderDashboard();

        if (btn) {
            setTimeout(() => btn.style.transform = 'none', 500);
        }
        app.showToast(i18n.t('ges_sync_success'), 'success');
    }

    // Custom Confirm Dialog
    // Custom Confirm Dialog - Bulletproof Version
    confirm(message) {
        this.forceResetModals();

        return new Promise((resolve) => {
            const modal = document.getElementById('modal-confirm');
            const btnOk = document.getElementById('btn-confirm-ok');
            const btnCancel = document.getElementById('btn-confirm-cancel');
            const msg = document.getElementById('confirm-message');

            if (!modal || !btnOk) {
                // Fallback if elements are missing
                resolve(window.confirm(message));
                return;
            }

            msg.textContent = message;
            modal.classList.add('active');

            // FORCE STYLES (Fix z-index/pointer-events issues)
            btnOk.style.position = 'relative'; // Crucial for z-index
            btnOk.style.zIndex = '20000';
            btnOk.style.pointerEvents = 'auto'; // Force clickable
            btnOk.style.cursor = 'pointer';

            btnCancel.style.position = 'relative';
            btnCancel.style.zIndex = '20000';
            btnCancel.style.pointerEvents = 'auto';

            const cleanup = () => {
                modal.classList.remove('active');
                btnOk.onclick = null;
                btnCancel.onclick = null;
            };

            btnOk.onclick = (e) => {
                if (e) { e.preventDefault(); e.stopPropagation(); }
                cleanup();
                resolve(true);
            };

            btnCancel.onclick = (e) => {
                if (e) { e.preventDefault(); e.stopPropagation(); }
                cleanup();
                resolve(false);
            };
        });
    }




    async checkAccess() {
        // Simple check, can be expanded
        const lock = document.getElementById('nav-gestor');
        if (lock) {
            lock.addEventListener('click', async (e) => {
                // Determine if we need PIN
                const pin = await db.getConfig('app_pin');
                if (pin) {
                    const input = await app.showPrompt({
                        title: i18n.t('ges_access_title'),
                        message: i18n.t('ges_access_msg'),
                        placeholder: '****',
                        inputType: 'password',
                        icon: '🔒'
                    });
                    if (input !== pin) {
                        app.showInfoModal({
                            type: 'warning',
                            title: i18n.t('ges_access_denied_title'),
                            message: i18n.t('ges_access_denied_msg')
                        });
                        e.preventDefault();
                        e.stopPropagation();
                        e.stopImmediatePropagation(); // Ensure we stop navigation
                        return false;
                    }
                }
            }, true); // CAPTURE PHASE: Run this BEFORE navigation.js
        }
    }

    /**
     * Determine Quarter: 1T, 2T, 3T, 4T
     */
    getQuarter(date) {
        const month = date.getMonth() + 1; // 1-12
        if (month <= 3) return '1T';
        if (month <= 6) return '2T';
        if (month <= 9) return '3T';
        return '4T';
    }

    /**
     * Format price with global currency
     */
    formatPrice(precio) {
        return app.formatPrice(precio);
    }

    renderFilters() {
        const selQ = document.getElementById('gestor-quarter');
        const selY = document.getElementById('gestor-year');
        if (!selQ || !selY) return;

        selQ.innerHTML = `
            <option value="1T">${i18n.t('ges_q1')}</option>
            <option value="2T">${i18n.t('ges_q2')}</option>
            <option value="3T">${i18n.t('ges_q3')}</option>
            <option value="4T">${i18n.t('ges_q4')}</option>
        `;
        selQ.value = this.currentQuarter;

        const currentY = new Date().getFullYear();
        selY.innerHTML = `
            <option value="${currentY}">${currentY}</option>
            <option value="${currentY - 1}">${currentY - 1}</option>
        `;
        selY.value = this.currentYear;
    }

    addConceptRow(value = '') {
        const container = document.getElementById('gasto-conceptos-container');
        if (!container) return;

        const div = document.createElement('div');
        div.className = 'concepto-row';
        div.style.cssText = 'display:flex; gap:5px; align-items:center;';

        div.innerHTML = `
            <input type="text" class="form-input concepto-input" placeholder="${i18n.t('ges_th_concept')}..." value="${value.replace(/"/g, '&quot;')}">
            <button type="button" class="btn-del-row" style="color:#ef4444; background:none; border:none; cursor:pointer; font-size:1.2rem; padding:0 5px;">×</button>
        `;

        div.querySelector('.btn-del-row').addEventListener('click', () => {
            if (container.children.length > 1) {
                div.remove();
            } else {
                div.querySelector('input').value = ''; // Don't remove last one, just clear
            }
        });

        container.appendChild(div);

        // Focus if empty (manual add)
        if (!value) {
            const input = div.querySelector('input');
            if (input) setTimeout(() => input.focus(), 50);
        }
    }

    async openModal() {
        document.getElementById('modal-gasto').classList.add('active');
        document.getElementById('form-gasto').reset();
        await this.populateTaxOptions('gasto');

        // Reset Concept Container
        const container = document.getElementById('gasto-conceptos-container');
        if (container) {
            container.innerHTML = '';
            this.addConceptRow(); // Add one empty
        }

        // Defaults
        const now = new Date();
        document.getElementById('gasto-fecha').value = now.toISOString().split('T')[0];
        document.getElementById('gasto-trimestre').value = this.getQuarter(now);
        document.getElementById('gasto-anio').value = now.getFullYear();

        // Clear ID & Manual Clear (More robust than reset)
        document.getElementById('gasto-id').value = '';
        document.getElementById('gasto-proveedor').value = '';
        document.getElementById('gasto-nif').value = '';
        const gfNum = document.getElementById('gasto-numero-factura'); if (gfNum) gfNum.value = '';
        const gfCat = document.getElementById('gasto-categoria-personalizada'); if (gfCat) gfCat.value = '';
        document.getElementById('gasto-total').value = '';

        // Categoría default
        if (document.getElementById('gasto-categoria')) document.getElementById('gasto-categoria').selectedIndex = 0;

        // Reset calculated display fields explicitly
        document.getElementById('gasto-calc-base').textContent = this.formatPrice(0);
        document.getElementById('gasto-calc-iva').textContent = this.formatPrice(0);

        // Focus first field
        document.getElementById('gasto-fecha').focus();

        this.calcBreakdown();
    }

    closeModal() {
        document.getElementById('modal-gasto').classList.remove('active');
        this.stopCamera(); // Stop camera if running
    }

    calcBreakdown() {
        const totalEl = document.getElementById('gasto-total');
        const rateEl = document.getElementById('gasto-iva-type');

        if (!totalEl || !rateEl) return;

        const total = parseFloat(totalEl.value) || 0;
        const rate = parseFloat(rateEl.value) || 0;

        // Total = Base * (1 + rate/100) -> Base = Total / (1 + rate/100)
        const base = total / (1 + rate / 100);
        const iva = total - base;

        const baseEl = document.getElementById('gasto-calc-base');
        const ivaEl = document.getElementById('gasto-calc-iva');

        if (baseEl) baseEl.textContent = this.formatPrice(base);
        if (ivaEl) ivaEl.textContent = this.formatPrice(iva);
    }

    async saveGasto() {
        const fechaEl = document.getElementById('gasto-fecha');
        const totalEl = document.getElementById('gasto-total');
        const rateEl = document.getElementById('gasto-iva-type');
        const provEl = document.getElementById('gasto-proveedor');
        const catEl = document.getElementById('gasto-categoria'); // Defined here

        if (!fechaEl || !totalEl || !rateEl) {
            console.error("Missing Gasto Form Elements");
            app.showToast(i18n.t('ges_error_form'), 'error');
            return;
        }

        const fechaVal = fechaEl.value;
        const total = parseFloat(totalEl.value) || 0;
        const rate = parseFloat(rateEl.value) || 0;

        const base = total / (1 + rate / 100);
        const iva = total - base;

        const irpfEl = document.getElementById('gasto-deducible-irpf');
        const idVal = document.getElementById('gasto-id').value;

        // Gather items
        const rawItems = Array.from(document.querySelectorAll('.concepto-input'))
            .map(i => i.value.trim())
            .filter(v => v.length > 0);

        const finalConcepto = rawItems.length > 0 ? rawItems.join('\n') : i18n.t('ges_default_concept');

        // Calculate Quarter/Year safely from Date
        const dateObj = new Date(fechaVal);
        const safeQuarter = this.getQuarter(dateObj);
        const safeYear = dateObj.getFullYear();

        const porcDeducibleEl = document.getElementById('gasto-porcentaje-deducible');
        const porcentajeDeducible = porcDeducibleEl ? parseInt(porcDeducibleEl.value) || 100 : 100;

        const expense = {
            fecha: fechaVal,
            trimestre: safeQuarter,
            anio: safeYear,
            proveedor: provEl ? provEl.value.toUpperCase() : i18n.t('ges_default_provider'),
            nif: document.getElementById('gasto-nif')?.value?.toUpperCase() || '',
            nfactura: document.getElementById('gasto-numero-factura')?.value?.trim() || '',
            numeroFactura: document.getElementById('gasto-numero-factura')?.value?.trim() || '',
            numero_factura: document.getElementById('gasto-numero-factura')?.value?.trim() || '',
            concepto: finalConcepto,
            categoria: (document.getElementById('gasto-categoria-personalizada')?.value.trim() || (catEl ? catEl.value : 'Otros')),
            deducible_irpf: 1,
            porcentajeDeducible,
            base: base,
            iva_rate: rate,
            iva_cuota: iva,
            total: total,
            created_at: idVal ? undefined : Date.now() // Don't overwrite created_at on edit
        };

        if (idVal) expense.id = parseInt(idVal);

        if (total <= 0) {
            app.showInfoModal({
                type: 'error',
                title: i18n.t('ges_invalid_amount_title'),
                message: i18n.t('ges_invalid_amount_msg')
            });
            return;
        }

        try {
            await db.addGasto(expense);
            app.showToast(i18n.t('toast_saved'), 'success');
            this.closeModal();

            // Auto-switch view to match the saved expense
            this.currentQuarter = safeQuarter;
            this.currentYear = safeYear;
            // Update UI filters
            if (document.getElementById('gestor-quarter')) document.getElementById('gestor-quarter').value = safeQuarter;
            if (document.getElementById('gestor-year')) document.getElementById('gestor-year').value = safeYear;

            this.renderDashboard();
        } catch (e) {
            console.error(e);
            app.showToast(i18n.t('toast_error') + ': ' + e.message, 'error');
        }
    }

    async checkVerifactuIntegrity() {
        const box = document.getElementById('gestor-verifactu-warning');
        if (!box) return;
        try {
            const flag = await db.getConfig('verifactu_enabled');
            const enabled = flag === true || flag === 'true' || flag === 1 || flag === '1';
            if (!enabled) { box.style.display = 'none'; return; }
            if (!window.VerifactuHasher?.validarCadenaEventos) { box.style.display = 'none'; return; }
            const sid = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
            const eventos = (await db.getVerifactuEventos()).filter(e =>
                String(e.sucursalId || e.sucursal_id || 'default') === String(sid));
            if (!eventos.length) { box.style.display = 'none'; return; }
            const res = await window.VerifactuHasher.validarCadenaEventos(eventos);
            if (res.valido) { box.style.display = 'none'; return; }
            box.innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;">
                <div>⚠️ <strong>Cadena VeriFactu con errores</strong> (${eventos.length} eventos en la sucursal): ${this.escapeHtml(res.error || 'Integridad no válida')}</div>
                <button type="button" id="btn-repair-verifactu" class="btn btn-secondary btn-sm" style="border-color:var(--status-error,#ef4444);color:var(--status-error,#ef4444);">🛠️ Reconstruir cadena fiscal</button>
            </div>`;
            box.style.display = 'block';
            const btn = box.querySelector('#btn-repair-verifactu');
            if (btn) btn.onclick = () => this.repairVerifactuChain();
        } catch (e) {
            console.warn('checkVerifactuIntegrity:', e);
            box.style.display = 'none';
        }
    }

    /** Reconstrucción de la cadena VeriFactu (equivalente a Android VerifactuBackfillWorker + clearLocalVerifactuChain). */
    async repairVerifactuChain() {
        if (!await this.confirm('Se reconstruirá la cadena VeriFactu de la sucursal: se eliminarán los eventos locales y se recalcularán los hashes de las facturas. ¿Continuar?')) return;
        try {
            const sid = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
            const allFacturas = this._filterBranchData(await db.getAllFacturas());
            const eventos = await db.getVerifactuEventos();
            const eventosSucursal = (eventos || []).filter(e => String(e.sucursalId || e.sucursal_id || 'default') === String(sid));
            if (typeof db.deleteFromStore === 'function') {
                for (const ev of eventosSucursal) { try { await db.deleteFromStore('verifactu_eventos', ev.id); } catch (_) {} }
            }
            // Limpiar hashes de facturas de la sucursal
            const fiscal = allFacturas.filter(f => FiscalEngine.esFacturaComputable(f)).sort((a, b) => {
                const fa = FiscalEngine.toMillis(a.fecha ?? a.fecha_creacion ?? a.created_at);
                const fb = FiscalEngine.toMillis(b.fecha ?? b.fecha_creacion ?? b.created_at);
                return fa - fb || String(a.id).localeCompare(String(b.id));
            });
            for (const f of fiscal) {
                if (f.hashVerifactu || f.hashEventoId) {
                    f.hashVerifactu = null;
                    f.hashEventoId = null;
                    f.hash_evento_id = null;
                    f.verifactuSecuencia = null;
                    await db.saveFactura(f);
                }
            }
            let previo = await db.getLastVerifactuEvento(sid);
            let prevHash = previo?.hashEvento || null;
            let seq = previo ? Number(previo.secuencia || 0) : 0;
            let first = true;
            let count = 0;
            for (const f of fiscal) {
                if (f.hashVerifactu && f.hashEventoId) { prevHash = f.hashVerifactu; first = false; continue; }
                if (window.VerifactuHasher?.generarEventoFiscalDesdeFactura) {
                    try {
                        const evento = await window.VerifactuHasher.generarEventoFiscalDesdeFactura(f, 'EMISION', null, previo);
                        const saved = await db.getFactura(f.id);
                        saved.hashVerifactu = evento.hashEvento;
                        saved.verifactuSecuencia = evento.secuencia;
                        saved.hashEventoId = evento.id;
                        saved.hash_evento_id = evento.id;
                        if (evento.aeatEnvelope) { saved.desglose_iva = evento.aeatEnvelope; saved.desgloseIva = evento.aeatEnvelope; }
                        await db.saveFactura(saved);
                        await db.addVerifactuEvento(evento);
                        previo = evento; prevHash = evento.hashEvento; seq = Number(evento.secuencia || 0); first = false; count++;
                    } catch (e) { console.warn('reparar evento factura', f.id, e); }
                }
            }
            app.showToast(`Cadena VeriFactu reconstruida: ${count} evento(s) en la sucursal`, 'success');
            await this.renderDashboard();
        } catch (e) {
            console.error('repairVerifactuChain:', e);
            app.showToast('Error reconstruyendo cadena: ' + (e.message || e), 'error');
        }
    }

    async renderDashboard() {
        const annualView = await db.getConfig('gestor_annual_view');
        const isAnnual = annualView === true || annualView === 'true';
        this.isAnnualView = isAnnual;
        const accountingMode = await db.getConfig('accounting_mode') || 'spain';
        const isIntl = accountingMode === 'international';

        // Update labels
        this.applyInternationalMode(isIntl);
        this.checkVerifactuIntegrity();
        this.updateGestorPeriodChips();
        this.renderGestorQuarterCards();
        if (document.getElementById('gestor-tab-bienes')?.style.display === 'block') this.renderBienesTab();

        // Update title based on view
        const summaryTitle = document.getElementById('ges-summary-title');
        if (summaryTitle) {
            summaryTitle.textContent = isAnnual ?
                i18n.t('ges_annual_summary') || 'Resumen Anual' :
                i18n.t('ges_quarterly_summary');
        }

        // Update filters visibility based on view
        const quarterFilter = document.getElementById('gestor-quarter-container');
        if (quarterFilter) {
            quarterFilter.style.display = isAnnual ? 'none' : 'flex';
        }

        // 1. Get Expenses for period (misma lógica que el motor Android: fecha + trimestre)
        const allGastos = this._filterBranchData(await db.getAllGastos());
        const gastoYear = (g) => {
            const ms = g.fecha ? new Date(g.fecha).getTime() : 0;
            if (ms && !isNaN(ms)) return new Date(ms).getFullYear();
            return Number(g.anio) || 0;
        };
        const gastoQuarter = (g) => {
            const t = Number(g.trimestre);
            if (Number.isInteger(t) && t >= 1 && t <= 4) return t;
            const d = new Date(g.fecha);
            return isNaN(d) ? 0 : Math.floor(d.getMonth() / 3) + 1;
        };
        let qGastos;

        if (isAnnual) {
            qGastos = allGastos.filter(g => !FiscalEngine.isFiscalExcluded(g) && gastoYear(g) === this.currentYear);
        } else {
            qGastos = allGastos.filter(g => !FiscalEngine.isFiscalExcluded(g) && gastoQuarter(g) === Number(this.currentQuarter) && gastoYear(g) === this.currentYear);
        }

        // Render Table
        const tbody = document.getElementById('gastos-tbody');
        tbody.innerHTML = '';
        if (qGastos.length === 0) {
            document.getElementById('gastos-empty').style.display = 'block';
            document.getElementById('gastos-list').style.display = 'none';
        } else {
            document.getElementById('gastos-empty').style.display = 'none';
            document.getElementById('gastos-list').style.display = 'block';

            qGastos.forEach(g => {
                const tr = document.createElement('tr');
                const pct = g.porcentajeDeducible !== undefined ? g.porcentajeDeducible : 100;
                tr.innerHTML = `
                    <td style="text-align:center;"><input type="checkbox" class="chk-gasto" data-id="${g.id}" style="accent-color: var(--cyber-pink); cursor:pointer;"></td>
                    <td style="white-space: nowrap;">${new Date(g.fecha).toLocaleDateString()}</td>
                    <td style="max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${g.proveedor}</td>
                    <td style="max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${(g.concepto || '').replace(/\n/g, ', ')}</td>
                    <td style="text-align: right; white-space: nowrap;">${this.formatPrice(g.base)}</td>
                    <td style="text-align: right; white-space: nowrap;">${this.formatPrice(g.iva_cuota)}</td>
                    <td style="text-align: right; white-space: nowrap;"><b>${this.formatPrice(g.total)}</b></td>
                    <td style="text-align: center; white-space: nowrap; font-size:0.85rem; color:${pct < 100 ? '#f59e0b' : 'var(--text-secondary)'};">${pct}%</td>
                    <td style="white-space: nowrap;">
                         <button class="btn-edit-gasto" data-id="${g.id}" title="${i18n.t('btn_edit')}" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; margin-right: 5px; padding: 0;">✏️</button>
                        <button class="btn-delete-gasto" data-id="${g.id}" title="${i18n.t('btn_delete')}" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 0; filter: grayscale(100%) brightness(40%) sepia(100%) hue-rotate(-50deg) saturate(600%) contrast(0.8);">🗑️</button>
                    </td>
                `;
                tbody.appendChild(tr);
            });

            // Listeners for edit
            document.querySelectorAll('.btn-edit-gasto').forEach(b => {
                b.addEventListener('click', async (e) => {
                    const id = e.target.dataset.id; await this.editGasto(id);
                });
            });

            // Listeners for delete
            document.querySelectorAll('.btn-delete-gasto').forEach(b => {
                b.addEventListener('click', async (e) => {
                    const id = e.target.dataset.id; await this.deleteGasto(id);
                });
            });
        }

        // Selección masiva / exclusión fiscal de gastos (paridad Android)
        const chkAllG = document.getElementById('chk-all-gastos');
        if (chkAllG) chkAllG.onchange = () => {
            document.querySelectorAll('.chk-gasto').forEach(c => { c.checked = chkAllG.checked; });
        };
        const bulkG = document.getElementById('btn-bulk-exclude-gastos');
        if (bulkG) bulkG.onclick = async () => {
            const ids = Array.from(document.querySelectorAll('.chk-gasto:checked')).map(c => c.dataset.id);
            if (!ids.length) { app.showToast('Selecciona al menos un gasto', 'warning'); return; }
            if (!confirm(`¿Excluir ${ids.length} gasto(s) del cálculo fiscal? No se borrarán.`)) return;
            let count = 0;
            for (const id of ids) {
                try {
                    const g = await db.getRawFromStore('gastos', id);
                    if (g) {
                        await db.addGasto({ ...g, excluido_fiscal: true, excluidoFiscal: true, excluded_from_accounting: true });
                        count++;
                    }
                } catch (e) { console.warn('exclude gasto', e); }
            }
            if (chkAllG) chkAllG.checked = false;
            app.showToast(`${count} gasto(s) excluido(s) del cálculo fiscal`, 'success');
            this.renderDashboard();
        };

        // 2. Get Incomes (Invoices) for period
        const allFacturas = this._filterBranchData(await db.getAllFacturas());
        let qFacturas;

        if (isAnnual) {
            qFacturas = allFacturas.filter(f => {
                const d = new Date(f.fecha);
                if (FiscalEngine.isFiscalExcluded(f)) return false;
                return d.getFullYear() === this.currentYear;
            });
        } else {
            qFacturas = allFacturas.filter(f => {
                const d = new Date(f.fecha);
                if (FiscalEngine.isFiscalExcluded(f)) return false;
                return this.getQuarter(d) === this.currentQuarter && d.getFullYear() === this.currentYear;
            });
        }

        // 3. Manual Incomes
        const allExtra = this._filterBranchData(await db.getAllIngresosExtra());
        const extraYear = (i) => {
            const ms = i.fecha ? new Date(i.fecha).getTime() : 0;
            if (ms && !isNaN(ms)) return new Date(ms).getFullYear();
            return Number(i.anio) || 0;
        };
        const extraQuarter = (i) => {
            const t = Number(i.trimestre);
            if (Number.isInteger(t) && t >= 1 && t <= 4) return t;
            const d = new Date(i.fecha);
            return isNaN(d) ? 0 : Math.floor(d.getMonth() / 3) + 1;
        };
        let qExtra;

        if (isAnnual) {
            qExtra = allExtra ? allExtra.filter(i => !FiscalEngine.isFiscalExcluded(i) && extraYear(i) === this.currentYear) : [];
        } else {
            qExtra = allExtra ? allExtra.filter(i => !FiscalEngine.isFiscalExcluded(i) && extraQuarter(i) === Number(this.currentQuarter) && extraYear(i) === this.currentYear) : [];
        }

        // COMBINE BOTH FOR DISPLAY
        const displayedIncomes = [
            ...qFacturas.map(f => {
                const taxRate = (f.impuestos !== undefined ? f.impuestos : (window.app_tax_rate || 21));
                const base = f.subtotal || f.base || (f.total / (1 + taxRate / 100));
                const iva = f.iva !== undefined ? f.iva : (f.iva_cuota || (f.total - base));
                return {
                    id: f.id,
                    fecha: f.fecha,
                    nfactura: f.numero,
                    cliente: f.cliente_nombre || i18n.t('ges_default_client'),
                    concepto: i18n.t('ges_repair_invoice'),
                    base: base,
                    iva_cuota: iva,
                    total: f.total,
                    is_system: true,
                    tax_label: f.tax_label,
                    ret_label: f.ret_label,
                    retencion_cuota: f.irpf || 0
                };
            }),
            ...qExtra.map(i => ({ ...i, is_system: false }))
        ].sort((a, b) => new Date(b.fecha) - new Date(a.fecha)); // Sort desc

        // Render Ingresos Table
        const ingresosTbody = document.getElementById('ingresos-tbody');
        ingresosTbody.innerHTML = '';

        if (displayedIncomes.length === 0) {
            document.getElementById('ingresos-empty').style.display = 'block';
        } else {
            document.getElementById('ingresos-empty').style.display = 'none';

            displayedIncomes.forEach(i => {
                const tr = document.createElement('tr');
                const typeBadge = i.is_system ? '<span style="font-size:0.8em; opacity:0.7">🤖</span>' : '';
                // Note: We ENABLE edit button but it will show a message
                const editDisabledStyle = i.is_system ? 'opacity: 0.5;' : '';

                tr.innerHTML = `
                <td style="padding: 8px; text-align:center;"><input type="checkbox" class="chk-ingreso" data-id="${i.id}" data-type="${i.is_system ? 'factura' : 'manual'}" style="accent-color: var(--cyber-green); cursor:pointer;"></td>
                <td style="padding: 12px; white-space: nowrap;">${new Date(i.fecha).toLocaleDateString()}</td>
                <td style="padding: 12px; white-space: nowrap;">${i.nfactura || '-'}</td>
                <td style="padding: 12px; white-space: nowrap;">${this.escapeHtml(i.cliente)} ${typeBadge}</td>
                <td style="padding: 12px; max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${this.escapeHtml(i.concepto)}</td>
                <td style="padding: 12px; text-align: right; white-space: nowrap;">${this.formatPrice(i.base)}</td>
                <td style="padding: 12px; text-align: right; white-space: nowrap;">${this.formatPrice(i.iva_cuota)}</td>
                <td style="padding: 12px; text-align: right; white-space: nowrap;"><b>${this.formatPrice(i.total)}</b></td>
                <td style="padding: 12px; white-space: nowrap; text-align: center;">
                    <button class="btn-edit-ingreso" data-id="${i.id}" title="${i18n.t('btn_edit')}" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; margin-right: 5px; padding: 0; ${editDisabledStyle}">✏️</button>
                    <button class="btn-delete-ingreso" data-id="${i.id}" data-type="${i.is_system ? 'factura' : 'manual'}" title="${i18n.t('btn_delete')}" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 0;">🗑️</button>
                </td>
            `;
                ingresosTbody.appendChild(tr);
            });

            // Listeners
            document.querySelectorAll('.btn-edit-ingreso').forEach(b => {
                b.addEventListener('click', async (e) => {
                    const id = e.target.getAttribute('data-id');
                    const type = e.target.getAttribute('data-type');

                    if (type === 'factura') {
                        app.showToast(i18n.t('ges_edit_auto_invoice_info'), 'info');
                        return;
                    }
                    await this.editIngreso(id);
                });
            });

            document.querySelectorAll('.btn-delete-ingreso').forEach(b => {
                b.addEventListener('click', async (e) => {
                    const btn = e.target.closest('button'); // Robust click handling
                    if (!btn) return;

                    const idRaw = btn.getAttribute('data-id');
                    const type = btn.getAttribute('data-type');

                    // CRITICAL FIX: Facturas use UUID (string), Manual Incomes use AutoIncrement (int)
                    const id = idRaw;

                    await this.deleteIngreso(id, type);
                });
            });
        }

        // Selección masiva / exclusión fiscal de ingresos y facturas (paridad Android)
        const chkAllI = document.getElementById('chk-all-ingresos');
        if (chkAllI) chkAllI.onchange = () => {
            document.querySelectorAll('.chk-ingreso').forEach(c => { c.checked = chkAllI.checked; });
        };
        const bulkI = document.getElementById('btn-bulk-exclude-ingresos');
        if (bulkI) bulkI.onclick = async () => {
            const checks = Array.from(document.querySelectorAll('.chk-ingreso:checked'));
            if (!checks.length) { app.showToast('Selecciona al menos un ingreso', 'warning'); return; }
            if (!confirm(`¿Excluir ${checks.length} ingreso(s) del cálculo fiscal? No se borrarán.`)) return;
            let count = 0;
            for (const chk of checks) {
                const id = chk.dataset.id;
                const type = chk.dataset.type;
                try {
                    if (type === 'factura') {
                        const f = await db.getFactura(id);
                        if (f) {
                            f.excluded_from_accounting = true;
                            f.excluido_fiscal = true;
                            f.excluidoFiscal = true;
                            await db.saveFactura(f);
                            count++;
                        }
                    } else {
                        const inc = await db.getRawFromStore('ingresos_extra', id);
                        if (inc) {
                            await db.addIngresoExtra({ ...inc, excluido_fiscal: true, excluidoFiscal: true, excluded_from_accounting: true });
                            count++;
                        }
                    }
                } catch (e) { console.warn('exclude ingreso', e); }
            }
            if (chkAllI) chkAllI.checked = false;
            app.showToast(`${count} ingreso(s) excluido(s) del cálculo fiscal`, 'success');
            this.renderDashboard();
        };

        // Store for detail modal
        this._lastFiscalData = { gastos: qGastos, facturas: qFacturas, extra: qExtra, incomes: displayedIncomes, isAnnual, isIntl };

        // 4. Fiscal Engine Calculations (paridad Android: amortizaciones, regímenes, IVA breakdown)
        let resultIva = 0, compensacionPrevia = 0, ivaPendiente = 0;
        let rendimientoNeto = 0, pagoImpuesto = 0, retencionesSoportadas = 0, pagosPrevios130 = 0;
        let rates303 = null;
        const taxEntity = await db.getConfig('tax_entity') || 'autonomo';
        const irpfCfg = parseFloat(await db.getConfig('tax_irpf'));
        const intlYield = parseFloat(await db.getConfig('intl_yield_tax'));
        const fiscalMode = isIntl ? 'international' : (taxEntity === 'sociedad' ? 'sociedad' : 'autonomo');
        const irpfRate = fiscalMode === 'sociedad' ? (irpfCfg || 25) : (fiscalMode === 'international' ? (irpfCfg || 20) : 20);
        const yieldTaxRate = fiscalMode === 'sociedad' ? (irpfCfg || 25) : (fiscalMode === 'international' ? (Number.isFinite(intlYield) ? intlYield : 20) : 20);
        let fiscalSummary = null;
        if (window.FiscalEngine) {
            const fe = new FiscalEngine();
            try {
                if (isAnnual) {
                    fiscalSummary = await fe.calculateAnnualSummary(this.currentYear, fiscalMode, irpfRate, { yieldTaxRate });
                    resultIva = fiscalSummary.model303Result;
                    compensacionPrevia = 0;
                    ivaPendiente = fiscalSummary.model303Result < 0 ? fiscalSummary.model303Result : 0;
                    rendimientoNeto = fiscalSummary.netProfit;
                    pagoImpuesto = fiscalSummary.model130Result;
                    retencionesSoportadas = fiscalSummary.irpfRetained;
                    pagosPrevios130 = fiscalSummary.previousModel130Paid || 0;
                } else {
                    const qNum = parseInt(this.currentQuarter, 10) || 1;
                    const summaries = await fe.calculateYearSummaries(this.currentYear, fiscalMode, irpfRate, { yieldTaxRate });
                    fiscalSummary = summaries.find(s => s.quarter === qNum) || summaries[qNum - 1] || null;
                    if (fiscalSummary) {
                        rates303 = fiscalSummary.rates;
                        resultIva = fiscalSummary.model303Result;
                        compensacionPrevia = fiscalSummary.compensacionPrevia;
                        ivaPendiente = fiscalSummary.ivaPendiente;
                        rendimientoNeto = fiscalSummary.rendimientoNeto;
                        pagoImpuesto = fiscalSummary.model130Result;
                        retencionesSoportadas = fiscalSummary.retencionesSoportadas;
                        pagosPrevios130 = fiscalSummary.pagosPrevios;
                    }
                }
            } catch (e) { console.error('Fiscal calc error:', e); }
        }

        // Fallback si el motor fiscal no estuviera disponible
        if (!fiscalSummary) {
            const totalIvaRepercutido = displayedIncomes.reduce((acc, i) => acc + (i.iva_cuota || 0), 0);
            const totalIvaSoportado = qGastos.reduce((acc, g) => acc + (g.iva_cuota || 0) * ((g.porcentajeDeducible !== undefined ? g.porcentajeDeducible : 100) / 100), 0);
            resultIva = totalIvaRepercutido - totalIvaSoportado;
            const totalIngresosBase = displayedIncomes.reduce((acc, i) => acc + (i.base || 0), 0);
            const totalGastosBase = qGastos.reduce((acc, g) => acc + ((g.base || 0) * ((g.porcentajeDeducible !== undefined ? g.porcentajeDeducible : 100) / 100)), 0);
            rendimientoNeto = totalIngresosBase - totalGastosBase;
            pagoImpuesto = Math.max(0, rendimientoNeto * (yieldTaxRate / 100));
        }

        document.getElementById('tax-iva-balance').textContent = this.formatPrice(resultIva);
        document.getElementById('tax-iva-balance').style.color = resultIva > 0 ? '#ef4444' : '#10b981';

        const lblIrpf = document.getElementById('label-irpf-summary');

        if (lblIrpf) {
            lblIrpf.textContent = isIntl ? (await db.getConfig('intl_ret_label') || i18n.t('ges_tax_irpf')) :
                (taxEntity === 'sociedad' ? i18n.t('set_tax_irpf_label_sociedad') : i18n.t('set_tax_irpf_label_autonomo'));
        }

        const elIrpfBalance = document.getElementById('tax-irpf-balance');
        if (elIrpfBalance) {
            elIrpfBalance.textContent = this.formatPrice(pagoImpuesto);
            elIrpfBalance.style.color = pagoImpuesto > 0 ? '#ef4444' : '#10b981';
        }

        const elNetResult = document.getElementById('tax-net-result');
        if (elNetResult) {
            const netResultDisplay = fiscalSummary ? fiscalSummary.netProfit : rendimientoNeto;
            elNetResult.textContent = this.formatPrice(netResultDisplay);
            elNetResult.style.color = netResultDisplay >= 0 ? 'var(--electric-cyan)' : '#ef4444';
        }

        // Show/hide carry-forward indicator
        const cfEl = document.getElementById('tax-carryforward');
        if (cfEl) {
            if (ivaPendiente < 0) {
                cfEl.textContent = `Arrastre: ${this.formatPrice(ivaPendiente)}`;
                cfEl.style.display = 'block';
            } else if (compensacionPrevia < 0) {
                cfEl.textContent = `Arrastre usado: ${this.formatPrice(compensacionPrevia)}`;
                cfEl.style.display = 'block';
            } else {
                cfEl.style.display = 'none';
            }
        }

        // Enable detail button
        const btnDetalle = document.getElementById('btn-fiscal-detalle');
        if (btnDetalle) {
            btnDetalle.style.display = 'inline-flex';
            btnDetalle.onclick = () => this._showFiscalDetalle(rates303, {
                resultIva, compensacionPrevia, ivaPendiente,
                rendimientoNeto, pagoImpuesto, retencionesSoportadas, pagosPrevios130,
                totalRepercutido: fiscalSummary ? (fiscalSummary.vatCollected || 0) : displayedIncomes.reduce((s, i) => s + (i.iva_cuota || 0), 0),
                totalSoportado: fiscalSummary ? (fiscalSummary.vatPaid || 0) : qGastos.reduce((s, g) => s + (g.iva_cuota || 0) * ((g.porcentajeDeducible !== undefined ? g.porcentajeDeducible : 100) / 100), 0)
            }, { isIntl, taxEntity, yieldTaxRate, fiscalMode, irpfRate, amortizacion: fiscalSummary ? fiscalSummary.amortizacion : 0 });
        }
    }

    // ── Balance y Trimestres (paridad Android) ──
    async openBalanceModal() {
        const existing = document.getElementById('modal-fiscal-balance');
        if (existing) existing.remove();
        const isIntl = (await db.getConfig('accounting_mode') || 'spain') === 'international';
        const taxEntity = await db.getConfig('tax_entity') || 'autonomo';
        const fiscalMode = isIntl ? 'international' : (taxEntity === 'sociedad' ? 'sociedad' : 'autonomo');
        const irpfCfg = parseFloat(await db.getConfig('tax_irpf'));
        const irpfRate = fiscalMode === 'sociedad' ? (irpfCfg || 25) : (fiscalMode === 'international' ? (irpfCfg || 20) : 20);
        const intlYield = parseFloat(await db.getConfig('intl_yield_tax'));
        const yieldTaxRate = fiscalMode === 'sociedad' ? (irpfCfg || 25) : (fiscalMode === 'international' ? (Number.isFinite(intlYield) ? intlYield : 20) : 20);
        const fe = new FiscalEngine();
        const year = this.currentYear;
        let summaries = [];
        let annual = null;
        try {
            summaries = await fe.calculateYearSummaries(year, fiscalMode, irpfRate, { yieldTaxRate });
            annual = await fe.calculateAnnualSummary(year, fiscalMode, irpfRate, { yieldTaxRate });
        } catch (e) { console.error('Balance fiscal error:', e); }
        const sid = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
        const allClosings = await db.getAllFiscalClosings().catch(() => []);
        const closings = (allClosings || []).filter(c => String(c.sucursalId || c.sucursal_id || 'default') === String(sid));
        const getClosing = (y, q, tipo) => closings.find(c =>
            Number(c.year) === Number(y) && Number(c.quarter) === Number(q) &&
            String(c.tipo || '') === String(tipo) &&
            (!c.reopenedAt || Number(c.reopenedAt) === 0)) || null;

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.id = 'modal-fiscal-balance';
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:10050;';
        const modal = document.createElement('div');
        modal.style.cssText = 'background:var(--bg-primary);border:1px solid var(--cyber-cyan);border-radius:12px;padding:20px;max-width:950px;width:95%;max-height:88vh;overflow-y:auto;';
        const fmt = (n) => this.formatPrice(FiscalEngine.round2(n));
        const card = (s) => {
            const c303 = s.isAnnual ? null : getClosing(s.year, s.quarter, '303');
            const c130 = s.isAnnual ? null : getClosing(s.year, s.quarter, '130');
            const dev303 = c303 ? FiscalEngine.round2((s.model303Result || 0) - FiscalEngine.num(c303.importePresentado ?? c303.importe_presentado, 0)) : 0;
            const dev130 = c130 ? FiscalEngine.round2((s.model130Result || 0) - FiscalEngine.num(c130.importePresentado ?? c130.importe_presentado, 0)) : 0;
            const hasDev = Math.abs(dev303) >= 0.01 || Math.abs(dev130) >= 0.01;
            let closingHtml = '';
            if (!s.isAnnual) {
                if (c303 || c130) {
                    const refer = (c303?.referencia || c130?.referencia || '');
                    closingHtml = `
                    <div style="margin-top:8px;padding:8px 10px;border:1px solid var(--status-completed,#10b981);border-radius:6px;background:rgba(16,185,129,.05);font-size:0.78rem;">
                        <div style="font-weight:700;color:var(--status-completed,#10b981);">✅ Periodo cerrado / presentado</div>
                        ${c303 ? `<div>303: presentado <b>${fmt(c303.importePresentado)}</b> · ${c303.fechaPresentacion ? new Date(c303.fechaPresentacion).toLocaleDateString() : '-'}</div>` : ''}
                        ${c130 ? `<div>130/IS: presentado <b>${fmt(c130.importePresentado)}</b> · ${c130.fechaPresentacion ? new Date(c130.fechaPresentacion).toLocaleDateString() : '-'}</div>` : ''}
                        ${refer ? `<div style="color:var(--text-secondary);">Referencia: ${this.escapeHtml(refer)}</div>` : ''}
                        ${hasDev ? `<div style="margin-top:5px;color:#f59e0b;">⚠️ Posible complementaria: 303 difiere ${fmt(dev303)} · 130 difiere ${fmt(dev130)}</div>` : ''}
                        <div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;">
                            ${c303 ? `<button type="button" class="btn btn-sm btn-secondary btn-reopen-closing" data-id="${this.escapeHtml(c303.id)}">🔓 Reabrir 303</button>` : ''}
                            ${c130 ? `<button type="button" class="btn btn-sm btn-secondary btn-reopen-closing" data-id="${this.escapeHtml(c130.id)}">🔓 Reabrir 130</button>` : ''}
                        </div>
                    </div>`;
                } else {
                    closingHtml = `<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-sm btn-primary btn-close-period" data-year="${s.year}" data-quarter="${s.quarter}">🔒 Cerrar periodo (303 + 130)</button>
                        <button type="button" class="btn btn-sm btn-secondary btn-close-303" data-year="${s.year}" data-quarter="${s.quarter}" data-importe="${s.model303Result}">Cerrar solo 303 (${fmt(s.model303Result)})</button>
                        <button type="button" class="btn btn-sm btn-secondary btn-close-130" data-year="${s.year}" data-quarter="${s.quarter}" data-importe="${s.model130Result}" ${s.modelo130Exento ? 'disabled' : ''}>Cerrar solo 130/IS (${fmt(s.model130Result)})</button>
                    </div>`;
                }
            }
            return `
            <div style="background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:10px;padding:14px;margin-bottom:10px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                    <div>
                        <strong style="color:var(--cyber-cyan);">${s.isAnnual ? 'RESUMEN ANUAL' : `TRIMESTRE ${s.quarter}T`} ${s.year}</strong>
                        <div style="color:var(--text-secondary);font-size:0.8rem;">Ingresos ${fmt(s.income)} · Gastos ${fmt(s.expenses)} · Amortización ${fmt(s.amortizacion || 0)}</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-size:1.2rem;font-weight:800;color:${s.netProfit >= 0 ? 'var(--status-completed)' : 'var(--danger)'};">${fmt(s.netProfit)}</div>
                        <div style="font-size:0.78rem;color:var(--text-secondary);">IVA ${fmt(s.model303Result)} ${s.modelo130Exento ? '· 130 exento' : `· ${s.mode === 'sociedad' ? 'IS' : fiscalMode === 'international' ? 'Tax2' : 'IRPF 130'} ${fmt(s.model130Result)}`}</div>
                    </div>
                </div>
                ${(s.ivaBreakdown || []).length ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border-color);font-size:0.78rem;color:var(--text-secondary);">${s.ivaBreakdown.map(l => `<span style="margin-right:12px;">${l.tipo === 'EX' ? 'EXENTO' : l.tipo + '%'}: base ${fmt(l.base)} / cuota ${fmt(l.cuota)}</span>`).join('')}</div>` : ''}
                ${closingHtml}
            </div>`;
        };

        modal.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;gap:8px;flex-wrap:wrap;">
                <h2 class="modal-title" style="margin:0;">📊 Balance y Trimestres ${year}</h2>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" id="btn-fiscal-pdf" class="btn btn-secondary btn-sm">📄 Libro PDF</button>
                    <button type="button" id="btn-fiscal-csv" class="btn btn-secondary btn-sm">📊 Libro CSV</button>
                    <button type="button" id="btn-fiscal-annual-csv" class="btn btn-secondary btn-sm">📊 Informe 390/190 CSV</button>
                    <button type="button" id="btn-fiscal-events-csv" class="btn btn-secondary btn-sm">🧾 Eventos VeriFactu CSV</button>
                </div>
                <button type="button" id="btn-balance-close" class="modal-close" style="background:none;border:none;font-size:26px;color:var(--text-secondary);cursor:pointer;">&times;</button>
            </div>
            ${annual ? card(annual) : ''}
            ${summaries.map(card).join('')}
        `;
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        const close = () => overlay.remove();
        modal.querySelector('#btn-balance-close').onclick = close;
        const fiscalPdfBtn = modal.querySelector('#btn-fiscal-pdf');
        if (fiscalPdfBtn) fiscalPdfBtn.onclick = async () => {
            fiscalPdfBtn.disabled = true;
            try {
                await window.ReportExporter.exportFiscalPdf(year, 'Año ' + year);
                app.showToast('Libro de Facturas PDF exportado', 'success');
            } catch (e) {
                console.error('Fiscal PDF error:', e);
                app.showToast('Error al generar PDF fiscal: ' + (e.message || e), 'error');
            } finally { fiscalPdfBtn.disabled = false; }
        };
        modal.querySelector('#btn-fiscal-csv')?.addEventListener('click', () => this.exportFiscalCSV(year, 0));
        modal.querySelector('#btn-fiscal-annual-csv')?.addEventListener('click', () => this.exportAnnualTaxReportCSV(year));
        modal.querySelector('#btn-fiscal-events-csv')?.addEventListener('click', () => this.exportEventosVeriFactuCSV(year, 0));
        modal.querySelectorAll('.btn-close-period').forEach(btn => btn.onclick = () => {
            const y = parseInt(btn.dataset.year, 10), q = parseInt(btn.dataset.quarter, 10);
            const summary = summaries.find(s => s.quarter === q);
            close();
            this.openClosePeriodDialog(y, q, summary);
        });
        overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
        modal.querySelectorAll('.btn-close-303').forEach(btn => btn.onclick = async () => {
            const y = parseInt(btn.dataset.year, 10), q = parseInt(btn.dataset.quarter, 10);
            const importe = parseFloat(btn.dataset.importe) || 0;
            const ref = prompt(`Importe presentado 303 ${q}T ${y}:`, importe.toFixed(2));
            if (ref === null) return;
            const importePres = parseFloat(String(ref).replace(',', '.')) || 0;
            const referencia = prompt('Referencia / Nº justificante (opcional):', '') || '';
            await this._cerrarPeriodoFiscal(y, q, '303', importePres, referencia, summaries.find(s => s.quarter === q));
            close();
        });
        modal.querySelectorAll('.btn-close-130').forEach(btn => btn.onclick = async () => {
            const y = parseInt(btn.dataset.year, 10), q = parseInt(btn.dataset.quarter, 10);
            const importe = parseFloat(btn.dataset.importe) || 0;
            const ref = prompt(`Importe presentado 130/IS ${q}T ${y}:`, importe.toFixed(2));
            if (ref === null) return;
            const importePres = parseFloat(String(ref).replace(',', '.')) || 0;
            const referencia = prompt('Referencia / Nº justificante (opcional):', '') || '';
            await this._cerrarPeriodoFiscal(y, q, '130', importePres, referencia, summaries.find(s => s.quarter === q));
            close();
        });
        modal.querySelectorAll('.btn-reopen-closing').forEach(btn => btn.onclick = async () => {
            const c = closings.find(x => String(x.id) === String(btn.dataset.id));
            if (!c) return;
            const motivo = prompt('Motivo de reapertura (queda registrado):', 'Reapertura para corrección');
            if (motivo === null) return;
            await this.reabrirPeriodoFiscal(c, motivo);
            close();
        });
    }

    async _cerrarPeriodoFiscal(year, quarter, tipo, importePresentado, referencia, summary) {
        try {
            const sid = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
            const id = `${sid}|${year}-${quarter}T|${tipo}`;
            const existing = await db.getFiscalClosing(sid, year, quarter, tipo).catch(() => null);
            await db.saveFiscalClosing({
                id,
                sucursalId: sid,
                year: Number(year),
                quarter: Number(quarter),
                tipo: String(tipo),
                baseImponible: summary ? summary.income : 0,
                ivaDevengado: summary ? summary.vatCollected : 0,
                ivaDeducible: summary ? summary.vatPaid : 0,
                cuota: summary ? (tipo === '303' ? summary.model303Result : summary.model130Result) : 0,
                importePresentado: FiscalEngine.round2(importePresentado),
                fechaPresentacion: Date.now(),
                referencia: referencia || null,
                snapshotJson: summary ? JSON.stringify(summary) : null,
                createdAt: existing?.createdAt || Date.now(),
                reopenedAt: 0,
                reopenReason: null,
                ultima_modificacion: Date.now()
            });
            app.showToast(`Cierre ${tipo} ${quarter}T ${year} guardado`, 'success');
            this.renderDashboard();
        } catch (e) {
            console.error('Cerrar periodo error:', e);
            app.showToast('Error guardando cierre fiscal: ' + e.message, 'error');
        }
    }

    openClosePeriodDialog(year, quarter, summary) {
        const overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;z-index:10060;';
        const s303 = FiscalEngine.round2(summary?.model303Result || 0);
        const s130 = FiscalEngine.round2(summary?.model130Result || 0);
        overlay.innerHTML = `
            <div style="background:var(--bg-primary);border:1px solid var(--cyber-cyan);border-radius:12px;padding:20px;max-width:430px;width:92%;">
                <h3 style="margin:0 0 8px;color:var(--cyber-cyan);">Cerrar periodo ${quarter}T ${year}</h3>
                <p style="font-size:0.8rem;color:var(--text-secondary);margin:0 0 12px;">Registra lo que has presentado en Hacienda. El cálculo del Gestor seguirá siendo derivado y avisará de diferencias/complementarias.</p>
                <label style="font-size:0.8rem;">Modelo 303 presentado (€)</label>
                <input id="close-303-amount" class="form-input" type="number" step="0.01" value="${s303}" style="width:100%;margin:4px 0 10px;">
                <label style="font-size:0.8rem;">Modelo 130/IS presentado (€) ${summary?.modelo130Exento ? '— exento' : ''}</label>
                <input id="close-130-amount" class="form-input" type="number" step="0.01" value="${s130}" style="width:100%;margin:4px 0 10px;" ${summary?.modelo130Exento ? 'disabled' : ''}>
                <label style="font-size:0.8rem;">Referencia / Nº justificante (opcional)</label>
                <input id="close-reference" class="form-input" type="text" style="width:100%;margin:4px 0 14px;">
                <div style="display:flex;justify-content:flex-end;gap:8px;">
                    <button type="button" id="close-cancel" class="btn btn-secondary">Cancelar</button>
                    <button type="button" id="close-save" class="btn btn-primary">Guardar cierre</button>
                </div>
            </div>`;
        document.body.appendChild(overlay);
        overlay.querySelector('#close-cancel').onclick = () => overlay.remove();
        overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
        overlay.querySelector('#close-save').onclick = async () => {
            const a303 = parseFloat(String(overlay.querySelector('#close-303-amount').value).replace(',', '.')) || 0;
            const a130 = parseFloat(String(overlay.querySelector('#close-130-amount').value).replace(',', '.')) || 0;
            const ref = overlay.querySelector('#close-reference').value || '';
            overlay.remove();
            await this._cerrarPeriodoFiscal(year, quarter, '303', a303, ref, summary);
            if (!summary?.modelo130Exento) await this._cerrarPeriodoFiscal(year, quarter, '130', a130, ref, summary);
        };
    }

    async reabrirPeriodoFiscal(closing, motivo) {
        try {
            const updated = { ...closing, reopenedAt: Date.now(), reopenReason: motivo || null, ultima_modificacion: Date.now() };
            await db.saveFiscalClosing(updated);
            app.showToast(`Periodo ${closing.quarter}T ${closing.year} (${closing.tipo}) reabierto`, 'success');
            this.renderDashboard();
        } catch (e) {
            console.error('Reabrir periodo error:', e);
            app.showToast('Error reabriendo periodo: ' + (e.message || e), 'error');
        }
    }

    _downloadTextFile(filename, content, mime = 'text/csv;charset=utf-8') {
        const blob = new Blob(['\uFEFF' + content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    _fiscalDateRange(year, quarter) {
        if (!quarter) return [FiscalEngine.startOfYear(year), FiscalEngine.endOfYear(year)];
        return [FiscalEngine.startOfQuarter(year, quarter), FiscalEngine.endOfQuarter(year, quarter)];
    }

    async exportFiscalCSV(year, quarter = 0) {
        try {
            const [start, end] = this._fiscalDateRange(year, quarter);
            const allInv = this._filterBranchData(await db.getAllFacturas());
            const allMan = this._filterBranchData(await db.getAllIngresosExtra());
            const allExp = this._filterBranchData(await db.getAllGastos());
            const clientes = await db.getAllClientes();
            const cliMap = new Map((clientes || []).map(c => [String(c.id), c]));
            const inRange = (obj) => { const ms = FiscalEngine.toMillis(obj.fecha ?? obj.fecha_creacion ?? obj.created_at); return ms >= start && ms <= end; };
            const invoices = (allInv || []).filter(f => FiscalEngine.esFacturaComputable(f) && inRange(f));
            const manual = (allMan || []).filter(i => !FiscalEngine.isFiscalExcluded(i) && inRange(i));
            const expenses = (allExp || []).filter(g => !FiscalEngine.isFiscalExcluded(g) && inRange(g));
            const sym = await db.getConfig('currency_symbol') || '€';
            const money = (v) => `${FiscalEngine.round2(v).toFixed(2)} ${sym}`;
            const lines = [];
            lines.push(invoices.length ? '--- FACTURAS EMITIDAS ---' : '--- FACTURAS EMITIDAS --- (sin movimientos)');
            invoices.forEach(f => {
                const cli = cliMap.get(String(f.cliente_id || f.clienteId || ''));
                const base = FiscalEngine.baseFactura(f);
                const iva = FiscalEngine.ivaFactura(f);
                const pct = base > 0 ? Math.round((iva * 100) / base) : 0;
                lines.push('TIPO: EMITIDA (Factura)');
                lines.push(`Nº Factura: ${f.numero || f.id}`);
                lines.push(`Fecha: ${this.formatDate(f.fecha)}`);
                lines.push(`Cliente: ${cli ? `${cli.nombre || ''} ${cli.apellidos || cli.apellido || ''}`.trim() : ''}`);
                lines.push(`DNI/CIF: ${cli?.dni || ''}`);
                lines.push(`Base Imponible: ${money(base)}`);
                lines.push(`IVA (${pct}%): ${money(iva)}`);
                if (FiscalEngine.num(f.irpf, 0) > 0) lines.push(`IRPF: ${money(FiscalEngine.num(f.irpf, 0))}`);
                lines.push(`Total: ${money(FiscalEngine.num(f.total, 0))}`);
                lines.push('---');
            });
            if (manual.length) {
                lines.push(''); lines.push('--- OTROS INGRESOS ---');
                manual.forEach(i => {
                    lines.push('TIPO: EMITIDA (Ingreso Manual)');
                    lines.push(`Fecha: ${this.formatDate(i.fecha)}`);
                    lines.push(`Origen: ${i.cliente || i.origen || ''}`);
                    lines.push(`Base Imponible: ${money(FiscalEngine.baseIngreso(i))}`);
                    lines.push(`IVA: ${money(FiscalEngine.ivaIngreso(i))}`);
                    if (FiscalEngine.num(i.irpf_cuota ?? i.irpf, 0) > 0) lines.push(`IRPF: ${money(FiscalEngine.num(i.irpf_cuota ?? i.irpf, 0))}`);
                    lines.push(`Total: ${money(FiscalEngine.num(i.total, 0))}`);
                    lines.push('---');
                });
            }
            if (expenses.length) {
                lines.push(''); lines.push('--- GASTOS RECIBIDOS ---');
                expenses.forEach(g => {
                    lines.push('TIPO: RECIBIDA (Gasto)');
                    lines.push(`Nº Factura: ${g.nfactura || g.numeroFactura || ''}`);
                    lines.push(`Fecha: ${this.formatDate(g.fecha)}`);
                    lines.push(`Proveedor: ${g.proveedor || ''}`);
                    lines.push(`Base Imponible: ${money(FiscalEngine.baseGasto(g))}`);
                    lines.push(`IVA: ${money(FiscalEngine.ivaGasto(g))}`);
                    lines.push(`Total: ${money(FiscalEngine.num(g.total, 0))}`);
                    lines.push('---');
                });
            }
            const label = quarter ? `${year}_${quarter}T` : `${year}_ANUAL`;
            this._downloadTextFile(`Libro_Facturas_${label}.csv`, lines.join('\r\n'));
            app.showToast('Libro de Facturas CSV exportado', 'success');
        } catch (e) {
            console.error(e); app.showToast('Error exportando CSV: ' + (e.message || e), 'error');
        }
    }

    async exportAnnualTaxReportCSV(year) {
        try {
            const [start, end] = this._fiscalDateRange(year, 0);
            const inRange = (obj) => { const ms = FiscalEngine.toMillis(obj.fecha ?? obj.fecha_creacion ?? obj.created_at); return ms >= start && ms <= end; };
            const invoices = this._filterBranchData(await db.getAllFacturas()).filter(f => FiscalEngine.esFacturaComputable(f) && inRange(f));
            const manual = this._filterBranchData(await db.getAllIngresosExtra()).filter(i => !FiscalEngine.isFiscalExcluded(i) && inRange(i));
            const expenses = this._filterBranchData(await db.getAllGastos()).filter(g => !FiscalEngine.isFiscalExcluded(g) && inRange(g));
            const clients = await db.getAllClientes().catch(() => []);
            const cliMap = new Map((clients || []).map(c => [String(c.id), c]));
            const lines = [];
            const money = (v) => FiscalEngine.round2(v).toFixed(2);
            lines.push(`INFORME ANUAL ${year}`);
            const sid = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
            lines.push(`Sucursal;${sid}`); lines.push('');
            const linesIva = FiscalEngine.calcularIvaBreakdown(invoices, manual);
            let devengado = 0;
            lines.push('RESUMEN IVA ANUAL (390) - IVA DEVENGADO');
            lines.push('Tipo;Base;Cuota');
            linesIva.forEach(l => {
                lines.push(`${l.tipo === 'EX' ? 'EXENTO' : l.tipo + '%'};${money(l.base)};${money(l.cuota)}`);
                devengado += l.cuota;
            });
            lines.push(`TOTAL DEVENGADO;;${money(devengado)}`); lines.push('');
            let sopBase = 0, sopCuota = 0;
            expenses.forEach(g => {
                const pct = FiscalEngine.porcentajeDeducibleGasto(g) / 100;
                sopBase += FiscalEngine.baseGasto(g) * pct;
                sopCuota += FiscalEngine.ivaGasto(g) * pct;
            });
            const assets = this._filterBranchAssets(await db.getAllFixedAssets());
            const assetIva = (assets || []).reduce((acc, a) => {
                const ms = FiscalEngine.toMillis(a.fechaAdquisicion ?? a.fecha_adquisicion);
                return (ms >= start && ms <= end) ? acc + FiscalEngine.num(a.ivaSoportado ?? a.iva_soportado, 0) : acc;
            }, 0);
            lines.push('IVA DEDUCIBLE (GASTOS)'); lines.push('Base;Cuota');
            lines.push(`${money(sopBase)};${money(sopCuota)}`);
            lines.push(`IVA DEDUCIBLE BIENES DE INVERSION;;${money(assetIva)}`);
            lines.push(`RESULTADO ANUAL IVA;;${money(devengado - sopCuota - assetIva)}`); lines.push('');
            lines.push('RESUMEN RETENCIONES ANUAL (190)'); lines.push('NIF;Cliente;Base;Retencion');
            let retTotal = 0;
            const groups = new Map();
            invoices.filter(f => FiscalEngine.num(f.porcentaje_irpf ?? f.porcentajeIRPF ?? f.retencion, 0) > 0 && FiscalEngine.num(f.irpf, 0) !== 0).forEach(f => {
                const cid = String(f.cliente_id || f.clienteId || '');
                const cur = groups.get(cid) || { base: 0, ret: 0 };
                cur.base += FiscalEngine.baseFactura(f); cur.ret += FiscalEngine.num(f.irpf, 0);
                groups.set(cid, cur);
            });
            groups.forEach((v, cid) => {
                const cli = cliMap.get(cid);
                retTotal += v.ret;
                lines.push(`${cli?.dni || ''};${cli?.nombre || cid};${money(v.base)};${money(v.ret)}`);
            });
            lines.push(`TOTAL RETENCIONES;;;${money(retTotal)}`);
            this._downloadTextFile(`Informe_Fiscal_Anual_${year}.csv`, lines.join('\r\n'));
            app.showToast('Informe anual 390/190 CSV exportado', 'success');
        } catch (e) {
            console.error(e); app.showToast('Error exportando informe anual: ' + (e.message || e), 'error');
        }
    }

    async exportEventosVeriFactuCSV(year, quarter = 0) {
        try {
            const [start, end] = this._fiscalDateRange(year, quarter);
            const sid = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
            const companyCif = await db.getConfig('company_dni') || '';
            const eventos = (await db.getVerifactuEventos()).filter(e => {
                const ms = FiscalEngine.toMillis(e.fechaEvento ?? e.fecha_evento ?? e.ultima_modificacion);
                const eSid = String(e.sucursalId || e.sucursal_id || 'default');
                return ms >= start && ms <= end && eSid === String(sid);
            }).sort((a, b) => Number(a.secuencia || 0) - Number(b.secuencia || 0));
            const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
            const lines = ['secuencia,tipo,motivo,numeroFactura,fechaEvento,base,iva,total,hashEvento,hashRegistroAnterior,nifEmisor'];
            eventos.forEach(e => {
                lines.push([e.secuencia, q(e.tipo), q(e.motivo), q(e.facturaNumero || e.numeroFactura || ''), q(e.fechaEvento || ''), e.base ?? '', e.iva ?? '', e.total ?? '', q(e.hashEvento), q(e.hashRegistroAnterior || ''), q(e.nifEmisor || companyCif)].join(','));
            });
            const label = quarter ? `${year}_${quarter}T` : `${year}`;
            this._downloadTextFile(`verifactu_eventos_${label}.csv`, lines.join('\r\n'));
            app.showToast('Eventos VeriFactu CSV exportados', 'success');
        } catch (e) {
            console.error(e); app.showToast('Error exportando eventos: ' + (e.message || e), 'error');
        }
    }

    // ── Inmovilizado / Amortizaciones ──
    async openFixedAssetsModal() {
        const existing = document.getElementById('modal-fixed-assets');
        if (existing) existing.remove();
        const year = this.currentYear;
        const assets = await db.getAllFixedAssets();
        const filteredAssets = this._filterBranchAssets(assets);
        const totalAnio = FiscalEngine.acumuladaAnual(filteredAssets, year);
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.id = 'modal-fixed-assets';
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:10050;';
        const modal = document.createElement('div');
        modal.style.cssText = 'background:var(--bg-primary);border:1px solid var(--cyber-pink);border-radius:12px;padding:20px;max-width:850px;width:95%;max-height:88vh;overflow-y:auto;';
        const fmt = (n) => this.formatPrice(FiscalEngine.round2(n));
        const cats = [
            { name: 'INFORMATICA', pct: 25 },
            { name: 'EQUIPOS', pct: 25 },
            { name: 'MOBILIARIO', pct: 10 },
            { name: 'VEHICULOS', pct: 16 },
            { name: 'OTROS', pct: 20 }
        ];
        modal.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                <h2 class="modal-title" style="margin:0;">🏗️ Amortizaciones ${year}</h2>
                <button type="button" id="btn-fa-close" class="modal-close" style="background:none;border:none;font-size:26px;color:var(--text-secondary);cursor:pointer;">&times;</button>
            </div>
            <div style="background:var(--bg-secondary);border-radius:8px;padding:12px;margin-bottom:12px;">
                <div style="font-size:0.8rem;color:var(--text-secondary);">AMORTIZACIÓN ACUMULADA ${year}</div>
                <div style="font-size:1.5rem;font-weight:800;color:var(--status-completed);">${fmt(totalAnio)}</div>
                <div style="font-size:0.75rem;color:var(--text-muted);">Gasto deducible en IRPF (130). La amortización no genera IVA; el IVA de compra se deduce en el 303.</div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:14px;background:var(--bg-secondary);padding:12px;border-radius:8px;">
                <input id="fa-nombre" class="form-input" placeholder="Nombre del bien" style="grid-column:1/-1;">
                <select id="fa-categoria" class="form-select">${cats.map(c => `<option value="${c.name}">${c.name} (${c.pct}%)</option>`).join('')}</select>
                <input id="fa-fecha" type="date" class="form-input" value="${new Date().toISOString().split('T')[0]}">
                <input id="fa-valor" type="number" step="0.01" class="form-input" placeholder="Valor (sin IVA)">
                <input id="fa-pct" type="number" step="0.01" class="form-input" placeholder="% anual" value="25">
                <input id="fa-iva" type="number" step="0.01" class="form-input" placeholder="IVA deducible 303">
                <button type="button" id="btn-fa-add" class="btn btn-primary" style="grid-column:1/-1;">Añadir bien</button>
            </div>
            ${filteredAssets.length === 0 ? '<p style="color:var(--text-muted);text-align:center;">Sin bienes registrados</p>' : filteredAssets.map(a => {
                const cuota = FiscalEngine.cuotaAnual(a, year);
                const adq = new Date(a.fechaAdquisicion).toLocaleDateString();
                return `<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:10px 12px;border:1px solid var(--border-color);border-radius:8px;margin-bottom:6px;background:var(--bg-secondary);">
                    <div><strong style="color:var(--text-primary);">${this.escapeHtml(a.nombre)}</strong>
                    <div style="font-size:0.78rem;color:var(--text-secondary);">${a.categoria} · ${a.porcentajeAnual}% anual · Adq. ${adq} · Valor ${fmt(a.valorAdquisicion)}${a.ivaSoportado ? ` · IVA 303 ${fmt(a.ivaSoportado)}` : ''}</div></div>
                    <div style="text-align:right;white-space:nowrap;"><div style="color:var(--cyber-cyan);font-weight:700;">Cuota ${fmt(cuota)}</div><button type="button" class="btn btn-sm btn-secondary btn-fa-del" data-id="${a.id}" style="color:var(--danger);">Eliminar</button></div>
                </div>`;
            }).join('')}
        `;
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        const close = () => overlay.remove();
        modal.querySelector('#btn-fa-close').onclick = close;
        overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
        const catSel = modal.querySelector('#fa-categoria');
        const pctInput = modal.querySelector('#fa-pct');
        catSel.onchange = () => { pctInput.value = FiscalEngine.getAssetCategoryPct(catSel.value); };
        modal.querySelector('#btn-fa-add').onclick = async () => {
            const nombre = modal.querySelector('#fa-nombre').value.trim();
            const valor = parseFloat(modal.querySelector('#fa-valor').value) || 0;
            if (!nombre || valor <= 0) { app.showToast('Indica nombre y valor del bien', 'error'); return; }
            const fecha = new Date(modal.querySelector('#fa-fecha').value + 'T00:00:00').getTime() || Date.now();
            await db.saveFixedAsset({
                nombre,
                categoria: catSel.value,
                fechaAdquisicion: fecha,
                valorAdquisicion: valor,
                porcentajeAnual: parseFloat(pctInput.value) || FiscalEngine.getAssetCategoryPct(catSel.value),
                ivaSoportado: parseFloat(modal.querySelector('#fa-iva').value) || 0
            });
            close();
            await this.renderBienesTab();
            this.renderDashboard();
            app.showToast('Bien añadido', 'success');
        };
        modal.querySelectorAll('.btn-fa-del').forEach(btn => btn.onclick = async () => {
            if (!confirm('¿Eliminar este bien?')) return;
            await db.deleteFixedAsset(btn.dataset.id);
            close();
            await this.renderBienesTab();
            this.renderDashboard();
        });
    }

    _filterBranchAssets(list) {
        if (!Array.isArray(list)) return [];
        if (window.sucursalesUI && typeof window.sucursalesUI.filterByBranch === 'function') {
            try { return window.sucursalesUI.filterByBranch(list) || []; } catch (e) { return list; }
        }
        return list;
    }

    _showFiscalDetalle(rates303, totals, meta) {
        const existing = document.getElementById('modal-fiscal-detalle');
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.id = 'modal-fiscal-detalle';
        overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;z-index:10000;';

        const modal = document.createElement('div');
        modal.style.cssText = 'background:var(--bg-primary);border:1px solid var(--border-color);border-radius:12px;padding:24px;max-width:650px;width:90%;max-height:85vh;overflow-y:auto;';

        const close = () => overlay.remove();
        let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h2 style="margin:0;font-size:1.25rem;">${i18n.t('ges_fiscal_detail_title') || 'Detalle Fiscal'}</h2>
            <button onclick="this.closest('.modal-overlay').remove()" style="background:none;border:none;font-size:1.5rem;cursor:pointer;color:var(--text-secondary);">&times;</button>
        </div>`;

        // Modelo 303 section
        html += `<h3 style="margin:12px 0 8px;font-size:1rem;color:#a855f7;">IVA &mdash; Modelo 303</h3>`;

        if (rates303) {
            html += `<table style="width:100%;border-collapse:collapse;font-size:0.85rem;margin-bottom:10px;">
                <tr style="border-bottom:1px solid var(--border-color);">
                    <th style="padding:6px 8px;text-align:left;">Tipo</th>
                    <th style="padding:6px 8px;text-align:right;">Base Reperc.</th>
                    <th style="padding:6px 8px;text-align:right;">IVA Reperc.</th>
                    <th style="padding:6px 8px;text-align:right;">Base Soport.</th>
                    <th style="padding:6px 8px;text-align:right;">IVA Soport.</th>
                </tr>`;
            for (const [rate, r] of Object.entries(rates303)) {
                html += `<tr>
                    <td style="padding:4px 8px;font-weight:600;">${rate}%</td>
                    <td style="padding:4px 8px;text-align:right;">${this.formatPrice(r.baseRepercutido)}</td>
                    <td style="padding:4px 8px;text-align:right;">${this.formatPrice(r.ivaRepercutido)}</td>
                    <td style="padding:4px 8px;text-align:right;">${this.formatPrice(r.baseSoportado)}</td>
                    <td style="padding:4px 8px;text-align:right;">${this.formatPrice(r.ivaSoportado)}</td>
                </tr>`;
            }
            html += `</table>`;
        }

        html += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0;font-size:0.85rem;">
            <div style="padding:8px;background:var(--bg-secondary);border-radius:6px;">
                <div style="color:var(--text-secondary);font-size:0.75rem;">${i18n.t('ges_fiscal_repercutido') || 'IVA Repercutido'}</div>
                <div style="font-weight:600;">${this.formatPrice(totals.totalRepercutido)}</div>
            </div>
            <div style="padding:8px;background:var(--bg-secondary);border-radius:6px;">
                <div style="color:var(--text-secondary);font-size:0.75rem;">${i18n.t('ges_fiscal_soportado') || 'IVA Soportado'}</div>
                <div style="font-weight:600;">${this.formatPrice(totals.totalSoportado)}</div>
            </div>
        </div>`;

        if (totals.compensacionPrevia < 0) {
            html += `<div style="padding:6px 10px;background:rgba(16,185,129,0.1);border-left:3px solid #10b981;margin:6px 0;font-size:0.85rem;border-radius:4px;">
                <strong>${i18n.t('ges_fiscal_carryforward') || 'Compensación arrastre anterior'}:</strong> ${this.formatPrice(totals.compensacionPrevia)}
            </div>`;
        }

        html += `<div style="display:flex;justify-content:space-between;padding:8px 0;border-top:2px solid #a855f7;font-weight:700;font-size:0.9rem;margin:8px 0;">
            <span>${i18n.t('ges_fiscal_iva_result') || 'Resultado IVA'}</span>
            <span style="color:${totals.resultIva > 0 ? '#ef4444' : '#10b981'};">${this.formatPrice(totals.resultIva)}</span>
        </div>`;

        if (totals.ivaPendiente < 0) {
            html += `<div style="padding:6px 10px;background:rgba(245,158,11,0.1);border-left:3px solid #f59e0b;margin:6px 0;font-size:0.85rem;border-radius:4px;">
                <strong>${i18n.t('ges_fiscal_pending') || 'A compensar próximo trimestre'}:</strong> ${this.formatPrice(totals.ivaPendiente)}
            </div>`;
        }

        // Modelo 130 section
        html += `<h3 style="margin:16px 0 8px;font-size:1rem;color:#a855f7;">${meta.isIntl ? (i18n.t('ges_fiscal_is_title') || 'Impuesto Sociedades') : (i18n.t('ges_fiscal_irpf_title') || 'IRPF &mdash; Modelo 130')}</h3>`;
        html += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:0.85rem;">`;
        html += `<div style="padding:8px;background:var(--bg-secondary);border-radius:6px;">
            <div style="color:var(--text-secondary);font-size:0.75rem;">${i18n.t('ges_net_result') || 'Rendimiento Neto'}</div>
            <div style="font-weight:600;">${this.formatPrice(totals.rendimientoNeto)}</div>
        </div>`;
        html += `<div style="padding:8px;background:var(--bg-secondary);border-radius:6px;">
            <div style="color:var(--text-secondary);font-size:0.75rem;">${i18n.t('ges_fiscal_rate') || 'Tipo'} (${meta.yieldTaxRate}%)</div>
            <div style="font-weight:600;">${this.formatPrice(totals.rendimientoNeto > 0 ? totals.rendimientoNeto * meta.yieldTaxRate / 100 : 0)}</div>
        </div>`;
        html += `<div style="padding:8px;background:var(--bg-secondary);border-radius:6px;">
            <div style="color:var(--text-secondary);font-size:0.75rem;">${i18n.t('ges_fiscal_retenciones') || 'Retenciones soportadas'}</div>
            <div style="font-weight:600;color:#10b981;">-${this.formatPrice(totals.retencionesSoportadas)}</div>
        </div>`;
        html += `<div style="padding:8px;background:var(--bg-secondary);border-radius:6px;">
            <div style="color:var(--text-secondary);font-size:0.75rem;">${i18n.t('ges_fiscal_prev_payments') || 'Pagos previos'}</div>
            <div style="font-weight:600;color:#10b981;">-${this.formatPrice(totals.pagosPrevios130)}</div>
        </div>`;
        html += `</div>`;

        html += `<div style="display:flex;justify-content:space-between;padding:8px 0;border-top:2px solid #a855f7;font-weight:700;font-size:0.9rem;margin:8px 0;">
            <span>${i18n.t('ges_fiscal_payment') || 'Pago fraccionado'}</span>
            <span style="color:${totals.pagoImpuesto > 0 ? '#ef4444' : '#10b981'};">${this.formatPrice(totals.pagoImpuesto)}</span>
        </div>`;

        if (!rates303) {
            html += `<div style="padding:10px;background:rgba(245,158,11,0.1);border-radius:6px;margin:10px 0;font-size:0.85rem;">
                ${i18n.t('ges_fiscal_annual_only') || 'Vista anual: desglose por tipo disponible solo en vista trimestral'}
            </div>`;
        }

        modal.innerHTML = html;
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    }

    // Open Ingreso Modal
    addManualIncome() {
        this.openIngresoModal();
    }

    /**
     * Populates tax/retention selects based on accounting mode
     */
    async populateTaxOptions(type) {
        const accountingMode = await db.getConfig('accounting_mode') || 'spain';
        const isIntl = accountingMode === 'international';

        let taxRates = [21, 10, 4, 0];
        let retRates = [15, 7, 0];
        let taxLabel = i18n.t('ges_default_tax_label');
        let retLabel = i18n.t('ges_default_ret_label');

        if (isIntl) {
            const intlTaxRatesStr = await db.getConfig('intl_tax_rates') || '21, 10, 4, 0';
            const intlRetRatesStr = await db.getConfig('intl_ret_rates') || '15, 7, 0';
            taxLabel = await db.getConfig('intl_tax_label') || taxLabel;
            retLabel = await db.getConfig('intl_ret_label') || retLabel;

            taxRates = intlTaxRatesStr.split(',').map(r => parseFloat(r.trim())).filter(r => !isNaN(r));
            retRates = intlRetRatesStr.split(',').map(r => parseFloat(r.trim())).filter(r => !isNaN(r));
        }

        if (type === 'gasto') {
            const elTax = document.getElementById('gasto-iva-type');
            const elTaxLbl = document.getElementById('label-gasto-tax');
            if (elTaxLbl) elTaxLbl.textContent = isIntl ? `${taxLabel} Soportado` : i18n.t('mod_expense_tax_type');

            // Update Deductible Label (remove Modelo 130 if intl)
            const elDedLbl = document.getElementById('label-gasto-deducible');
            if (elDedLbl) {
                if (isIntl) {
                    const dedText = i18n.t('ges_deducible_intl') || 'Deducible';
                    elDedLbl.textContent = `${dedText} (${retLabel})`;
                } else {
                    elDedLbl.textContent = i18n.t('mod_expense_deducible');
                }
            }
            if (elTax) {
                elTax.innerHTML = taxRates.map(r => `<option value="${r}">${r}%</option>`).join('');
            }
        } else {
            const elTax = document.getElementById('ingreso-iva-type');
            const elRet = document.getElementById('ingreso-irpf-type');
            const elTaxLbl = document.getElementById('label-ingreso-tax');
            const elRetLbl = document.getElementById('label-ingreso-ret');

            if (elTaxLbl) elTaxLbl.textContent = isIntl ? `${taxLabel} (%)` : i18n.t('mod_income_tax');
            if (elRetLbl) elRetLbl.textContent = isIntl ? `${retLabel} (%)` : i18n.t('mod_income_ret');

            if (elTax) elTax.innerHTML = taxRates.map(r => `<option value="${r}">${r}%</option>`).join('');
            if (elRet) elRet.innerHTML = retRates.map(r => `<option value="${r}">${r}%</option>`).join('');
        }
    }

    async openIngresoModal() {
        console.log("Opening Ingreso Modal...");
        try {
            const modal = document.getElementById('modal-ingreso');
            if (!modal) {
                console.error("Modal ingreso not found");
                return;
            }

            await this.populateTaxOptions('ingreso');
            modal.classList.add('active');
            // ... rest of openIngresoModal logic ...

            const form = document.getElementById('form-ingreso');
            if (form) form.reset();

            // Defaults
            const now = new Date();
            const dateEl = document.getElementById('ingreso-fecha');
            if (dateEl) dateEl.value = now.toISOString().split('T')[0];

            const trimEl = document.getElementById('ingreso-trimestre');
            if (trimEl) trimEl.value = this.getQuarter(now);

            const yearEl = document.getElementById('ingreso-anio');
            if (yearEl) yearEl.value = now.getFullYear();

            const idEl = document.getElementById('ingreso-id');
            if (idEl) idEl.value = ''; // Clear ID
            const totEl = document.getElementById('ingreso-total'); if (totEl) totEl.value = '';
            const docEl = document.getElementById('ingreso-doc-file'); if (docEl) docEl.value = '';

            // Reset calculated fields
            if (document.getElementById('ingreso-calc-iva')) document.getElementById('ingreso-calc-iva').value = '0.00 €';
            if (document.getElementById('ingreso-calc-irpf')) document.getElementById('ingreso-calc-irpf').value = '0.00 €';
            if (document.getElementById('ingreso-calc-total')) document.getElementById('ingreso-calc-total').textContent = `0.00 ${window.app_currency || '€'}`;
        } catch (e) {
            console.error("Error opening ingreso modal:", e);
            app.showInfoModal({
                type: 'error',
                title: i18n.t('toast_error'),
                message: i18n.t('toast_error') + ": " + e.message
            });
        }
    }

    closeIngresoModal() {
        document.getElementById('modal-ingreso').classList.remove('active');
    }

    // Auto-calculate IVA, IRPF, and Total for Ingreso form
    // Auto-calculate IVA, IRPF, and Total for Ingreso form
    calcIngresoBreakdown() {
        const baseEl = document.getElementById('ingreso-base');
        const ivaEl = document.getElementById('ingreso-iva-type');
        const irpfEl = document.getElementById('ingreso-irpf-type');

        if (!baseEl || !ivaEl || !irpfEl) return;

        const base = parseFloat(baseEl.value) || 0;
        const ivaRate = parseFloat(ivaEl.value) || 0;
        const irpfRate = parseFloat(irpfEl.value) || 0;

        const ivaCuota = base * (ivaRate / 100);
        const irpfCuota = base * (irpfRate / 100);
        const total = base + ivaCuota - irpfCuota;

        const calcIvaEl = document.getElementById('ingreso-calc-iva');
        const calcIrpfEl = document.getElementById('ingreso-calc-irpf');
        const calcTotalEl = document.getElementById('ingreso-calc-total');

        if (calcIvaEl) calcIvaEl.value = this.formatPrice(ivaCuota);
        if (calcIrpfEl) calcIrpfEl.value = '-' + this.formatPrice(irpfCuota);
        if (calcTotalEl) calcTotalEl.textContent = this.formatPrice(total);
        const totalInput = document.getElementById('ingreso-total');
        if (totalInput && arguments[0] !== false) totalInput.value = total.toFixed(2);
    }

    async saveIngreso() {
        const fechaEl = document.getElementById('ingreso-fecha');
        const baseEl = document.getElementById('ingreso-base');
        const ivaEl = document.getElementById('ingreso-iva-type');
        const irpfEl = document.getElementById('ingreso-irpf-type');

        if (!fechaEl || !baseEl || !ivaEl || !irpfEl) {
            console.error("Missing Ingreso Form Elements");
            return;
        }

        const fechaVal = fechaEl.value;
        const base = parseFloat(baseEl.value) || 0;
        const ivaRate = parseFloat(ivaEl.value) || 0;
        const irpfRate = parseFloat(irpfEl.value) || 0;

        const ivaCuota = base * (ivaRate / 100);
        const irpfCuota = base * (irpfRate / 100);
        const total = base + ivaCuota - irpfCuota;

        const income = {
            fecha: fechaVal,
            trimestre: document.getElementById('ingreso-trimestre')?.value || this.currentQuarter,
            anio: parseInt(document.getElementById('ingreso-anio')?.value || this.currentYear),
            nfactura: document.getElementById('ingreso-nfactura')?.value || '',
            cliente: document.getElementById('ingreso-cliente')?.value || i18n.t('ges_default_client'),
            nif: document.getElementById('ingreso-nif')?.value?.toUpperCase() || '',
            concepto: document.getElementById('ingreso-concepto')?.value || i18n.t('ges_default_income_concept'),
            base: base,
            iva_rate: ivaRate,
            iva_cuota: ivaCuota,
            irpf_rate: irpfRate,
            irpf_cuota: irpfCuota,
            total: total,
            documentoUri: document.getElementById('ingreso-doc-file')?.files?.[0]?.name || '',
            created_at: document.getElementById('ingreso-id').value ? undefined : Date.now()
        };

        const idVal = document.getElementById('ingreso-id').value;
        if (idVal) income.id = idVal;

        if (base <= 0) {
            app.showInfoModal({
                type: 'error',
                title: i18n.t('ges_invalid_base_title'),
                message: i18n.t('ges_invalid_base_msg')
            });
            return;
        }

        await db.addIngresoExtra(income);
        this.closeIngresoModal();
        this.renderDashboard();
        app.showToast(i18n.t('toast_saved'), 'success');
    }




    async deleteGasto(id) {
        if (await this.confirm(i18n.t('ges_confirm_delete_expense'))) {
            await db.deleteGasto(id);
            this.renderDashboard();
            app.showToast(i18n.t('ges_expense_deleted'), 'success');
        }
    }

    async deleteIngreso(id, type) {
        const msg = type === 'factura' ?
            i18n.t('ges_confirm_exclude_invoice') :
            i18n.t('ges_confirm_delete_manual_income');

        const confirmed = await this.confirm(msg);

        if (confirmed) {
            if (type === 'factura') {
                try {
                    const factura = await db.getFactura(id);
                    if (factura) {
                        factura.excluded_from_accounting = true;
                        await db.saveFactura(factura);
                        app.showToast(i18n.t('ges_invoice_excluded'), 'success');
                    } else {
                        app.showToast(i18n.t('ges_invoice_not_found'), 'error');
                    }
                } catch (err) {
                    console.error("Error excluding invoice", err);
                    app.showToast(i18n.t('ges_invoice_exclude_error'), 'error');
                }
            } else {
                try {
                    await db.deleteIngresoExtra(parseInt(id));
                    app.showToast(i18n.t('ges_manual_income_deleted'), 'success');
                } catch (e) {
                    console.error('Error borrando ingreso manual', e);
                    app.showToast(i18n.t('ges_manual_income_delete_error'), 'error');
                }
            }
            this.renderDashboard();
        }
    }

    // --- EDIT METHODS ---
    async editGasto(id) {
        const all = await db.getAllGastos();
        const gasto = all.find(g => String(g.id) === String(id));
        if (!gasto) return;

        this.openModal();

        // Populate
        document.getElementById('gasto-id').value = gasto.id;
        document.getElementById('gasto-fecha').value = gasto.fecha;
        document.getElementById('gasto-trimestre').value = gasto.trimestre;
        document.getElementById('gasto-anio').value = gasto.anio;
        document.getElementById('gasto-proveedor').value = gasto.proveedor;
        document.getElementById('gasto-nif').value = gasto.nif || '';
        const geNum = document.getElementById('gasto-numero-factura'); if (geNum) geNum.value = gasto.nfactura || gasto.numero_factura || gasto.numeroFactura || '';
        const geCat = document.getElementById('gasto-categoria-personalizada'); if (geCat) geCat.value = '';

        // Populate Conceptos List
        const container = document.getElementById('gasto-conceptos-container');
        if (container) {
            container.innerHTML = ''; // Start clean
            const lines = (gasto.concepto || '').split('\n');
            if (lines.length > 0 && lines[0]) {
                lines.forEach(line => this.addConceptRow(line));
            } else {
                this.addConceptRow();
            }
        }
        document.getElementById('gasto-total').value = gasto.total;
        document.getElementById('gasto-iva-type').value = gasto.iva_rate;
        document.getElementById('gasto-categoria').value = gasto.categoria;
        if (document.getElementById('gasto-deducible-irpf')) {
            document.getElementById('gasto-deducible-irpf').checked = !!gasto.deducible_irpf;
        }

        // Load porcentajeDeducible
        const porcEl = document.getElementById('gasto-porcentaje-deducible');
        const porcValEl = document.getElementById('gasto-porcentaje-deducible-val');
        const pct = gasto.porcentajeDeducible !== undefined ? gasto.porcentajeDeducible : 100;
        if (porcEl) porcEl.value = pct;
        if (porcValEl) porcValEl.textContent = pct + '%';

        // Trigger calc
        this.calcBreakdown();
    }

    async editIngreso(id) {
        const all = await db.getAllIngresosExtra();
        const ingreso = all.find(i => String(i.id) === String(id));
        if (!ingreso) return;

        this.addManualIncome(); // Opens modal and resets

        // Populate
        document.getElementById('ingreso-id').value = ingreso.id;
        const et = document.getElementById('ingreso-total'); if (et && ingreso.total !== undefined) et.value = Number(ingreso.total).toFixed(2);
        document.getElementById('ingreso-fecha').value = ingreso.fecha;
        document.getElementById('ingreso-nfactura').value = ingreso.nfactura;
        document.getElementById('ingreso-trimestre').value = ingreso.trimestre;
        document.getElementById('ingreso-anio').value = ingreso.anio;
        document.getElementById('ingreso-cliente').value = ingreso.cliente;
        document.getElementById('ingreso-nif').value = ingreso.nif;
        document.getElementById('ingreso-concepto').value = ingreso.concepto;
        document.getElementById('ingreso-base').value = ingreso.base;
        document.getElementById('ingreso-iva-type').value = ingreso.iva_rate;
        document.getElementById('ingreso-irpf-type').value = ingreso.irpf_rate;

        // Trigger calc
        this.calcIngresoBreakdown();
    }

    // --- OCR SECTION (TESSERACT) ---
    async handleWebcamButton() {
        const btn = document.getElementById('btn-ocr-webcam');
        const txt = document.getElementById('txt-ocr-webcam');

        if (!this.stream) {
            // Apagado -> Encender
            await this.startCamera();
            if (txt) txt.textContent = i18n.t('mod_expense_btn_capture_photo');
            if (btn) btn.style.background = "#ef4444"; // Red for capture action
        } else {
            // Encendido -> Capturar
            this.captureAndScan();
            this.stopCamera();
            if (txt) txt.textContent = i18n.t('mod_expense_btn_take_photo');
            if (btn) btn.style.background = ""; // Reset to primary
        }
    }

    async startCamera() {
        const video = document.getElementById('ocr-video');
        const canvas = document.getElementById('ocr-canvas'); // Get canvas to hide it
        const placeholder = document.getElementById('ocr-placeholder');

        try {
            this.stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: "environment" } // Rear camera on mobile
            });
            video.srcObject = this.stream;

            // UI RESET: Show video, Hide Canvas & Placeholder
            video.style.display = 'block';
            if (canvas) canvas.style.display = 'none'; // IMPORTANT: Hide previous frozen image
            if (placeholder) placeholder.style.display = 'none';
        } catch (err) {
            console.error("Error accessing camera", err);
            app.showInfoModal({ type: 'error', title: 'Error de Cámara', message: 'No se pudo acceder a la cámara. Asegúrate de dar los permisos necesarios.' });
        }
    }

    stopCamera() {
        if (this.stream) {
            const video = document.getElementById('ocr-video');
            const placeholder = document.getElementById('ocr-placeholder');

            this.stream.getTracks().forEach(t => t.stop());
            this.stream = null;

            if (video) video.style.display = 'none';
            if (placeholder) placeholder.style.display = 'block';
        }
    }

    async captureAndScan() {
        const video = document.getElementById('ocr-video');
        const canvas = document.getElementById('ocr-canvas');
        const ctx = canvas.getContext('2d');

        // 1. CAPTURE INSTANTLY (Freeze frame)
        if (video && video.videoWidth > 0) {
            const scale = 1.5;
            canvas.width = video.videoWidth * scale; // Upscale 
            canvas.height = video.videoHeight * scale;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

            // Show captured image immediately
            canvas.style.display = 'block';
            canvas.style.width = '100%';
            canvas.style.height = '100%';
            canvas.style.objectFit = 'contain';

            video.style.display = 'none';
            const ph = document.getElementById('ocr-placeholder');
            if (ph) {
                ph.style.display = 'none';
                ph.style.visibility = 'hidden';
            }
        }

        // 2. Load Tesseract (Heavy operation)
        if (typeof Tesseract === 'undefined') {
            const statusDiv = document.getElementById('ocr-status');
            statusDiv.textContent = i18n.t('ocr_engine_loading');
            await this.loadTesseract();
        }

        // 3. Process
        // 3. Process
        await this.preprocessImage(canvas);
        this.runOCR(canvas);
    }

    // --- NEW: Handle Photo Upload ---
    async handleOCRFile(file) {
        if (typeof Tesseract === 'undefined') {
            const statusDiv = document.getElementById('ocr-status');
            statusDiv.textContent = i18n.t('ocr_engine_loading');
            await this.loadTesseract();
        }

        const statusDiv = document.getElementById('ocr-status');
        statusDiv.textContent = i18n.t('ocr_image_loading');

        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.getElementById('ocr-canvas');
                const ctx = canvas.getContext('2d');

                // Limit resolution to prevent crash (max 2500px)
                // Much better than video (usually 720p)
                let width = img.width;
                let height = img.height;
                const maxDim = 2500;

                if (width > maxDim || height > maxDim) {
                    const ratio = Math.min(maxDim / width, maxDim / height);
                    width *= ratio;
                    height *= ratio;
                }

                canvas.width = width;
                canvas.height = height;
                ctx.drawImage(img, 0, 0, width, height);

                // SHOW IMAGE
                canvas.style.display = 'block';
                canvas.style.width = '100%';
                canvas.style.objectFit = 'contain';
                const vid = document.getElementById('ocr-video');
                const ph = document.getElementById('ocr-placeholder');
                if (vid) vid.style.display = 'none';
                if (ph) ph.style.display = 'none';

                // Important: Preprocess
                statusDiv.textContent = "⏳ Mejorando imagen...";
                // Small delay to allow UI update
                setTimeout(async () => {
                    await this.preprocessImage(canvas);
                    this.runOCR(canvas);
                }, 100);
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    }

    // Convert to strict Black & White to remove noise
    // Convert to Grayscale & High Contrast (Better than strict B&W)
    // Advanced Adaptive Thresholding to remove shadows/background
    async preprocessImage(canvas) {
        // Cargar OpenCV si no existe
        if (typeof cv === 'undefined') {
            const statusDiv = document.getElementById('ocr-status');
            statusDiv.textContent = "Cargando motor de visión artificial...";
            try {
                await this.loadOpenCV();
            } catch (e) {
                console.warn("OpenCV load failed:", e);
                statusDiv.textContent = "⚠️ OpenCV no disponible, usando modo básico...";
            }
        }

        try {
            const src = cv.imread(canvas);
            const dst = new cv.Mat();

            // 1. Detección de Bordes
            let temp = new cv.Mat();
            cv.cvtColor(src, temp, cv.COLOR_RGBA2GRAY, 0);
            cv.GaussianBlur(temp, temp, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT);
            cv.Canny(temp, temp, 75, 200);

            // 2. Encontrar Contornos (Find Quadrilateral)
            let contours = new cv.MatVector();
            let hierarchy = new cv.Mat();
            cv.findContours(temp, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

            let maxArea = 0;
            let maxContour = null;

            for (let i = 0; i < contours.size(); ++i) {
                let cnt = contours.get(i);
                let area = cv.contourArea(cnt);
                if (area > 5000) { // Filtro de tamaño mínimo
                    let peri = cv.arcLength(cnt, true);
                    let approx = new cv.Mat();
                    cv.approxPolyDP(cnt, approx, 0.02 * peri, true);

                    if (area > maxArea && approx.rows === 4) {
                        maxArea = area;
                        maxContour = approx; // Guardo solo los puntos
                    } else {
                        approx.delete();
                    }
                }
            }

            // 3. Recortar si se encuentra documento
            if (maxContour) {
                // Ordenar puntos (tl, tr, br, bl) - Implementación simplificada
                // Asumiendo que OpenCV js no tiene un helper fácil, usamos boundingRect para recortar simple
                // WARP es complejo de implementar robusto en un solo paso sin helpers geometricos
                // Haremos un recorte al Bounding Rect que es seguro y mejora mucho
                let rect = cv.boundingRect(maxContour);

                let roi = src.roi(rect);

                // Redimensionar canvas al recorte
                canvas.width = rect.width;
                canvas.height = rect.height;
                cv.imshow(canvas, roi);

                roi.delete();
                maxContour.delete();
            }

            // 4. Post-Proceso: Escala de Grises SUAVE (No Binarización)
            // Recargar imagen recortada
            const processed = cv.imread(canvas);
            cv.cvtColor(processed, dst, cv.COLOR_RGBA2GRAY, 0);

            // Aumentar contraste ligeramente sin binarizar
            // src = alpha * src + beta
            // dst.convertTo(dst, -1, 1.2, 10); // Alpha 1.2, Beta 10 (Funciona en C++, en JS cv.Mat.convertTo is tricky)

            // Alternativa JS para contraste en Mat es compleja, usamos canvas manipulation al final
            cv.imshow(canvas, dst);

            // Limpieza
            src.delete(); dst.delete(); temp.delete(); contours.delete(); hierarchy.delete();

        } catch (err) {
            console.error("OpenCV Process Error:", err);
            // Fallback a escala de grises simple si OpenCV falla
            const ctx = canvas.getContext('2d');
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const d = imgData.data;
            for (let i = 0; i < d.length; i += 4) {
                const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                d[i] = d[i + 1] = d[i + 2] = g;
            }
            ctx.putImageData(imgData, 0, 0);
        }
    }

    async loadOpenCV() {
        if (typeof cv !== 'undefined' && cv.Mat) return; // Already loaded

        return new Promise((resolve, reject) => {
            // Check if already inserted
            if (document.querySelector('script[src*="opencv.js"]')) {
                if (typeof cv !== 'undefined' && cv.onRuntimeInitialized) {
                    // Hook into existing
                    const old = cv.onRuntimeInitialized;
                    cv.onRuntimeInitialized = () => { old(); resolve(); };
                    return;
                }
            }

            const script = document.createElement('script');
            script.src = 'https://docs.opencv.org/4.8.0/opencv.js';
            script.async = true;
            script.id = 'opencv-script';

            // Timeout 15s
            const timeout = setTimeout(() => {
                reject(new Error("Timeout loading OpenCV"));
            }, 15000);

            script.onload = () => {
                if (cv.getBuildInformation) {
                    clearTimeout(timeout);
                    resolve();
                } else {
                    // Wait for runtime initialized callback
                    cv['onRuntimeInitialized'] = () => {
                        clearTimeout(timeout);
                        resolve();
                    };
                }
            };

            script.onerror = () => {
                clearTimeout(timeout);
                reject(new Error("Failed to load OpenCV script"));
            };

            document.head.appendChild(script);
        });
    }

    async loadTesseract() {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }

    async runOCR(canvas) {
        const statusDiv = document.getElementById('ocr-status');
        const debugDiv = document.getElementById('ocr-debug');

        statusDiv.textContent = "⏳ Mejorando imagen y leyendo...";

        try {
            const { data: { text } } = await Tesseract.recognize(
                canvas,
                'spa', // Spanish
                {
                    logger: m => statusDiv.textContent = `Progreso: ${Math.round(m.progress * 100)}%`
                }
            );

            debugDiv.textContent = text;
            statusDiv.textContent = "✅ Texto extraído. Procesando...";

            // Use NEW Parser V2
            this.parseReceiptDataV2(text);

        } catch (err) {
            console.error(err);
            statusDiv.textContent = "❌ Error en el análisis OCR.";
        }
    }

    parseReceiptData(text) {
        if (!text) return;

        console.log("OCR Text:", text); // Debug

        const lines = text.split('\n');
        const statusDiv = document.getElementById('ocr-status');

        // 1. Find DATE
        const dateRegex = /(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4}|\d{2})/;
        const dateMatch = text.match(dateRegex);
        if (dateMatch) {
            let day = dateMatch[1].padStart(2, '0');
            let month = dateMatch[2].padStart(2, '0');
            let year = dateMatch[3];
            if (year.length === 2) year = '20' + year;
            const isoDate = `${year}-${month}-${day}`;
            const elDate = document.getElementById('gasto-fecha');
            if (elDate) {
                elDate.value = isoDate;
                elDate.dispatchEvent(new Event('change'));
            }
        }

        // 3. Find TOTAL AMOUNT (Improved for spaces like "9 9 . 4 4")
        let maxAmount = 0;

        // Regex allows spaces between digits, requires dot/comma and 2 decimals
        const amountRegex = /(\d[\d\s]*[.,][\s]*\d{2})/g;

        // Helper to parse amount string
        const parseAmount = (str) => {
            // Remove spaces, replace comma with dot
            const clean = str.replace(/\s/g, '').replace(',', '.');
            return parseFloat(clean);
        };

        let foundTotal = false;

        // Try direct usage of regex on full text first for simplicity? 
        // No, Context matters (TOTAL word).

        for (const line of lines) {
            const cleanLine = line.toUpperCase().replace(/\s/g, ''); // "TOTAL:99.44"
            // Keywords
            if (cleanLine.includes('TOTAL') || cleanLine.includes('IMPORTE') || cleanLine.includes('PAGAR')) {
                const matches = line.match(amountRegex);
                if (matches) {
                    // Get last match (usually the final total)
                    let val = parseAmount(matches[matches.length - 1]);
                    if (!isNaN(val) && val < 10000) { // Safety cap
                        maxAmount = val;
                        foundTotal = true;
                    }
                }
            }
        }

        // Fallback: Biggest number
        if (!foundTotal) {
            const allAmounts = text.match(amountRegex);
            if (allAmounts) {
                for (const amt of allAmounts) {
                    let val = parseAmount(amt);
                    if (!isNaN(val) && val > maxAmount && val < 5000) {
                        maxAmount = val;
                    }
                }
            }
        }

        if (maxAmount > 0) {
            const elTotal = document.getElementById('gasto-total');
            if (elTotal) {
                elTotal.value = maxAmount.toFixed(2);
                elTotal.style.backgroundColor = "#dcfce7"; // Flash green
                setTimeout(() => elTotal.style.backgroundColor = "", 1000);
            }
            if (statusDiv) statusDiv.textContent = `✅ Detectado: ${maxAmount.toFixed(2)}€`;
        } else {
            if (statusDiv) statusDiv.textContent = "⚠️ No se encontró el importe total.";
        }
    }

    // --- OCR V2 (Advanced) ---
    parseReceiptDataV2(text) {
        if (!text) return;
        const statusDiv = document.getElementById('ocr-status');
        const lines = text.split('\n');

        // ==== 1. FECHA (Mejorado) ====
        // Buscamos todas las posibles fechas y elegimos la más lógica (más cercana a hoy)
        const dateRegex = /\b(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4}|\d{2})\b/g;
        const matches = [...text.matchAll(dateRegex)];
        let bestDate = null;
        let minDiff = Infinity;
        const now = new Date();

        matches.forEach(m => {
            let day = parseInt(m[1]);
            let month = parseInt(m[2]);
            let year = parseInt(m[3]);

            if (year < 100) year += 2000; // Asumir 20xx

            // Validar fecha real
            if (month < 1 || month > 12) return;
            if (day < 1 || day > 31) return;

            const d = new Date(year, month - 1, day);
            const diff = Math.abs(now - d);

            // Preferimos fechas del presente/pasado cercano, no futuro lejano ni pasado lejano
            // Penalizar fechas futuras si es necesario, pero aquí solo buscamos cercanía
            if (diff < minDiff) {
                minDiff = diff;
                bestDate = { year, month, day };
            }
        });

        if (bestDate) {
            const yStr = bestDate.year;
            const mStr = String(bestDate.month).padStart(2, '0');
            const dStr = String(bestDate.day).padStart(2, '0');
            const isoDate = `${yStr}-${mStr}-${dStr}`;

            const elDate = document.getElementById('gasto-fecha');
            if (elDate) {
                elDate.value = isoDate;
                // Emitir evento para recalcular trimestre
                elDate.dispatchEvent(new Event('change'));
            }
        }

        // ==== 2. NIF ====
        const nifRegex = /([A-Z]\-?\d{8}[A-Z]?)|(\d{8}\-?[A-Z])/;
        const nifMatch = text.match(nifRegex);
        if (nifMatch) {
            const elNif = document.getElementById('gasto-nif');
            if (elNif) elNif.value = nifMatch[0].replace(/-/g, '');
        }

        // ==== 3. PROVEEDOR ====
        const knownVendors = ["MERCADONA", "CARREFOUR", "LIDL", "DIA", "ALCAMPO", "LEROY", "IKEA", "AMAZON", "REPSOL", "CEPSA", "BP", "CORTE INGLES", "ZARA", "H&M", "PRIMARK"];
        let detectedVendor = "";
        for (let i = 0; i < Math.min(lines.length, 10); i++) {
            const l = lines[i].toUpperCase();
            for (const v of knownVendors) {
                if (l.includes(v)) {
                    detectedVendor = v;
                    break;
                }
            }
            if (detectedVendor) break;
        }
        if (detectedVendor) {
            const elProv = document.getElementById('gasto-proveedor');
            if (elProv && !elProv.value) elProv.value = detectedVendor;
        }

        // ==== 4. CONCEPTO ====
        let products = [];
        const ignoreWords = ["TOTAL", "SUBTOTAL", "ENTREGADO", "CAMBIO", "TARJETA", "EFECTIVO", "IVA", "BASE", "CUOTA", "PAGAR", "FACTURA", "MERCADONA", "CLIENTE", "PUNTOS", "VENTA", "IMPORT", "FECHA", "HORA", "TICKET"];

        for (const line of lines) {
            const upper = line.toUpperCase();
            if (upper.length < 5) continue;
            if (ignoreWords.some(w => upper.includes(w))) continue;

            // Texto + Precio al final
            if (/[\d.,]+[€$]?\s*$/.test(line.trim()) && /[A-Za-z]/.test(line)) {
                let name = line.replace(/[\d.,]+[€$]?\s*$/, '').trim();
                name = name.replace(/^[\d\W]+/, '');
                if (name.length > 3) products.push(name);
            }
        }

        // Populate List
        const container = document.getElementById('gasto-conceptos-container');
        if (container) {
            container.innerHTML = ''; // Clean

            if (products.length > 0) {
                // Use extracted products
                products.forEach(p => {
                    // Cleanup formatting
                    let clean = p.toLowerCase().replace(/(^\w|\s\w)/g, m => m.toUpperCase());
                    this.addConceptRow(clean);
                });
            } else {
                // Fallback
                const fallback = detectedVendor ? i18n.t('ocr_fallback_buy').replace('{vendor}', detectedVendor) : i18n.t('ocr_fallback_ticket');
                this.addConceptRow(fallback);
            }
        }

        // ==== 5. IVA ====
        let detectedIva = "21";
        if (text.includes("4%") || text.includes("4.00") || text.includes("4,00")) detectedIva = "4";
        else if (text.includes("10%") || text.includes("10.00") || text.includes("10,00")) detectedIva = "10";
        // Update Select
        const elIva = document.getElementById('gasto-iva-type');
        if (elIva) elIva.value = detectedIva;

        // ==== 6. TOTAL ====
        let maxAmount = 0;
        const amountRegex = /(\d[\d\s]*[.,][\s]*\d{2})/g;
        const parseAmount = (str) => parseFloat(str.replace(/\s/g, '').replace(',', '.'));
        let foundTotal = false;

        // Palabras a EVITAR cerca del total
        const badTotalWords = ["AHORRO", "DESCUENTO", "VENTAJA", "CUPON", "PUNTOS", "BASE", "CUOTA", "AHORRADO"];

        for (const line of lines) {
            const cleanLine = line.toUpperCase().replace(/\s/g, '');
            const upperLine = line.toUpperCase();

            // Salta línea si es obviamente un descuento o base
            if (badTotalWords.some(w => upperLine.includes(w))) continue;

            if (cleanLine.includes('TOTAL') || cleanLine.includes('IMPORTE') || cleanLine.includes('PAGAR')) {
                const matches = line.match(amountRegex);
                if (matches) {
                    let val = parseAmount(matches[matches.length - 1]);
                    if (!isNaN(val) && val < 50000) {
                        // Si la línea tiene "A PAGAR" o es explícitamente el TOTAL final, asignamos y paramos si es valor positivo
                        if (upperLine.includes("PAGAR") || (cleanLine === "TOTAL" && val > 0)) {
                            maxAmount = val;
                            foundTotal = true;
                            break; // PRIORIDAD MAXIMA, DEJAR DE BUSCAR
                        }

                        // Si solo dice TOTAL, lo guardamos pero seguimos buscando por si hay un "TOTAL A PAGAR" mejor
                        maxAmount = val;
                        foundTotal = true;
                    }
                }
            }
        }

        if (!foundTotal) {
            const allAmounts = text.match(amountRegex);
            if (allAmounts) {
                for (const amt of allAmounts) {
                    let val = parseAmount(amt);
                    if (!isNaN(val) && val > maxAmount && val < 5000) {
                        maxAmount = val;
                    }
                }
            }
        }

        if (maxAmount > 0) {
            const elTotal = document.getElementById('gasto-total');
            if (elTotal) {
                elTotal.value = maxAmount.toFixed(2);
                elTotal.style.backgroundColor = "#dcfce7";
                setTimeout(() => elTotal.style.backgroundColor = "", 1500);

                elTotal.dispatchEvent(new Event('input'));
                elTotal.dispatchEvent(new Event('change'));
            }
            if (statusDiv) statusDiv.textContent = i18n.t('ocr_status_detected').replace('{amount}', maxAmount.toFixed(2)).replace('{iva}', detectedIva);
        } else {
            if (statusDiv) statusDiv.textContent = i18n.t('ocr_status_unclear');
        }
    }
}

// Global hook
window.managerUI = new ManagerUI();
