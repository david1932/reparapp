/**
 * Centro de Sincronización — paridad Android Sync Center
 */
class SyncCenterUI {
    constructor() {
        this.bound = false;
        this.supportedImport = new Set(['clientes','reparaciones','facturas','proveedores','stock_items','citas','recordatorios','gastos','ingresos']);
        this.tables = [
            { key: 'clientes', label: 'Clientes', cloud: 'clientes', local: () => db.getAllClientes() },
            { key: 'reparaciones', label: 'Reparaciones', cloud: 'reparaciones', local: () => db.getAllReparaciones() },
            { key: 'facturas', label: 'Facturas / Tickets', cloud: 'facturas', local: () => db.getAllFacturas() },
            { key: 'citas', label: 'Citas', cloud: 'citas', local: () => db.getAllCitas() },
            { key: 'recordatorios', label: 'Recordatorios', cloud: 'reminders', local: () => db.getAllRecordatorios() },
            { key: 'proveedores', label: 'Proveedores', cloud: 'proveedores', local: () => db.getAllProveedores() },
            { key: 'stock_items', label: 'Inventario', cloud: 'stock_items', local: () => db.getAllProducts() },
            { key: 'stock_movements', label: 'Movimientos stock', cloud: 'stock_movements', local: () => db.getAllStockMovements() },
            { key: 'stock_reservations', label: 'Reservas stock', cloud: 'stock_reservations', local: async () => [] },
            { key: 'gastos', label: 'Gastos', cloud: 'gastos', local: () => db.getAllGastos() },
            { key: 'ingresos', label: 'Ingresos', cloud: 'ingresos', local: () => db.getAllIngresosExtra() },
            { key: 'caja_sessions', label: 'Sesiones caja', cloud: 'caja_sessions', local: () => db.getAllCajaSessions(1000) },
            { key: 'caja_movimientos', label: 'Movimientos caja', cloud: 'caja_movimientos', local: () => db.getAllCajaMovimientos() },
            { key: 'reclamaciones', label: 'Reclamaciones/RMA', cloud: 'reclamaciones', local: () => db.getAllReclamaciones() },
            { key: 'fiscal_periods', label: 'Periodos fiscales', cloud: 'fiscal_periods', local: async () => [] },
            { key: 'eventos_facturacion', label: 'Eventos VeriFactu', cloud: 'eventos_facturacion', local: async () => db.getVerifactuEventos ? db.getVerifactuEventos() : [] }
        ];
    }

