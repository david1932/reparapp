/**
 * VerifactuRemittance — cola automática de remisión VERI*FACTU (SOAP AEAT con certificado).
 * - Envía cada RegistroAlta/Anulación en orden de secuencia por sucursal.
 * - Persiste estado, CSV, error e intentos en verifactu_eventos (IndexedDB).
 * - Reintenta automáticamente errores de red y al recuperar conexión.
 * - Los registros RECHAZADOS no se reenvían automáticamente.
 */
class VerifactuRemittance {
    constructor() {
        this._running = null;
        this._timer = null;
        this._lastStatus = null;
    }

    async getContext() {
        const sid = await db.getSelectedSucursalId().catch(() => null) || 'default';
        const cfg = await VerifactuAeat.loadConfig(sid);
        const modo = String(cfg.modo || 'NO_VERIFACTU').toUpperCase();
        const thumb = String(await db.getConfig('verifactu_cert_thumbprint') || '').trim();
        const entorno = (String(await db.getConfig('verifactu_environment') || cfg.entorno || 'produccion').toLowerCase() === 'pruebas') ? 'pruebas' : 'produccion';
        return { sid, cfg, modo, thumb, entorno };
    }

    _localName(el) { return el && (el.localName || String(el.nodeName || '').split(':').pop()); }

    _childText(el, name) {
        if (!el) return '';
        const all = el.getElementsByTagName ? el.getElementsByTagName('*') : [];
        for (const n of all) if (this._localName(n) === name) return (n.textContent || '').trim();
        return '';
    }

