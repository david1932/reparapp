const test = require('node:test');
const assert = require('node:assert/strict');
global.window = {};
const BackupCrypto = require('../js/utils/backup-crypto.js');
const AiCsvConverter = require('../js/utils/ai-csv-converter.js');
const TrackingLink = require('../js/utils/tracking-link.js');
const fs = require('node:fs');

test('BackupCrypto.buildPortablePlainWrapper conserva data portable sin checksum interno', () => {
    const data = { clientes: [{ id: 'c1', nombre: 'Ana' }], facturas: [] };
    const wrapped = BackupCrypto.buildPortablePlainWrapper(data);
    const parsed = JSON.parse(wrapped);
    assert.deepEqual(parsed, { data });
    assert.equal(parsed.integrity, undefined);
});

test('AiCsvConverter detecta y convierte clientes, facturas, proveedores e inventario', async () => {
    assert.ok(typeof BackupCrypto.buildPortablePlainWrapper === 'function');
    assert.ok(typeof AiCsvConverter.analyzeFiles === 'function');
    const files = [
        { fileName: 'clientes.csv', text: 'Nombre y Apellidos;Documento;Móvil;E-mail\nAna López;12345678Z;600111222;ana@test.es\n' },
        { fileName: 'facturas.csv', text: 'Nº Factura;Fecha;Cliente;NIF;Descripción;Total\nF-1;15/03/2026;Ana López;12345678Z;Pantalla;121,00\n' },
        { fileName: 'proveedores.csv', text: 'Proveedor;CIF;Teléfono;Forma de Pago;Plazo\nTecno S.L.;A12345678;954111222;Transferencia;30\n' },
        { fileName: 'inventario.csv', text: 'Referencia;Artículo;Precio Compra;PVP;Existencias;Código Barras\nREC-1;Pantalla OLED;45;89,90;10;843000100001\n' },
        { fileName: 'reparaciones.csv', text: 'Nº Reparación;Cliente;Dispositivo;Marca;Modelo;Avería;Estado\nOT-1;Ana López;Móvil;Apple;iPhone 13;Pantalla rota;Entregado\n' },
        { fileName: 'gastos.csv', text: 'Proveedor;Fecha;Concepto;Base;IVA %;Total\nTecno S.L.;03/04/2026;Compra;100;21;121\n' },
        { fileName: 'presupuestos.csv', text: 'Nº Presupuesto;Cliente;Fecha;Concepto;Cantidad;Precio;IVA %;Total\nPRE-1;Ana López;20/05/2026;Cambio pantalla;1;100;21;121\n' }
    ].map(f => ({ name: f.fileName, text: async () => f.text }));
    const analyzed = await AiCsvConverter.analyzeFiles(files);
    assert.equal(analyzed.datasets.length, 7);
    const byKind = Object.fromEntries(analyzed.datasets.map(d => [d.fileName, d.kind]));
    assert.equal(byKind['clientes.csv'], 'clients');
    assert.equal(byKind['facturas.csv'], 'invoices');
    assert.equal(byKind['proveedores.csv'], 'suppliers');
    assert.equal(byKind['inventario.csv'], 'inventory');
    assert.equal(byKind['reparaciones.csv'], 'repairs');
    assert.equal(byKind['gastos.csv'], 'expenses');
    assert.equal(byKind['presupuestos.csv'], 'budgets');
    const built = await AiCsvConverter.buildBackup(analyzed.datasets, {
        branch: { id: 'test-branch', nombre: 'test' },
        existingClients: []
    });
    assert.equal(built.summary.clientes, 1);
    assert.equal(built.summary.facturas, 1);
    assert.equal(built.summary.proveedores, 1);
    assert.equal(built.summary.stockItems, 1);
    assert.equal(built.summary.reparaciones, 1);
    assert.equal(built.summary.gastos, 1);
    assert.equal(built.summary.presupuestos, 1);
    assert.equal(built.data.originSucursalId, 'test-branch');
    assert.equal(built.data.facturas[0].baseImponible, 100);
    assert.equal(built.data.facturas[0].iva, 21);
    assert.equal(built.data.facturas[0].total, 121);
});

test('AiCsvConverter clasifica correctamente caja y movimientos de stock', async () => {
    const files = [
        { name: 'caja_movimientos.csv', text: 'Fecha;Tipo;Importe;Concepto;Sesión\n01/06/2026;Ingreso;121;Cobro;1\n' },
        { name: 'caja_sesiones.csv', text: 'ID Sesión;Fecha Apertura;Fecha Cierre;Saldo Inicial;Saldo Esperado;Saldo Final Real\n1;01/06/2026;01/06/2026;100;350;348,50\n' },
        { name: 'movimientos_stock.csv', text: 'Referencia;Fecha;Tipo;Cantidad;Motivo\nREC-1;01/04/2026;Entrada;20;Compra inicial\n' }
    ].map(f => ({ name: f.name, text: async () => f.text }));
    const analyzed = await AiCsvConverter.analyzeFiles(files);
    const byName = Object.fromEntries(analyzed.datasets.map(d => [d.fileName, d.kind]));
    assert.equal(byName['caja_movimientos.csv'], 'cashMovements');
    assert.equal(byName['caja_sesiones.csv'], 'cashSessions');
    assert.equal(byName['movimientos_stock.csv'], 'stockMovements');
});

test('Enlace de seguimiento usa el mismo default canónico que Android', () => {
    const canonical = 'https://reparapp-track.pages.dev/track.html';
    assert.equal(TrackingLink.DEFAULT, canonical);
    assert.equal(TrackingLink.resolve(''), canonical);
    assert.equal(TrackingLink.resolve('https://reparapp-premium.pages.dev/tracking'), canonical);
    assert.equal(TrackingLink.resolve('https://reparappremium.pages.dev/tracking'), canonical);
    assert.equal(TrackingLink.resolve('http://127.0.0.1:3456/tracking.html'), canonical);
    assert.equal(TrackingLink.resolve('https://mi-taller.es/track/'), 'https://mi-taller.es/track/');
    assert.equal(TrackingLink.build('https://reparapp-track.pages.dev/track.html', 'rep-1'), canonical + '?id=rep-1');
    assert.equal(
        TrackingLink.simplify(canonical + '?id=rep-1&u=ZW5jb2RlZA%3D%3D&k=Y2xhdmU%3D'),
        canonical + '?id=rep-1'
    );
});


test('La plantilla de recepción coloca el enlace de seguimiento en su propia línea', () => {
    const es = fs.readFileSync(require('node:path').join(__dirname, '../js/locales/es.js'), 'utf8');
    assert.ok(es.includes('🔍 Siga su reparación aquí:\\n{TRACKING_LINK}'));
});
