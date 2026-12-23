const test = require('node:test');
const assert = require('node:assert/strict');
global.window = {};
const FiscalEngine = require('../js/utils/fiscal-engine.js');

test('FiscalEngine IVA devengado agrupa tipos y mezcla ingresos manuales correctamente', () => {
    const facturas = [
        { base_imponible: 100, iva: 21, porcentaje_iva: 21 },
        { base_imponible: 50, iva: 5, porcentaje_iva: 10 },
        { base_imponible: 80, iva: 0, porcentaje_iva: 0 }
    ];
    const ingresos = [{ base_imponible: 100, iva: 21 }];
    const out = FiscalEngine.calcularIvaBreakdown(facturas, ingresos);
    const by = Object.fromEntries(out.map(x => [x.tipo, x]));
    assert.equal(by['21'].base, 200);
    assert.equal(by['21'].cuota, 42);
    assert.equal(by['10'].base, 50);
    assert.equal(by['10'].cuota, 5);
    assert.equal(by['EX'].base, 80);
    assert.equal(out[out.length - 1].tipo, 'EX');
});

test('FiscalEngine amortización lineal: año completo, bisiesto, residual, baja y fin de vida', () => {
    const fecha = (y, m, d) => new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    const asset = { valorAdquisicion: 1200, valorResidual: 0, porcentajeAnual: 25, fechaAdquisicion: fecha(2026, 1, 1), activo: true };
    assert.equal(FiscalEngine.cuotaAnual(asset, 2026), 300);
    assert.equal(FiscalEngine.cuotaAnual(asset, 2028), 300); // bisiesto no supera cuota anual
    assert.equal(FiscalEngine.cuotaAnual(asset, 2029), 300);
    assert.equal(FiscalEngine.cuotaAnual(asset, 2030), 0);
    const mitad = { ...asset, fechaAdquisicion: fecha(2026, 7, 1) };
    assert.equal(FiscalEngine.cuotaAnual(mitad, 2026), 151.23);
    const conResidual = { ...asset, valorResidual: 200 };
    assert.equal(FiscalEngine.cuotaAnual(conResidual, 2026), 250);
    assert.equal(FiscalEngine.valorAmortizable(conResidual), 1000);
    assert.equal(FiscalEngine.cuotaAnual({ ...asset, activo: false }, 2026), 0);
    const futuro = { ...asset, fechaAdquisicion: fecha(2027, 3, 1) };
    assert.equal(FiscalEngine.cuotaAnual(futuro, 2026), 0);
    assert.equal(FiscalEngine.acumuladaHastaTrimestre([{ ...asset, activo: false }], 2026, 4), 0);
});