    async init() {
        if (!this.bound) {
            this.bound = true;
            document.getElementById('sc-btn-compare')?.addEventListener('click', () => this.compare());
            document.getElementById('sc-btn-sync')?.addEventListener('click', () => this.fullSync());
            document.getElementById('sc-btn-cloud')?.addEventListener('click', () => this.cloudStatus());
            document.getElementById('sc-btn-reset')?.addEventListener('click', () => this.resetCloud());
            document.getElementById('sc-table-body')?.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-sc-import]');
                if (btn) this.importTable(btn.dataset.scImport);
            });
        }
        await this.render();
    }

    esc(v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

    async getContext() {
        let licenseKey = '';
        try {
            if (window.supabaseClient?.getTenantKey) licenseKey = await window.supabaseClient.getTenantKey();
        } catch (_) {}
        if (!licenseKey) licenseKey = window.licenseManager?.licenseData?.licenseKey || '';
        let branch = await db.getSelectedSucursalId().catch(() => '') || '';
        if (!branch || branch === 'all' || branch === 'default') {
            try { branch = await db.getConfig('sucursal_id') || branch; } catch (_) {}
        }
        return { licenseKey, branch };
    }

    localBranchList(list, branch) {
        if (!Array.isArray(list)) return [];
        const filtered = list.filter(x => !x.deleted);
        if (!branch || branch === 'all' || branch === 'default') return filtered;
        return filtered.filter(x => {
            const b = x.sucursalId || x.sucursal_id;
            return !b || b === branch || b === 'default';
        });
    }

    async localCount(t, branch) {
        try {
            const rows = await t.local();
            return this.localBranchList(rows, branch).length;
        } catch (_) { return 0; }
    }

    async localPending(t, branch) {
        try {
            const rows = this.localBranchList(await t.local(), branch);
            return rows.filter(r => r.synced === false || r.synced === 0 || r.synced === '0').length;
        } catch (_) { return 0; }
    }

    async remoteCount(t, ctx) {
        try {
            const params = [`select=id`, `licencia_key=eq.${encodeURIComponent(ctx.licenseKey)}`, 'limit=5000'];
            if (!['users'].includes(t.cloud) && ctx.branch && ctx.branch !== 'all' && ctx.branch !== 'default') {
                params.push(`sucursal_id=eq.${encodeURIComponent(ctx.branch)}`);
            }
            const res = await window.supabaseClient.request(`${t.cloud}?${params.join('&')}`);
            return Array.isArray(res) ? res.length : 0;
        } catch (_) { return '—'; }
    }

    async render() {
        await this.compare();
    }

    async compare() {
        const body = document.getElementById('sc-table-body');
        if (!body) return;
        if (!window.supabaseClient?.isConfigured) {
            body.innerHTML = '<tr><td colspan="5" style="padding:20px;text-align:center;color:var(--status-warning);">Configura Supabase para usar el Centro de Sincronización.</td></tr>';
            return;
        }
        body.innerHTML = '<tr><td colspan="5" style="padding:20px;text-align:center;color:var(--text-secondary);">Comparando datos locales y nube...</td></tr>';
        const ctx = await this.getContext();
        const rows = [];
        for (const t of this.tables) {
            const [local, pending, remote] = await Promise.all([this.localCount(t, ctx.branch), this.localPending(t, ctx.branch), this.remoteCount(t, ctx)]);
            rows.push({ t, local, pending, remote });
        }
        const info = document.getElementById('sc-context');
        if (info) info.textContent = `Sucursal activa: ${ctx.branch || 'default'} · Licencia: ${ctx.licenseKey}`;
        body.innerHTML = rows.map(r => {
            const rem = typeof r.remote === 'number' ? r.remote : '—';
            const diff = typeof r.remote === 'number' ? r.local - r.remote : '—';
            const color = diff === 0 ? 'var(--status-completed)' : (diff > 0 ? 'var(--electric-cyan)' : 'var(--status-warning)');
            return `<tr style="border-bottom:1px solid var(--border-color);">
                <td style="padding:8px;font-weight:600;">${this.esc(r.t.label)}</td>
                <td style="padding:8px;text-align:center;">${rem}</td>
                <td style="padding:8px;text-align:center;color:var(--electric-cyan);font-weight:700;">${r.local}</td>
                <td style="padding:8px;text-align:center;color:${color};font-weight:700;">${diff}</td>
                <td style="padding:8px;text-align:center;color:var(--status-warning);">${r.pending}</td>
                <td style="padding:8px;text-align:center;">${this.supportedImport.has(r.t.key) ? `<button class="btn btn-secondary btn-sm" data-sc-import="${r.t.key}" style="padding:3px 8px;font-size:0.75rem;">⬇️ Importar</button>` : '—'}</td>
            </tr>`;
        }).join('');
    }

    async importTable(key) {
        const t = this.tables.find(x => x.key === key);
        if (!t || !this.supportedImport.has(key)) return;
        if (!confirm(`¿Importar "${t.label}" desde la nube a este equipo? Se fusionarán los registros remotos.`)) return;
        const ctx = await this.getContext();
        const mapCtx = { licenseKey: ctx.licenseKey, sucursalId: ctx.branch || 'default' };
        try {
            if (typeof app.progress !== 'undefined') app.progress.show(`Importando ${t.label}...`);
            const params = ['select=*', `licencia_key=eq.${encodeURIComponent(ctx.licenseKey)}`, 'limit=5000'];
            if (key !== 'users' && ctx.branch && ctx.branch !== 'all' && ctx.branch !== 'default') params.push(`sucursal_id=eq.${encodeURIComponent(ctx.branch)}`);
            const rows = await window.supabaseClient.request(`${t.cloud}?${params.join('&')}`);
            let ok = 0, skipped = 0;
            for (const row of (rows || [])) {
                try {
                    const mapped = window.AndroidSyncMapper?.fromCloud?.(key, row, mapCtx);
                    if (!mapped) { skipped++; continue; }
                    if (key === 'clientes') await db.saveCliente(mapped);
                    else if (key === 'reparaciones') await db.saveReparacion(mapped);
                    else if (key === 'facturas') await db.saveFactura(mapped);
                    else if (key === 'proveedores') await db.saveProveedor(mapped);
                    else if (key === 'stock_items') await db.saveProduct(mapped);
                    else if (key === 'citas') await db.saveCita(mapped);
                    else if (key === 'recordatorios') await db.saveRecordatorio(mapped);
                    else if (key === 'gastos') await db.addGasto(mapped);
                    else if (key === 'ingresos') await db.addIngresoExtra(mapped);
                    else { skipped++; continue; }
                    ok++;
                } catch (err) { skipped++; console.warn('Import table row skip:', key, err.message); }
            }
            if (typeof app.progress !== 'undefined') app.progress.hide();
            app.showToast(`${t.label}: ${ok} importados${skipped ? ' · ' + skipped + ' omitidos' : ''}`, ok ? 'success' : 'warning');
            await this.compare();
        } catch (e) {
            if (typeof app.progress !== 'undefined') app.progress.hide();
            app.showToast('Error importando ' + t.label + ': ' + (e.message || e), 'error');
        }
    }

    async cloudStatus() {
        await this.compare();
        app.showToast('Estado de la nube actualizado', 'success');
    }

    async fullSync() {
        if (!window.syncManager) return;
        if (typeof app.progress !== 'undefined') app.progress.show('Sincronizando todos los módulos...');
        try {
            const result = await window.syncManager.sync(true, { silent: false });
            if (typeof app.progress !== 'undefined') app.progress.finish(result.message || result.summary || 'Sincronización completada');
            app.showToast(result.message || result.summary || (result.success ? 'Sincronización completada' : 'Error de sincronización'), result.success ? 'success' : 'error');
            await this.compare();
        } catch (e) {
            if (typeof app.progress !== 'undefined') app.progress.hide();
            app.showToast('Error de sincronización: ' + (e.message || e), 'error');
        }
    }

    async resetCloud() {
        const phrase = prompt('⚠️ Esto eliminará los datos de la sucursal activa en Supabase (NO borra los datos locales). Escribe VACIAR para confirmar:');
        if (String(phrase || '').trim().toUpperCase() !== 'VACIAR') { app.showToast('Operación cancelada', 'info'); return; }
        const ctx = await this.getContext();
        const order = ['eventos_facturacion', 'facturas', 'reparaciones', 'reclamaciones', 'reminders', 'citas', 'caja_movimientos', 'caja_sessions', 'stock_reservations', 'stock_movements', 'stock_items', 'gastos', 'ingresos', 'proveedores', 'fiscal_periods', 'clientes'];
        let ok = 0, failed = [];
        if (typeof app.progress !== 'undefined') app.progress.show('Vaciando nube...');
        try {
            for (let i = 0; i < order.length; i++) {
                const table = order[i];
                const params = [`licencia_key=eq.${encodeURIComponent(ctx.licenseKey)}`];
                if (ctx.branch && ctx.branch !== 'all' && ctx.branch !== 'default') params.push(`sucursal_id=eq.${encodeURIComponent(ctx.branch)}`);
                try {
                    if (typeof app.progress !== 'undefined') app.progress.update(Math.round((i / order.length) * 90), `Limpiando ${table}...`);
                    await window.supabaseClient.request(`${table}?${params.join('&')}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
                    ok++;
                } catch (e) { failed.push(table); }
            }
            if (typeof app.progress !== 'undefined') app.progress.hide();
            app.showToast(`Nube vaciada (${ok}/${order.length} tablas)${failed.length ? ' · Fallos: ' + failed.join(', ') : ''}`, failed.length ? 'warning' : 'success');
            await this.compare();
        } catch (e) {
            if (typeof app.progress !== 'undefined') app.progress.hide();
            app.showToast('Error vaciando nube: ' + (e.message || e), 'error');
        }
    }
}

window.syncCenterUI = new SyncCenterUI();
