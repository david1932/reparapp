/**
 * VerifactuQrBuilder — QR oficial AEAT v0.5.0 (10/12/2025).
 *  - Sistema VERI*FACTU:  .../wlpl/TIKE-CONT/ValidarQR
 *  - Sistema NO VERI*FACTU: .../wlpl/TIKE-CONT/ValidarQRNoVerifactu
 * Parámetros obligatorios: nif, numserie, fecha (dd-MM-yyyy), importe (punto decimal).
 * El QR debe ir precedido por "QR tributario:" y, solo en VERI*FACTU, por la leyenda
 * "Factura verificable en la sede electrónica de la AEAT" / "VERI*FACTU".
 */
class VerifactuQrBuilder {
    static get BASE_PRODUCCION() { return 'https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu'; }
    static get BASE_PRUEBAS() { return 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu'; }
    static get BASE_VERIFACTU_PRODUCCION() { return 'https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQR'; }
    static get BASE_VERIFACTU_PRUEBAS() { return 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR'; }

    static _formatFecha(v) {
        let d;
        if (typeof v === 'string' && /^\d{2}-\d{2}-\d{4}$/.test(v.trim())) return v.trim();
        if (v instanceof Date) d = v;
        else if (typeof v === 'number') d = new Date(v);
        else if (typeof v === 'string' && v.trim()) {
            const s = v.trim();
            if (/^\d+$/.test(s)) d = new Date(Number(s));
            else {
                const parts = s.split('T')[0].split('-');
                if (parts.length === 3 && parts[0].length === 4) return `${parts[2]}-${parts[1]}-${parts[0]}`;
                d = new Date(s);
            }
        } else d = new Date();
        if (isNaN(d.getTime())) d = new Date();
        const p = n => String(n).padStart(2, '0');
        return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`;
    }

    static _encode(v) {
        return encodeURIComponent(String(v ?? '').trim()).replace(/\+/g, '%20');
    }

    static _money(v) {
        if (typeof VerifactuAeat !== 'undefined' && VerifactuAeat.money) return VerifactuAeat.money(v);
        const n = Number(v);
        return (Number.isFinite(n) ? n : 0).toFixed(2);
    }

    static buildSedeUrl(params) {
        const p = params || {};
        const modo = String(p.modo || (p.verifactu ? 'VERIFACTU' : (p.noVerifactu === false ? 'VERIFACTU' : 'NO_VERIFACTU'))).toUpperCase();
        const pruebas = p.entorno === 'pruebas' || p.pruebas === true;
        const baseUrl = p.baseUrl || (modo === 'VERIFACTU'
            ? (pruebas ? this.BASE_VERIFACTU_PRUEBAS : this.BASE_VERIFACTU_PRODUCCION)
            : (pruebas ? this.BASE_PRUEBAS : this.BASE_PRODUCCION));
        const nif = this._encode(p.nif || '');
        const numserie = this._encode(p.numserie ?? p.numeroFactura ?? '');
        const fecha = this._formatFecha(p.fecha);
        const importe = this._money(p.importe ?? p.total ?? 0);
        return `${baseUrl}?nif=${nif}&numserie=${numserie}&fecha=${fecha}&importe=${importe}`;
    }

    /** Datos completos del bloque QR (url, prefijo, leyenda) usando el sobre AEAT guardado. */
    static async buildForFactura(factura, company, cfg) {
        if (typeof VerifactuAeat !== 'undefined') {
            const conf = cfg || await VerifactuAeat.loadConfig(factura?.sucursal_id || factura?.sucursalId || null);
            if (company && !conf.emisorNif) conf.emisorNif = company.cif || company.dni || '';
            if (company && !conf.emisorNombre) conf.emisorNombre = company.titular || company.empresa || '';
            return VerifactuAeat.getQrInfo(factura, conf);
        }
        const url = this.buildSedeUrl({
            nif: company?.cif || company?.dni || '',
            numserie: factura?.numero || factura?.numeroFactura || '',
            fecha: factura?.fecha || factura?.fecha_creacion,
            importe: factura?.total || 0,
            modo: (await db?.getConfig?.('verifactu_mode')) || 'NO_VERIFACTU',
            entorno: (await db?.getConfig?.('verifactu_environment')) || 'produccion'
        });
        return { url, prefijo: 'QR tributario:', leyenda: '', etiqueta: '', esVerifactu: false };
    }

    /** Compatibilidad: QR offline vía librería local QRCode (nivel M). */
    static async generateQrDataUrl(url, size = 200) {
        if (typeof QRCode !== 'undefined' && typeof document !== 'undefined') {
            try {
                const holder = document.createElement('div');
                holder.style.cssText = 'position:fixed;left:-9999px;top:-9999px;';
                document.body.appendChild(holder);
                new QRCode(holder, { text: String(url), width: size, height: size, colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
                await new Promise(r => setTimeout(r, 30));
                const canvas = holder.querySelector('canvas');
                const img = holder.querySelector('img');
                const data = canvas ? canvas.toDataURL('image/png') : (img ? img.src : '');
                holder.remove();
                if (data) return data;
            } catch (e) { /* fallback */ }
        }
        return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(url)}`;
    }
}

if (typeof window !== 'undefined') window.VerifactuQrBuilder = VerifactuQrBuilder;
