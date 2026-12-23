/**
 * FiscalEngine (Windows) — paridad con FiscalEngine.kt + calculadoras Android.
 * Cálculos derivados: no escriben estimaciones en BD; los cierres presentados
 * viven en `fiscal_closings` y se respetan como importe oficial.
 */
class FiscalEngine {
    constructor() {
        this.IVA_RATES = [21, 10, 4, 0];
        this.ASSET_CATEGORIES = {
            INFORMATICA: 25,
            EQUIPOS: 25,
            MOBILIARIO: 10,
            VEHICULOS: 16,
            OTROS: 20
        };
    }

    // ── Utilidades numéricas / fechas ──
    static num(v, def = 0) {
        if (v === null || v === undefined || v === '') return def;
        const n = Number(v);
        return Number.isFinite(n) ? n : def;
    }

    static round2(n) {
        const v = Number(n) || 0;
        return Math.round((v + (v >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) / 100;
    }

    static money(n) {
        return FiscalEngine.round2(n).toFixed(2);
    }

    static toMillis(v) {
        if (v === null || v === undefined || v === '') return 0;
        if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
        if (v instanceof Date) return isNaN(v.getTime()) ? 0 : v.getTime();
        const s = String(v).trim();
        if (!s) return 0;
        if (/^-?\d+$/.test(s)) return Number(s);
        const t = Date.parse(s);
        return isNaN(t) ? 0 : t;
    }

    static startOfYear(year) { return new Date(year, 0, 1, 0, 0, 0, 0).getTime(); }
    static endOfYear(year) { return new Date(year, 11, 31, 23, 59, 59, 999).getTime(); }
    static endOfQuarter(year, quarter) { return new Date(year, quarter * 3, 0, 23, 59, 59, 999).getTime(); }

    static startOfQuarter(year, quarter) {
        return new Date(year, (quarter - 1) * 3, 1, 0, 0, 0, 0).getTime();
    }

    static quarterOfMs(ms) {
        const m = new Date(ms).getMonth();
        return Math.floor(m / 3) + 1;
    }

    static yearOfMs(ms) { return new Date(ms).getFullYear(); }

    static isTruthyFlag(v) {
        return v === true || v === 1 || v === '1' || v === 'true';
    }

    static isFiscalExcluded(obj) {
        if (!obj) return true;
        return FiscalEngine.isTruthyFlag(obj.excluido_fiscal) ||
            FiscalEngine.isTruthyFlag(obj.excluidoFiscal) ||
            FiscalEngine.isTruthyFlag(obj.excluded_from_accounting) ||
            FiscalEngine.isTruthyFlag(obj.excluidoFiscal);
    }

    static esFacturaComputable(f) {
        if (!f) return false;
        if (FiscalEngine.isFiscalExcluded(f)) return false;
        // Una anulada con rectificativa sigue computando (la rectificativa lleva importes negativos).
        const anulada = FiscalEngine.isTruthyFlag(f.anulada);
        const rectificada = FiscalEngine.isTruthyFlag(f.rectificada);
        if (anulada && !rectificada) return false;
        return true;
    }

    // ── IVA breakdown (IvaBreakdownCalculator.kt) ──
    static etiquetaIva(pct) {
        const n = Number(pct) || 0;
        if (Number.isInteger(n)) return String(n);
        return String(Number(n.toFixed(2))).replace(/\.0+$/, '');
    }

    static porcentajeFactura(f) {
        return FiscalEngine.num(f.porcentaje_iva ?? f.porcentajeIVA ?? f.impuestos, 21);
    }

    static baseFactura(f) {
        return FiscalEngine.num(f.base_imponible ?? f.baseImponible ?? f.subtotal ?? f.base, 0);
    }

    static ivaFactura(f) {
        return FiscalEngine.num(f.iva, 0);
    }

    static baseIngreso(i) {
        return FiscalEngine.num(i.base_imponible ?? i.base, 0);
    }

    static ivaIngreso(i) {
        return FiscalEngine.num(i.iva_cuota ?? i.iva, 0);
    }

    static porcentajeIngreso(i) {
        const base = FiscalEngine.baseIngreso(i);
        const iva = FiscalEngine.ivaIngreso(i);
        if (base > 0) return FiscalEngine.round2((iva * 100) / base);
        return FiscalEngine.num(i.iva_rate, 0);
    }

    static baseGasto(g) {
        return FiscalEngine.num(g.base_imponible ?? g.base, 0);
    }

    static ivaGasto(g) {
        return FiscalEngine.num(g.iva_cuota ?? g.iva, 0);
    }

    static porcentajeGasto(g) {
        const base = FiscalEngine.baseGasto(g);
        const iva = FiscalEngine.ivaGasto(g);
        if (base > 0) return FiscalEngine.round2((iva * 100) / base);
        return FiscalEngine.num(g.iva_rate, 0);
    }

    static porcentajeDeducibleGasto(g) {
        return FiscalEngine.num(g.porcentajeDeducible ?? g.porcentaje_deducible, 100);
    }

    static esGastoDeducibleIrpf(g) {
        if (g && g.deducible_irpf !== undefined) return Number(g.deducible_irpf) !== 0;
        return true;
    }

    static calcularIvaBreakdown(facturas, ingresos) {
        const map = new Map();
        const add = (tipo, base, cuota) => {
            const cur = map.get(tipo) || { base: 0, cuota: 0 };
            cur.base += Number(base) || 0;
            cur.cuota += Number(cuota) || 0;
            map.set(tipo, cur);
        };
        (facturas || []).forEach(f => {
            const iva = FiscalEngine.ivaFactura(f);
            const tipo = iva === 0 ? 'EX' : FiscalEngine.etiquetaIva(FiscalEngine.porcentajeFactura(f));
            add(tipo, FiscalEngine.baseFactura(f), iva);
        });
        (ingresos || []).forEach(i => {
            const iva = FiscalEngine.ivaIngreso(i);
            const base = FiscalEngine.baseIngreso(i);
            const tipo = (iva === 0 || base === 0) ? 'EX' : FiscalEngine.etiquetaIva(FiscalEngine.porcentajeIngreso(i));
            add(tipo, base, iva);
        });
        return Array.from(map.entries())
            .filter(([, v]) => Math.abs(v.base) > 1e-9 || Math.abs(v.cuota) > 1e-9)
            .map(([tipo, v]) => ({ tipo, base: FiscalEngine.round2(v.base), cuota: FiscalEngine.round2(v.cuota) }))
            .sort((a, b) => {
                if (a.tipo === 'EX' && b.tipo !== 'EX') return 1;
                if (b.tipo === 'EX' && a.tipo !== 'EX') return -1;
                const pa = parseFloat(a.tipo);
                const pb = parseFloat(b.tipo);
                return (isNaN(pb) ? -1 : pb) - (isNaN(pa) ? -1 : pa);
            });
    }

    static getAssetCategoryPct(cat) {
        const key = String(cat || 'INFORMATICA').trim().toUpperCase();
        if (FiscalEngine.numAssetCategory) { /* noop */ }
        const map = { INFORMATICA: 25, EQUIPOS: 25, MOBILIARIO: 10, VEHICULOS: 16, OTROS: 20 };
        return map[key] ?? 25;
    }

    // ── Amortización (AmortizacionCalculator.kt) ──
    static valorAmortizable(asset) {
        return Math.max(0, FiscalEngine.num(asset.valorAdquisicion ?? asset.valor_adquisicion, 0) -
            FiscalEngine.num(asset.valorResidual ?? asset.valor_residual, 0));
    }

    static _porcentajeAnual(asset) {
        return FiscalEngine.num(asset.porcentajeAnual ?? asset.porcentaje_anual, 25);
    }

    static _diasNaturales(desde, hasta) {
        if (hasta < desde) return 0;
        const d1 = new Date(desde);
        const d2 = new Date(hasta);
        const utc1 = Date.UTC(d1.getFullYear(), d1.getMonth(), d1.getDate());
        const utc2 = Date.UTC(d2.getFullYear(), d2.getMonth(), d2.getDate());
        return Math.round((utc2 - utc1) / 86400000) + 1;
    }

    static _cuotaAnualBase(asset) {
        return FiscalEngine.valorAmortizable(asset) * (FiscalEngine._porcentajeAnual(asset) / 100);
    }

    static _cuotaEntre(asset, desde, hasta) {
        const dias = FiscalEngine._diasNaturales(desde, hasta);
        if (dias <= 0) return 0;
        const anual = FiscalEngine._cuotaAnualBase(asset);
        // Un año natural completo (incluido bisiesto) nunca supera la cuota anual lineal.
        return dias >= 365 ? anual : (anual / 365) * dias;
    }

    static _acumuladoAntesDe(asset, year) {
        const fechaAdq = FiscalEngine.toMillis(asset.fechaAdquisicion ?? asset.fecha_adquisicion) || 0;
        const anioAdq = new Date(fechaAdq).getFullYear();
        let acumulado = 0;
        for (let y = anioAdq; y < year; y++) {
            const desde = Math.max(fechaAdq, FiscalEngine.startOfYear(y));
            const hasta = FiscalEngine.endOfYear(y);
            if (hasta >= desde) acumulado += FiscalEngine._cuotaEntre(asset, desde, hasta);
        }
        return acumulado;
    }

    static esAssetActivo(asset) {
        if (!asset) return false;
        if (asset.activo === false || asset.activo === 0 || asset.activo === '0') return false;
        return !FiscalEngine.isTruthyFlag(asset.deleted);
    }

    static cuotaAnual(asset, year) {
        if (!FiscalEngine.esAssetActivo(asset)) return 0;
        const fechaAdq = FiscalEngine.toMillis(asset.fechaAdquisicion ?? asset.fecha_adquisicion) || 0;
        const desde = Math.max(fechaAdq, FiscalEngine.startOfYear(year));
        const hasta = FiscalEngine.endOfYear(year);
        if (desde > hasta) return 0;
        const pendiente = Math.max(0, FiscalEngine.valorAmortizable(asset) - FiscalEngine._acumuladoAntesDe(asset, year));
        return FiscalEngine.round2(Math.min(FiscalEngine._cuotaEntre(asset, desde, hasta), pendiente));
    }

    static acumuladaHastaTrimestre(assets, year, quarter) {
        if (![1, 2, 3, 4].includes(quarter)) return 0;
        const hasta = FiscalEngine.endOfQuarter(year, quarter);
        let total = 0;
        (assets || []).forEach(asset => {
            if (!FiscalEngine.esAssetActivo(asset)) return;
            const fechaAdq = FiscalEngine.toMillis(asset.fechaAdquisicion ?? asset.fecha_adquisicion) || 0;
            const desde = Math.max(fechaAdq, FiscalEngine.startOfYear(year));
            if (hasta <= desde) return;
            const pendiente = Math.max(0, FiscalEngine.valorAmortizable(asset) - FiscalEngine._acumuladoAntesDe(asset, year));
            total += Math.min(FiscalEngine._cuotaEntre(asset, desde, hasta), pendiente);
        });
        return FiscalEngine.round2(total);
    }

    static cuotaTrimestre(assets, year, quarter) {
        const hasta = FiscalEngine.acumuladaHastaTrimestre(assets, year, quarter);
        const previo = quarter > 1 ? FiscalEngine.acumuladaHastaTrimestre(assets, year, quarter - 1) : 0;
        return FiscalEngine.round2(hasta - previo);
    }

    static acumuladaAnual(assets, year) {
        return FiscalEngine.acumuladaHastaTrimestre(assets, year, 4);
    }

    static ivaSoportadoAssetsEnRango(assets, start, end) {
        return (assets || []).reduce((acc, asset) => {
            const f = FiscalEngine.toMillis(asset.fechaAdquisicion ?? asset.fecha_adquisicion) || 0;
            if (f >= start && f <= end) {
                return acc + FiscalEngine.num(asset.ivaSoportado ?? asset.iva_soportado, 0);
            }
            return acc;
        }, 0);
    }

    // ── Helpers de filtrado / agrupación ──
    _filterBranch(list) {
        if (!Array.isArray(list)) return [];
        if (window.sucursalesUI && typeof window.sucursalesUI.filterByBranch === 'function') {
            try { return window.sucursalesUI.filterByBranch(list) || []; } catch (e) { return list; }
        }
        return list;
    }

    _expenseQuarter(g) {
        const t = g.trimestre ?? g.quarter;
        if (typeof t === 'number' && t >= 1 && t <= 4) return t;
        if (typeof t === 'string') {
            const m = t.trim().match(/^([1-4])T?$/i);
            if (m) return parseInt(m[1], 10);
            const n = parseInt(t, 10);
            if (n >= 1 && n <= 4) return n;
        }
        const ms = FiscalEngine.toMillis(g.fecha ?? g.fecha_creacion ?? g.created_at);
        return ms ? FiscalEngine.quarterOfMs(ms) : 0;
    }

    _incomeQuarter(i) {
        const t = i.trimestre ?? i.quarter;
        if (typeof t === 'number' && t >= 1 && t <= 4) return t;
        if (typeof t === 'string') {
            const m = t.trim().match(/^([1-4])T?$/i);
            if (m) return parseInt(m[1], 10);
        }
        const ms = FiscalEngine.toMillis(i.fecha ?? i.fecha_creacion ?? i.created_at);
        return ms ? FiscalEngine.quarterOfMs(ms) : 0;
    }

    _expenseYear(g) {
        const ms = FiscalEngine.toMillis(g.fecha ?? g.fecha_creacion ?? g.created_at);
        if (ms) return FiscalEngine.yearOfMs(ms);
        const y = Number(g.anio ?? g.year);
        return (Number.isFinite(y) && y > 0) ? y : 0;
    }

    _incomeYear(i) {
        const ms = FiscalEngine.toMillis(i.fecha ?? i.fecha_creacion ?? i.created_at);
        if (ms) return FiscalEngine.yearOfMs(ms);
        const y = Number(i.anio ?? i.year);
        return (Number.isFinite(y) && y > 0) ? y : 0;
    }

    _dateMsInvoice(f) {
        return FiscalEngine.toMillis(f.fecha ?? f.fecha_creacion ?? f.created_at);
    }

    _dateMsExpense(g) {
        return FiscalEngine.toMillis(g.fecha ?? g.fecha_creacion ?? g.created_at);
    }

    _dateMsIncome(i) {
        return FiscalEngine.toMillis(i.fecha ?? i.fecha_creacion ?? i.created_at);
    }

    async _loadAll() {
        const [allFacturas, allGastos, allIngresos, assetsRaw, closingsRaw, periodsRaw] = await Promise.all([
            db.getAllFacturas().catch(() => []),
            db.getAllGastos().catch(() => []),
            db.getAllIngresosExtra().catch(() => []),
            (db.getAllFixedAssets ? db.getAllFixedAssets().catch(() => []) : []),
            (db.getAllFiscalClosings ? db.getAllFiscalClosings().catch(() => []) : []),
            (db.getAllFromStore ? db.getAllFromStore('fiscal_periods').catch(() => []) : [])
        ]);
        const facturas = this._filterBranch(allFacturas).filter(FiscalEngine.esFacturaComputable);
        const gastos = this._filterBranch(allGastos).filter(g => !FiscalEngine.isFiscalExcluded(g));
        const ingresos = this._filterBranch(allIngresos).filter(i => !FiscalEngine.isFiscalExcluded(i));
        const assets = this._filterBranch(assetsRaw).filter(FiscalEngine.esAssetActivo);
        const closings = this._filterBranch(closingsRaw || []);
        const fiscalPeriods = this._filterBranch(periodsRaw || []);
        return { facturas, gastos, ingresos, assets, closings, fiscalPeriods };
    }

    _normalizeFiscalType(v) {
        return String(v || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    }

    _rowQuarter(row) {
        const raw = row.quarter ?? row.trimestre;
        if (typeof raw === 'number' && raw >= 1 && raw <= 4) return raw;
        if (typeof raw === 'string') {
            const m = raw.trim().match(/^([1-4])T?$/i);
            if (m) return parseInt(m[1], 10);
        }
        const period = String(row.period || row.id || '');
        const pm = period.match(/(?:^|[-|])([1-4])T(?:$|[|])/i);
        if (pm) return parseInt(pm[1], 10);
        return 0;
    }

    /** Saldo declarado de IVA a compensar a 1 de enero (Android: iva_carry_forward / fiscal_periods tipo iva_carry_forward). */
    _getDeclaredIvaOpening(data, year) {
        const rows = data.fiscalPeriods || [];
        for (const p of rows) {
            const type = this._normalizeFiscalType(p.type || p.tipo);
            if (type !== 'iva_carry_forward' && type !== 'iva_carryforward') continue;
            const py = Number(p.year ?? p.anio);
            if (py !== Number(year)) continue;
            const pq = this._rowQuarter(p);
            if (pq && pq !== 1) continue;
            const amount = Math.abs(FiscalEngine.num(p.amount ?? p.iva_pendiente ?? p.ivaPendiente ?? p.pending_amount, 0));
            if (amount > 0) return FiscalEngine.round2(amount);
        }
        return null;
    }

    /** Pago del modelo 130 registrado/sincronizado desde Android (fiscal_periods / modelo_130_payments). */
    _findModelo130Payment(data, year, quarter) {
        const rows = data.fiscalPeriods || [];
        const targetYear = Number(year);
        const targetQuarter = Number(quarter);
        for (const p of rows) {
            const type = this._normalizeFiscalType(p.type || p.tipo);
            const is130 = type === 'modelo130' || type === 'modelo_130';
            if (!is130) continue;
            const py = Number(p.year ?? p.anio);
            const pq = this._rowQuarter(p);
            if (py !== targetYear || pq !== targetQuarter) continue;
            const amount = FiscalEngine.num(p.cuota_diferencial ?? p.cuotaDiferencial ?? p.amount ?? p.cuota, 0);
            if (Number.isFinite(amount)) return amount;
        }
        return null;
    }

    _getClosing(closings, year, quarter, tipo) {
        const list = (closings || []).filter(c => {
            const y = Number(c.year);
            const q = Number(c.quarter);
            const t = String(c.tipo || '').padStart(2, '0');
            const tipoNorm = String(tipo).padStart(2, '0');
            const open = !c.reopenedAt || Number(c.reopenedAt) === 0;
            return y === Number(year) && q === Number(quarter) && t === tipoNorm && open;
        });
        return list[0] || null;
    }

    /** Carry-forward de IVA desde ejercicios anteriores (misma lógica que Android). */
    _deriveIvaCarryForwardBefore(data, year) {
        const { facturas, gastos, assets, closings } = data;
        const years = new Set();
        facturas.forEach(f => { const ms = this._dateMsInvoice(f); if (ms) years.add(FiscalEngine.yearOfMs(ms)); });
        gastos.forEach(g => { const ms = this._dateMsExpense(g); if (ms) years.add(FiscalEngine.yearOfMs(ms)); });
        assets.forEach(a => { const ms = FiscalEngine.toMillis(a.fechaAdquisicion ?? a.fecha_adquisicion); if (ms) years.add(FiscalEngine.yearOfMs(ms)); });
        const prevYears = Array.from(years).filter(y => y < year).sort((a, b) => a - b);
        if (prevYears.length === 0) return 0;
        let carry = 0; // crédito positivo
        for (const y of prevYears) {
            for (let q = 1; q <= 4; q++) {
                const start = FiscalEngine.startOfQuarter(y, q);
                const end = FiscalEngine.endOfQuarter(y, q);
                const invoicesY = facturas.filter(f => FiscalEngine.esFacturaComputable(f) && FiscalEngine.yearOfMs(this._dateMsInvoice(f)) === y);
                const collected = invoicesY
                    .filter(f => { const ms = this._dateMsInvoice(f); return ms >= start && ms <= end; })
                    .reduce((acc, f) => acc + FiscalEngine.ivaFactura(f), 0);
                const expensesY = gastos.filter(g => !FiscalEngine.isFiscalExcluded(g) && this._expenseYear(g) === y);
                const paid = expensesY
                    .filter(g => this._expenseQuarter(g) === q)
                    .reduce((acc, g) => {
                        const pct = FiscalEngine.porcentajeDeducibleGasto(g) / 100;
                        return acc + FiscalEngine.ivaGasto(g) * pct;
                    }, 0) + FiscalEngine.ivaSoportadoAssetsEnRango(assets, start, end);
                let result = FiscalEngine.round2(collected - paid - carry);
                const closed303 = this._getClosing(closings, y, q, '303');
                if (closed303) {
                    const presented = FiscalEngine.num(closed303.importePresentado ?? closed303.importe_presentado, 0);
                    result = FiscalEngine.round2(presented);
                }
                carry = result < 0 ? FiscalEngine.round2(-result) : 0;
            }
        }
        return carry;
    }

    _calcQuarterModel303(data, year, quarter, carryForward) {
        const start = FiscalEngine.startOfQuarter(year, quarter);
        const end = FiscalEngine.endOfQuarter(year, quarter);
        const qInvoices = data.facturas.filter(f => {
            const ms = this._dateMsInvoice(f);
            return ms >= start && ms <= end;
        });
        const qManual = data.ingresos.filter(i => {
            const ms = this._dateMsIncome(i);
            return ms >= start && ms <= end && FiscalEngine.toMillis(i.fecha) <= end;
        });
        // Para gastos: usar trimestre/año explícito si existe, si no la fecha.
        const qGastos = data.gastos.filter(g => {
            const y = this._expenseYear(g);
            if (y && y !== year) return false;
            const q = this._expenseQuarter(g);
            return q === quarter;
        });
        const rates = {};
        for (const rate of this.IVA_RATES) {
            let baseRep = 0, ivaRep = 0, baseSop = 0, ivaSop = 0;
            qInvoices.forEach(f => {
                const pct = FiscalEngine.porcentajeFactura(f);
                if (Math.abs(pct - rate) < 0.001) {
                    baseRep += FiscalEngine.baseFactura(f);
                    ivaRep += FiscalEngine.ivaFactura(f);
                }
            });
            qManual.forEach(i => {
                const pct = FiscalEngine.porcentajeIngreso(i);
                if (Math.abs(pct - rate) < 0.001) {
                    baseRep += FiscalEngine.baseIngreso(i);
                    ivaRep += FiscalEngine.ivaIngreso(i);
                }
            });
            qGastos.forEach(g => {
                const pct = FiscalEngine.porcentajeGasto(g);
                if (Math.abs(pct - rate) < 0.001) {
                    const ded = FiscalEngine.porcentajeDeducibleGasto(g) / 100;
                    baseSop += FiscalEngine.baseGasto(g) * ded;
                    ivaSop += FiscalEngine.ivaGasto(g) * ded;
                }
            });
            rates[rate] = {
                baseRepercutido: FiscalEngine.round2(baseRep),
                ivaRepercutido: FiscalEngine.round2(ivaRep),
                baseSoportado: FiscalEngine.round2(baseSop),
                ivaSoportado: FiscalEngine.round2(ivaSop)
            };
        }
        const totalRepercutido = FiscalEngine.round2(Object.values(rates).reduce((s, r) => s + r.ivaRepercutido, 0));
        const totalSoportadoGastos = FiscalEngine.round2(Object.values(rates).reduce((s, r) => s + r.ivaSoportado, 0));
        const assetIva = FiscalEngine.round2(FiscalEngine.ivaSoportadoAssetsEnRango(data.assets, start, end));
        const totalSoportado = FiscalEngine.round2(totalSoportadoGastos + assetIva);
        const raw = FiscalEngine.round2(totalRepercutido - totalSoportado);
        const usedCarry = FiscalEngine.round2(carryForward);
        const result = FiscalEngine.round2(raw - usedCarry);
        const pending = result < 0 ? FiscalEngine.round2(-result) : 0;
        return {
            rates,
            totalRepercutido,
            totalSoportado,
            totalSoportadoGastos,
            assetIvaSoportado: assetIva,
            vareCurrent: raw,
            compensacionPrevia: -usedCarry,
            usedCarry,
            vareFinal: result,
            aIngresar: result > 0 ? result : 0,
            ivaPendiente: -pending,
            pendingCarry: pending,
            qInvoices,
            qManual,
            qGastos
        };
    }

    _calcQuarterModel130(data, year, quarter, mode, irpfRate, yieldTaxRate, previousPayments130) {
        const yearStart = FiscalEngine.startOfYear(year);
        const end = FiscalEngine.endOfQuarter(year, quarter);
        const accInvoices = data.facturas.filter(f => {
            const ms = this._dateMsInvoice(f);
            return ms >= yearStart && ms <= end;
        });
        const accManual = data.ingresos.filter(i => {
            const ms = this._dateMsIncome(i);
            return ms >= yearStart && ms <= end;
        });
        const accGastos = data.gastos.filter(g => {
            const y = this._expenseYear(g);
            if (y && y !== year) return false;
            const ms = this._dateMsExpense(g);
            const q = this._expenseQuarter(g) || (ms ? FiscalEngine.quarterOfMs(ms) : 0);
            return q > 0 && q <= quarter;
        });
        let incomeBase = 0, qGastoBase = 0, accGastoBase = 0;
        let accIrpfRetained = 0, qIrpfRetained = 0;
        let retencionBase = 0;
        const qStart = FiscalEngine.startOfQuarter(year, quarter);
        const qNotInvoices = data.facturas.filter(f => {
            const ms = this._dateMsInvoice(f);
            return ms >= qStart && ms <= end;
        });
        const qNotManual = data.ingresos.filter(i => {
            const ms = this._dateMsIncome(i);
            return ms >= qStart && ms <= end;
        });
        qNotInvoices.forEach(f => { qIrpfRetained += FiscalEngine.num(f.irpf, 0); });
        qNotManual.forEach(i => { qIrpfRetained += FiscalEngine.num(i.irpf_cuota ?? i.irpf, 0); });

        accInvoices.forEach(f => {
            incomeBase += FiscalEngine.baseFactura(f);
            accIrpfRetained += FiscalEngine.num(f.irpf, 0);
            if (FiscalEngine.num(f.porcentaje_irpf ?? f.porcentajeIRPF ?? f.retencion, 0) > 0) {
                retencionBase += FiscalEngine.baseFactura(f);
            }
        });
        accManual.forEach(i => {
            incomeBase += FiscalEngine.baseIngreso(i);
            accIrpfRetained += FiscalEngine.num(i.irpf_cuota ?? i.irpf, 0);
            if (FiscalEngine.num(i.porcentaje_irpf ?? i.porcentajeIRPF ?? i.irpf_rate, 0) > 0) {
                retencionBase += FiscalEngine.baseIngreso(i);
            }
        });
        const qGastos = data.gastos.filter(g => {
            const y = this._expenseYear(g);
            if (y && y !== year) return false;
            return this._expenseQuarter(g) === quarter;
        });
        qGastos.forEach(g => {
            const pct = FiscalEngine.porcentajeDeducibleGasto(g) / 100;
            qGastoBase += FiscalEngine.baseGasto(g) * pct;
        });
        accGastos.forEach(g => {
            const pct = FiscalEngine.porcentajeDeducibleGasto(g) / 100;
            accGastoBase += FiscalEngine.baseGasto(g) * pct;
        });
        const amortizacionAcumulada = FiscalEngine.acumuladaHastaTrimestre(data.assets, year, quarter);
        const amortizacionTrimestre = FiscalEngine.cuotaTrimestre(data.assets, year, quarter);
        const netoAcumulado = FiscalEngine.round2(incomeBase - (accGastoBase + amortizacionAcumulada));
        const netoTrimestre = FiscalEngine.round2(
            accInvoices.filter(f => this._dateMsInvoice(f) >= qStart).reduce((s, f) => s + FiscalEngine.baseFactura(f), 0) +
            accManual.filter(i => this._dateMsIncome(i) >= qStart).reduce((s, i) => s + FiscalEngine.baseIngreso(i), 0) -
            qGastoBase - amortizacionTrimestre
        );
        const exento = retencionBase > 0 && incomeBase > 0 && (retencionBase * 100) >= (incomeBase * 70);
        let model130Result = 0;
        let cuotaIntegra = 0;
        let irpfRateShown = 20;
        if (!exento && netoAcumulado > 0) {
            if (mode === 'sociedad' || mode === 'SPAIN_COMPANY') {
                irpfRateShown = FiscalEngine.num(irpfRate, 25);
                cuotaIntegra = FiscalEngine.round2(netoAcumulado * (irpfRateShown / 100));
                model130Result = FiscalEngine.round2(cuotaIntegra);
            } else if (mode === 'international' || mode === 'INTERNATIONAL') {
                irpfRateShown = FiscalEngine.num(irpfRate, 20);
                cuotaIntegra = FiscalEngine.round2(netoAcumulado * (irpfRateShown / 100));
                model130Result = Math.max(0, FiscalEngine.round2(cuotaIntegra - accIrpfRetained - previousPayments130));
            } else {
                irpfRateShown = 20;
                cuotaIntegra = FiscalEngine.round2(netoAcumulado * 0.20);
                model130Result = Math.max(0, FiscalEngine.round2(cuotaIntegra - accIrpfRetained - previousPayments130));
            }
        }
        return {
            incomeBase: FiscalEngine.round2(incomeBase),
            qIncomeBase: FiscalEngine.round2(
                accInvoices.filter(f => this._dateMsInvoice(f) >= qStart).reduce((s, f) => s + FiscalEngine.baseFactura(f), 0) +
                accManual.filter(i => this._dateMsIncome(i) >= qStart).reduce((s, i) => s + FiscalEngine.baseIngreso(i), 0)
            ),
            qGastoBase: FiscalEngine.round2(qGastoBase),
            accGastoBase: FiscalEngine.round2(accGastoBase),
            amortizacionAcumulada,
            amortizacionTrimestre,
            netoAcumulado,
            netoTrimestre,
            accIrpfRetained: FiscalEngine.round2(accIrpfRetained),
            qIrpfRetained: FiscalEngine.round2(qIrpfRetained),
            retencionBase: FiscalEngine.round2(retencionBase),
            exento,
            cuotaIntegra,
            cuotaDiferencial: model130Result,
            irpfRate: irpfRateShown
        };
    }

    /** Resúmenes de los 4 trimestres de un año (equivalente a calculateYearlySummaries). */
    async calculateYearSummaries(year, mode = 'autonomo', irpfRate = 20, opts = {}) {
        const data = await this._loadAll();
        const yieldTaxRate = FiscalEngine.num(opts.yieldTaxRate, irpfRate);
        const declaredOpening = this._getDeclaredIvaOpening(data, year);
        let carryForward = declaredOpening !== null ? declaredOpening : this._deriveIvaCarryForwardBefore(data, year);
        let previous130 = 0;
        const summaries = [];
        const effectiveMode = String(mode || 'autonomo');
        for (let q = 1; q <= 4; q++) {
            const m303 = this._calcQuarterModel303(data, year, q, carryForward);
            const m130 = this._calcQuarterModel130(data, year, q, effectiveMode, irpfRate, yieldTaxRate, previous130);
            const summary = {
                trimester: `${q}T ${year}`,
                period: `${year}-${q}T`,
                year: Number(year),
                quarter: q,
                isAnnual: false,
                mode: effectiveMode,
                income: m130.qIncomeBase,
                expenses: FiscalEngine.round2(m130.qGastoBase + m130.amortizacionTrimestre),
                vatCollected: m303.totalRepercutido,
                vatPaid: m303.totalSoportado,
                irpfRetained: m130.qIrpfRetained,
                netProfit: m130.netoTrimestre,
                model303Result: m303.vareFinal,
                model130Result: m130.cuotaDiferencial,
                irpfRate: m130.irpfRate,
                previousIvaCarryForwardUsed: m303.usedCarry,
                pendingIvaCarryForwardRemaining: m303.pendingCarry,
                previousModel130Paid: previous130,
                ivaBreakdown: FiscalEngine.calcularIvaBreakdown(m303.qInvoices, m303.qManual),
                retencionBase: m130.retencionBase,
                modelo130Exento: m130.exento,
                amortizacion: m130.amortizacionTrimestre,
                // compatibilidad con la UI/gestor existente
                rates: m303.rates,
                totalRepercutido: m303.totalRepercutido,
                totalSoportado: m303.totalSoportado,
                vareCurrent: m303.vareCurrent,
                compensacionPrevia: m303.compensacionPrevia,
                vareFinal: m303.vareFinal,
                aIngresar: m303.aIngresar,
                ivaPendiente: m303.ivaPendiente,
                rendimientoNeto: m130.netoAcumulado,
                retencionesSoportadas: m130.accIrpfRetained,
                pagosPrevios130: previous130,
                pagosPrevios: previous130,
                cuotaIntegra: m130.cuotaIntegra,
                cuotaDiferencial: m130.cuotaDiferencial,
                ingresosBase: m130.incomeBase,
                gastosBaseAjustados: FiscalEngine.round2(m130.accGastoBase + m130.amortizacionAcumulada)
            };
            summaries.push(summary);

            // Cierre de periodo: si existe cierre abierto, manda el importe presentado para el arrastre.
            const closed303 = this._getClosing(data.closings, year, q, '303');
            if (closed303) {
                const presented = FiscalEngine.num(closed303.importePresentado ?? closed303.importe_presentado, 0);
                carryForward = presented < 0 ? FiscalEngine.round2(-presented) : 0;
            } else {
                carryForward = m303.pendingCarry;
            }
            const closed130 = this._getClosing(data.closings, year, q, '130');
            if (closed130) {
                previous130 = FiscalEngine.round2(previous130 + FiscalEngine.num(closed130.importePresentado ?? closed130.importe_presentado, 0));
            } else {
                previous130 = FiscalEngine.round2(previous130 + m130.cuotaDiferencial);
            }
        }
        return summaries;
    }

    /** Resumen anual (equivalente a calculateAnnualSummary). */
    async calculateAnnualSummary(year, mode = 'autonomo', irpfRate = 20, opts = {}) {
        const data = await this._loadAll();
        const start = FiscalEngine.startOfYear(year);
        const end = FiscalEngine.endOfYear(year);
        const yInvoices = data.facturas.filter(f => {
            const ms = this._dateMsInvoice(f);
            return ms >= start && ms <= end;
        });
        const yManual = data.ingresos.filter(i => {
            const ms = this._dateMsIncome(i);
            return ms >= start && ms <= end;
        });
        const yExpenses = data.gastos.filter(g => {
            const ms = this._dateMsExpense(g);
            const y = ms ? FiscalEngine.yearOfMs(ms) : this._expenseYear(g);
            return y === Number(year);
        });
        let incomeBase = 0, vatCollected = 0, irpfRetained = 0, retencionBase = 0;
        yInvoices.forEach(f => {
            incomeBase += FiscalEngine.baseFactura(f);
            vatCollected += FiscalEngine.ivaFactura(f);
            irpfRetained += FiscalEngine.num(f.irpf, 0);
            if (FiscalEngine.num(f.porcentaje_irpf ?? f.porcentajeIRPF ?? f.retencion, 0) > 0) {
                retencionBase += FiscalEngine.baseFactura(f);
            }
        });
        yManual.forEach(i => {
            incomeBase += FiscalEngine.baseIngreso(i);
            vatCollected += FiscalEngine.ivaIngreso(i);
            irpfRetained += FiscalEngine.num(i.irpf_cuota ?? i.irpf, 0);
            if (FiscalEngine.num(i.porcentaje_irpf ?? i.porcentajeIRPF ?? i.irpf_rate, 0) > 0) {
                retencionBase += FiscalEngine.baseIngreso(i);
            }
        });
        let expenseBase = 0, vatPaid = 0;
        yExpenses.forEach(g => {
            const pct = FiscalEngine.porcentajeDeducibleGasto(g) / 100;
            expenseBase += FiscalEngine.baseGasto(g) * pct;
            vatPaid += FiscalEngine.ivaGasto(g) * pct;
        });
        const amortizacionAnual = FiscalEngine.acumuladaAnual(data.assets, year);
        const assetIva = FiscalEngine.ivaSoportadoAssetsEnRango(data.assets, start, end);
        const netProfit = FiscalEngine.round2(incomeBase - expenseBase - amortizacionAnual);
        const rawIva = FiscalEngine.round2(vatCollected - (vatPaid + assetIva));
        const exento = retencionBase > 0 && incomeBase > 0 && (retencionBase * 100) >= (incomeBase * 70);
        let model130Result = 0;
        let irpfRateShown = 20;
        if (!exento && netProfit > 0) {
            const modeStr = String(mode || 'autonomo');
            irpfRateShown = (modeStr === 'sociedad' || modeStr === 'SPAIN_COMPANY')
                ? FiscalEngine.num(irpfRate, 25)
                : (modeStr === 'international' || modeStr === 'INTERNATIONAL' ? FiscalEngine.num(irpfRate, 20) : 20);
            const cuotaIntegra = FiscalEngine.round2(netProfit * (irpfRateShown / 100));
            if (modeStr === 'sociedad' || modeStr === 'SPAIN_COMPANY') {
                model130Result = cuotaIntegra;
            } else if (modeStr === 'international' || modeStr === 'INTERNATIONAL') {
                model130Result = Math.max(0, FiscalEngine.round2(cuotaIntegra - irpfRetained));
            } else {
                model130Result = Math.max(0, FiscalEngine.round2(cuotaIntegra - irpfRetained));
            }
        }
        let previous130Paid = 0;
        for (let q = 1; q <= 4; q++) {
            const closed130 = this._getClosing(data.closings, year, q, '130');
            if (closed130) {
                previous130Paid = FiscalEngine.round2(previous130Paid + FiscalEngine.num(closed130.importePresentado ?? closed130.importe_presentado, 0));
            } else {
                // Registro/sincronización Android de pagos del modelo 130
                const synced130 = this._findModelo130Payment(data, year, q);
                if (synced130 !== null) {
                    previous130Paid = FiscalEngine.round2(previous130Paid + synced130);
                } else {
                    try {
                        const period = `${year}-${q}T`;
                        const fp = await db.getFiscalPeriod(period, 'modelo130');
                        if (fp && fp.type === 'modelo130') {
                            previous130Paid = FiscalEngine.round2(previous130Paid + FiscalEngine.num(fp.cuotaDiferencial ?? fp.cuota_diferencial ?? fp.amount, 0));
                        }
                    } catch (e) { /* noop */ }
                }
            }
        }
        return {
            trimester: `RESUMEN ANUAL ${year}`,
            period: `${year}-anual`,
            year: Number(year),
            quarter: 0,
            isAnnual: true,
            mode,
            income: FiscalEngine.round2(incomeBase),
            expenses: FiscalEngine.round2(expenseBase + amortizacionAnual),
            vatCollected: FiscalEngine.round2(vatCollected),
            vatPaid: FiscalEngine.round2(vatPaid + assetIva),
            irpfRetained: FiscalEngine.round2(irpfRetained),
            netProfit,
            model303Result: rawIva,
            model130Result,
            irpfRate: irpfRateShown,
            previousIvaCarryForwardUsed: 0,
            pendingIvaCarryForwardRemaining: rawIva < 0 ? FiscalEngine.round2(-rawIva) : 0,
            previousModel130Paid: previous130Paid,
            ivaBreakdown: FiscalEngine.calcularIvaBreakdown(yInvoices, yManual),
            retencionBase: FiscalEngine.round2(retencionBase),
            modelo130Exento: exento,
            amortizacion: amortizacionAnual,
            totalRepercutido: FiscalEngine.round2(vatCollected),
            totalSoportado: FiscalEngine.round2(vatPaid + assetIva),
            rendimientoNeto: netProfit,
            retencionesSoportadas: FiscalEngine.round2(irpfRetained),
            pagosPrevios130: previous130Paid,
            pagosPrevios: previous130Paid,
            cuotaDiferencial: model130Result
        };
    }

    // ── Compatibilidad con el Gestor y llamadas existentes ──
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
        const qNum = typeof quarter === 'string' ? parseInt(quarter, 10) : Number(quarter);
        const data = await this._loadAll();
        const declaredOpening = this._getDeclaredIvaOpening(data, year);
        const carry = declaredOpening !== null ? declaredOpening : this._deriveIvaCarryForwardBefore(data, year);
        // Para el trimestre pedido arrastramos también los trimestres anteriores del año.
        let currentCarry = carry;
        for (let q = 1; q < qNum; q++) {
            const prev = this._calcQuarterModel303(data, year, q, currentCarry);
            const closed = this._getClosing(data.closings, year, q, '303');
            if (closed) {
                const p = FiscalEngine.num(closed.importePresentado ?? closed.importe_presentado, 0);
                currentCarry = p < 0 ? FiscalEngine.round2(-p) : 0;
            } else currentCarry = prev.pendingCarry;
        }
        const r = this._calcQuarterModel303(data, year, qNum, currentCarry);
        const incomeBase = data.ingresos.filter(i => this._incomeYear(i) === year && this._incomeQuarter(i) === qNum).reduce((s, i) => s + FiscalEngine.baseIngreso(i), 0);
        return {
            period: `${year}-${qNum}T`,
            year, quarter: `${qNum}T`,
            rates: r.rates,
            totalRepercutido: r.totalRepercutido,
            totalSoportado: r.totalSoportado,
            vareCurrent: r.vareCurrent,
            compensacionPrevia: r.compensacionPrevia,
            vareFinal: r.vareFinal,
            aIngresar: r.aIngresar,
            ivaPendiente: r.ivaPendiente,
            pendingCarry: r.pendingCarry,
            assetIvaSoportado: r.assetIvaSoportado,
            numFacturas: r.qInvoices.length,
            numGastos: r.qGastos.length,
            numIngresos: data.ingresos.filter(i => this._incomeYear(i) === year && this._incomeQuarter(i) === qNum).length
        };
    }

    async calculateModelo130(year, quarter, entityType = 'autonomo', yieldTaxRate = 20) {
        const qNum = typeof quarter === 'string' ? parseInt(quarter, 10) : Number(quarter);
        const data = await this._loadAll();
        const mode = entityType === 'sociedad' ? 'sociedad' : 'autonomo';
        let prev130 = 0;
        for (let q = 1; q < qNum; q++) {
            const closed = this._getClosing(data.closings, year, q, '130');
            if (closed) {
                prev130 += FiscalEngine.num(closed.importePresentado ?? closed.importe_presentado, 0);
            } else {
                const synced130 = this._findModelo130Payment(data, year, q);
                if (synced130 !== null) {
                    prev130 += synced130;
                } else {
                    try {
                        const fp = await db.getFiscalPeriod(`${year}-${q}T`, 'modelo130');
                        if (fp && (fp.type === 'modelo130' || !fp.type)) prev130 += FiscalEngine.num(fp.cuotaDiferencial ?? fp.cuota_diferencial ?? fp.amount, 0);
                    } catch (e) { /* noop */ }
                }
            }
        }
        const r = this._calcQuarterModel130(data, year, qNum, mode, yieldTaxRate, yieldTaxRate, prev130);
        return {
            period: `${year}-${qNum}T`,
            year, quarter: `${qNum}T`,
            ingresosBase: r.incomeBase,
            gastosBaseAjustados: r.accGastoBase,
            rendimientoNeto: r.netoAcumulado,
            retencionesSoportadas: r.accIrpfRetained,
            pagosPrevios: prev130,
            cuotaIntegra: r.cuotaIntegra,
            cuotaDiferencial: r.cuotaDiferencial,
            exento: r.exento,
            amortizacion: r.amortizacionAcumulada,
            numFacturas: data.facturas.filter(f => this._dateMsInvoice(f) >= FiscalEngine.startOfYear(year) && this._dateMsInvoice(f) <= FiscalEngine.endOfQuarter(year, qNum)).length,
            numGastos: data.gastos.filter(g => this._expenseYear(g) === year && this._expenseQuarter(g) <= qNum).length,
            numIngresos: data.ingresos.filter(i => this._incomeYear(i) === year && this._incomeQuarter(i) <= qNum).length
        };
    }

    async saveModelo303Result(result) {
        // Compatibilidad: guardar con id/type separados localmente para no pisar el modelo 130.
        const data = {
            id: `${result.period}|modelo303`,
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
            id: `${result.period}|modelo130`,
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
        const qNum = parseInt(quarter, 10);
        if (qNum === 1) return `${year - 1}-4T`;
        return `${year}-${qNum - 1}T`;
    }

    async _sumPrevPayments130(year, currentQuarter) {
        const qNum = parseInt(currentQuarter, 10);
        let total = 0;
        for (let q = 1; q < qNum; q++) {
            const period = `${year}-${q}T`;
            const data = await db.getFiscalPeriod(period, 'modelo130');
            if (data && data.type === 'modelo130') total += FiscalEngine.num(data.cuotaDiferencial, 0);
        }
        return total;
    }

    _sumIvaRepercutido(facturas, ingresos, rate) {
        let base = 0, iva = 0;
        (facturas || []).forEach(f => {
            if (Math.abs(FiscalEngine.porcentajeFactura(f) - rate) < 0.001) {
                base += FiscalEngine.baseFactura(f);
                iva += FiscalEngine.ivaFactura(f);
            }
        });
        (ingresos || []).forEach(i => {
            if (Math.abs(FiscalEngine.porcentajeIngreso(i) - rate) < 0.001) {
                base += FiscalEngine.baseIngreso(i);
                iva += FiscalEngine.ivaIngreso(i);
            }
        });
        return { base: FiscalEngine.round2(base), iva: FiscalEngine.round2(iva) };
    }

    _sumIvaSoportado(gastos, rate) {
        let base = 0, iva = 0;
        (gastos || []).forEach(g => {
            if (Math.abs(FiscalEngine.porcentajeGasto(g) - rate) < 0.001) {
                const pct = FiscalEngine.porcentajeDeducibleGasto(g) / 100;
                base += FiscalEngine.baseGasto(g) * pct;
                iva += FiscalEngine.ivaGasto(g) * pct;
            }
        });
        return { base: FiscalEngine.round2(base), iva: FiscalEngine.round2(iva) };
    }
}

window.FiscalEngine = FiscalEngine;
if (typeof module !== 'undefined' && module.exports) module.exports = FiscalEngine;
