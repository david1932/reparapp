class CajaHistoricoUI {
    async render() {
        try {
            let sessions = await db.getAllCajaSessions(100);
            if (window.sucursalesUI) {
                sessions = window.sucursalesUI.filterByBranch(sessions);
            }
            const container = document.getElementById('caja-historico-list');
            const empty = document.getElementById('caja-historico-empty');
            if (!container) return;

            container.innerHTML = '';
            empty.style.display = sessions.length === 0 ? 'block' : 'none';
            if (sessions.length === 0) return;

            for (const s of sessions) {
                const movs = await db.getMovimientosBySession(s.id);
                const card = document.createElement('div');
                card.style.cssText = 'background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-md); overflow: hidden;';

                const isOpen = s.estado === 'ABIERTA';
                const headerColor = isOpen ? 'var(--status-completed)' : 'var(--text-secondary)';
                const headerBg = isOpen ? 'rgba(16,185,129,0.1)' : 'var(--bg-secondary)';

                let ventasCash = 0, ventasCard = 0, ventasTransfer = 0, ventasBizum = 0, ingresos = 0, retiros = 0;
                for (const m of movs) {
                    const c = Number(m.cantidad || 0);
                    if (m.tipo === 'VENTA_EFECTIVO') ventasCash += c;
                    else if (m.tipo === 'VENTA_TARJETA') ventasCard += c;
                    else if (m.tipo === 'VENTA_TRANSFERENCIA') ventasTransfer += c;
                    else if (m.tipo === 'VENTA_BIZUM') ventasBizum += c;
                    else if (m.tipo === 'INGRESO') ingresos += c;
                    else if (m.tipo === 'RETIRO') retiros += c;
                }

                const fechaA = new Date(s.fechaApertura).toLocaleString();
                const fechaC = s.fechaCierre ? new Date(s.fechaCierre).toLocaleString() : '—';
                const totalVentas = ventasCash + ventasCard + ventasTransfer + ventasBizum;

                card.innerHTML = `
                    <div style="display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: ${headerBg}; border-bottom: 1px solid var(--border-color); cursor: pointer;" onclick="this.nextElementSibling.style.display = this.nextElementSibling.style.display === 'none' ? 'block' : 'none'">
                        <div>
                            <strong style="color: ${headerColor};">${isOpen ? '🟢 ABIERTA' : '🔴 CERRADA'}</strong>
                            <span style="color: var(--text-secondary); font-size: 0.85rem; margin-left: 8px;">${fechaA}</span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 10px;">
                            <span style="font-weight: bold; color: var(--electric-cyan);">${app.formatPrice(totalVentas)}</span>
                            <span style="color: var(--text-muted); font-size: 0.8rem;">${isOpen ? '🟢' : '📋'}</span>
                        </div>
                    </div>
                    <div style="display: none; padding: 16px; border-top: 1px solid var(--border-color);">
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; font-size: 0.9rem;">
                            <div><span style="color: var(--text-secondary);">Apertura:</span><br><strong>${fechaA}</strong></div>
                            <div><span style="color: var(--text-secondary);">Cierre:</span><br><strong>${fechaC}</strong></div>
                            <div><span style="color: var(--text-secondary);">Fondo Inicial:</span><br><strong>${app.formatPrice(s.saldoInicial)}</strong></div>
                            <div><span style="color: var(--text-secondary);">Efectivo Esperado:</span><br><strong>${app.formatPrice(s.saldoFinalEsperado)}</strong></div>
                            <div><span style="color: var(--text-secondary);">Efectivo Real:</span><br><strong>${app.formatPrice(s.saldoFinalReal || 0)}</strong></div>
                            <div><span style="color: var(--status-warning);">Diferencia:</span><br><strong style="color: ${Math.abs(s.diferencia || 0) > 0.01 ? 'var(--danger)' : 'var(--status-completed)'};">${app.formatPrice(s.diferencia || 0)}</strong></div>
                        </div>
                        <hr style="border-color: var(--border-color); margin: 12px 0;">
                        <div style="font-size: 0.85rem;">
                            <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                                <span>💰 Ventas Efectivo</span>
                                <span>${app.formatPrice(ventasCash)}</span>
                            </div>
                            <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                                <span>💳 Ventas Tarjeta</span>
                                <span>${app.formatPrice(ventasCard)}</span>
                            </div>
                            <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                                <span>🏦 Ventas Transferencia</span>
                                <span>${app.formatPrice(ventasTransfer)}</span>
                            </div>
                            <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                                <span>📱 Ventas Bizum</span>
                                <span>${app.formatPrice(ventasBizum)}</span>
                            </div>
                            <div style="display: flex; justify-content: space-between; margin-bottom: 4px; color: var(--status-completed);">
                                <span>📥 Ingresos Manuales</span>
                                <span>${app.formatPrice(ingresos)}</span>
                            </div>
                            <div style="display: flex; justify-content: space-between; margin-bottom: 4px; color: var(--danger);">
                                <span>📤 Retiros Manuales</span>
                                <span>${app.formatPrice(retiros)}</span>
                            </div>
                            ${s.notaCierre ? `<div style="margin-top: 8px; padding: 8px; background: var(--bg-secondary); border-radius: 6px; font-style: italic; color: var(--text-secondary);">📝 ${s.notaCierre}</div>` : ''}
                            <div style="margin-top: 10px; text-align: right;">
                                <button type="button" class="btn btn-secondary btn-sm" data-caja-pdf="${String(s.id).replace(/"/g, '&quot;')}">📄 Informe Z / Arqueo PDF</button>
                            </div>
                        </div>
                    </div>
                `;
                const pdfBtn = card.querySelector('[data-caja-pdf]');
                if (pdfBtn) {
                    pdfBtn.addEventListener('click', (ev) => {
                        ev.stopPropagation();
                        this.exportCajaPdf(s, movs);
                    });
                }
                container.appendChild(card);
            }
        } catch (e) {
            console.error('CajaHistoricoUI error:', e);
        }
    }

    async exportCajaPdf(session, movements) {
        if (!window.ReportExporter || typeof window.ReportExporter.exportCajaPdf !== 'function') {
            if (typeof app !== 'undefined' && app.showToast) app.showToast('Módulo de informes no cargado', 'error');
            return;
        }
        try {
            if (typeof app !== 'undefined' && app.showToast) app.showToast('Generando Informe Z...', 'info');
            await window.ReportExporter.exportCajaPdf(session, movements);
            if (typeof app !== 'undefined' && app.showToast) app.showToast('Informe Z PDF exportado', 'success');
        } catch (e) {
            console.error('Error exporting caja PDF:', e);
            if (typeof app !== 'undefined' && app.showToast) app.showToast('Error al exportar PDF: ' + (e.message || e), 'error');
        }
    }

    async refresh() {
        await this.render();
    }
}

window.cajaHistoricoUI = new CajaHistoricoUI();
