/**
 * VerifactuQrBuilder - Réplica de VerifactuQrBuilder.kt (Android)
 * URL de cotejo AEAT modo no verifiable:
 * https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu
 * ?nif=...&numserie=...&fecha=dd-mm-yyyy&importe=...
 */
class VerifactuQrBuilder {
    static get BASE_PRODUCCION() {
        return 'https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu';
    }

    static get BASE_PRUEBAS() {
        return 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu';
    }

    static _formatFecha(v) {
        let d;
        if (v instanceof Date) d = v;
        else if (typeof v === 'number') d = new Date(v);
        else if (typeof v === 'string' && v.trim()) {
            const s = v.trim();
            if (/^\d+$/.test(s)) d = new Date(Number(s));
            else if (/^\d{2}-\d{2}-\d{4}$/.test(s)) return s;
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

    /**
     * @param {Object} params
     * @param {string} params.nif
     * @param {string} [params.numserie] o params.numeroFactura
     * @param {string|number|Date} params.fecha
     * @param {number|string} params.importe
     * @param {string} [params.baseUrl]
     */
    static buildSedeUrl(params) {
        const p = params || {};
        const baseUrl = p.baseUrl || VerifactuQrBuilder.BASE_PRODUCCION;
        const nif = VerifactuQrBuilder._encode(p.nif || '');
        const numserie = VerifactuQrBuilder._encode(p.numserie ?? p.numeroFactura ?? '');
        const fecha = VerifactuQrBuilder._formatFecha(p.fecha);
        const importeNum = Number(p.importe);
        const importe = (Number.isFinite(importeNum) ? importeNum : 0).toFixed(2);
        return `${baseUrl}?nif=${nif}&numserie=${numserie}&fecha=${fecha}&importe=${importe}`;
    }

    static async generateQrDataUrl(url) {
        const encoded = encodeURIComponent(url);
        return `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encoded}`;
    }
}

window.VerifactuQrBuilder = VerifactuQrBuilder;
