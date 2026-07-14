class FiscalEngine {
    constructor() {
        this.IVA_RATES = [21, 10, 4, 0];
    }

    getQuarter(date) {
        const m = date.getMonth() + 1;
        if (m <= 3) return '1T';
        if (m <= 6) return '2T';
        if (m <= 9) return '3T';
        return '4T';
    }

    getQuarterLabel(quarter) {
        const map = { '1T': '1T (Ene-Mar)', '2T': '2T (Abr-Jun)', '3T': '3T (Jul-Sep)', '4T': '4T (Oct-Dic)' };
        return map[quarter] || quarter;
    }

    async calculateModelo303(year, quarter) {
        const [allGastos, allFacturas, allIngresos, prevPeriod] = await Promise.all([
            db.getAllGastos(),
            db.getAllFacturas(),
            db.getAllIngresosExtra(),
            db.getFiscalPeriod(this._prevPeriod(year, quarter))
        ]);

        const gastos = allGastos.filter(g => g.anio === year && g.trimestre === quarter);
        const facturas = allFacturas.filter(f => {
            if (f.deleted || f.excluido_fiscal || f.excluded_from_accounting) return false;
            const d = new Date(f.fecha);
            return d.getFullYear() === year && this.getQuarter(d) === quarter;
        });
        const ingresos = allIngresos.filter(i => i.anio === year && i.trimestre === quarter);

        const rates = {};
        for (const rate of this.IVA_RATES) {
            const repercutido = this._sumIvaRepercutido(facturas, ingresos, rate);
            const soportado = this._sumIvaSoportado(gastos, rate);
            rates[rate] = { baseRepercutido: repercutido.base, ivaRepercutido: repercutido.iva, baseSoportado: soportado.base, ivaSoportado: soportado.iva };
        }

        const totalRepercutido = Object.values(rates).reduce((s, r) => s + r.ivaRepercutido, 0);
        const totalSoportado = Object.values(rates).reduce((s, r) => s + r.ivaSoportado, 0);
        const vareCurrent = totalRepercutido - totalSoportado;

        const prevCarry = prevPeriod ? (prevPeriod.ivaPendiente || 0) : 0;
        const vareFinal = vareCurrent + prevCarry;

        let aIngresar = 0, nuevoPendiente = 0;
        if (vareFinal > 0) {
            aIngresar = vareFinal;
            nuevoPendiente = 0;
        } else {
            aIngresar = 0;
            nuevoPendiente = vareFinal;
        }

        const result = {
            period: `${year}-${quarter}`,
            year, quarter,
            rates,
            totalRepercutido,
            totalSoportado,
            vareCurrent,
            compensacionPrevia: prevCarry,
            vareFinal,
            aIngresar,
            ivaPendiente: nuevoPendiente,
            numFacturas: facturas.length,
            numGastos: gastos.length,
            numIngresos: ingresos.length
        };
        return result;
    }

    async calculateModelo130(year, quarter, entityType, yieldTaxRate) {
        const [allGastos, allFacturas, allIngresos] = await Promise.all([
            db.getAllGastos(),
            db.getAllFacturas(),
            db.getAllIngresosExtra()
        ]);

        const gastos = allGastos.filter(g => g.anio === year && g.trimestre === quarter);
        const facturas = allFacturas.filter(f => {
            if (f.deleted || f.excluido_fiscal || f.excluded_from_accounting) return false;
            const d = new Date(f.fecha);
            return d.getFullYear() === year && this.getQuarter(d) === quarter;
        });
        const ingresos = allIngresos.filter(i => i.anio === year && i.trimestre === quarter);

        const ingresosBase = facturas.reduce((s, f) => s + (f.subtotal || 0), 0)
            + ingresos.reduce((s, i) => s + (i.base || 0), 0);

        const gastosBaseAjustados = gastos.reduce((s, g) => {
            if (g.deducible_irpf === 0) return s; // Not IRPF deductible
            return s + (g.base || 0);
        }, 0);

        const rendimientoNeto = ingresosBase - gastosBaseAjustados;

        const retencionesSoportadas = facturas.reduce((s, f) => s + (f.irpf || 0), 0)
            + ingresos.reduce((s, i) => s + (i.irpf_cuota || 0), 0);

        const pagosPrevios = await this._sumPrevPayments130(year, quarter);
        const cuotaIntegra = Math.max(0, rendimientoNeto) * (yieldTaxRate / 100);
        const cuotaDiferencial = Math.max(0, cuotaIntegra - retencionesSoportadas - pagosPrevios);

        const result = {
            period: `${year}-${quarter}`,
            year, quarter,
            ingresosBase,
            gastosBaseAjustados,
            rendimientoNeto,
            retencionesSoportadas,
            pagosPrevios,
            cuotaIntegra,
            cuotaDiferencial,
            numFacturas: facturas.length,
            numGastos: gastos.length,
            numIngresos: ingresos.length
        };
        return result;
    }

    async saveModelo303Result(result) {
        const data = {
            id: result.period,
            period: result.period,
            year: result.year,
            quarter: result.quarter,
            type: 'modelo303',
            ivaRepercutido: result.totalRepercutido,
            ivaSoportado: result.totalSoportado,
            vareCurrent: result.vareCurrent,
            compensacionPrevia: result.compensacionPrevia,
            vareFinal: result.vareFinal,
            aIngresar: result.aIngresar,
            ivaPendiente: result.ivaPendiente,
            rates: result.rates,
            ultima_modificacion: Date.now()
        };
        return db.saveFiscalPeriod(data);
    }

    async saveModelo130Result(result) {
        const data = {
            id: result.period,
            period: result.period,
            year: result.year,
            quarter: result.quarter,
            type: 'modelo130',
            ingresosBase: result.ingresosBase,
            gastosBaseAjustados: result.gastosBaseAjustados,
            rendimientoNeto: result.rendimientoNeto,
            retencionesSoportadas: result.retencionesSoportadas,
            pagosPrevios: result.pagosPrevios,
            cuotaIntegra: result.cuotaIntegra,
            cuotaDiferencial: result.cuotaDiferencial,
            ultima_modificacion: Date.now()
        };
        return db.saveFiscalPeriod(data);
    }

    getQuarterPeriodsForYear(year) {
        return ['1T', '2T', '3T', '4T'].map(q => ({ year, quarter: q, period: `${year}-${q}` }));
    }

    _prevPeriod(year, quarter) {
        const qNum = parseInt(quarter);
        if (qNum === 1) return `${year - 1}-4T`;
        return `${year}-${qNum - 1}T`;
    }

    async _sumPrevPayments130(year, currentQuarter) {
        const qNum = parseInt(currentQuarter);
        let total = 0;
        for (let q = 1; q < qNum; q++) {
            const period = `${year}-${q}T`;
            const data = await db.getFiscalPeriod(period);
            if (data && data.type === 'modelo130') {
                total += data.cuotaDiferencial || 0;
            }
        }
        return total;
    }

    _sumIvaRepercutido(facturas, ingresos, rate) {
        let base = 0, iva = 0;
        for (const f of facturas) {
            if (f.impuestos === rate || (!f.impuestos && rate === 21)) {
                if (f.lineas && f.lineas.length > 0) {
                    for (const ln of f.lineas) {
                        const lnBase = (ln.cantidad || 1) * (ln.precio || 0);
                        base += lnBase;
                        iva += lnBase * (rate / 100);
                    }
                } else {
                    base += f.subtotal || 0;
                    iva += (f.iva || 0);
                }
            }
        }
        for (const i of ingresos) {
            if (i.iva_rate === rate || (!i.iva_rate && rate === 21)) {
                base += i.base || 0;
                iva += i.iva_cuota || 0;
            }
        }
        return { base, iva };
    }

    _sumIvaSoportado(gastos, rate) {
        let base = 0, iva = 0;
        for (const g of gastos) {
            if (g.iva_rate === rate || (!g.iva_rate && rate === 21)) {
                const pct = (g.porcentajeDeducible !== undefined ? g.porcentajeDeducible : 100) / 100;
                base += (g.base || 0) * pct;
                iva += (g.iva_cuota || 0) * pct;
            }
        }
        return { base, iva };
    }
}

window.FiscalEngine = FiscalEngine;