    parseAeatResponse(xml) {
        const out = { fault: '', csv: '', estadoEnvio: '', lines: [], mensaje: '' };
        if (!xml) return out;
        try {
            if (typeof DOMParser !== 'undefined') {
                const doc = new DOMParser().parseFromString(String(xml), 'text/xml');
                const nodes = doc.getElementsByTagName('*');
                for (const n of nodes) {
                    const ln = this._localName(n);
                    if (ln === 'Fault') {
                        out.fault = this._childText(n, 'faultstring') || (n.textContent || '').trim();
                    }
                }
                if (out.fault) return out;
                out.csv = this._childText(doc.documentElement, 'CSV');
                out.estadoEnvio = this._childText(doc.documentElement, 'EstadoEnvio');
                for (const n of nodes) {
                    if (this._localName(n) === 'RespuestaLinea') {
                        out.lines.push({
                            num: this._childText(n, 'NumSerieFactura'),
                            op: this._childText(n, 'TipoOperacion'),
                            estado: this._childText(n, 'EstadoRegistro'),
                            codigo: this._childText(n, 'CodigoErrorRegistro'),
                            desc: this._childText(n, 'DescripcionErrorRegistro')
                        });
                    }
                }
                return out;
            }
        } catch (e) { /* fallback regex */ }
        const txt = String(xml);
        const g = (tag) => { const m = txt.match(new RegExp('<(?:[A-Za-z0-9_]+:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_]+:)?' + tag + '>')); return m ? m[1].replace(/<[^>]+>/g, '').trim() : ''; };
        out.fault = g('faultstring');
        out.csv = g('CSV');
        out.estadoEnvio = g('EstadoEnvio');
        const lineRe = /<(?:[A-Za-z0-9_]+:)?RespuestaLinea[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?RespuestaLinea>/g;
        let m; while ((m = lineRe.exec(txt))) {
            const seg = m[1];
            const gg = (tag) => { const x = seg.match(new RegExp('<(?:[A-Za-z0-9_]+:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_]+:)?' + tag + '>')); return x ? x[1].replace(/<[^>]+>/g, '').trim() : ''; };
            out.lines.push({ num: gg('NumSerieFactura'), op: gg('TipoOperacion'), estado: gg('EstadoRegistro'), codigo: gg('CodigoErrorRegistro'), desc: gg('DescripcionErrorRegistro') });
        }
        return out;
    }

    async sendEvent(ev, ctx) {
        ev.aeatEstado = 'ENVIANDO';
        ev.aeatIntentos = Number(ev.aeatIntentos || 0) + 1;
        ev.aeatUltimoIntento = Date.now();
        await db.putVerifactuEvento(ev);
        try {
            if (!window.api?.verifactu?.send) throw new Error('IPC de envío AEAT no disponible');
            const envelope = VerifactuAeat.buildEnvelopeXml([{
                xml: ev.xmlAeat,
                tipoRegistro: String(ev.tipo || '').toUpperCase() === 'ANULACION' ? 'ANULACION' : 'ALTA',
                cfg: ctx.cfg
            }], ctx.cfg);
            const res = await window.api.verifactu.send(ctx.thumb, envelope, ctx.entorno);
            if (!res || !res.success) throw new Error(res?.error || 'Error de comunicación con AEAT');
            if (res.httpStatus && Number(res.httpStatus) !== 200) throw new Error('HTTP ' + res.httpStatus);
            const parsed = this.parseAeatResponse(res.responseXml);
            ev.aeatRespuesta = String(res.responseXml || '').slice(0, 20000);
            ev.aeatFechaRespuesta = Date.now();
            if (parsed.fault) {
                ev.aeatEstado = 'RECHAZADO';
                ev.aeatError = parsed.fault;
                ev.aeatCodigoError = 'FAULT';
            } else {
                ev.aeatCsv = parsed.csv || null;
                const line = parsed.lines && parsed.lines[0];
                const globalOk = String(parsed.estadoEnvio || '') === 'Correcto';
                const lineState = line ? String(line.estado || '') : '';
                if (lineState === 'Incorrecto') {
                    ev.aeatEstado = 'RECHAZADO';
                    ev.aeatCodigoError = line.codigo || null;
                    ev.aeatError = line.desc || 'Registro rechazado por AEAT';
                } else if (lineState === 'Correcto' && globalOk) {
                    ev.aeatEstado = 'ACEPTADO';
                    ev.aeatAceptadoEn = Date.now();
                    ev.aeatError = null;
                    ev.aeatCodigoError = null;
                } else if (lineState === 'AceptadoConErrores' || (lineState === 'Correcto' && !globalOk)) {
                    ev.aeatEstado = 'ACEPTADO_CON_ERRORES';
                    ev.aeatAceptadoEn = Date.now();
                    ev.aeatCodigoError = line.codigo || null;
                    ev.aeatError = line.desc || 'Aceptado con errores/advertencias AEAT';
                } else {
                    ev.aeatEstado = 'RECHAZADO';
                    ev.aeatError = parsed.estadoEnvio ? ('EstadoEnvio: ' + parsed.estadoEnvio) : 'Respuesta AEAT no reconocida';
                }
            }
        } catch (e) {
            ev.aeatEstado = 'ERROR_RED';
            ev.aeatError = (e && e.message) ? e.message : String(e);
        }
        await db.putVerifactuEvento(ev);
        await this.emitStatus();
        return ev;
    }

    async flush() {
        if (this._running) return this._running;
        this._running = this._runFlush().finally(() => { this._running = null; });
        return this._running;
    }

    async _runFlush() {
        const ctx = await this.getContext();
        await this.emitStatus();
        if (ctx.modo !== 'VERIFACTU') return { skipped: true, reason: 'modo_no_verifactu' };
        if (!ctx.thumb) return { skipped: true, reason: 'sin_certificado' };
        if (!window.api?.verifactu?.send) return { skipped: true, reason: 'sin_ipc' };
        let events = await db.getVerifactuEventos();
        events = (events || []).filter(e => String(e.sucursal_id || e.sucursalId || 'default') === String(ctx.sid))
            .filter(e => e && e.xmlAeat)
            .sort((a, b) => Number(a.secuencia || 0) - Number(b.secuencia || 0));
        let sent = 0, blocked = false;
        for (const ev of events) {
            if (blocked) break;
            let estado = String(ev.aeatEstado || '').toUpperCase();
            if (!estado) estado = 'PENDIENTE_ENVIO';
            if (['ACEPTADO', 'ACEPTADO_CON_ERRORES', 'RECHAZADO'].includes(estado)) continue;
            if (estado === 'ENVIANDO') {
                if (Date.now() - Number(ev.aeatUltimoIntento || 0) < 120000) { blocked = true; continue; }
                ev.aeatEstado = 'ERROR_RED';
                ev.aeatError = 'Envío interrumpido; reintentando';
            }
            const updated = await this.sendEvent(ev, ctx);
            sent++;
            if (String(updated.aeatEstado) !== 'ACEPTADO') blocked = true;
        }
        await this.emitStatus();
        return { sent, ctx: { modo: ctx.modo, sid: ctx.sid, entorno: ctx.entorno } };
    }

    async getStatus(sidOverride = null) {
        const sid = sidOverride || await db.getSelectedSucursalId().catch(() => null) || 'default';
        const events = await db.getVerifactuEventos().catch(() => []);
        const branch = (events || []).filter(e => String(e.sucursal_id || e.sucursalId || 'default') === String(sid) && e && e.xmlAeat);
        const count = (states) => branch.filter(e => states.includes(String(e.aeatEstado || 'PENDIENTE_ENVIO').toUpperCase())).length;
        const cfg = await VerifactuAeat.loadConfig(sid).catch(() => ({ modo: 'NO_VERIFACTU' }));
        const thumb = String(await db.getConfig('verifactu_cert_thumbprint') || '').trim();
        return {
            sid,
            modo: String(cfg.modo || 'NO_VERIFACTU').toUpperCase(),
            hasCert: !!thumb,
            pending: count(['PENDIENTE_ENVIO', 'ENVIANDO']),
            networkErrors: count(['ERROR_RED']),
            accepted: count(['ACEPTADO', 'ACEPTADO_CON_ERRORES']),
            rejected: count(['RECHAZADO']),
            total: branch.length
        };
    }

    async emitStatus() {
        try {
            const st = await this.getStatus();
            this._lastStatus = st;
            if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('verifactu:status', { detail: st }));
        } catch (e) { /* noop */ }
    }

    onNewEvent() {
        setTimeout(() => { this.flush().catch(e => console.warn('VerifactuRemittance flush:', e)); }, 120);
    }

    async retryAll() {
        const events = await db.getVerifactuEventos().catch(() => []);
        for (const ev of (events || [])) {
            const est = String(ev.aeatEstado || '').toUpperCase();
            if (est === 'ERROR_RED' || est === 'PENDIENTE_ENVIO') {
                ev.aeatEstado = 'PENDIENTE_ENVIO';
                await db.putVerifactuEvento(ev);
            }
        }
        return this.flush();
    }

    start() {
        if (this._timer) return;
        this._timer = setInterval(() => { this.flush().catch(() => {}); }, 30000);
        try { window.addEventListener('online', () => { this.flush().catch(() => {}); }); } catch (e) {}
        setTimeout(() => { this.flush().catch(() => {}); }, 3000);
    }
}

if (typeof window !== 'undefined') {
    window.VerifactuRemittance = new VerifactuRemittance();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => window.VerifactuRemittance.start());
    else setTimeout(() => window.VerifactuRemittance.start(), 500);
}
