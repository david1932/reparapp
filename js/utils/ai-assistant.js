/**
 * AiAssistant — Paridad con Android AskAiViewModel + AssistantCommandRouter + CopilotoTecnico + AiInvoiceExtractor.
 * Motor local determinista sobre IndexedDB (funciona sin modelos) + puente opcional a LLM OpenAI-compatible
 * (Ollama/LM Studio/llama.cpp server/OpenAI) configurado en Ajustes → IA.
 */
(function () {
    'use strict';

    const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    const round2 = (n) => Math.round((num(n) + Number.EPSILON) * 100) / 100;
    const money = (v) => Number(num(v)).toFixed(2);
    const esc = (v) => String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const DAY = 86400000;

    const HELP = `Puedo ayudarte con:
• Consultar: «ventas», «stock», «pendientes», «caja», «resumen», «¿qué reparaciones llevan más de 15 días?»
• Resumen del día: «buenos días» o «briefing»
• Ficha cliente: «datos de Nuria» · Stock: «stock de batería a54»
• Precios: «¿cuánto cobro por un Samsung A32?» · Repuestos: «¿qué repuestos faltan?»
• Garantías: «reclamaciones abiertas» · Recordatorios: «mis recordatorios» · IVA: «¿cómo va el IVA del trimestre?»
• Pedidos: «¿qué tengo que pedir a proveedor?»
• Crear: «crea cliente Juan Pérez 600111222», «recuérdame llamar a Carlos mañana a las 11»
• Crear reparación: «crea reparación iPhone 13 pantalla rota»
• Cambiar estado: «marca como listo el iPhone de Carlos»
• Avisar: «avisa a Carlos de que está listo»
• Botón + del chat: escanear ticket/factura con OCR.
• Web: «busca cómo reparar un puerto de carga», «busca en internet cómo cambiar pantalla iPhone».
• Migrar CSV de otra app: «migrar csv» (clientes, facturas, inventario, proveedores, reparaciones, gastos, ingresos, citas, recordatorios, presupuestos, caja, reclamaciones e inmovilizado; motor offline + LLM local opcional).
Configura un LLM local en Ajustes → IA para respuestas libres.`;

    const WELCOME = 'Hola, soy tu asistente de taller. Puedo consultar tus datos, crear clientes/reparaciones/recordatorios y escanear tickets. Pulsa + para ver la ayuda.';

    function branchFilter(list) {
        if (!Array.isArray(list)) return [];
        try { if (window.sucursalesUI && typeof window.sucursalesUI.filterByBranch === 'function') return window.sucursalesUI.filterByBranch(list) || []; } catch (e) { /* noop */ }
        return list;
    }
    const toMs = (v) => {
        if (v == null || v === '') return null;
        if (typeof v === 'number') return Number.isFinite(v) ? v : null;
        const n = Number(v);
        if (String(v).trim() !== '' && Number.isFinite(n) && !/[-T: ]/.test(String(v))) return n;
        const t = Date.parse(v);
        return Number.isFinite(t) ? t : null;
    };
    const dateStr = (v) => { const ms = toMs(v); return ms ? new Date(ms).toLocaleDateString('es-ES') : '---'; };
    const estadoLabel = (e) => {
        const s = String(e || '').toLowerCase();
        const map = { recibido: 'Recibido', pendiente: 'Recibido', diagnostico: 'En diagnóstico', en_diagnostico: 'En diagnóstico', en_proceso: 'En proceso', reparando: 'Reparando', en_reparacion: 'Reparando', listo: 'Listo', entregado: 'Entregado', garantia: 'Garantía', cancelado: 'Cancelado' };
        return map[s] || e || '—';
    };

    class AiAssistant {
        constructor() {
            this.DEFAULT_BASE_URL = 'http://127.0.0.1:11434/v1';
            this._cart = [];
        }

        // ── Carga de datos de la sucursal activa ──
        async loadData() {
            const [facturasRaw, gastosRaw, ingresosRaw, repsRaw, clientesRaw, productsRaw, cajaSessionsRaw, cajaMovsRaw, remindersRaw, claimsRaw, reservationsRaw, itemsRaw] = await Promise.all([
                db.getAllFacturas ? db.getAllFacturas().catch(() => []) : [],
                db.getAllGastos ? db.getAllGastos().catch(() => []) : [],
                db.getAllIngresosExtra ? db.getAllIngresosExtra().catch(() => []) : [],
                db.getAllReparaciones ? db.getAllReparaciones().catch(() => []) : [],
                db.getAllClientes ? db.getAllClientes().catch(() => []) : [],
                db.getAllProducts ? db.getAllProducts().catch(() => []) : [],
                db.getAllCajaSessions ? db.getAllCajaSessions(9999).catch(() => []) : [],
                db.getAllCajaMovimientos ? db.getAllCajaMovimientos().catch(() => []) : [],
                db.getAllRecordatorios ? db.getAllRecordatorios().catch(() => []) : [],
                db.getAllReclamacionesRma ? db.getAllReclamacionesRma().catch(() => []) : [],
                db.getAllFromStore ? db.getAllFromStore('stock_reservations').catch(() => []) : [],
                db.getAllReparacionItems ? db.getAllReparacionItems().catch(() => []) : []
            ]);
            return {
                facturas: branchFilter(facturasRaw).filter(f => !f.deleted),
                gastos: branchFilter(gastosRaw).filter(g => !g.deleted),
                ingresos: branchFilter(ingresosRaw).filter(i => !i.deleted),
                reparaciones: branchFilter(repsRaw).filter(r => !r.deleted),
                clientes: branchFilter(clientesRaw).filter(c => !c.deleted),
                productos: branchFilter(productsRaw).filter(p => !p.deleted),
                products: branchFilter(productsRaw).filter(p => !p.deleted),
                cajaSessions: branchFilter(cajaSessionsRaw),
                cajaMovs: branchFilter(cajaMovsRaw),
                recordatorios: branchFilter(remindersRaw).filter(r => !r.deleted),
                claims: branchFilter(claimsRaw).filter(c => !c.deleted),
                reservations: branchFilter(reservationsRaw).filter(r => !r.deleted),
                items: itemsRaw || []
            };
        }

        isExcludedF(d) {
            return !!(d && (d.excluido_fiscal || d.excluidoFiscal || d.excluded_from_accounting));
        }
        isFacturaValida(f) {
            if (!f || f.deleted) return false;
            const tipo = String(f.tipo_documento || f.tipoDocumento || 'FAC').toUpperCase();
            if (tipo === 'PRE' || tipo === 'PRESUPUESTO') return false;
            if (this.isExcludedF(f)) return false;
            if (f.anulada && !f.rectificada) return false;
            return true;
        }
        productAvailable(p, reservations) {
            const stock = num(p.stock ?? p.stock_actual ?? p.cantidad, 0);
            let res = 0;
            for (const r of reservations) {
                const id = String(r.itemId || r.item_id || r.productId || '');
                if (id === String(p.id)) res += num(r.cantidad, 0);
            }
            return stock - res;
        }
        productName(p) { return p ? (p.nombre || p.name || 'Producto') : 'Producto'; }
        productMin(p) { return num(p.stock_minimo ?? p.minStock ?? p.stockMinimo ?? 0, 0); }
        productIsService(p) { return p && (p.type === 'service' || p.es_servicio || p.esServicio); }
        clientName(c) { return c ? `${c.nombre || ''} ${c.apellidos || c.apellido || ''}`.trim() || 'Cliente' : 'cliente'; }
        deviceName(r) { return `${r?.marca || ''} ${r?.modelo || ''}`.trim() || r?.imei || r?.imei_serial || 'equipo'; }

        async buildSnapshot() {
            const d = await this.loadData();
            const now = Date.now();
            const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
            const dayEnd = new Date(); dayEnd.setHours(23, 59, 59, 999);
            const monthStart = new Date(now); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
            const startDay = dayStart.getTime(), endDay = dayEnd.getTime(), startMonth = monthStart.getTime();

            const facturas = d.facturas.filter(f => this.isFacturaValida(f));
            const manuales = d.ingresos.filter(i => !this.isExcludedF(i));
            const gastos = d.gastos.filter(g => !this.isExcludedF(g));

            const fechaF = (f) => toMs(f.fecha ?? f.fecha_creacion) || 0;
            const fechaM = (i) => toMs(i.fecha ?? i.fecha_creacion) || 0;
            const fechaG = (g) => toMs(g.fecha ?? g.fecha_creacion) || 0;

            const facturasHoy = facturas.filter(f => fechaF(f) >= startDay && fechaF(f) <= endDay);
            const manualesHoy = manuales.filter(i => fechaM(i) >= startDay && fechaM(i) <= endDay);
            const totalHoy = round2(facturasHoy.reduce((s, f) => s + num(f.total, 0), 0) + manualesHoy.reduce((s, i) => s + num(i.total, 0), 0));
            const numeroVentasHoy = facturasHoy.length + manualesHoy.length;
            const mayorVenta = Math.max(0, ...facturasHoy.map(f => num(f.total, 0)), ...manualesHoy.map(i => num(i.total, 0)));
            const ventas = numeroVentasHoy === 0 ? 'Hoy no se ha vendido nada todavía.' : `Hoy has vendido ${money(totalHoy)} en ${numeroVentasHoy} operaciones. La mayor: ${money(mayorVenta)}.`;
            const ventasLista = numeroVentasHoy === 0 ? 'Hoy no se ha vendido nada todavía.' : `Ventas de hoy:\n• Total: ${money(totalHoy)} €\n• Operaciones: ${numeroVentasHoy}\n• Mayor venta: ${money(mayorVenta)} €`;

            const lowProducts = d.productos.filter(p => !this.productIsService(p) && this.productMin(p) > 0 && this.productAvailable(p, d.reservations) <= this.productMin(p))
                .map(p => ({ p, available: this.productAvailable(p, d.reservations), min: this.productMin(p) }))
                .sort((a, b) => (b.min - b.available) - (a.min - a.available)).slice(0, 5);
            const stockTexto = lowProducts.length === 0 ? 'No hay productos bajo mínimo.' :
                `Productos bajo mínimo (${lowProducts.length}):\n` + lowProducts.map(({ p, available, min }, i) => `${i + 1}. ${this.productName(p)} — quedan ${available}, mínimo ${min}`).join('\n');

            const clientesById = new Map(d.clientes.map(c => [String(c.id), c]));
            const abiertas = d.reparaciones.filter(r => {
                const e = String(r.estado || '').toLowerCase();
                return e !== 'entregado' && e !== 'entregada' && e !== 'cancelado' && e !== 'cancelada';
            });
            const listasDe = abiertas.filter(r => String(r.estado || '').toLowerCase() === 'listo');
            const pendientesOrdenados = [...abiertas].sort((a, b) => (toMs(a.fecha_creacion ?? a.fechaEntrada) || 0) - (toMs(b.fecha_creacion ?? b.fechaEntrada) || 0)).slice(0, 5);
            const pendientesTexto = abiertas.length === 0 ? 'No hay reparaciones abiertas.' :
                `Tienes ${abiertas.length} reparaciones abiertas${listasDe.length ? ` (${listasDe.length} listas para entregar)` : ''}:\n` +
                pendientesOrdenados.map((r, i) => {
                    const cliente = this.clientName(clientesById.get(String(r.cliente_id || r.clienteId))).split(' ')[0];
                    const dias = Math.max(0, Math.floor((now - (toMs(r.fecha_creacion ?? r.fechaEntrada) || now)) / DAY));
                    return `${i + 1}. ${this.deviceName(r)} de ${cliente} (${dias} días, ${estadoLabel(r.estado)})`;
                }).join('\n');

            const sesion = d.cajaSessions.filter(s => String(s.estado || '').toUpperCase() === 'ABIERTA').sort((a, b) => num(b.fechaApertura) - num(a.fechaApertura))[0];
            let cajaTexto = 'No hay caja abierta.';
            let cajaLista = '';
            if (sesion) {
                const movs = d.cajaMovs.filter(m => String(m.sesionId || m.sesion_id || '') === String(sesion.id));
                let ingresos = 0, efectivo = 0, ajustes = 0, retiros = 0;
                for (const m of movs) {
                    const c = num(m.cantidad, 0), t = String(m.tipo || '').toUpperCase();
                    if (t === 'INGRESO') ingresos += c;
                    else if (t === 'VENTA_EFECTIVO') efectivo += c;
                    else if (t === 'AJUSTE') ajustes += c;
                    else if (t === 'RETIRO') retiros += c;
                }
                const inicial = num(sesion.saldoInicial ?? sesion.saldo_inicial, 0);
                const esperado = round2(inicial + ingresos + efectivo + ajustes - retiros);
                cajaLista = `Caja abierta:\n• Saldo esperado: ${money(esperado)} €\n• Inicial: ${money(inicial)} €\n• Ingresos: ${money(ingresos)} €\n• Ventas en efectivo: ${money(efectivo)} €\n• Ajustes: ${money(ajustes)} €\n• Retiros: ${money(retiros)} €`;
                cajaTexto = `Caja: saldo esperado ${money(esperado)} (inicial ${money(inicial)}, ingresos ${money(ingresos)}, efectivo ${money(efectivo)}, ajustes ${money(ajustes)}, retiros ${money(retiros)}).`;
            }

            const ingresosMes = facturas.filter(f => fechaF(f) >= startMonth && fechaF(f) <= now).reduce((s, f) => s + num(f.total, 0), 0) +
                manuales.filter(i => fechaM(i) >= startMonth && fechaM(i) <= now).reduce((s, i) => s + num(i.total, 0), 0);
            const gastosMes = gastos.filter(g => fechaG(g) >= startMonth && fechaG(g) <= now).reduce((s, g) => s + num(g.total, 0), 0);
            const netoMes = round2(ingresosMes - gastosMes);
            const resumen = `Este mes: ingresos ${money(ingresosMes)}, gastos ${money(gastosMes)}, neto ${money(netoMes)}.`;

            const acciones = [];
            if (lowProducts.length) acciones.push(`reponer ${lowProducts.length} producto(s) bajo mínimo: ${lowProducts.map(x => this.productName(x.p)).join(', ')}.`);
            if (pendientesOrdenados.length) {
                const r = pendientesOrdenados[0];
                const cliente = this.clientName(clientesById.get(String(r.cliente_id || r.clienteId))).split(' ')[0];
                acciones.push(`revisar ${abiertas.length} reparaciones abiertas; la más antigua es ${this.deviceName(r)} de ${cliente}.`);
            }
            if (!sesion) acciones.push('abrir la caja del día.');
            if (numeroVentasHoy === 0) acciones.push('hoy todavía no hay ventas registradas.');
            const sugerencias = acciones.length ? 'Sugerencias:\n' + acciones.map((a, i) => `${i + 1}. ${a}`).join('\n') : 'No hay acciones urgentes: sin stock bajo, sin reparaciones abiertas y caja al día.';

            const listas = listasDe.slice(0, 4).map(r => `${this.deviceName(r)} de ${this.clientName(clientesById.get(String(r.cliente_id || r.clienteId))).split(' ')[0]}`).join(', ');
            const listasLista = listasDe.length === 0 ? 'No hay reparaciones listas para entregar.' : `Listas para entregar (${listasDe.length}):\n` + listasDe.slice(0, 6).map(r => `• ${this.deviceName(r)} de ${this.clientName(clientesById.get(String(r.cliente_id || r.clienteId))).split(' ')[0]}`).join('\n');

            // Más vendido del mes a partir de líneas de factura
            const factIdsMes = new Set(facturas.filter(f => fechaF(f) >= startMonth && fechaF(f) <= now).map(f => String(f.id)));
            const topMap = new Map();
            for (const f of facturas) {
                if (!factIdsMes.has(String(f.id))) continue;
                let lineas = Array.isArray(f.lineas) ? f.lineas : [];
                if (!lineas.length && typeof f.itemsJson === 'string') { try { const p = JSON.parse(f.itemsJson); if (Array.isArray(p)) lineas = p; } catch (e) {} }
                for (const l of lineas) {
                    const c = String(l.concepto ?? l.descripcion ?? l.nombre ?? '').trim();
                    if (!c) continue;
                    topMap.set(c, (topMap.get(c) || 0) + num(l.cantidad ?? l.quantity, 1));
                }
            }
            const topProductos = [...topMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} x${Math.trunc(v)}`).join(', ');

            const dObj = new Date(now);
            const fechaHora = `${String(dObj.getDate()).padStart(2, '0')}/${String(dObj.getMonth() + 1).padStart(2, '0')}/${dObj.getFullYear()} ${String(dObj.getHours()).padStart(2, '0')}:${String(dObj.getMinutes()).padStart(2, '0')}`;

            return {
                data: d,
                ventas, ventasLista, stock: stockTexto, pendientes: pendientesTexto, caja: cajaTexto, cajaLista,
                resumen, resumenLista: `Este mes:\n• Ingresos: ${money(ingresosMes)} €\n• Gastos: ${money(gastosMes)} €\n• Neto: ${money(netoMes)} €${topProductos ? `\n• Más vendido:\n${topProductos.split(', ').map(t => '   – ' + t).join('\n')}` : ''}`,
                sugerencias, listas, listasCount: listasDe.length, listasLista, topProductos, fechaHora,
                clientes: `Clientes en la sucursal: ${d.clientes.length}.`,
                facturas: `Facturas registradas: ${facturas.length} (${facturas.filter(f => fechaF(f) >= startMonth).length} este mes).`
            };
        }

        async buildContext() {
            const s = await this.buildSnapshot();
            return [
                `FECHA Y HORA (zona del taller): ${s.fechaHora}`,
                `VENTAS DE HOY: ${s.ventas}`,
                `STOCK BAJO MÍNIMO: ${s.stock}`,
                `REPARACIONES ABIERTAS (no entregadas ni canceladas, incluye las listas): ${s.pendientes}`,
                s.listas ? `LISTAS PARA ENTREGAR (estado Listo, ${s.listasCount}): ${s.listas}` : '',
                `CAJA: ${s.caja}`,
                `CLIENTES: ${s.clientes}`,
                `FACTURAS: ${s.facturas}`,
                `RESUMEN DEL MES: ${s.resumen}`,
                s.topProductos ? `MÁS VENDIDO ESTE MES: ${s.topProductos}` : '',
                `ACCIONES SUGERIDAS POR LA APP: ${s.sugerencias}`
            ].filter(Boolean).join('\n');
        }

        async chipAnswer(tool) {
            const t = String(tool || '').toLowerCase();
            const s = await this.buildSnapshot();
            switch (t) {
                case 'ventas': return s.ventasLista || s.ventas;
                case 'stock': return s.stock;
                case 'pendientes': return s.pendientes;
                case 'listas': return s.listasLista || s.pendientes;
                case 'caja': return s.cajaLista || s.caja;
                case 'repuestos': return this.repuestosFaltantes();
                case 'pedidos': { const p = await this.previsionPedidos(); return p.texto; }
                case 'garantias': return this.reclamacionesAbiertas();
                case 'recordatorios': return this.recordatoriosPendientes();
                case 'iva': return this.resumenFiscalTrimestre();
                case 'briefing': return this.briefing();
                case 'topproductos': case 'topProductos': return s.topProductos ? 'Más vendido este mes:\n' + s.topProductos.split(', ').map(x => '• ' + x).join('\n') : 'No hay ventas este mes.';
                case 'sugerencias': return s.sugerencias;
                default: return s.resumenLista || s.resumen;
            }
        }

        async briefing() {
            const s = await this.buildSnapshot();
            const d = s.data;
            const now = Date.now();
            const dayStart = new Date(); dayStart.setHours(0,0,0,0); const dayEnd = new Date(); dayEnd.setHours(23,59,59,999);
            const citasRaw = db.getAllCitas ? await db.getAllCitas().catch(() => []) : [];
            const citas = (Array.isArray(citasRaw) ? citasRaw : []).filter(c => {
                const ms = toMs(c.fechaInicio ?? c.fecha_inicio ?? c.fecha);
                return ms && ms >= dayStart.getTime() && ms <= dayEnd.getTime() && String(c.estado || '').toLowerCase() !== 'cancelada';
            }).sort((a,b) => (toMs(a.fechaInicio ?? a.fecha_inicio)||0) - (toMs(b.fechaInicio ?? b.fecha_inicio)||0));
            const citasTexto = citas.length === 0 ? 'Sin citas para hoy.' : `Citas de hoy (${citas.length}): ` + citas.slice(0, 4).map(c => {
                const ms = toMs(c.fechaInicio ?? c.fecha_inicio ?? c.fecha) || now;
                const h = new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
                return `${h} ${c.clienteNombre || c.cliente_nombre || 'Cliente'}${c.servicio ? ' (' + c.servicio + ')' : ''}`;
            }).join(', ');
            return [
                `Buenos días · ${s.fechaHora}`,
                `• ${s.ventas}`,
                `• ${s.caja}`,
                `• Listas para entregar: ${s.listas ? `${s.listasCount} · ${s.listas}` : 'ninguna'}`,
                `• ${s.pendientes.split('\n')[0] || ''}`,
                s.stock && !s.stock.startsWith('No hay') ? `• ${s.stock.split('\n')[0]}` : '',
                `• ${citasTexto}`,
                s.sugerencias
            ].filter(Boolean).join('\n');
        }

        // ── Consultas concretas ──
        normalizar(texto) { return norm(texto); }

        async fichaCliente(search) {
            const tokens = norm(search).split(/[^a-z0-9]+/).filter(t => t.length > 1);
            if (!tokens.length) return null;
            const d = await this.loadData();
            const found = d.clientes.find(c => {
                const txt = norm([c.nombre, c.apellidos, c.apellido, c.dni, c.telefono, c.email].filter(Boolean).join(' '));
                return tokens.every(t => txt.includes(t));
            });
            if (!found) return null;
            const reps = d.reparaciones.filter(r => String(r.cliente_id || r.clienteId) === String(found.id));
            const abiertas = reps.filter(r => !['entregado','entregada','cancelado','cancelada'].includes(String(r.estado || '').toLowerCase()));
            const facturado = d.facturas.filter(f => String(f.cliente_id || f.clienteId) === String(found.id) && this.isFacturaValida(f)).reduce((s,f) => s + num(f.total, 0), 0);
            const ultimas = [...reps].sort((a,b) => (toMs(b.fecha_creacion ?? b.fechaEntrada)||0) - (toMs(a.fecha_creacion ?? a.fechaEntrada)||0)).slice(0, 3);
            const lines = [this.clientName(found)];
            if (found.telefono) lines.push(`• Teléfono: ${found.telefono}`);
            if (found.dni) lines.push(`• DNI/NIE: ${found.dni}`);
            if (found.email) lines.push(`• Email: ${found.email}`);
            lines.push(`• Reparaciones abiertas: ${abiertas.length} de ${reps.length}`);
            if (facturado > 0) lines.push(`• Facturado: ${money(facturado)} €`);
            if (ultimas.length) {
                lines.push('Últimas:');
                for (const r of ultimas) {
                    const precio = r.precio_final ?? r.precioTotal ?? r.precio;
                    lines.push(`• ${this.deviceName(r)} — ${estadoLabel(r.estado)} (${dateStr(r.fecha_creacion ?? r.fechaEntrada)})${num(precio,0) > 0 ? ` · ${money(precio)} €` : ''}`);
                }
            }
            return lines.join('\n');
        }

        async stockDe(search) {
            const tokens = norm(search).split(/[^a-z0-9]+/).filter(t => t.length > 1);
            if (!tokens.length) return null;
            const d = await this.loadData();
            const p = d.productos.find(prod => tokens.every(t => norm(this.productName(prod)).includes(t)));
            if (!p) return null;
            return `${this.productName(p)}: quedan ${this.productAvailable(p, d.reservations)} (mínimo ${this.productMin(p)}).`;
        }

        async presupuestoSugerido(referencia) {
            const ruido = new Set(['el','la','los','las','de','del','un','una','para','por','reparacion','reparaciones','cambiar','cambio','arreglar','arreglo','reparar','sustituir','sustitucion','poner','puesto','cuesta','costar','costaria','suele','cobro','cobra','precio','presupuesto','aproximado','mas','menos','cuanto','cobro','que']);
            const tokens = norm(referencia).split(/[^a-z0-9]+/).filter(t => t.length > 1 && !ruido.has(t));
            if (!tokens.length) return null;
            const d = await this.loadData();
            const precios = d.reparaciones.map(r => {
                const precio = num(r.precio_final ?? r.precioTotal ?? r.precio, 0);
                if (precio <= 0) return null;
                const txt = norm([r.marca, r.modelo, r.problema, r.descripcion].filter(Boolean).join(' '));
                return tokens.every(t => txt.includes(t)) ? precio : null;
            }).filter(x => x !== null).sort((a,b) => a-b);
            const etiqueta = tokens.join(' ');
            if (!precios.length) return `No tengo reparaciones anteriores de «${etiqueta}» con precio.`;
            const mediana = precios[Math.floor(precios.length / 2)];
            return `Precio sugerido para «${etiqueta}»:\n• Reparaciones previas: ${precios.length}\n• Mediana: ${money(mediana)} €\n• Rango: ${money(precios[0])} € — ${money(precios[precios.length-1])} €`;
        }

        async repuestosFaltantes() {
            const d = await this.loadData();
            const abiertas = d.reparaciones.filter(r => !['entregado','entregada','cancelado','cancelada'].includes(String(r.estado || '').toLowerCase()));
            if (!abiertas.length) return 'No hay reparaciones abiertas.';
            const byName = new Map(d.productos.map(p => [norm(this.productName(p)), p]));
            const faltan = [];
            for (const r of abiertas) {
                const parts = Array.isArray(r.parts) ? r.parts : (Array.isArray(r.piezas) ? r.piezas : []);
                for (const part of parts) {
                    const name = String(part.nombre || part.concepto || part.descripcion || part.name || '').trim();
                    if (!name) continue;
                    const p = byName.get(norm(name));
                    if (!p) continue;
                    const qty = num(part.cantidad ?? part.qty, 1);
                    const available = this.productAvailable(p, d.reservations);
                    if (qty > available) faltan.push({ name, qty, available, repair: r, client: this.clientName(d.clientes.find(c => String(c.id) === String(r.cliente_id || r.clienteId))).split(' ')[0] });
                }
            }
            if (!faltan.length) return `No falta ningún repuesto para las ${abiertas.length} reparaciones abiertas.`;
            return `Faltan repuestos para ${faltan.length} línea(s):\n` + faltan.slice(0, 6).map(f => `• ${f.name} x${f.qty} (hay ${f.available}) — ${this.deviceName(f.repair)} de ${f.client}`).join('\n');
        }

        async reclamacionesAbiertas() {
            const d = await this.loadData();
            const activas = d.claims.filter(c => !['RESUELTA','RECHAZADA'].includes(String(c.estado || '').toUpperCase()))
                .sort((a,b) => (toMs(b.fecha_apertura ?? b.fechaApertura)||0) - (toMs(a.fecha_apertura ?? a.fechaApertura)||0));
            if (!activas.length) return 'No hay garantías ni reclamaciones abiertas en esta sucursal.';
            const repById = new Map(d.reparaciones.map(r => [String(r.id), r]));
            const cliById = new Map(d.clientes.map(c => [String(c.id), c]));
            return `Reclamaciones de garantía activas (${activas.length}):\n` + activas.slice(0, 5).map((rec, i) => {
                const rep = repById.get(String(rec.reparacion_original_id || rec.reparacionOriginalId));
                const cli = rep ? cliById.get(String(rep.cliente_id || rep.clienteId)) : null;
                return `${i + 1}. ${this.deviceName(rep)} de ${this.clientName(cli).split(' ')[0]} (${rec.estado})${rec.motivo ? ' — ' + rec.motivo : ''}`;
            }).join('\n');
        }

        async recordatoriosPendientes() {
            const d = await this.loadData();
            const pend = d.recordatorios.filter(r => !(r.completado ?? r.completed) && !r.dismissed)
                .sort((a,b) => (toMs(a.fecha ?? a.triggerDate ?? a.trigger_date)||0) - (toMs(b.fecha ?? b.triggerDate ?? b.trigger_date)||0));
            if (!pend.length) return 'No tienes recordatorios pendientes.';
            const fmt = (v) => { const ms = toMs(v) || Date.now(); const dt = new Date(ms); return `${String(dt.getDate()).padStart(2,'0')}/${String(dt.getMonth()+1).padStart(2,'0')} ${String(dt.getHours()).padStart(2,'0')}:${String(dt.getMinutes()).padStart(2,'0')}`; };
            return `Recordatorios pendientes (${pend.length}):\n` + pend.slice(0, 6).map((r, i) => `${i + 1}. [${fmt(r.fecha ?? r.triggerDate ?? r.trigger_date)}] ${r.titulo || r.title || r.descripcion || r.message || 'Recordatorio'}`).join('\n');
        }

        async resumenFiscalTrimestre() {
            const d = await this.loadData();
            const now = new Date();
            const year = now.getFullYear(), quarter = Math.floor(now.getMonth() / 3) + 1;
            const start = new Date(year, (quarter - 1) * 3, 1, 0, 0, 0, 0).getTime(), end = Date.now();
            const inR = (v) => { const ms = toMs(v); return ms != null && ms >= start && ms <= end; };
            const facturas = d.facturas.filter(f => !this.isExcludedF(f) && !f.anulada && String(f.tipo_documento || f.tipoDocumento || 'FAC').toUpperCase() !== 'PRE' && inR(f.fecha));
            const manuales = d.ingresos.filter(i => !this.isExcludedF(i) && inR(i.fecha));
            const gastos = d.gastos.filter(g => !this.isExcludedF(g) && inR(g.fecha));
            const baseI = facturas.reduce((s,f) => s + num(f.base_imponible ?? f.baseImponible ?? f.subtotal ?? f.base, 0), 0) + manuales.reduce((s,i) => s + num(i.base_imponible ?? i.base, 0), 0);
            const ivaDev = round2(facturas.reduce((s,f) => s + num(f.iva, 0), 0) + manuales.reduce((s,i) => s + num(i.iva, 0), 0));
            const baseG = round2(gastos.reduce((s,g) => s + num(g.base_imponible ?? g.base, 0), 0));
            const ivaDed = round2(gastos.reduce((s,g) => s + num(g.iva, 0), 0));
            const cuota = round2(ivaDev - ivaDed);
            const rendimiento = round2(baseI - baseG);
            return `Resumen fiscal ${quarter}T ${year} (${facturas.length} facturas, ${gastos.length} gastos):\n• IVA devengado: ${money(ivaDev)} €\n• IVA deducible: ${money(ivaDed)} €\n• Modelo 303 estimado: ${cuota >= 0 ? 'a ingresar ' + money(cuota) : 'a compensar ' + money(Math.abs(cuota))} €\n• Base ingresos: ${money(baseI)} €\n• Base gastos: ${money(baseG)} €\n• Rendimiento neto: ${money(rendimiento)} €`;
        }

        async previsionPedidos() {
            const d = await this.loadData();
            const low = d.productos.filter(p => !this.productIsService(p) && this.productMin(p) > 0 && this.productAvailable(p, d.reservations) <= this.productMin(p));
            if (!low.length) return { texto: 'No hay repuestos pendientes de pedir a proveedor.', whatsapp: null };
            const provs = {};
            try { for (const p of (await db.getAllProveedores().catch(() => []))) provs[String(p.id)] = p; } catch (e) {}
            const byProv = new Map();
            for (const p of low) {
                const pid = String(p.proveedorId || p.proveedor_id || '');
                if (!byProv.has(pid)) byProv.set(pid, []);
                byProv.get(pid).push(p);
            }
            let whatsapp = null;
            const lines = [`Previsión de pedido (${low.length} artículo(s) bajo mínimo):`];
            [...byProv.entries()].slice(0, 4).forEach(([pid, items], idx) => {
                const prov = provs[pid];
                const nombreProv = prov?.nombre || (pid ? 'Proveedor' : 'Sin proveedor asignado');
                lines.push(`• ${nombreProv}:`);
                const pedido = [];
                items.slice(0, 5).forEach(p => {
                    const sugerido = Math.max((this.productMin(p) * 2) - this.productAvailable(p, d.reservations), 2);
                    lines.push(`  - ${this.productName(p)}: pedir ${sugerido} uds (quedan ${this.productAvailable(p, d.reservations)}, mínimo ${this.productMin(p)})`);
                    pedido.push(`- ${this.productName(p)} x${sugerido}`);
                });
                if (!whatsapp && prov?.telefono && pedido.length) whatsapp = { phone: prov.telefono, message: `Hola ${nombreProv}, te paso pedido de repuestos:\n` + pedido.join('\n') };
            });
            return { texto: lines.join('\n'), whatsapp };
        }

        async solucionesHistoricas(repair) {
            if (!repair) return [];
            const d = await this.loadData();
            const eqT = norm(`${repair.marca || ''} ${repair.modelo || ''}`).split(/[^a-z0-9]+/).filter(t => t.length > 1);
            const probT = norm(`${repair.problema || repair.descripcion || ''}`).split(/[^a-z0-9]+/).filter(t => t.length > 2 && !['para','con','sin','por','que','rota','roto','falla','fallo'].includes(t));
            if (!eqT.length && !probT.length) return [];
            const rescored = [];
            for (const r of d.reparaciones) {
                if (String(r.id) === String(repair.id)) continue;
                if (!r.solucion && !(num(r.precio_final ?? r.precio, 0) > 0)) continue;
                const eqN = norm(`${r.marca || ''} ${r.modelo || ''}`);
                const probN = norm(`${r.problema || ''} ${r.solucion || ''}`);
                const pe = eqT.filter(t => eqN.includes(t)).length * 3;
                const pp = probT.filter(t => probN.includes(t)).length * 2;
                const total = pe + pp;
                if (total < 3) continue;
                if (probT.length && pp === 0) continue;
                const sol = String(r.solucion || '').trim();
                const prob = String(r.problema || r.descripcion || '').trim() || 'avería';
                const precio = num(r.precio_final ?? r.precio, 0);
                const linea = sol ? `${r.marca || ''} ${r.modelo || ''} · ${prob} → ${sol}${precio > 0 ? ` (${money(precio)} €)` : ''}` : `${r.marca || ''} ${r.modelo || ''} · ${prob}${precio > 0 ? ` (${money(precio)} €)` : ''}`;
                rescored.push({ score: total, linea: linea.replace(/\s+/g, ' ').trim(), solucion: sol });
            }
            return rescored.sort((a,b) => b.score - a.score).filter((v,i,arr) => arr.findIndex(x => x.linea === v.linea) === i).slice(0, 3);
        }

        // ── Comandos con confirmación ──
        _findProducts(query, products) {
            const stop = new Set(['de','del','la','el','los','las','un','una','unos','unas','para','por','con','y','a','al','en','que','cuesta','cuesta','precio','euros','euro']);
            const tokens = norm(query).split(/[^a-z0-9]+/).filter(t => t.length >= 2 && !stop.has(t)).map(t => t.replace(/s$/, ''));
            if (!tokens.length) return [];
            const list = Array.isArray(products) ? products : [];
            const scored = list.map(p => {
                const hay = norm(`${p.nombre || p.name || ''} ${p.marca || ''} ${p.modelo || ''} ${p.categoria || p.category || ''} ${p.descripcion || ''}`);
                const score = tokens.reduce((a, t) => a + (hay.includes(t) ? 1 : 0), 0);
                return { p, score };
            }).filter(x => x.score === tokens.length).sort((a, b) => String(a.p.nombre || a.p.name || '').length - String(b.p.nombre || b.p.name || '').length);
            return scored.map(x => x.p);
        }

        _findRepair(ref, d) {
            const tokens = norm(ref).split(/[^a-z0-9]+/).filter(t => t.length >= 2 && !['el','la','de','del','a','en','para','reparacion','reparación','orden','cliente'].includes(t));
            if (!tokens.length) return null;
            const clientes = new Map((d.clientes || []).map(c => [String(c.id), c]));
            const list = d.reparaciones || [];
            let best = null, bestScore = 0;
            for (const r of list) {
                if (['entregado','entregada','cancelado','cancelada'].includes(String(r.estado || '').toLowerCase())) continue;
                const cli = clientes.get(String(r.cliente_id || r.clienteId)) || {};
                const hay = norm([
                    r.id, r.numero_reparacion, r.numeroReparacion, r.marca, r.modelo, r.dispositivo, r.problema, r.imei,
                    cli.nombre, cli.apellidos, cli.apellido, cli.telefono
                ].filter(Boolean).join(' '));
                const score = tokens.reduce((a, t) => a + (hay.includes(t) ? 1 : 0), 0);
                if (score > bestScore && score >= Math.min(2, tokens.length)) { best = r; bestScore = score; }
            }
            return best;
        }

        _parseFechaHora(raw) {
            const n = norm(raw);
            const now = new Date();
            const base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
            let hasDay = false;
            if (/pasado manana/.test(n)) { base.setDate(base.getDate() + 2); hasDay = true; }
            else if (/\bmanana\b/.test(n)) { base.setDate(base.getDate() + 1); hasDay = true; }
            else if (/\bhoy\b/.test(n)) { hasDay = true; }
            else {
                const dias = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
                const dm = n.match(/\b(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b/);
                if (dm) {
                    const target = dias[dm[1]];
                    let diff = (target - base.getDay() + 7) % 7;
                    if (diff === 0) diff = 7;
                    base.setDate(base.getDate() + diff); hasDay = true;
                } else {
                    const fM = raw.match(/\b(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?\b/);
                    if (fM) {
                        let y = fM[3] ? parseInt(fM[3], 10) : now.getFullYear();
                        if (y < 100) y += 2000;
                        const dd = parseInt(fM[1], 10), mm = parseInt(fM[2], 10);
                        if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) { base.setFullYear(y, mm - 1, dd); hasDay = true; }
                    }
                }
            }
            const tM = raw.match(/\b(?:a\s+las?|a la|a)\s+(\d{1,2})(?::(\d{2}))?\b/i) || raw.match(/\b(\d{1,2}):(\d{2})\b/);
            if (!hasDay || !tM) return { error: 'Indícame día y hora, por ejemplo: «cita a Juan mañana a las 10:30».' };
            const hh = parseInt(tM[1], 10), mm = parseInt(tM[2] || '0', 10);
            if (hh > 23 || mm > 59) return { error: 'La hora no es válida.' };
            base.setHours(hh, mm, 0, 0);
            return { ts: base.getTime(), hasDay: true };
        }

        _parseCitaDraft(raw, d) {
            const n = norm(raw);
            if (!/\b(cita|agendar|agenda|reserva|reservar)\b/.test(n)) return null;
            const client = this._matchClientFromText(raw, d.clientes || []);
            if (!client) return { error: 'No encuentro al cliente para la cita. Indícame su nombre tal como está en la app.' };
            const fh = this._parseFechaHora(raw);
            if (fh.error) return { error: fh.error };
            const paraM = raw.match(/\bpara\s+(.+)$/i);
            const servicio = paraM ? paraM[1].trim() : 'Cita taller';
            return { client, ts: fh.ts, servicio };
        }

        _parseCajaDraft(raw) {
            const n = norm(raw);
            if (!/\bcaja\b/.test(n)) return null;
            let accion = null;
            if (/\b(abre|abrir|abreme|apertura)\b/.test(n)) accion = 'abrir';
            else if (/\b(cierra|cerrar|cierre)\b/.test(n)) accion = 'cerrar';
            else if (/\b(retira|retirar|saca|sacar)\b/.test(n)) accion = 'retirar';
            else if (/\b(mete|meter|ingresa|ingresar|anade|añade|agrega)\b/.test(n)) accion = 'ingresar';
            if (!accion) return null;
            const m = raw.match(/\b(\d{1,6}(?:[.,]\d{1,2})?)\b/);
            const importe = m ? parseFloat(m[1].replace(',', '.')) : 0;
            return { accion, importe };
        }

        _parseEdicionDraft(raw, d) {
            const n = norm(raw);
            if (!/\b(pon|ponle|cambia|cambiar|actualiza|actualizar|anade|añade|agrega|apunta|modifica|modificar|sube|baja|deja|corrige|corregir)\b/.test(n)) return null;
            let m = raw.match(/(?:cambia(?:r)?|actualiza(?:r)?|pon(?:le)?)\s+(?:el\s+)?(?:tel[eé]fono|m[oó]vil|movil|email|correo)\s+de\s+(.+?)\s+(?:a|por)\s+(\S+)/i);
            if (m) {
                const cli = this._matchClientFromText(m[1], d.clientes || []);
                if (!cli) return { error: `No encuentro al cliente «${m[1].trim()}».` };
                const campo = /email|correo/i.test(raw) ? 'email' : 'telefono';
                const valor = m[2].replace(/[^\d+@A-Za-z._%-]/g, '');
                return { type: 'contact', cliente: cli, campo, valor };
            }
            m = raw.match(/(?:anade|añade|agrega|apunta|pon|ponle)\s+(?:una\s+)?nota\s+(?:en|a|de|para)\s+(.+?)\s*:\s*(.+)$/i) || raw.match(/(?:nota|notas)\s+(?:en|para|a)\s+(.+?)\s*:\s*(.+)$/i);
            if (m) {
                const rep = this._findRepair(m[1], d);
                if (!rep) return { error: `No encuentro la reparación «${m[1].trim()}».` };
                return { type: 'note', repair: rep, texto: m[2].trim() };
            }
            m = raw.match(/(?:pon(?:le)?|cambia(?:r)?|actualiza(?:r)?|sube|baja|deja|corrige)\s+(?:el\s+)?(?:precio|importe|presupuesto|total)\s+(?:a|de)?\s*(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:€|euros?)?\s*(?:a|para|en|de)\s+(.+)$/i) || raw.match(/\bpon\s+(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:€|euros?)?\s+a\s+(.+)$/i);
            if (m) {
                const precio = parseFloat(m[1].replace(',', '.'));
                const rep = this._findRepair(m[2], d);
                if (!rep) return { error: `No encuentro la reparación «${m[2].trim()}».` };
                return { type: 'price', repair: rep, precio };
            }
            return null;
        }

        _parseInventarioDraft(raw, d) {
            const n = norm(raw);
            if (/\bcaja\b/.test(n) || /carrito|cesta/.test(n)) return null;
            if (/^(?:.*\s)?(?:suma(?:r)?|sumale|anade|añade|agrega|mete|repone|repon|reponer|entraron|entro|llegaron|recibi)\b/.test(n)) {
                const restRaw = raw.replace(/^.*?\b(?:suma(?:r)?|sumale|anade|añade|agrega|mete|repone|repon|reponer|entraron|entro|llegaron|recibi)\b\s*/i, '').trim();
                const cntM = restRaw.match(/^(\d+)\s*(.*)$/);
                const cantidad = cntM ? (parseInt(cntM[1], 10) || 1) : 1;
                const q = (cntM ? cntM[2] : restRaw).replace(/\b(?:al|en el|de)?\s*stock\b/gi, '').trim();
                const found = this._findProducts(q, d.products || []);
                if (!found.length) return { error: `No encuentro «${q}» en el inventario. Créalo con «crea repuesto ${q} coste 10 venta 20 stock 5».` };
                if (found.length > 1) return { error: `Hay varios: ${found.slice(0, 3).map(p => p.nombre || p.name).join(', ')}. Dime el nombre exacto.` };
                const p = found[0];
                return { action: { type: 'stock_add', label: `Sumar ${cantidad} a ${p.nombre || p.name}`, payload: { productId: p.id, productoNombre: p.nombre || p.name || '', cantidad } } };
            }
            if (/\b(crea(?:r)?|nuevo|nueva|alta)\b/.test(n) && /\b(repuesto|producto|articulo|artículo|pieza|item)\b/.test(n)) {
                const nameM = raw.match(/^(?:crea(?:r)?|nuevo|nueva|alta)\s+(?:un\s+|una\s+)?(?:repuesto|producto|articulo|artículo|pieza|item)\s+(.+?)(?=\s+(?:coste|costo|compra|venta|pvp|precio|stock|cantidad|minimo|mínimo|alerta)\b|$)/i);
                if (!nameM) return { error: 'Indícame el nombre del artículo.' };
                const numOf = (re) => { const mm = raw.match(re); return mm ? parseFloat(mm[1].replace(',', '.')) : null; };
                const coste = numOf(/\b(?:coste|costo|compra)\s*(?:de)?\s*(\d{1,6}(?:[.,]\d{1,2})?)/i) ?? 0;
                const venta = numOf(/\b(?:venta|pvp|precio)\s*(?:de)?\s*(\d{1,6}(?:[.,]\d{1,2})?)/i) ?? 0;
                const stockM = raw.match(/\b(?:stock|cantidad|unidades)\s*(?:inicial\s*)?(?:de)?\s*(\d+)/i);
                const minM = raw.match(/\b(?:minimo|mínimo|alerta)\s*(?:de)?\s*(\d+)/i);
                return { action: { type: 'product_create', label: `Crear artículo: ${nameM[1].trim()} · coste ${money(coste)} € · venta ${money(venta)} € · stock ${stockM ? stockM[1] : 1}`, payload: { nombre: nameM[1].trim(), coste, venta, stock: stockM ? parseInt(stockM[1], 10) : 1, stockMinimo: minM ? parseInt(minM[1], 10) : 0 } } };
            }
            if (/\b(asigna(?:r)?|vincula(?:r)?|pon(?:le)?)\b/.test(n) && /\breparacion\b/.test(n)) {
                const m = raw.match(/(?:asigna(?:r)?|vincula(?:r)?|pon(?:le)?)\s+(\d+)?\s*(.+?)\s+(?:a|en|para)\s+(?:la\s+)?reparaci[oó]n\s+(?:de\s+)?(.+)$/i);
                if (!m) return { error: 'Indícame pieza, cantidad y reparación.' };
                const cantidad = m[1] ? parseInt(m[1], 10) || 1 : 1;
                const piezas = this._findProducts(m[2], d.products || []);
                const rep = this._findRepair(m[3], d);
                if (!piezas.length) return { error: `No encuentro la pieza «${m[2].trim()}» en el inventario.` };
                if (piezas.length > 1) return { error: `Hay varias piezas: ${piezas.slice(0, 3).map(p => p.nombre || p.name).join(', ')}.` };
                if (!rep) return { error: `No encuentro la reparación «${m[3].trim()}».` };
                const p = piezas[0];
                return { action: { type: 'assign_piece', label: `Asignar ${cantidad} × ${p.nombre || p.name} a ${rep.marca || ''} ${rep.modelo || ''}`.trim(), payload: { productId: p.id, repairId: rep.id, piezaNombre: p.nombre || p.name || '', reparacionNombre: `${rep.marca || ''} ${rep.modelo || ''}`.trim(), cantidad } } };
            }
            return null;
        }

        _parseVentaDraft(raw, d) {
            const n = norm(raw);
            const productos = async () => (d.products || []).filter(p => !p.es_servicio && p.type !== 'service');
            if (/\b(vacia(?:r)?|vaciame|limpia(?:r)?|limpiame)\b/.test(n) && /carrito|carro|cesta/.test(n)) {
                this._cart = [];
                return { type: 'answer', answer: 'Carrito vaciado.' };
            }
            if (/\b(quita(?:r)?|elimina(?:r)?|borra(?:r)?|saca(?:r)?)\b/.test(n) && /carrito|carro|cesta/.test(n)) {
                const rest = raw.replace(/^.*?\b(?:quita(?:r)?|elimina(?:r)?|borra(?:r)?|saca(?:r)?)\b\s*/i, '').replace(/\b(?:del?|el|la)?\s*(?:carrito|carro|cesta)\b/gi, '').trim();
                const toks = norm(rest).split(/[^a-z0-9]+/).filter(t => t.length >= 2);
                const idx = this._cart.findIndex(it => toks.every(t => norm(it.nombre).includes(t)));
                if (idx < 0) return { type: 'answer', answer: `No está en el carrito: «${rest}».` };
                const removed = this._cart.splice(idx, 1)[0];
                return { type: 'answer', answer: `Quitado del carrito: ${removed.nombre}.` };
            }
            if (/^(cobra|cobrar|cobrame|cobralo|cobrala)\b/.test(n)) {
                if (!this._cart.length) return { type: 'answer', answer: 'El carrito está vacío. Añade artículos con «vende 2 cables usb».' };
                const metodo = /bizum/.test(n) ? 'BIZUM' : /transferencia/.test(n) ? 'TRANSFERENCIA' : /tarjeta|visa|datafono/.test(n) ? 'TARJETA' : 'EFECTIVO';
                const total = round2(this._cart.reduce((sum, it) => sum + num(it.precio) * num(it.cantidad, 1), 0));
                const etiqueta = { EFECTIVO: 'Efectivo', TARJETA: 'Tarjeta', BIZUM: 'Bizum', TRANSFERENCIA: 'Transferencia' }[metodo];
                return { type: 'action', action: { type: 'checkout_sale', label: `Cobrar ${money(total)} € con ${etiqueta} (${this._cart.reduce((a, it) => a + num(it.cantidad, 1), 0)} artículos)`, payload: { items: this._cart.map(x => ({ ...x })), metodo, total } } };
            }
            const addM = raw.match(/^(?:vende(?:me)?|vender|anade|añade|agrega|mete)\s+(.+)$/i);
            if (addM || (/carrito|cesta/.test(n) && /\b(mete|anade|añade|agrega|pon)\b/.test(n))) {
                let body = addM ? addM[1].trim() : raw.replace(/^.*?\b(?:mete|anade|añade|agrega|pon)\b\s*/i, '').replace(/\b(?:al|en el|del?)?\s*(?:carrito|carro|cesta)\b/gi, '').trim();
                let precio = null;
                const priceM = body.match(/\b(?:a|por)\s+(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:€|euros?|eur)?/i) || body.match(/(\d{1,6}[.,]\d{1,2})\s*(?:€|euros?)/i);
                if (priceM) { precio = parseFloat(priceM[1].replace(',', '.')); body = body.replace(priceM[0], ' ').trim(); }
                const cntM = body.match(/^(\d+)\s*(.+)$/);
                const cantidad = cntM ? (parseInt(cntM[1], 10) || 1) : 1;
                const q = cntM ? cntM[2] : body;
                const found = this._findProducts(q, d.products || []);
                if (!found.length) return { type: 'answer', answer: `No encuentro el producto «${q}» en el inventario.` };
                if (found.length > 1) return { type: 'answer', answer: `Hay varios: ${found.slice(0, 3).map(p => p.nombre || p.name).join(', ')}. Dime el nombre exacto.` };
                const p = found[0];
                const pvp = precio != null ? precio : num(p.precioVenta ?? p.precio_venta ?? p.precio ?? p.price, 0);
                const idx = this._cart.findIndex(it => it.productId === p.id && num(it.precio) === pvp);
                if (idx >= 0) this._cart[idx].cantidad += cantidad;
                else this._cart.push({ productId: p.id, nombre: p.nombre || p.name, cantidad, precio: pvp });
                return { type: 'answer', answer: `Añadido al carrito: ${p.nombre || p.name} x${cantidad}${precio != null ? ' a ' + money(precio) + ' €' : ''}. Di «cobra» para cerrar la venta.` };
            }
            return null;
        }

        _extractContact(text) {
            const email = (text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i) || [''])[0];
            const phone = (text.match(/(?:\+?\d[\d\s-]{7,14}\d)/) || [''])[0].replace(/\D/g, '');
            const dni = (text.match(/\b(?:\d{8}[A-Za-z]|[XYZxyz]\d{7}[A-Za-z]|[A-Za-z]\d{7}[A-Za-z])\b/) || [''])[0].toUpperCase();
            return { email, phone, dni };
        }

        _activeBranchId() {
            try {
                const sid = window.sucursalesUI && window.sucursalesUI.getSelectedId ? window.sucursalesUI.getSelectedId() : '';
                if (sid && sid !== 'all' && sid !== 'default') return sid;
            } catch (_) {}
            return '';
        }

        _titleWord(w) { return String(w || '').charAt(0).toUpperCase() + String(w || '').slice(1); }

        _matchClientFromText(raw, clientes) {
            const list = Array.isArray(clientes) ? clientes.filter(c => c && String(c.id) !== 'CLIENTE_GENERAL') : [];
            if (!list.length) return null;
            const text = norm(raw);
            const normName = (c) => norm(`${c.nombre || ''} ${c.apellidos || c.apellido || ''}`.trim());
            const full = list.map(c => ({ c, name: normName(c) })).filter(x => x.name.length >= 3 && text.includes(x.name))
                .sort((a, b) => b.name.length - a.name.length);
            if (full.length) return full[0].c;
            const byTokens = list.map(c => ({ c, name: normName(c) }))
                .map(x => ({ ...x, parts: x.name.split(/[^a-z0-9_]+/).filter(t => t.length >= 3) }))
                .filter(x => x.parts.length > 0 && x.parts.every(t => text.includes(t)))
                .sort((a, b) => b.parts.join(' ').length - a.parts.join(' ').length);
            if (byTokens.length) return byTokens[0].c;
            const after = raw.match(/\b(?:para|a|del cliente|cliente)\s+(?:el|la)?\s*([A-Za-zÁÉÍÓÚÑáéíóúñ0-9_]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ0-9_]+){0,3})/i);
            if (after) {
                const q = norm(after[1]).split(/[^a-z0-9_]+/).filter(t => t.length >= 3);
                if (q.length) {
                    const found = list.find(c => {
                        const parts = normName(c).split(/[^a-z0-9_]+/).filter(Boolean);
                        return q.some(t => parts.includes(t));
                    });
                    if (found) return found;
                }
            }
            return null;
        }

        async _llmExtract(kind, raw) {
            try {
                const cfg = await this.getConfig();
                if (!cfg || !cfg.enabled || !cfg.model || !window.api || !window.api.ai || !window.api.ai.chat) return null;
                let schema, rules;
                if (kind === 'client') {
                    schema = '{"nombre":"","apellidos":"","telefono":"","dni":"","email":"","tipoVia":"","direccion":"","cp":"","notas":""}';
                    rules = "No inventes datos: si algo no se dice, vacío. Escribe los valores sin etiquetas. dni solo documento válido (8 cifras y letra, o NIE X/Y/Z + 7 cifras + letra); si no hay, vacío. Teléfono solo 9 dígitos. Si dicta un nombre completo sin decir nombre/apellidos, la primera palabra es nombre y el resto apellidos. Ignora verbos y relleno (crea, un, cliente, llamado...).";
                } else {
                    schema = '{"clienteNombre":"","clienteDni":"","clienteTelefono":"","tipoDispositivo":"","marca":"","modelo":"","imei":"","problema":"","color":"","contrasena":"","accesorios":[],"presupuesto":null,"presupuestoMaximo":null,"manoObra":null,"garantiaMeses":null,"notas":""}';
                    rules = "No inventes datos. tipoDispositivo: MOVIL, TABLET, ORDENADOR, CONSOLA u OTRO. Reconoce marca y modelo aunque no se etiqueten (iPhone 13, Samsung A54, Xiaomi Redmi Note 12). IMEI solo si son 15 cifras. presupuesto/manoObra/garantiaMeses solo números. accesorios solo de: cargador, cable_usb, auricular, funda, mica, adaptador, teclado, lapiz, fuente, raton, mando. problema en 2-5 palabras.";
                }
                const system = `Eres un extractor de datos para ReparApp (taller). Devuelve SOLO un objeto JSON válido, sin markdown ni texto adicional, con este esquema exacto: ${schema}. ${rules}`;
                const res = await window.api.ai.chat({
                    baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, model: cfg.model,
                    messages: [{ role: 'system', content: system }, { role: 'user', content: String(raw || '') }],
                    maxTokens: kind === 'repair' ? 260 : 200, temperature: 0
                });
                if (!res || !res.success || !res.text) return null;
                let txt = String(res.text).replace(/```(?:json)?/gi, '').trim();
                const a = txt.indexOf('{'), b = txt.lastIndexOf('}');
                if (a < 0 || b <= a) return null;
                txt = txt.slice(a, b + 1);
                const obj = JSON.parse(txt);
                return obj && typeof obj === 'object' ? obj : null;
            } catch (_) { return null; }
        }

        _parseClientDraft(raw) {
            const contact = this._extractContact(raw);
            let work = String(raw || '');
            let direccion = '', tipoVia = '', cp = '', notas = '';
            // Dirección etiquetada o con tipo de vía
            let dirM = work.match(/\b(?:direccion|dirección|domicilio)\s*[:=]?\s*(.+?)(?=\s+(?:cp|c[oó]digo postal|telefono|teléfono|tel|movil|móvil|email|correo|dni|nif|documento|notas?|observaciones)\b|[,;]|$)/i);
            if (!dirM) dirM = work.match(/\b(calle|avenida|avda|plaza|pza|paseo|camino|carretera)\s+([^,;]+?)(?=\s+(?:cp|c[oó]digo postal|telefono|teléfono|tel|movil|móvil|email|correo|dni|nif|documento|notas?)\b|[,;]|\s+\d{5}\b|$)/i);
            if (dirM) {
                if (dirM[2] !== undefined) { tipoVia = this._titleWord(dirM[1]); direccion = dirM[2].trim(); }
                else direccion = dirM[1].trim();
                const lowDir = norm(direccion);
                if (lowDir.startsWith('calle ')) { tipoVia = 'Calle'; direccion = direccion.slice(6).trim(); }
                else if (lowDir.startsWith('avenida ')) { tipoVia = 'Avenida'; direccion = direccion.slice(8).trim(); }
                else if (lowDir.startsWith('plaza ')) { tipoVia = 'Plaza'; direccion = direccion.slice(6).trim(); }
                else if (lowDir.startsWith('paseo ')) { tipoVia = 'Paseo'; direccion = direccion.slice(6).trim(); }
                work = work.replace(dirM[0], ' ');
            }
            const cpM = work.match(/\b(?:cp|c[oó]digo postal)\s*[:=]?\s*(\d{5})\b/i) || work.match(/\b(\d{5})\b/);
            if (cpM) { cp = cpM[1]; work = work.replace(cpM[0], ' '); }
            const notasM = raw.match(/\b(?:notas?|observaciones)\s*[:=]?\s*(.+)$/i);
            if (notasM) { notas = notasM[1].trim(); work = work.replace(notasM[0], ' '); }
            let tokens = work.replace(/[(),.;:]/g, ' ').split(/\s+/).map(t => t.trim()).filter(Boolean);
            const remove = new Set(['crea','crear','creo','creame','creame','nuevo','nueva','alta','da','dame','dar','registra','registrar','registrame','anade','añade','anademe','añademe','apunta','apuntame','guarda','guardame','agrega','agregame','un','una','unos','unas','el','la','los','las','cliente','clienta','clientes','clientas','llamado','llamada','llamados','llamadas','que','se','llama','nombre','nombres','apellidos','apellido','con','y','e','para','por','favor','telefono','teléfono','tel','movil','móvil','celular','email','correo','e-mail','dni','nif','documento','direccion','dirección','domicilio','cp','codigo','código','postal','tiene','es','su','al','a','en','mi','me','quiero','necesito']);
            const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
            const dataTokens = new Set([norm(contact.dni), norm(contact.phone), norm(contact.email), norm(cp)].filter(Boolean));
            tokens = tokens.filter(tok => {
                const low = norm(tok);
                if (!low) return false;
                if (emailRe.test(tok) || tok.includes('@')) return false;
                if (dataTokens.has(low)) return false;
                const digits = tok.replace(/\D/g, '');
                if (digits.length >= 5) return false;
                if (/^\d+$/.test(tok)) return false;
                if (remove.has(low)) return false;
                return true;
            });
            while (tokens.length && ['de','del','la','las','los','y','e','con','para','por','al','a'].includes(norm(tokens[0]))) tokens.shift();
            while (tokens.length && ['de','del','la','las','los','y','e','con','para','por','al','a'].includes(norm(tokens[tokens.length - 1]))) tokens.pop();
            let nombreLabel = '', apellidosLabel = '';
            const nomM = raw.match(/\bnombres?\s*[:=]?\s+([A-Za-zÁÉÍÓÚÑáéíóúñ]+)/i);
            const apeM = raw.match(/\bapellidos?\s*[:=]?\s+([A-Za-zÁÉÍÓÚÑáéíóúñ ]+?)(?=\s+(?:con|y|telefono|teléfono|movil|móvil|email|correo|dni|nif|documento|direccion|dirección|cp)\b|[,;]|$)/i);
            if (nomM) nombreLabel = nomM[1].trim();
            if (apeM) apellidosLabel = apeM[1].trim();
            if (nombreLabel) tokens = [nombreLabel, ...(apellidosLabel ? apellidosLabel.split(/\s+/) : [])];
            if (!tokens.length) return null;
            const nombre = this._titleWord(tokens[0]);
            const apellidos = tokens.slice(1).map(w => this._titleWord(w)).join(' ');
            return { nombre, apellidos, dni: contact.dni || '', telefono: contact.phone || '', email: contact.email || '', direccion, tipoVia, tipo_via: tipoVia, cp, notas };
        }

        _parseRepairDraft(raw, clientes) {
            const rawTrim = String(raw || '').trim();
            const n = norm(rawTrim);
            if (!/\b(reparacion|reparar|arreglar|averia|avería)\b/.test(n)) return null;
            if (!/\b(crea|crear|creo|creame|nuevo|nueva|alta|registra|registrar|anade|añade|apunta|haz|hazme|hacer|mete)\b/.test(n)) return null;
            // Datos extra (Android parity): IMEI, color, PIN/patrón, garantía, importes, accesorios, notas
            const imeiM = rawTrim.match(/\b(\d{15})\b/);
            const colorM = rawTrim.match(/\b(?:color\s+)?(negro|negra|blanco|blanca|azul|rojo|roja|verde|gris|amarillo|dorada?|platead[oa]|rosa|morad[oa])\b/i);
            const pinM = rawTrim.match(/\b(?:pin|patron|patrón|contrasena|contraseña|clave)\s*[:=]?\s*([^\s,;]+)/i);
            const garM = rawTrim.match(/\b(?:garantia|garantía)[^0-9]{0,12}(\d{1,2})\s*(?:meses?)?\b/i) || rawTrim.match(/\b(\d{1,2})\s*meses?\s*(?:de\s*)?garantia/i);
            const precioM = rawTrim.match(/\b(?:precio|presupuesto|total|coste|mano\s+de\s+obra)\s*(?:de)?\s*(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:€|euros?)?/i);
            const maxM = rawTrim.match(/\bpresupuesto\s+m[aá]ximo\s*(?:de)?\s*(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:€|euros?)?/i);
            // Diagnóstico hardware: captura texto y checklist por componente (igual que Android)
            let diagnosticoRaw = '';
            const diagM = rawTrim.match(/\b(?:diagnostico|diagnóstico)(?:\s+(?:de\s+)?(?:hardware|hw))?\s*[:=]?\s*(.+?)(?=\s+(?:accesorios?|notas?|garantia|garantía|presupuesto\s+m[aá]ximo|color|pin|patr[oó]n|contrasen[nñ]a|clave|imei|precio|mano\s+de\s+obra|para|cliente)\b|$)/i);
            if (diagM) diagnosticoRaw = diagM[1].trim();
            const diagAlias = [
                ['screen', /(pantalla|screen)/i], ['touch', /(t[aá]ctil|touch)/i], ['speaker', /(altavoz|altavoces|speaker)/i],
                ['mic', /(micr[oó]fono|microfono|mic)/i], ['buttons', /(botones|bot[oó]n|buttons)/i],
                ['back_camera', /(c[aá]mara\s+trasera|camara\s+trasera|back_camera)/i], ['front_camera', /(c[aá]mara\s+frontal|camara\s+frontal|front_camera)/i],
                ['wifi', /(wifi|wi-?fi)/i], ['bluetooth', /(bluetooth)/i], ['battery', /(bater[ií]a|bateria|battery)/i],
                ['charging_port', /(puerto\s+de\s+carga|conector\s+de\s+carga|puerto\s+carga|carga)/i], ['earpiece', /(auricular|earpiece)/i],
                ['vibration', /(vibraci[oó]n|vibracion|vibration)/i], ['flash', /(flash|linterna)/i], ['sensors', /(sensores|sensors)/i],
                ['back_cover', /(tapa\s+trasera|tapa|carcasa|back_cover)/i]
            ];
            const checklist = {};
            if (diagnosticoRaw) {
                const valorRe = /(ok|bien|funciona|correct[oa]|bueno|buena|falla|fallo|mal|rota?|roto|averiad[oa]|no\s+funciona|ko)/i;
                // Parsear por segmentos separados por coma, punto y coma, punto o " y "
                const segments = diagnosticoRaw.split(/\s*[,;.]\s*|\s+y\s+/i).filter(Boolean);
                for (const seg of segments) {
                    const alias = diagAlias.find(([k, re]) => re.test(seg));
                    const vm = seg.match(valorRe);
                    if (!alias || !vm) continue;
                    const okVal = /^(ok|bien|funciona|correct|buen)/i.test(vm[1]);
                    checklist[alias[0]] = okVal;
                }
                // Si no había separadores claros, buscar pares componente+estado en todo el texto
                if (!Object.keys(checklist).length) {
                    for (const [key, re] of diagAlias) {
                        const re2 = new RegExp(re.source + '\\s*[:=]?\\s*(ok|bien|funciona|correct[oa]|falla|fallo|mal|rota?|roto|averiad[oa]|no\\s+funciona|ko)', 'i');
                        const mm = diagnosticoRaw.match(re2);
                        if (mm) checklist[key] = /^(ok|bien|funciona|correct)/i.test(mm[1]);
                    }
                }
            }
            // Accesorios: frase etiquetada o palabras sueltas
            const accFraseM = rawTrim.match(/\baccesorios?\s*[:=]?\s*(.+?)(?=\s+(?:diagnostico|diagnóstico|notas?|garantia|garantía|presupuesto\s+m[aá]ximo|color|pin|patr[oó]n|contrasen[nñ]a|clave|imei|precio|mano\s+de\s+obra|para|cliente)\b|$)/i);
            const accSource = accFraseM ? accFraseM[1] : rawTrim;
            const accList = [];
            const accSeen = new Set();
            const accDefs = [
                ['cargador', /(cargador|charger)/i], ['cable usb', /(cable\s+usb|cable usb|usb)/i], ['cable', /(cable(?!\s+usb))/i],
                ['funda', /(funda|case)/i], ['mica', /(mica|protector(?:\s+de\s+pantalla)?|cristal)/i],
                ['auriculares', /(auriculares|auricular|earphones?)/i], ['teclado', /(teclado|keyboard)/i],
                ['raton', /(rat[oó]n|mouse)/i], ['adaptador', /(adaptador|adapter)/i], ['lapiz', /(l[aá]piz|stylus)/i],
                ['fuente', /(fuente|power supply)/i], ['tarjeta sim', /(tarjeta\s+sim|sim)/i], ['microsd', /(microsd|sd)/i]
            ];
            for (const [nombre, re] of accDefs) {
                if (re.test(accSource) && !accSeen.has(nombre)) { accSeen.add(nombre); accList.push(nombre); }
            }
            const notasM = rawTrim.match(/\b(?:notas?|observaciones)\s*[:=]?\s*(.+?)(?=\s+(?:para|cliente|precio|presupuesto|garantia|garantía|color|pin|patron|patrón|contrasena|contraseña|imei)\b|$)/i);
            let body = rawTrim
                .replace(/^\s*(?:por favor[, ]*)?(?:crea(?:me)?|crear|creo|nuevo|nueva|da(?:me)? de alta|alta|registra(?:me)?|registrar|anade|añade|apunta(?:me)?|guarda(?:me)?|haz(?:me)?|hacer|mete)\b/i, ' ')
                .replace(/^\s*(?:una?|el|la)?\s*(?:reparaci[oó]n|reparacion|orden\s+de\s+trabajo|orden)\b/i, ' ')
                .replace(/^\s*(?:de|del|para)\s+/i, ' ')
                .replace(/\s+/g, ' ').trim();
            // quitar metadatos extra del texto del dispositivo
            if (imeiM) body = body.replace(imeiM[0], ' ');
            if (pinM) body = body.replace(pinM[0], ' ');
            if (garM) body = body.replace(garM[0], ' ');
            if (precioM) body = body.replace(precioM[0], ' ');
            if (maxM) body = body.replace(maxM[0], ' ');
            if (diagM) body = body.replace(diagM[0], ' ');
            if (accFraseM) body = body.replace(accFraseM[0], ' ');
            if (colorM) body = body.replace(new RegExp('\\b' + colorM[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i'), ' ');
            if (notasM) body = body.replace(notasM[0], ' ');
            // quitar nombres de accesorios sueltos que no sean marca/modelo
            if (!accFraseM && accList.length) {
                for (const acc of accList) body = body.replace(new RegExp('\\b' + acc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'), ' ');
            }
            body = body.replace(/[,;:]+/g, ' ').replace(/\b(?:imei|color|garant[ií]a|precio|presupuesto\s+m[aá]ximo|accesorios?|diagnostico|diagnóstico|hardware|hw)\b/gi, ' ').replace(/\s+/g, ' ').trim();
            const client = this._matchClientFromText(rawTrim, clientes);
            if (client) {
                const full = `${client.nombre || ''} ${client.apellidos || client.apellido || ''}`.trim();
                if (full) {
                    const esc = full.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    body = body.replace(new RegExp(`\\b(?:para|del cliente|cliente|de)?\\s*${esc}\\b`, 'i'), ' ')
                        .replace(/\b(?:cliente|clienta)\b/gi, ' ')
                        .replace(/^\s*(?:de|del|para|para el|para la)\s+/i, ' ')
                        .replace(/\s+/g, ' ').trim();
                }
            }
            body = body.replace(/[,;:]+/g, ' ').replace(/\b(?:imei|color|garant[ií]a|precio|presupuesto\s+m[aá]ximo|accesorios?|diagnostico|diagnóstico|hardware|hw)\b/gi, ' ').replace(/\s+/g, ' ').trim();
            const problems = [
                /(?:pantalla\s+(?:rota|roto|partida|dañada|danada)|cambiar\s+(?:la\s+)?pantalla|pantalla)/i,
                /(?:cambiar\s+(?:la\s+)?bater[ií]a|bater[ií]a|bateria)/i,
                /(?:no\s+carga|no\s+enciende|no\s+arranca|no\s+da\s+se[nñ]al|no\s+tiene\s+cobertura|no\s+suena|no\s+se\s+escucha)/i,
                /(?:puerto\s+de\s+carga|conector\s+de\s+carga|conector|carga)/i,
                /(?:c[aá]mara(?:\s+(?:rota|trasera|frontal|dañada|danada))?|altavoz|micr[oó]fono|microfono|t[aá]ctil|bot[oó]n|placa|mojado|agua|liberar|desbloquear|software|actualizaci[oó]n|wifi|bluetooth|cristal)/i
            ];
            let problema = '';
            let devicePart = body;
            for (const re of problems) {
                const m = body.match(re);
                if (m) {
                    problema = m[0].toLowerCase();
                    devicePart = body.replace(m[0], ' ')
                        .replace(/\b(?:con|la|el|una?|de|del|que|tiene|problema|averia|avería)\b/gi, ' ')
                        .replace(/\s+/g, ' ').trim();
                    break;
                }
            }
            if (!problema) {
                const conM = body.match(/^(.*?)\s+con\s+(.+)$/i);
                if (conM) { devicePart = conM[1].trim(); problema = conM[2].trim(); }
                else {
                    const porM = body.match(/^(.*?)\s+(?:por|tiene|problema)\s+(.+)$/i);
                    if (porM) { devicePart = porM[1].trim(); problema = porM[2].trim(); }
                    else problema = 'Revisar';
                }
            }
            devicePart = devicePart.replace(/\b(?:para|del cliente|cliente)\s+.+$/i, ' ').replace(/\s+/g, ' ').trim();
            if (!devicePart) return { error: '¿Qué dispositivo quieres reparar? Por ejemplo: «crea una reparación de iPhone 13 pantalla rota».' };
            const brandDefs = [
                { brand: 'Apple', aliases: ['iphone','ipad','macbook','apple','watch'], keep: ['iphone','ipad','macbook'] },
                { brand: 'Samsung', aliases: ['samsung','galaxy'], keep: ['galaxy'] },
                { brand: 'Xiaomi', aliases: ['xiaomi','redmi','poco'], keep: ['redmi','poco'] },
                { brand: 'Huawei', aliases: ['huawei'] }, { brand: 'Honor', aliases: ['honor'] },
                { brand: 'Oppo', aliases: ['oppo'] }, { brand: 'Realme', aliases: ['realme'] },
                { brand: 'OnePlus', aliases: ['oneplus'] }, { brand: 'Motorola', aliases: ['motorola','moto'] },
                { brand: 'Google', aliases: ['pixel','google'], keep: ['pixel'] },
                { brand: 'Sony', aliases: ['sony','playstation'], keep: ['playstation'] },
                { brand: 'Microsoft', aliases: ['microsoft','xbox'], keep: ['xbox'] },
                { brand: 'Nintendo', aliases: ['nintendo','switch'], keep: ['switch'] },
                { brand: 'HP', aliases: ['hp'] }, { brand: 'Dell', aliases: ['dell'] }, { brand: 'Lenovo', aliases: ['lenovo'] },
                { brand: 'Asus', aliases: ['asus'] }, { brand: 'Acer', aliases: ['acer'] }, { brand: 'MSI', aliases: ['msi'] }
            ];
            const words = devicePart.split(/\s+/).filter(Boolean);
            while (words.length && ['un','una','el','la','los','las','de','del','al','a'].includes(norm(words[0]))) words.shift();
            const niceWord = (w) => {
                if (!w) return '';
                if (/[A-Z]/.test(w.slice(1))) return w;
                const lw = w.toLowerCase();
                const known = { iphone: 'iPhone', ipad: 'iPad', macbook: 'MacBook', playstation: 'PlayStation', xbox: 'Xbox', switch: 'Switch', galaxy: 'Galaxy', redmi: 'Redmi', pixel: 'Pixel' };
                return known[lw] || this._titleWord(w);
            };
            let marca = '', modelo = '', idxBrand = -1, def = null, aliasMatched = '';
            for (let i = 0; i < words.length; i++) {
                const w = norm(words[i]);
                for (const d of brandDefs) { if (d.aliases.includes(w)) { idxBrand = i; def = d; aliasMatched = w; break; } }
                if (def) break;
            }
            if (def) {
                marca = def.brand;
                const rest = words.slice(idxBrand + (def.keep && def.keep.includes(aliasMatched) ? 0 : 1));
                modelo = rest.map((w, i) => i === 0 ? niceWord(w) : w).join(' ');
            } else {
                marca = this._titleWord(words[0] || '');
                modelo = words.slice(1).join(' ');
            }
            marca = marca.replace(/\s+/g, ' ').trim();
            modelo = modelo.replace(/\b(?:de|del|un|una|el|la)\b/gi, ' ').replace(/\s+/g, ' ').trim();
            if (!marca && !modelo) return { error: 'Indícame al menos marca y modelo del dispositivo.' };
            const tipo = /\b(ipad|tablet|tableta)\b/i.test(devicePart) ? 'tablet'
                : /\b(macbook|portatil|portátil|ordenador|laptop|pc|sobremesa)\b/i.test(devicePart) ? 'ordenador'
                : /\b(playstation|xbox|switch|consola)\b/i.test(devicePart) ? 'consola' : 'movil';
            const payload = {
                cliente_id: client ? client.id : null, tipoDispositivo: tipo, marca, modelo, problema: problema || 'Revisar',
                imei: imeiM ? imeiM[1] : '', color: colorM ? colorM[1].toLowerCase() : '',
                contrasena: pinM ? pinM[1] : '', garantiaMeses: garM ? parseInt(garM[1], 10) : null,
                precioTotal: precioM ? parseFloat(precioM[1].replace(',', '.')) : null,
                presupuestoMaximo: maxM ? parseFloat(maxM[1].replace(',', '.')) : null,
                accesorios: accList, checklist, diagnosticoResumen: diagnosticoRaw,
                notas: notasM ? notasM[1].trim() : ''
            };
            return { client, payload };
        }

        _parseDocumentDraft(raw, clientes, kind) {
            const n = norm(raw);
            const verb = /\b(crea(?:me)?|crear|creo|haz(?:me)?|hacer|emite|emitir|genera|generar|nuevo|nueva|alta|prepara|preparar)\b/.test(n);
            if (!verb) return null;
            let amount = null;
            const moneyMatches = [...raw.matchAll(/(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:€|euros?|eur)\b/gi)];
            if (moneyMatches.length) {
                const vals = moneyMatches.map(m => parseFloat(m[1].replace(',', '.'))).filter(v => Number.isFinite(v) && v > 0 && v < 1000000);
                if (vals.length) amount = vals[vals.length - 1];
            }
            if (amount == null) {
                const m = raw.match(/\b(?:de|por|importe(?:\s+de)?|total(?:\s+de)?|valor(?:\s+de)?)\s+(\d{1,6}(?:[.,]\d{1,2})?)\b/i);
                if (m) {
                    const v = parseFloat(m[1].replace(',', '.'));
                    if (Number.isFinite(v) && v > 0 && v < 1000000) amount = v;
                }
            }
            if (amount == null) return { error: kind === 'budget' ? 'Indícame el importe del presupuesto, por ejemplo: «haz un presupuesto para Juan de 200 euros».' : 'Indícame el importe de la factura, por ejemplo: «crea una factura para Juan por 121 euros».' };
            const client = this._matchClientFromText(raw, clientes);
            if (!client) return { error: kind === 'budget' ? '¿Para qué cliente es el presupuesto? Indícame su nombre tal como está en la app.' : '¿Para qué cliente es la factura? Indícame su nombre tal como está en la app.' };
            let concepto = kind === 'budget' ? 'Trabajo presupuestado' : 'Trabajo de taller';
            const cM = raw.match(/\b(?:concepto|por)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ][^,;]*?)(?=\s+(?:a|para)\s+|\s+\d+(?:[.,]\d+)?\s*(?:€|euros?|eur)?\b|\s*$)/i);
            if (cM) {
                const cand = cM[1].trim();
                if (cand && !/^\d/.test(cand) && norm(cand) !== 'favor') concepto = this._titleWord(cand);
            }
            const total = round2(amount);
            const pct = 21;
            const base = round2(total / (1 + pct / 100));
            const iva = round2(total - base);
            const lineas = [{ descripcion: concepto, concepto, cantidad: 1, precio: total, precioUnitario: total, total }];
            return { client, concepto, lineas, base, iva, total, pct };
        }
        async _buscarWeb(consulta) {
            try {
                if (!window.api || !window.api.web || typeof window.api.web.search !== 'function') {
                    return { type: 'answer', answer: 'La búsqueda web no está disponible en esta versión de la app.' };
                }
                let query = String(consulta || '').trim();
                if (/puerto\s+de\s+carga/i.test(query) && !/(m[oó]vil|celular|tel[eé]fono|smartphone|iphone|samsung|android|tablet|port[aá]til)/i.test(query)) {
                    query += ' móvil';
                }
                const res = await window.api.web.search({ query, maxResults: 8 });
                if (!res || !res.success || !Array.isArray(res.results) || !res.results.length) {
                    return { type: 'answer', answer: 'No pude buscar en internet ahora mismo' + ((res && res.error) ? ': ' + res.error : '.') + ' Prueba de nuevo en unos segundos.' };
                }
                const stop = new Set(['como','para','cual','donde','cuando','sobre','desde','hasta','entre','pero','mas','porque','esta','este','estos','estas','todo','todos','hacer','tiene','tener','puede','puedo']);
                const terms = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/[^a-z0-9]+/).filter(t => t.length >= 3 && !stop.has(t));
                const scored = res.results.map(r => {
                    const hay = ((r.title || '') + ' ' + (r.snippet || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
                    const score = terms.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
                    return { r, score };
                }).sort((a, b) => b.score - a.score);
                const strong = scored.filter(x => x.score >= Math.min(2, Math.max(1, terms.length - 1)));
                const withScore = strong.length ? strong : scored.filter(x => x.score > 0);
                const results = (withScore.length ? withScore : scored).slice(0, 5).map(x => x.r);
                const direct = results.map((r, i) => {
                    const snippet = String(r.snippet || '').replace(/\s+/g, ' ').trim();
                    return `${i + 1}. ${r.title}` + (snippet ? `\n${snippet}` : '') + `\n${r.url}`;
                }).join('\n\n');
                return { type: 'answer', answer: `🌐 Resultados de búsqueda para «${query}»:\n\n${direct}` };
            } catch (e) {
                return { type: 'answer', answer: 'No pude completar la búsqueda web: ' + (e.message || e) };
            }
        }

        async parseCommand(text) {
            const raw = String(text || '').trim();
            const n = norm(raw);
            if (!n) return null;
            if (/^(ayuda|help|que puedes hacer|qué puedes hacer)/.test(n)) return { type: 'info', text: HELP };
            // Identidad: responder siempre desde IASISTENTE/ReparApp (evita que el LLM local invente otra identidad).
            if (/^(quien eres|quién eres|que eres|qué eres|que modelo (de ia )?(eres|usas|tienes)|qué modelo (de ia )?(eres|usas|tienes)|cual es tu modelo|cuál es tu modelo|eres (claude|chatgpt|gpt|openai)|que ia eres|qué ia eres)/.test(n) || /(claude|chatgpt|anthropic|openai).*(eres|usas)|(eres|usas).*(claude|chatgpt|anthropic|openai)/.test(n)) {
                const cfg = await this.getConfig();
                const esLocal = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/)/i.test(cfg.baseUrl || '');
                const modelo = (cfg.enabled && cfg.model)
                    ? (esLocal ? ` Modelo local ${cfg.model}` : ` Modelo ${cfg.model}`)
                    : '';
                return { type: 'answer', answer: `Soy IASISTENTE, el asistente de ReparApp.${modelo}` };
            }
            if (/^(hola|buenos dias|buenas tardes|buenas noches|briefing|resumen del dia)/.test(n)) return { type: 'answer', answer: await this.briefing() };
            if (/^(nueva conversacion|nueva conversación|limpiar)/.test(n)) return { type: 'clear' };

            // Búsqueda en internet (el modelo local no navega; la app hace la búsqueda y le pasa los resultados)
            const pideWeb = /^(?:busca(?:me|r)?|b[uú]scame|investiga(?:me)?|consulta(?:me)?|mira(?:me)?)\b/i.test(raw) && (
                /\b(?:internet|web|google|online|en la red|tutorial|gu[ií]a|pasos|c[oó]mo)\b/i.test(raw) ||
                /^(?:busca(?:me|r)?|b[uú]scame|investiga(?:me)?|consulta(?:me)?|mira(?:me)?)\s+(?:c[oó]mo|qu[eé]|cu[aá]l|d[oó]nde|por qu[eé]|reparar|arreglar|cambiar|solucionar)/i.test(raw)
            ) || /^(?:c[oó]mo\s+)(?:se\s+)?(?:repara|reparar|arregla|arreglar|cambia|cambiar|soluciona|solucionar)\b/i.test(raw);
            const pideCsv = /(migrar|migraci[oó]n|importar|transformar|convertir).*(csv|clientes|facturaci[oó]n|facturas|datos)/i.test(raw) || /^csv\b/i.test(raw);
            if (pideWeb && !pideCsv) {
                let consulta = raw
                    .replace(/^(?:busca(?:me|r)?|b[uú]scame|investiga(?:me)?|consulta(?:me)?|mira(?:me)?)\s+/i, '')
                    .replace(/^(?:en\s+)?(?:internet|la web|web|google|online|la red)\s+/i, '')
                    .replace(/^(?:en\s+)?(?:internet|la web|web|google|online|la red)\s*[:,-]?\s*/i, '')
                    .trim();
                if (!consulta) consulta = raw;
                const resWeb = await this._buscarWeb(consulta);
                if (resWeb) return resWeb;
            }

            // Consultas concretas antes de creación
            const fichaMatch = raw.match(/(?:datos de|ficha de|informacion de|información de|busca a|busca al|buscar a)\s+(.+)/i);
            if (fichaMatch) {
                const r = await this.fichaCliente(fichaMatch[1]);
                return { type: 'answer', answer: r || `No encontré ningún cliente que coincida con «${fichaMatch[1].trim()}».` };
            }
            const stockMatch = raw.match(/stock\s+(?:de\s+)?(.+)/i);
            if (stockMatch && !/\b(crea(?:r)?|suma(?:r)?|anade|añade|agrega|vende(?:r)?|mete|repone|repon|alta|nuevo|nueva)\b/i.test(n)) {
                const r = await this.stockDe(stockMatch[1]);
                return { type: 'answer', answer: r || `No encontré stock para «${stockMatch[1].trim()}».` };
            }
            if (/cu[aá]nto (?:cobro|debería cobrar|deberia cobrar|suele costar)|precio de|presupuesto por|cu[aá]nto cuesta/i.test(raw)) {
                const q = raw.replace(/cu[aá]nto (?:cobro|debería cobrar|deberia cobrar|suele costar)|precio de|presupuesto por|cu[aá]nto cuesta|por un|por una|por|\?/gi, ' ').trim();
                const r = await this.presupuestoSugerido(q);
                return { type: 'answer', answer: r || 'Indícame marca, modelo o avería para buscar un precio histórico.' };
            }
            if (/repuestos.*faltan|que repuestos faltan|faltan repuestos/i.test(raw)) return { type: 'answer', answer: await this.repuestosFaltantes() };
            if (/garantias|reclamaciones/i.test(raw)) return { type: 'answer', answer: await this.reclamacionesAbiertas() };
            if (/recordatorios|mis recordatorios/i.test(raw)) return { type: 'answer', answer: await this.recordatoriosPendientes() };
            if (/\biva\b|trimestre|hacienda/i.test(raw)) return { type: 'answer', answer: await this.resumenFiscalTrimestre() };
            if (/que tengo que pedir|prevision de pedido|pedidos a proveedor/i.test(raw)) { const p = await this.previsionPedidos(); return { type: 'answer', answer: p.texto }; }

            // Citas
            if (/\b(cita|agendar|agenda|reserva|reservar)\b/i.test(n)) {
                const d = await this.loadData();
                const cita = this._parseCitaDraft(raw, d);
                if (cita && cita.error) return { type: 'answer', answer: cita.error };
                if (cita) {
                    const cliName = `${cita.client.nombre || ''} ${cita.client.apellidos || cita.client.apellido || ''}`.trim();
                    const hours = new Date(cita.ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
                    const dateStr2 = new Date(cita.ts).toLocaleDateString('es-ES');
                    return { type: 'action', action: { type: 'create_appointment', label: `Crear cita: ${cliName} · ${dateStr2} ${hours} · ${cita.servicio}`, payload: { clienteId: cita.client.id, clienteNombre: cliName, inicio: cita.ts, servicio: cita.servicio, duracionMinutos: 60 } } };
                }
            }
            // Caja
            const cajaOp = this._parseCajaDraft(raw);
            if (cajaOp) {
                const active = await db.getActiveSession();
                if (cajaOp.accion === 'abrir') {
                    if (active) return { type: 'answer', answer: 'La caja ya está abierta.' };
                    return { type: 'action', action: { type: 'caja_operacion', label: `Abrir caja con ${money(cajaOp.importe)} € de fondo`, payload: { accion: 'abrir', importe: cajaOp.importe } } };
                }
                if (!active) return { type: 'answer', answer: 'No hay caja abierta. Abre la caja primero: «abre la caja con 200».' };
                if (cajaOp.accion === 'cerrar') return { type: 'action', action: { type: 'caja_operacion', label: `Cerrar caja con ${money(cajaOp.importe)} € contados`, payload: { accion: 'cerrar', importe: cajaOp.importe } } };
                return { type: 'action', action: { type: 'caja_operacion', label: `${cajaOp.accion === 'retirar' ? 'Retirar' : 'Ingresar'} ${money(cajaOp.importe)} € ${cajaOp.accion === 'retirar' ? 'de' : 'en'} la caja`, payload: { accion: cajaOp.accion, importe: cajaOp.importe } } };
            }
            // Edición (precio, nota, contacto)
            {
                const d = await this.loadData();
                const ed = this._parseEdicionDraft(raw, d);
                if (ed && ed.error) return { type: 'answer', answer: ed.error };
                if (ed) {
                    if (ed.type === 'price') {
                        const repName = `${ed.repair.marca || ''} ${ed.repair.modelo || ''}`.trim() || 'reparación';
                        return { type: 'action', action: { type: 'edit_repair_price', label: `Cambiar precio de ${repName} a ${money(ed.precio)} €`, payload: { repairId: ed.repair.id, equipoNombre: repName, precio: ed.precio } } };
                    }
                    if (ed.type === 'note') {
                        const repName = `${ed.repair.marca || ''} ${ed.repair.modelo || ''}`.trim() || 'reparación';
                        return { type: 'action', action: { type: 'edit_repair_note', label: `Añadir nota a ${repName}: «${ed.texto}»`, payload: { repairId: ed.repair.id, equipoNombre: repName, texto: ed.texto } } };
                    }
                    if (ed.type === 'contact') {
                        const cliName = `${ed.cliente.nombre || ''} ${ed.cliente.apellidos || ed.cliente.apellido || ''}`.trim();
                        return { type: 'action', action: { type: 'edit_client_contact', label: `Cambiar ${ed.campo} de ${cliName} a ${ed.valor}`, payload: { clienteId: ed.cliente.id, clienteNombre: cliName, campo: ed.campo, valor: ed.valor } } };
                    }
                }
            }
            // Inventario
            {
                const d = await this.loadData();
                const inv = this._parseInventarioDraft(raw, d);
                if (inv && inv.error) return { type: 'answer', answer: inv.error };
                if (inv && inv.action) return { type: 'action', action: inv.action };
            }
            // Venta rápida / carrito
            {
                const d = await this.loadData();
                const venta = this._parseVentaDraft(raw, d);
                if (venta) {
                    if (venta.type === 'action') return venta;
                    return { type: 'answer', answer: venta.answer };
                }
            }

            // Crear recordatorio
            if (/^(recuerdame|recordarme|recordatorio|ponme un recordatorio)/i.test(n)) {
                const contact = this._extractContact(raw);
                let when = Date.now() + 60 * 60 * 1000;
                let dateBase = new Date(); dateBase.setHours(0, 0, 0, 0);
                if (/pasado manana/.test(n)) { dateBase = new Date(dateBase.getTime() + 2 * DAY); }
                else if (/manana/.test(n)) { dateBase = new Date(dateBase.getTime() + DAY); }
                else if (/hoy/.test(n)) { dateBase = new Date(); }
                const timeM = n.match(/a las\s+(\d{1,2})(?::(\d{2}))?/);
                let explicitTime = false;
                if (timeM) {
                    explicitTime = true;
                    const hh = parseInt(timeM[1], 10), mm = parseInt(timeM[2] || '0', 10);
                    when = new Date(dateBase.getFullYear(), dateBase.getMonth(), dateBase.getDate(), hh, mm, 0, 0).getTime();
                } else if (/manana|pasado manana|hoy/.test(n)) {
                    when = new Date(dateBase.getFullYear(), dateBase.getMonth(), dateBase.getDate(), 9, 0, 0, 0).getTime();
                }
                let msg = raw.replace(/^(recuerdame|recordarme|recordatorio|ponme un recordatorio)\s*/i, '')
                    .replace(/\b(hoy|mañana|manana|pasado mañana|pasado manana)\b/gi, '')
                    .replace(/a las\s+\d{1,2}(?::\d{2})?/gi, '')
                    .replace(/\b(a|de|del|que|el|la|los|las)\s*$/i, '').trim();
                if (!msg) msg = 'Recordatorio';
                return { type: 'action', action: { type: 'create_reminder', label: `Crear recordatorio: «${msg}» para el ${new Date(when).toLocaleString('es-ES')}`, payload: { message: msg, triggerDate: when, phone: contact.phone || null } } };
            }

            // Avisar por WhatsApp
            const avisoM = raw.match(/avisa(?:r)?\s+a\s+([^,.]+?)(?:\s+de\s+que\s+|\s+que\s+)(.+)/i);
            if (avisoM) {
                const target = avisoM[1].trim();
                const msg = avisoM[2].trim();
                const d = await this.loadData();
                const cli = d.clientes.find(c => norm(this.clientName(c)).includes(norm(target).split(' ')[0])) || null;
                if (!cli || !cli.telefono) return { type: 'answer', answer: `No encontré un cliente con teléfono que coincida con «${target}».` };
                return { type: 'action', action: { type: 'whatsapp', label: `Enviar WhatsApp a ${this.clientName(cli)} (${cli.telefono}): «${msg}»`, payload: { phone: cli.telefono, clienteNombre: this.clientName(cli), message: msg } } };
            }

            // Cambiar estado
            const stM = raw.match(/marca(?:r)?\s+como\s+(recibido|diagnostico|en proceso|reparando|listo|entregado|garantia|cancelado)\s+(?:el|la)?\s*(.+?)(?:\s+de\s+(.+))?$/i);
            if (stM) {
                const estadoRaw = stM[1].toLowerCase();
                const estadoMap = { recibido: 'recibido', diagnostico: 'diagnostico', 'en proceso': 'en_proceso', reparando: 'reparando', listo: 'listo', entregado: 'entregado', garantia: 'garantia', cancelado: 'cancelado' };
                const estado = estadoMap[estadoRaw] || 'recibido';
                const deviceQ = stM[2].trim();
                const clientQ = (stM[3] || '').trim();
                const d = await this.loadData();
                const open = d.reparaciones.filter(r => !['entregado','entregada','cancelado','cancelada'].includes(String(r.estado || '').toLowerCase()));
                const match = open.find(r => {
                    const dev = norm(`${r.marca || ''} ${r.modelo || ''} ${r.imei || ''}`);
                    const eq = !deviceQ || norm(deviceQ).split(/[^a-z0-9]+/).filter(t => t.length > 1).some(t => dev.includes(t));
                    if (!clientQ) return eq;
                    const cli = d.clientes.find(c => String(c.id) === String(r.cliente_id || r.clienteId));
                    return eq && norm(this.clientName(cli)).includes(norm(clientQ).split(' ')[0]);
                });
                if (!match) return { type: 'answer', answer: `No encontré una reparación abierta que coincida con «${deviceQ}${clientQ ? ' de ' + clientQ : ''}».` };
                return { type: 'action', action: { type: 'change_status', label: `Cambiar ${this.deviceName(match)} a estado ${estadoLabel(estado)}`, payload: { repairId: match.id, equipoNombre: this.deviceName(match), estado } } };
            }

            // Crear factura / presupuesto
            const docVerb = /\b(crea(?:me)?|crear|creo|haz(?:me)?|hacer|emite|emitir|genera|generar|nuevo|nueva|alta|prepara|preparar)\b/i.test(n);
            const isBudgetDoc = /\bpresupuestos?\b(?!\s+m[aá]ximo)/i.test(n) && docVerb;
            const isInvoiceDoc = /\bfacturas?\b/i.test(n) && !isBudgetDoc && docVerb;
            if (isBudgetDoc || isInvoiceDoc) {
                const d = await this.loadData();
                const kind = isBudgetDoc ? 'budget' : 'invoice';
                const parsed = this._parseDocumentDraft(raw, d.clientes || [], kind);
                if (parsed && parsed.error) return { type: 'answer', answer: parsed.error };
                if (parsed) {
                    const cli = parsed.client;
                    const cliName = `${cli.nombre || ''} ${cli.apellidos || cli.apellido || ''}`.trim();
                    if (kind === 'invoice') {
                        const numero = await db.generateNextInvoiceNumber();
                        const payload = {
                            kind, clienteId: cli.id, clienteNombre: cliName, numero,
                            lineas: parsed.lineas, base: parsed.base, iva: parsed.iva, total: parsed.total,
                            porcentajeIVA: parsed.pct, concepto: parsed.concepto,
                            notas: `Creada con IASISTENTE: ${raw}`.slice(0, 300)
                        };
                        return { type: 'action', action: { type: 'create_invoice', label: `Crear factura: ${numero} · ${cliName} · ${money(parsed.total)} €`, payload } };
                    }
                    const existingBudgets = await db.getAllPresupuestos().catch(() => []);
                    const year = new Date().getFullYear();
                    let maxSeq = 0;
                    for (const b of existingBudgets || []) {
                        const mm = String(b.numero || '').match(/(\d+)$/);
                        if (mm) maxSeq = Math.max(maxSeq, parseInt(mm[1], 10));
                    }
                    const numero = `PRE-${year}-${String(maxSeq + 1).padStart(4, '0')}`;
                    const payload = {
                        kind, clienteId: cli.id, clienteNombre: cliName, numero,
                        lineas: parsed.lineas, base: parsed.base, iva: parsed.iva, total: parsed.total,
                        porcentajeIVA: parsed.pct, concepto: parsed.concepto,
                        notas: `Creado con IASISTENTE: ${raw}`.slice(0, 300)
                    };
                    return { type: 'action', action: { type: 'create_budget', label: `Crear presupuesto: ${numero} · ${cliName} · ${money(parsed.total)} €`, payload } };
                }
            }

            // Crear cliente
            const clientVerb = /\b(crea(?:me)?|crear|creo|nuevo|nueva|alta|registra(?:me)?|registrar|anade|añade|apunta(?:me)?|guarda(?:me)?|agrega|agregame|da(?:me)? de alta)\b/i.test(n);
            const clientWord = /\b(clientes?|clientas?)\b/i.test(n);
            const contact = this._extractContact(raw);
            const looseClient = !clientVerb && (contact.dni || contact.phone || contact.email) && /\d{6,}/.test(raw) && !/reparacion|movil|iphone|samsung|pantalla|bateria/i.test(n);
            const esOrdenReparacion = /\b(reparacion|reparar|arreglar)\b/i.test(n);
            if (!esOrdenReparacion && ((clientVerb && clientWord) || looseClient)) {
                let draft = this._parseClientDraft(raw);
                if (!draft) {
                    const llm = await this._llmExtract('client', raw);
                    if (llm && (llm.nombre || llm.apellidos)) {
                        draft = {
                            nombre: this._titleWord(llm.nombre || llm.apellidos || 'Cliente'), apellidos: llm.nombre ? (llm.apellidos || '') : '',
                            dni: String(llm.dni || '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
                            telefono: String(llm.telefono || '').replace(/\D/g, ''),
                            email: String(llm.email || '').trim().toLowerCase(),
                            direccion: llm.direccion || '', tipoVia: llm.tipoVia || '', tipo_via: llm.tipoVia || '',
                            cp: String(llm.cp || '').replace(/\D/g, '').slice(0, 5), notas: llm.notas || ''
                        };
                    }
                }
                if (!draft) return { type: 'answer', answer: 'Indícame el nombre del cliente y al menos un dato (teléfono, DNI o email). Por ejemplo: «crea un cliente Juan Pérez 600111222».' };
                return { type: 'action', action: { type: 'create_client', label: `Crear cliente: ${draft.nombre} ${draft.apellidos}${draft.telefono ? ' · ' + draft.telefono : ''}${draft.dni ? ' · ' + draft.dni : ''}`, payload: draft } };
            }

            // Crear reparación
            if (/\b(reparacion|reparar|arreglar)\b/i.test(n) && /\b(crea|crear|creo|nuevo|nueva|alta|registra|anade|añade|apunta|haz|hacer|mete)\b/i.test(n)) {
                const d = await this.loadData();
                let parsed = this._parseRepairDraft(raw, d.clientes || []);
                if (!parsed || parsed.error) {
                    const llm = await this._llmExtract('repair', raw);
                    if (llm && (llm.marca || llm.modelo || llm.problema)) {
                        const cli2 = this._matchClientFromText(raw, d.clientes || []);
                        const numOrNull = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
                        parsed = {
                            client: cli2,
                            payload: {
                                cliente_id: cli2 ? cli2.id : null,
                                tipoDispositivo: String(llm.tipoDispositivo || 'movil').toLowerCase(),
                                marca: String(llm.marca || ''), modelo: String(llm.modelo || ''),
                                problema: String(llm.problema || 'Revisar'), imei: String(llm.imei || '').replace(/\D/g, ''),
                                color: String(llm.color || ''), contrasena: String(llm.contrasena || ''),
                                garantiaMeses: numOrNull(llm.garantiaMeses), precioTotal: numOrNull(llm.presupuesto),
                                presupuestoMaximo: numOrNull(llm.presupuestoMaximo), manoObra: numOrNull(llm.manoObra),
                                accesorios: Array.isArray(llm.accesorios) ? llm.accesorios.map(String) : [],
                                notas: String(llm.notas || ''), telefono: String(llm.clienteTelefono || '').replace(/\D/g, '')
                            }
                        };
                    } else if (parsed && parsed.error) {
                        return { type: 'answer', answer: parsed.error };
                    }
                }
                if (parsed) {
                    const cli = parsed.client;
                    let clientId = cli ? cli.id : null;
                    if (!clientId) {
                        const general = (d.clientes || []).find(c => String(c.id) === 'CLIENTE_GENERAL');
                        clientId = general ? general.id : null;
                    }
                    const payload = { ...parsed.payload, cliente_id: clientId, clienteNombre: cli ? `${cli.nombre || ''} ${cli.apellidos || cli.apellido || ''}`.trim() : '', telefono: parsed.payload.telefono || '' };
                    const cliName = cli ? `${cli.nombre || ''} ${cli.apellidos || cli.apellido || ''}`.trim() : '';
                    return { type: 'action', action: { type: 'create_repair', label: `Crear reparación: ${payload.marca} ${payload.modelo} — ${payload.problema}${cliName ? ' (' + cliName + ')' : ''}`, payload } };
                }
            }

            // Chips directos
            const chipMap = { ventas: 'ventas', stock: 'stock', pendientes: 'pendientes', listas: 'listas', caja: 'caja', resumen: 'resumen', repuestos: 'repuestos', pedidos: 'pedidos', garantias: 'garantias', garantías: 'garantias', recordatorios: 'recordatorios', iva: 'iva', briefing: 'briefing', sugerencias: 'sugerencias' };
            const nClean = n.replace(/[¿?¡!.,]/g, '').trim();
            if (chipMap[nClean]) return { type: 'answer', answer: await this.chipAnswer(chipMap[nClean]) };
            if (/que reparaciones llevan mas de (\d+) dias/.test(n)) {
                const dias = parseInt(n.match(/que reparaciones llevan mas de (\d+) dias/)[1], 10);
                return { type: 'answer', answer: await this.reparacionesConDias(dias) };
            }
            return null;
        }

        async reparacionesConDias(dias) {
            const d = await this.loadData();
            const now = Date.now();
            const clientes = new Map(d.clientes.map(c => [String(c.id), c]));
            const arr = d.reparaciones.filter(r => !['entregado','entregada','cancelado','cancelada'].includes(String(r.estado||'').toLowerCase()))
                .map(r => ({ r, dias: Math.floor((now - (toMs(r.fecha_creacion ?? r.fechaEntrada) || now)) / DAY) }))
                .filter(x => x.dias >= dias).sort((a,b) => b.dias - a.dias);
            if (!arr.length) return `Ninguna pendiente supera ${dias} días.`;
            return `${arr.length} pendientes con más de ${dias} días:\n` + arr.slice(0, 5).map((x, i) => `${i+1}. ${this.deviceName(x.r)} de ${this.clientName(clientes.get(String(x.r.cliente_id || x.r.clienteId))).split(' ')[0]} (${x.dias} días, ${estadoLabel(x.r.estado)})`).join('\n') + (arr.length > 5 ? `\n…y ${arr.length-5} más.` : '');
        }

        async executeAction(action) {
            const a = action || {};
            const p = a.payload || {};
            const now = Date.now();
            try {
                if (a.type === 'create_client') {
                    const sid = this._activeBranchId();
                    const client = {
                        nombre: p.nombre || 'Cliente', apellidos: p.apellidos || '', apellido: p.apellidos || '',
                        dni: p.dni || '', telefono: p.telefono || '', email: p.email || '',
                        direccion: p.direccion || '', tipoVia: p.tipoVia || p.tipo_via || '', tipo_via: p.tipoVia || p.tipo_via || '',
                        cp: p.cp || '', notas: p.notas || '',
                        fecha_creacion: now, ultima_modificacion: now, deleted: 0,
                        ...(sid ? { sucursal_id: sid, sucursalId: sid } : {})
                    };
                    const saved = await db.saveCliente(client);
                    return `✅ Cliente creado: ${client.nombre} ${client.apellidos}`.trim();
                }
                if (a.type === 'create_invoice') {
                    const cliente = p.clienteId ? await db.getCliente(p.clienteId) : null;
                    if (!cliente) return '❌ No encontré el cliente para la factura.';
                    const sid = this._activeBranchId();
                    const numero = p.numero || await db.generateNextInvoiceNumber();
                    const f = {
                        cliente_id: p.clienteId, reparacion_id: null,
                        tipo: 'factura', numero, fecha: now,
                        lineas: p.lineas || [], subtotal: p.base, base_imponible: p.base, baseImponible: p.base,
                        iva: p.iva, irpf: 0, impuestos: p.porcentajeIVA ?? 21, porcentajeIVA: p.porcentajeIVA ?? 21,
                        porcentaje_iva: p.porcentajeIVA ?? 21, retencion: 0, porcentajeIRPF: 0, porcentaje_irpf: 0,
                        tax_label: 'IVA', ret_label: 'IRPF', total: p.total,
                        notas: p.notas || null, metodo_pago: 'EFECTIVO', pagada: false, cobrado_efectivo: false,
                        excluido_fiscal: false, excluidoFiscal: false,
                        tipo_documento: 'FAC', tipoDocumento: 'FAC',
                        monedaSimbolo: '€', monedaCodigo: 'EUR',
                        ...(sid ? { sucursal_id: sid, sucursalId: sid } : {}),
                        ultima_modificacion: now, deleted: 0
                    };
                    const saved = await db.saveFactura(f);
                    if (window.app && typeof app.showToast === 'function') app.showToast(`Factura ${numero} creada`, 'success');
                    return `✅ Factura creada: ${numero} · ${(cliente.nombre || '')} ${(cliente.apellidos || cliente.apellido || '')} · ${money(p.total)} €`.trim();
                }
                if (a.type === 'create_budget') {
                    const cliente = p.clienteId ? await db.getCliente(p.clienteId) : null;
                    if (!cliente) return '❌ No encontré el cliente para el presupuesto.';
                    const sid = this._activeBranchId();
                    const numero = p.numero || `PRE-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
                    const b = {
                        numero, clienteId: p.clienteId, clienteNombre: p.clienteNombre || `${cliente.nombre || ''} ${cliente.apellidos || cliente.apellido || ''}`.trim(),
                        fecha: now, lineas: p.lineas || [], total: p.total,
                        subtotal: p.base, baseImponible: p.base, iva: p.iva, porcentajeIVA: p.porcentajeIVA ?? 21,
                        validez: new Date(now + 15 * DAY).toISOString().slice(0, 10),
                        notas: p.notas || null, estado: 'pendiente',
                        ...(sid ? { sucursal_id: sid, sucursalId: sid } : {}),
                        ultima_modificacion: now, deleted: 0
                    };
                    const saved = await db.savePresupuesto(b);
                    if (window.app && typeof app.showToast === 'function') app.showToast(`Presupuesto ${numero} creado`, 'success');
                    return `✅ Presupuesto creado: ${numero} · ${b.clienteNombre} · ${money(p.total)} €`.trim();
                }
                if (a.type === 'create_appointment') {
                    const sid = this._activeBranchId();
                    const cita = {
                        cliente_id: p.clienteId, cliente_nombre: p.clienteNombre, clienteNombre: p.clienteNombre,
                        fechaInicio: p.inicio, fechaFin: p.inicio + num(p.duracionMinutos, 60) * 60000,
                        duracion: num(p.duracionMinutos, 60), duracionMinutos: num(p.duracionMinutos, 60),
                        estado: 'pendiente', servicio: p.servicio || 'Cita taller', notas: '',
                        ...(sid ? { sucursal_id: sid, sucursalId: sid } : {}),
                        fecha_creacion: now, ultima_modificacion: now, deleted: 0
                    };
                    const saved = await db.saveCita(cita);
                    return `✅ Cita creada: ${p.clienteNombre} · ${new Date(p.inicio).toLocaleString('es-ES')} — ${p.servicio || 'Cita taller'}`;
                }
                if (a.type === 'caja_operacion') {
                    const sid = this._activeBranchId() || 'default';
                    if (p.accion === 'abrir') {
                        const ses = await db.createCajaSession(num(p.importe, 0), sid, 'Apertura por IASISTENTE');
                        await db.addCajaMovimiento({ sesionId: ses.id, tipo: 'APERTURA', cantidad: num(p.importe, 0), concepto: 'Fondo de apertura (IASISTENTE)', fecha: now, sucursal_id: sid, sucursalId: sid });
                        return `✅ Caja abierta con ${money(p.importe)} € de fondo.`;
                    }
                    const active = await db.getActiveSession(sid);
                    if (!active) return '❌ No hay caja abierta.';
                    if (p.accion === 'cerrar') {
                        const closed = await db.closeCajaSession(active.id, num(p.importe, 0), 'Cierre por IASISTENTE');
                        return `✅ Caja cerrada. Contado: ${money(closed.saldoFinalReal)} € · Esperado: ${money(closed.saldoFinalEsperado)} € · Diferencia: ${money(closed.diferencia)} €`;
                    }
                    const tipo = p.accion === 'retirar' ? 'RETIRO' : 'INGRESO';
                    await db.addCajaMovimiento({ sesionId: active.id, tipo, cantidad: num(p.importe, 0), concepto: tipo === 'RETIRO' ? 'Retirada de caja (IASISTENTE)' : 'Ingreso en caja (IASISTENTE)', fecha: now, sucursal_id: active.sucursal_id || active.sucursalId || sid, sucursalId: active.sucursal_id || active.sucursalId || sid });
                    return `✅ ${tipo === 'RETIRO' ? 'Retirados' : 'Ingresados'} ${money(p.importe)} € en la caja.`;
                }
                if (a.type === 'edit_repair_price') {
                    const rep = await db.getReparacion(p.repairId);
                    if (!rep) return '❌ No encontré la reparación.';
                    rep.precio = num(p.precio, 0); rep.precio_final = num(p.precio, 0); rep.mano_obra = num(p.precio, 0);
                    rep.ultima_modificacion = now;
                    await db.saveReparacion(rep);
                    return `✅ Precio actualizado a ${money(p.precio)} € en ${rep.marca || ''} ${rep.modelo || ''}.`.trim();
                }
                if (a.type === 'edit_repair_note') {
                    const rep = await db.getReparacion(p.repairId);
                    if (!rep) return '❌ No encontré la reparación.';
                    rep.notas = (rep.notas ? rep.notas + '\n' : '') + p.texto;
                    rep.ultima_modificacion = now;
                    await db.saveReparacion(rep);
                    return `✅ Nota añadida a ${rep.marca || ''} ${rep.modelo || ''}: «${p.texto}»`.trim();
                }
                if (a.type === 'edit_client_contact') {
                    const cli = await db.getCliente(p.clienteId);
                    if (!cli) return '❌ No encontré el cliente.';
                    if (p.campo === 'email') cli.email = p.valor; else cli.telefono = p.valor;
                    cli.ultima_modificacion = now;
                    await db.saveCliente(cli);
                    const nombre = `${cli.nombre || ''} ${cli.apellidos || cli.apellido || ''}`.trim();
                    return `✅ ${p.campo === 'email' ? 'Email' : 'Teléfono'} de ${nombre} actualizado a ${p.valor}.`;
                }
                if (a.type === 'stock_add') {
                    const pdt = await db.getProduct(p.productId);
                    if (!pdt) return '❌ No encontré el artículo.';
                    const oldStock = parseInt(pdt.stock ?? pdt.cantidad ?? 0, 10) || 0;
                    const newStock = oldStock + num(p.cantidad, 0);
                    pdt.stock = newStock; pdt.cantidad = newStock;
                    await db.saveProduct(pdt);
                    await db.addStockMovement({ productId: pdt.id, productoNombre: pdt.nombre || pdt.name, cantidad: Math.abs(num(p.cantidad, 0)), tipo: 'ENTRADA', stockAnterior: oldStock, stockNuevo: newStock });
                    return `✅ Stock actualizado: ${pdt.nombre || pdt.name} ${oldStock} → ${newStock}.`;
                }
                if (a.type === 'product_create') {
                    const sid = this._activeBranchId();
                    const prod = {
                        nombre: p.nombre, name: p.nombre, precioCompra: num(p.coste, 0), precio_compra: num(p.coste, 0), cost: num(p.coste, 0),
                        precioVenta: num(p.venta, 0), precio_venta: num(p.venta, 0), precio: num(p.venta, 0), price: num(p.venta, 0),
                        stock: num(p.stock, 0), cantidad: num(p.stock, 0), stock_minimo: num(p.stockMinimo, 0), stockMinimo: num(p.stockMinimo, 0),
                        categoria: 'Recambios', category: 'Recambios', type: 'product', es_servicio: false,
                        ...(sid ? { sucursal_id: sid, sucursalId: sid } : {}),
                        fecha_creacion: now, ultima_modificacion: now, deleted: 0
                    };
                    const saved = await db.saveProduct(prod);
                    return `✅ Artículo creado: ${prod.nombre} · stock ${prod.stock} · venta ${money(prod.precioVenta)} €.`;
                }
                if (a.type === 'assign_piece') {
                    const pdt = await db.getProduct(p.productId);
                    const rep = await db.getReparacion(p.repairId);
                    if (!pdt) return '❌ No encontré la pieza.';
                    if (!rep) return '❌ No encontré la reparación.';
                    const oldStock = parseInt(pdt.stock ?? pdt.cantidad ?? 0, 10) || 0;
                    const cant = num(p.cantidad, 1);
                    const newStock = Math.max(0, oldStock - cant);
                    pdt.stock = newStock; pdt.cantidad = newStock;
                    await db.saveProduct(pdt);
                    await db.addStockMovement({ productId: pdt.id, productoNombre: pdt.nombre || pdt.name, cantidad: cant, tipo: 'SALIDA', motivo: 'Reparación', reparacionId: rep.id, stockAnterior: oldStock, stockNuevo: newStock });
                    const parts = Array.isArray(rep.parts) ? rep.parts.slice() : [];
                    parts.push({ nombre: pdt.nombre || pdt.name, cantidad: cant, precio: num(pdt.precioCompra ?? pdt.precio_compra, 0) });
                    rep.parts = parts; rep.items = parts; rep.piezas = parts; rep.ultima_modificacion = now;
                    await db.saveReparacion(rep);
                    return `✅ Asignada ${cant} × ${pdt.nombre || pdt.name} a ${rep.marca || ''} ${rep.modelo || ''}. Stock: ${oldStock} → ${newStock}.`.trim();
                }
                if (a.type === 'checkout_sale') {
                    const sids = await db.getActiveSession(this._activeBranchId() || null).catch(() => null);
                    if (!sids) return '❌ Abre la caja antes de cobrar (di «abre la caja con 200»).';
                    const sid = this._activeBranchId() || sids.sucursal_id || sids.sucursalId || 'default';
                    const clienteGeneral = (await db.getAllClientes() || []).find(c => String(c.id) === 'CLIENTE_GENERAL') || (await db.getAllClientes() || [])[0];
                    if (!clienteGeneral) return '❌ No encontré el cliente general para la venta.';
                    const numero = await db.generateNextInvoiceNumber();
                    const total = round2(num(p.total, 0));
                    const base = round2(total / 1.21);
                    const iva = round2(total - base);
                    const lineas = (p.items || []).map(it => ({ concepto: it.nombre, cantidad: num(it.cantidad, 1), precio: num(it.precio, 0) }));
                    const f = {
                        cliente_id: clienteGeneral.id, reparacion_id: null, tipo: 'ticket', numero, fecha: now,
                        lineas, subtotal: base, base_imponible: base, baseImponible: base, iva, irpf: 0, impuestos: 21,
                        porcentajeIVA: 21, porcentaje_iva: 21, retencion: 0, porcentajeIRPF: 0, tax_label: 'IVA', ret_label: 'IRPF',
                        total, metodo_pago: p.metodo || 'EFECTIVO', cobrado_efectivo: p.metodo === 'EFECTIVO', pagada: true,
                        excluido_fiscal: false, excluidoFiscal: false, tipo_documento: 'T', tipoDocumento: 'T',
                        monedaSimbolo: '€', monedaCodigo: 'EUR', sucursal_id: sid, sucursalId: sid,
                        ultima_modificacion: now, deleted: 0
                    };
                    const saved = await db.saveFactura(f);
                    for (const it of (p.items || [])) {
                        try {
                            const pdt = await db.getProduct(it.productId);
                            if (pdt) {
                                const oldS = parseInt(pdt.stock ?? pdt.cantidad ?? 0, 10) || 0;
                                const newS = Math.max(0, oldS - num(it.cantidad, 1));
                                pdt.stock = newS; pdt.cantidad = newS; await db.saveProduct(pdt);
                                await db.addStockMovement({ productId: pdt.id, productoNombre: pdt.nombre || pdt.name, cantidad: num(it.cantidad, 1), tipo: 'SALIDA', motivo: 'Venta', referenciaId: saved?.id || f.id, stockAnterior: oldS, stockNuevo: newS });
                            }
                        } catch (_) {}
                    }
                    const tipoCaja = p.metodo === 'TARJETA' ? 'VENTA_TARJETA' : p.metodo === 'BIZUM' ? 'VENTA_BIZUM' : p.metodo === 'TRANSFERENCIA' ? 'VENTA_TRANSFERENCIA' : 'VENTA_EFECTIVO';
                    await db.addCajaMovimiento({ sesionId: sids.id, tipo: tipoCaja, cantidad: total, concepto: `Venta ${numero}`, referenciaId: saved?.id || f.id, fecha: now, sucursal_id: sid, sucursalId: sid });
                    this._cart = [];
                    return `✅ Venta cobrada: ${numero} · ${money(total)} € · ${p.metodo || 'EFECTIVO'}.`;
                }
                if (a.type === 'create_reminder') {
                    const rem = {
                        titulo: p.message || 'Recordatorio', title: p.message || 'Recordatorio',
                        descripcion: p.message || '', message: p.message || '',
                        fecha: p.triggerDate || now, triggerDate: p.triggerDate || now, trigger_date: p.triggerDate || now,
                        completado: false, completed: false, fecha_creacion: now, ultima_modificacion: now, deleted: 0
                    };
                    await db.saveRecordatorio(rem);
                    return `✅ Recordatorio creado para el ${new Date(rem.fecha).toLocaleString('es-ES')}.`;
                }
                if (a.type === 'create_repair') {
                    const sid = this._activeBranchId();
                    const precioTotal = p.precioTotal != null ? num(p.precioTotal, 0) : 0;
                    const garantia = p.garantiaMeses != null ? p.garantiaMeses : 3;
                    const repair = {
                        cliente_id: p.cliente_id || null,
                        tipoDispositivo: p.tipoDispositivo || 'movil', dispositivo: p.tipoDispositivo || 'movil',
                        marca: p.marca || '', modelo: p.modelo || '', problema: p.problema || 'Revisar',
                        imei: p.imei || '', imei_serial: p.imei || '', imeiSerial: p.imei || '',
                        color: p.color || null, contrasena: p.contrasena || '', pin: p.contrasena || '',
                        accesorios_entregados: (() => {
                            const list = Array.isArray(p.accesorios) ? p.accesorios : String(p.accesorios || '').split(',').map(x => x.trim()).filter(Boolean);
                            if (!list.length) return null;
                            const obj = {}; list.forEach(a => { obj[String(a).toLowerCase().replace(/\s+/g, '_')] = true; });
                            return JSON.stringify(obj);
                        })(),
                        accesoriosEntregados: (() => {
                            const list = Array.isArray(p.accesorios) ? p.accesorios : String(p.accesorios || '').split(',').map(x => x.trim()).filter(Boolean);
                            if (!list.length) return null;
                            const obj = {}; list.forEach(a => { obj[String(a).toLowerCase().replace(/\s+/g, '_')] = true; });
                            return JSON.stringify(obj);
                        })(),
                        presupuesto_maximo_autorizado: p.presupuestoMaximo != null ? p.presupuestoMaximo : null,
                        presupuestoMaximoAutorizado: p.presupuestoMaximo != null ? p.presupuestoMaximo : null,
                        checklist: p.checklist || {},
                        diagnostico_hw: p.diagnosticoResumen || (p.checklist && Object.keys(p.checklist).length ? JSON.stringify(p.checklist) : null),
                        diagnosticoHw: p.diagnosticoResumen || (p.checklist && Object.keys(p.checklist).length ? JSON.stringify(p.checklist) : null),
                        diagnostico_resumen: p.diagnosticoResumen || '',
                        garantia_meses: garantia,
                        notas: p.notas || '',
                        estado: 'recibido', precio: precioTotal, precio_final: precioTotal, mano_obra: precioTotal,
                        fecha_creacion: now, fecha_entrega: null, telefono: p.telefono || '',
                        garantia_meses: garantia, fecha_fin_garantia: null,
                        ...(sid ? { sucursal_id: sid, sucursalId: sid } : {}),
                        ultima_modificacion: now, deleted: 0
                    };
                    await db.saveReparacion(repair);
                    return `✅ Reparación creada: ${p.marca || ''} ${p.modelo || ''} — ${p.problema || 'Revisar'}`.trim();
                }
                if (a.type === 'change_status') {
                    const rep = await db.getReparacion(p.repairId);
                    if (!rep) return '❌ No encontré la reparación.';
                    rep.estado = p.estado;
                    rep.ultima_modificacion = now;
                    if (p.estado === 'entregado' && !rep.fecha_entrega) { rep.fecha_entrega = now; rep.fecha_fin_garantia = now + num(rep.garantia_meses, 3) * 30 * DAY; }
                    await db.saveReparacion(rep);
                    if (window.RmaManager && RmaManager.onRepairSaved) { try { await RmaManager.onRepairSaved(rep); } catch (e) {} }
                    return `✅ ${this.deviceName(rep)} actualizado a ${estadoLabel(p.estado)}.`;
                }
                if (a.type === 'whatsapp') {
                    if (window.RmaManager && RmaManager.openWhatsApp) { RmaManager.openWhatsApp(p.phone, p.message); return '📱 Abriendo WhatsApp...'; }
                    const _waUrl = window.buildWhatsAppUrl ? window.buildWhatsAppUrl(String(p.phone||'').replace(/\D/g,''), p.message||'') : `https://wa.me/${String(p.phone||'').replace(/\D/g,'')}?text=${encodeURIComponent(p.message||'')}`;
                    window.open(_waUrl, '_blank');
                    return '📱 Abriendo WhatsApp...';
                }
            } catch (e) { return '❌ Error: ' + (e.message || e); }
            return 'Acción no soportada.';
        }

        // ── LLM opcional (OpenAI-compatible vía IPC main) ──
        async getConfig() {
            const g = async (k, d = '') => { try { return await db.getConfig(k) ?? d; } catch (e) { return d; } };
            let apiKey = '';
            try { if (window.api?.secrets?.get) apiKey = await window.api.secrets.get('ai_api_key') || ''; } catch (_) {}
            if (!apiKey) apiKey = (await g('ai_api_key', '')) || '';
            return {
                enabled: (await g('ai_enabled', false)) === true || (await g('ai_enabled')) === 'true',
                baseUrl: (await g('ai_base_url', '')) || this.DEFAULT_BASE_URL,
                model: (await g('ai_model', '')) || '',
                apiKey
            };
        }

        async askLLM(userText, opts = {}) {
            const cfg = await this.getConfig();
            if (!cfg.enabled || !cfg.model) return { success: false, error: 'IA no configurada (Ajustes → IA)' };
            if (!window.api || !window.api.ai || !window.api.ai.chat) return { success: false, error: 'API IA no disponible' };
            const context = opts.context || await this.buildContext();
            const system = opts.system || ('Eres IASISTENTE, el asistente de ReparApp para un taller de reparación. Nunca digas que eres Claude, ChatGPT, OpenAI, Anthropic ni otro asistente; si te preguntan quién eres o qué modelo usas, responde exactamente: Soy IASISTENTE, el asistente de ReparApp. Modelo local ' + (cfg.model || 'no configurado') + '. Responde en español, en 1-3 frases, usando SOLO los datos reales que te doy. No inventes cifras, nombres ni fechas. Responde SOLO a lo que se pregunta, sin añadir datos que no se han pedido. Si la respuesta incluye varios datos, preséntalos en una lista con guiones.\nDATOS DEL TALLER:\n' + context);
            const messages = [{ role: 'system', content: system }];
            for (const h of (opts.history || []).slice(-8)) {
                if (h.user) messages.push({ role: 'user', content: h.user });
                if (h.assistant) messages.push({ role: 'assistant', content: h.assistant });
            }
            messages.push({ role: 'user', content: userText });
            return await window.api.ai.chat({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, model: cfg.model, messages, maxTokens: opts.maxTokens || 280, temperature: opts.temperature ?? 0.2 });
        }

        async testLLM() {
            const cfg = await this.getConfig();
            if (!cfg.model) return { success: false, error: 'Configura un modelo primero' };
            if (!window.api || !window.api.ai) return { success: false, error: 'API IA no disponible' };
            return await window.api.ai.chat({
                baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, model: cfg.model,
                messages: [{ role: 'user', content: 'Responde exactamente: OK' }], maxTokens: 10, temperature: 0
            });
        }

        // ── Extracción de ticket/factura (AiInvoiceExtractor + TextRecognitionHelper) ──
        parseReceiptText(text, opts = {}) {
            const raw = String(text || '');
            const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
            const up = raw.toUpperCase();
            const vatRate = num(opts.vatRate, 21);

            // CIF / NIF
            const cifM = raw.match(/\b(?:CIF|NIF|N\.?I\.?F\.?|C\.?I\.?F\.?)[:\s#-]*([A-Z]\d{7,8}[A-Z0-9]?)\b/i) || raw.match(/\b([ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J])\b/);
            const cif = cifM ? String(cifM[1]).toUpperCase() : '';

            // Fecha
            const fechaM = raw.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/) || raw.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
            let date = '';
            if (fechaM) {
                date = fechaM[0].replace(/-/g, '/');
            }

            // Número factura
            let invoiceNumber = '';
            const invM = raw.match(/(?:FACTURA|FACT\.?|ALBARAN|ALBARÁN)\s*(?:N[º°o.]*\s*|NUM(?:ERO)?\s*[:#-]?\s*)?([A-Z0-9][A-Z0-9\-\/]{2,20})/i);
            if (invM) invoiceNumber = invM[1].replace(/[.,;]$/, '');

            // Importes: buscar total, base, iva
            const amounts = [];
            const amountRe = /(-?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})|-?\d+[.,]\d{2})/g;
            const parseAmt = (s) => {
                let x = String(s).replace(/\s|€/g, '');
                if (x.includes(',') && x.includes('.')) {
                    if (x.lastIndexOf(',') > x.lastIndexOf('.')) x = x.replace(/\./g, '').replace(',', '.');
                    else x = x.replace(/,/g, '');
                } else x = x.replace(',', '.');
                return num(x, 0);
            };
            const findAmount = (lineRe) => {
                for (const line of lines) {
                    if (!lineRe.test(line)) continue;
                    const m = line.match(/(\d{1,3}(?:[.,]\d{3})*[.,]\d{2}|\d+[.,]\d{2})/g);
                    if (m && m.length) return parseAmt(m[m.length - 1]);
                }
                return 0;
            };
            let total = findAmount(/\bTOTAL\b(?!.*(?:BASE|IVA|SIN|UNIDADES|UDS))/i);
            if (total <= 0) {
                // último importe del ticket como fallback
                for (let i = lines.length - 1; i >= 0; i--) {
                    const m = lines[i].match(/(\d{1,3}(?:[.,]\d{3})*[.,]\d{2})/);
                    if (m) { total = parseAmt(m[1]); break; }
                }
            }
            let base = findAmount(/\bBASE\s*IMPONIBLE|\bBASE\b/i);
            let iva = findAmount(/(?:\bIVA\b|\bI\.?V\.?A\.?)\s*(?:\d{1,2}\s*%?)?[: ]*\s*(\d{1,3}[.,]\d{2})/i);
            if (iva <= 0) {
                const ivaLine = lines.find(l => /\bIVA\b/i.test(l));
                if (ivaLine) {
                    const nums = ivaLine.match(/\d{1,3}[.,]\d{2}/g);
                    if (nums && nums.length >= 2) iva = parseAmt(nums[nums.length - 1]); else if (nums) iva = parseAmt(nums[0]);
                }
            }
            // Reconciliar impuestos (AiInvoiceExtractor.reconciliarImpuestos)
            if (total > 0) {
                if (base > 0 && iva >= 0 && Math.abs(base + iva - total) <= 0.08) {
                    base = round2(base); iva = round2(iva);
                } else {
                    const calcBase = round2(total / (1 + vatRate / 100));
                    base = calcBase; iva = round2(total - calcBase);
                }
            }

            // Proveedor: línea con nombre antes de CIF o primera línea con letras (evitar palabras genéricas)
            const skipWords = /^(factura|ticket|albarán|albaran|recibo|tel[.:]|cif|nif|fecha|cliente|total|iva|base|importe|gracias|www\.|http)/i;
            let provider = '';
            for (const line of lines.slice(0, 8)) {
                if (skipWords.test(line)) continue;
                if (line.length < 3) continue;
                const letters = (line.match(/[A-Za-zÁÉÍÓÚÑáéíóúñ]/g) || []).length;
                if (letters < 3) continue;
                if (cif && line.toUpperCase().includes(cif)) continue;
                provider = line.replace(/\b(CIF|NIF)[:\s-].*$/i, '').trim().slice(0, 35);
                if (provider) break;
            }
            if (!provider) provider = 'Proveedor';

            // Líneas / items: líneas con importe y texto; extraer nombre/cantidad/precio
            const items = [];
            for (const line of lines) {
                if (/total|base imponible|^iva\b|subtotal|efectivo|cambio|tarjeta|gracias/i.test(line)) continue;
                // Formato habitual: "2x PANTALLA OLED ... 80,00 160,00"
                let m = line.match(/^\s*(\d{1,3})\s*[xX*]\s+(.+?)\s+(\d{1,3}[.,]\d{2})\s+(\d{1,3}[.,]\d{2})\s*€?\s*$/);
                if (m) {
                    const name = m[2].trim().slice(0, 60);
                    if (name.length >= 3) items.push({ name, quantity: Math.min(500, parseInt(m[1], 10) || 1), price: round2(parseAmt(m[3])) });
                    continue;
                }
                // Formato: "PANTALLA ... 2 80,00 160,00"
                m = line.match(/^(.+?)\s+(?!13\b|14\b|15\b)(\d{1,3})\s+(\d{1,3}[.,]\d{2})\s+(\d{1,3}[.,]\d{2})$/);
                if (m) {
                    const name = m[1].trim().slice(0, 60);
                    if (name.length >= 3) items.push({ name, quantity: Math.min(500, parseInt(m[2], 10) || 1), price: round2(parseAmt(m[3])) });
                }
            }
            if (!items.length) {
                for (const line of lines) {
                    if (/total|base imponible|^iva\b|subtotal|efectivo|cambio|tarjeta/i.test(line)) continue;
                    const m = line.match(/^(.{3,50}?)\s+(\d{1,3}[.,]\d{2})\s*€?$/);
                    if (m && /[A-Za-z]/.test(m[1])) items.push({ name: m[1].trim(), quantity: 1, price: round2(parseAmt(m[2])) });
                }
            }
            const topItems = items.slice(0, 25);
            const mayus = up;
            const techKeywords = ['PANTALLA','BATERIA','BATERÍA','CONECTOR','FLEX','OLED','LCD','CHASIS','REPUESTO','MODULO','MÓDULO'];
            let category = 'Compras/Material';
            if (techKeywords.some(k => mayus.includes(k))) category = 'Materia Prima';
            else if (/TRANSPORTE|GASOLINA|COMBUSTIBLE/i.test(mayus)) category = 'Transporte';
            else if (/ALQUILER/i.test(mayus)) category = 'Alquiler';
            else if (/HERRAMIENTA/i.test(mayus)) category = 'Herramientas';
            else if (/LUZ|AGUA|TELEFONO|TELÉFONO|INTERNET/i.test(mayus)) category = 'Suministros';

            const details = topItems.length ? topItems.map(it => `• ${it.name} x${it.quantity}: ${money(it.price)} €`).join('\n') : (provider + (date ? ' · ' + date : '') + (total ? ' · ' + money(total) + ' €' : ''));

            return { provider, cif, invoiceNumber, date, base: round2(base), iva: round2(iva), total: round2(total), details, suggestedCategory: category, items: topItems, rawText: raw };
        }
    }

    window.AiAssistant = new AiAssistant();
})();
