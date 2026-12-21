/** Caja viva — pantalla dedicada de sesión abierta, movimientos y accesos de cierre */
class CajaVivaUI {
    constructor() { this.session = null; this.movs = []; }
    async render() {
        const body = document.getElementById('caja-viva-body');
        if (!body) return;
        const session = await db.getActiveSession().catch(() => null);
        this.session = session;
        if (!session) {
            body.innerHTML = `<div class="glass-panel" style="padding:24px;text-align:center;">
                <div style="font-size:2.5rem;margin-bottom:8px;">🔒</div>
                <h3 style="color:var(--text-primary);margin:0 0 6px;">La caja está cerrada</h3>
                <p style="color:var(--text-secondary);font-size:0.9rem;margin:0 0 14px;">Abre una sesión de caja para registrar ventas y movimientos.</p>
                <button class="btn btn-primary" onclick="window.posUI.openModalOpenShift()">ABRIR CAJA</button>
            </div>`;
            return;
        }
        const movs = await db.getMovimientosBySession(session.id).catch(() => []) || [];
        this.movs = movs;
        let ventas = 0, ingresos = 0, retiros = 0;
        for (const m of movs) {
            const c = Number(m.cantidad || 0);
            if (String(m.tipo || '').startsWith('VENTA_')) ventas += c;
            else if (m.tipo === 'INGRESO') ingresos += c;
            else if (m.tipo === 'RETIRO') retiros += c;
        }
        const saldoInicial = Number(session.saldoInicial || 0);
        const esperado = saldoInicial + ventas + ingresos + retiros;
        body.innerHTML = `
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:14px;">
                <div class="glass-panel" style="padding:14px;"><div style="font-size:0.75rem;color:var(--text-secondary);">SALDO INICIAL</div><strong style="font-size:1.2rem;">${app.formatPrice(saldoInicial)}</strong></div>
                <div class="glass-panel" style="padding:14px;"><div style="font-size:0.75rem;color:var(--text-secondary);">VENTAS</div><strong style="font-size:1.2rem;color:var(--status-completed);">${app.formatPrice(ventas)}</strong></div>
                <div class="glass-panel" style="padding:14px;"><div style="font-size:0.75rem;color:var(--text-secondary);">INGRESOS / RETIROS</div><strong style="font-size:1.1rem;color:var(--electric-cyan);">${app.formatPrice(ingresos)} / ${app.formatPrice(retiros)}</strong></div>
                <div class="glass-panel" style="padding:14px;"><div style="font-size:0.75rem;color:var(--text-secondary);">SALDO TEÓRICO</div><strong style="font-size:1.2rem;color:var(--electric-cyan);">${app.formatPrice(esperado)}</strong></div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
                <button class="btn btn-primary" onclick="window.posUI.openModalCloseShift()">CERRAR CAJA / ARQUEO</button>
                <button class="btn btn-secondary" onclick="window.posUI.openModalManualMov()">+ MOVIMIENTO</button>
                <button class="btn btn-secondary" onclick="navigation.navigateTo('pos')">IR AL TPV</button>
                <button class="btn btn-secondary" onclick="navigation.navigateTo('caja-historico')">HISTORIAL DE CAJA</button>
                <button class="btn btn-secondary" onclick="window.cajaVivaUI.printArqueo()">🖨️ IMPRIMIR ARQUEO</button>
            </div>
            ${session.notaApertura ? `<div class="glass-panel" style="padding:10px 14px;margin-bottom:12px;font-size:0.85rem;color:var(--text-secondary);"><strong>Notas apertura:</strong> ${String(session.notaApertura).replace(/</g,'&lt;')}</div>` : ''}
            <div class="glass-panel" style="padding:14px;">
                <h3 style="margin:0 0 8px;color:var(--electric-cyan);font-size:1rem;">Movimientos de la sesión (${movs.length})</h3>
                ${movs.length ? movs.slice().reverse().map(m => `<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--border-color);font-size:0.85rem;">
                    <span style="color:var(--text-secondary);white-space:nowrap;">${new Date(m.fecha || 0).toLocaleString('es-ES')}</span>
                    <span style="flex:1;">${String(m.concepto || m.tipo || '').replace(/</g,'&lt;')}</span>
                    <strong style="color:${Number(m.cantidad) < 0 ? 'var(--danger)' : 'var(--status-completed)'};">${app.formatPrice(Number(m.cantidad || 0))}</strong>
                </div>`).join('') : '<p style="color:var(--text-muted);margin:0;">Sin movimientos todavía.</p>'}
            </div>`;
    }
    async printArqueo() {
        if (!this.session) return;
        try {
            if (window.ReportExporter?.exportCajaPdf) await window.ReportExporter.exportCajaPdf(this.session, this.movs || []);
            else if (window.printer) await window.printer.print(`<div style="font-family:monospace;text-align:center;"><h3>ARQUEO DE CAJA</h3><p>Saldo inicial: ${app.formatPrice(Number(this.session.saldoInicial||0))}</p><p>Fecha: ${new Date().toLocaleString('es-ES')}</p></div>`);
            app.showToast('Arqueo enviado / exportado', 'success');
        } catch (e) { app.showToast('Error arqueo: ' + e.message, 'error'); }
    }
}
window.cajaVivaUI = new CajaVivaUI();
