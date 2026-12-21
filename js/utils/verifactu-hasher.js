/**
 * VerifactuHasher - Réplica en Vanilla JS del VerifactuHasher.kt de Android.
 * Cadena canónica:
 *  vf=1
 *  tipo=...
 *  num=...
 *  fecha=<ms>
 *  cliente=...
 *  sucursal=...
 *  base=...
 *  iva=...
 *  ivaPct=...
 *  irpf=...
 *  irpfPct=...
 *  total=...
 *  excluido=0|1
 *  [original=...]        (ANULACION / RECTIFICACION)
 *  [motivo=S1|S2|I1..I4] (RECTIFICACION)
 * V2 añade líneas "desglose=tipo,base,cuota" y cabecera vf=2.
 * hashEvento = SHA-256 hex(minúsculas) de (contenido + hashAnterior || "")
 */
class VerifactuHasher {
    static async sha256Hex(input) {
        const msgBuffer = new TextEncoder().encode(String(input));
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
        return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    static _toMillis(v) {
        if (v === null || v === undefined || v === '') return Date.now();
        if (typeof v === 'number') return Number.isFinite(v) ? v : Date.now();
        const s = String(v).trim();
        if (/^-?\d+$/.test(s)) return Number(s);
        const t = Date.parse(s);
        return isNaN(t) ? Date.now() : t;
    }

    static _money(v) {
        const n = Number(v);
        return (Number.isFinite(n) ? n : 0).toFixed(2);
    }

    static _tipoDocumento(factura) {
        const raw = String(factura.tipo_documento ?? factura.tipoDocumento ?? factura.tipo ?? 'FAC').trim().toUpperCase();
        if (['FACTURA', 'INVOICE'].includes(raw)) return 'FAC';
        if (['PRESUPUESTO', 'BUDGET'].includes(raw)) return 'PRE';
        if (['TICKET', 'VENTA'].includes(raw)) return 'T';
        if (['RECTIFICATIVA', 'RECTIFICACION', 'R'].includes(raw)) return 'FR';
        return raw || 'FAC';
    }

    static _motivoCode(motivo) {
        if (!motivo) return '';
        const s = String(motivo).trim().toUpperCase();
        const direct = s.match(/(S1|S2|I1|I2|I3|I4)/);
        if (direct) return direct[1];
        const legacy = s.match(/R([1-5])/);
        if (legacy) {
            const map = { '1': 'S1', '2': 'S2', '3': 'I4', '4': 'I1', '5': 'I4' };
            return map[legacy[1]] || '';
        }
        return '';
    }

    static _excluido(factura) {
        const v = factura.excluido_fiscal ?? factura.excluidoFiscal ?? false;
        return (v === true || v === 1 || v === '1' || v === 'true') ? 1 : 0;
    }

    static _clienteHashId(id) {
        const s = String(id || '');
        if (s === 'CLIENTE_GENERAL' || s === '00000000-0000-0000-0000-000000000000') return 'public_client';
        return s;
    }

    static serializarV1(factura, tipoEvento = 'EMISION', motivo = null) {
        const f = factura || {};
        const lines = [
            'vf=1',
            `tipo=${VerifactuHasher._tipoDocumento(f)}`,
            `num=${f.numero || f.numeroFactura || ''}`,
            `fecha=${VerifactuHasher._toMillis(f.fecha ?? f.fecha_creacion)}`,
            `cliente=${VerifactuHasher._clienteHashId(f.cliente_id || f.clienteId)}`,
            `sucursal=${f.sucursal_id || f.sucursalId || 'default'}`,
            `base=${VerifactuHasher._money(f.base_imponible ?? f.baseImponible ?? f.subtotal ?? f.base ?? 0)}`,
            `iva=${VerifactuHasher._money(f.iva ?? 0)}`,
            `ivaPct=${VerifactuHasher._money(f.porcentaje_iva ?? f.porcentajeIVA ?? f.impuestos ?? 21)}`,
            `irpf=${VerifactuHasher._money(f.irpf ?? 0)}`,
            `irpfPct=${VerifactuHasher._money(f.porcentaje_irpf ?? f.porcentajeIRPF ?? f.retencion ?? 0)}`,
            `total=${VerifactuHasher._money(f.total ?? 0)}`,
            `excluido=${VerifactuHasher._excluido(f)}`
        ];
        const t = String(tipoEvento || 'EMISION').toUpperCase();
        if (t === 'ANULACION' || t === 'RECTIFICACION') {
            lines.push(`original=${f.factura_original_id || f.facturaOriginalId || ''}`);
        }
        if (t === 'RECTIFICACION') {
            lines.push(`motivo=${VerifactuHasher._motivoCode(motivo ?? f.motivoRectificacion ?? f.motivo)}`);
        }
        return lines.join('\n');
    }

    static serializarV2(factura, tipoEvento = 'EMISION', motivo = null, desglose = null) {
        const f = factura || {};
        const baseLines = VerifactuHasher.serializarV1(f, tipoEvento, motivo).split('\n');
        const entries = Array.isArray(desglose) ? desglose : VerifactuHasher.parseDesgloseIva(f);
        const lines = ['vf=2', ...baseLines.slice(1)];
        entries.forEach(e => {
            lines.push(`desglose=${e.tipo},${e.base},${e.cuota}`);
        });
        return lines.join('\n');
    }

    static calcularDesgloseIva(factura) {
        const f = factura || {};
        const iva = Number(f.iva ?? 0) || 0;
        const base = Number(f.base_imponible ?? f.baseImponible ?? f.subtotal ?? f.base ?? 0) || 0;
        const pct = Number(f.porcentaje_iva ?? f.porcentajeIVA ?? f.impuestos ?? 21) || 0;
        const tipo = iva === 0 ? 'EX' : String(Number(pct.toFixed(2)));
        return [{
            tipo,
            base: VerifactuHasher._money(base),
            cuota: VerifactuHasher._money(iva)
        }];
    }

    static serializarDesgloseIva(entries) {
        return JSON.stringify(Array.isArray(entries) ? entries : []);
    }

    static parseDesgloseIva(factura) {
        let raw = factura.desglose_iva ?? factura.desgloseIva ?? null;
        if (!raw) return [];
        if (typeof raw === 'string') {
            try {
                const parsed = JSON.parse(raw);
                return Array.isArray(parsed) ? parsed : [];
            } catch (e) { return []; }
        }
        if (Array.isArray(raw)) return raw;
        return [];
    }

    static hashEvento(contenido, hashAnterior) {
        // Se calcula de forma asíncrona en generarEventoFiscalDesdeFactura;
        // este método síncrono no puede usar WebCrypto, así que se expone la versión async.
        return VerifactuHasher.sha256Hex(String(contenido) + (hashAnterior || ''));
    }

    static async generarEventoFiscalDesdeFactura(factura, tipoEvento, motivo, prevEvento) {
        if (typeof VerifactuAeat === 'undefined') throw new Error('Motor VerifactuAeat no cargado');
        const res = await VerifactuAeat.generar(factura, { tipoEvento, motivo, prevEvento });
        const ev = res.event;
        ev.aeatEnvelope = res.envelope;
        ev.aeatMeta = res.meta;
        ev.xmlAeat = res.xml;
        ev.tipoFacturaAeat = res.meta.tipoFactura;
        ev.huellaAeat = res.event.hashEvento;
        ev.importeTotalAeat = Number(res.meta.importeTotal);
        ev.cuotaTotalAeat = Number(res.meta.cuotaTotal);
        ev.fechaHoraHuso = res.meta.fechaHoraHusoGenRegistro;
        ev.aeatVersion = VerifactuAeat.SCHEMA;
        ev.aeatEstado = res.cfg.modo === 'VERIFACTU' ? 'PENDIENTE_ENVIO' : 'CONSERVADO';
        ev.secuencia = prevEvento && Number(prevEvento.secuencia) > 0 ? Number(prevEvento.secuencia) + 1 : 1;
        return ev;
    }

    /** Compatibilidad con llamadas antiguas basadas en parámetros sueltos. */
    static async generarEventoFiscal(params, prevEvento = null) {
        const p = params || {};
        const factura = {
            id: p.facturaId || p.factura_id || null,
            numero: p.numeroFactura || p.numero || '',
            fecha: p.fechaEvento ? VerifactuHasher._toMillis(p.fechaEvento) : Date.now(),
            cliente_id: p.clienteId || p.cliente_id || '',
            sucursal_id: p.sucursalId || p.sucursal_id || 'default',
            tipo_documento: p.tipoDocumento || p.tipo_documento || p.tipo || 'FAC',
            base_imponible: p.base ?? p.baseImponible ?? 0,
            iva: p.iva ?? 0,
            porcentaje_iva: p.ivaPct ?? p.porcentaje_iva ?? 21,
            irpf: p.irpf ?? 0,
            porcentaje_irpf: p.irpfPct ?? p.porcentaje_irpf ?? 0,
            total: p.total ?? 0,
            excluido_fiscal: p.excluidoFiscal ?? p.excluido_fiscal ?? false,
            factura_original_id: p.facturaOriginalId || p.factura_original_id || null,
            desglose_iva: p.desgloseIva || p.desglose_iva || null
        };
        return VerifactuHasher.generarEventoFiscalDesdeFactura(factura, p.tipo, p.motivo, prevEvento);
    }

    /**
     * Valida integridad de la cadena (secuencias crecientes + hash SHA-256 hex + eslabón previo),
     * equivalente a VerifactuHasher.validateEventosIntegrity de Android.
     */
    static async validarCadenaEventos(eventos) {
        if (!eventos || eventos.length === 0) return { valido: true, error: null };
        const hexRe = /^[0-9A-Fa-f]{64}$/;
        const ordenados = [...eventos].sort((a, b) => Number(a.secuencia || 0) - Number(b.secuencia || 0));
        for (let i = 0; i < ordenados.length; i++) {
            const ev = ordenados[i];
            if (!ev.hashEvento || !hexRe.test(ev.hashEvento)) {
                return { valido: false, error: `Evento ${ev.id} (secuencia ${ev.secuencia}): hashEvento no es SHA-256 hex válido` };
            }
            if (i > 0) {
                const prev = ordenados[i - 1];
                if (Number(ev.secuencia) <= Number(prev.secuencia)) {
                    return { valido: false, error: `Evento ${ev.id}: la secuencia ${ev.secuencia} no es mayor que la anterior ${prev.secuencia}` };
                }
                if ((ev.hashRegistroAnterior || null) !== (prev.hashEvento || null)) {
                    return { valido: false, error: `Evento ${ev.id}: hashRegistroAnterior no encadena con el hashEvento anterior` };
                }
            }
        }
        return { valido: true, error: null };
    }
}

if (typeof window !== 'undefined') window.VerifactuHasher = VerifactuHasher;
if (typeof module !== 'undefined' && module.exports) module.exports = VerifactuHasher;
