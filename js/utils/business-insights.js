/**
 * BusinessInsightsManager - Motor de Analítica Inteligente y Pronóstico de Compras
 * Equivalente a BusinessInsightsManager.kt en Android
 */
class BusinessInsightsManager {
    /**
     * Genera diagnósticos e insights del estado del taller.
     */
    static async generateInsights() {
        const [repairs, facturas, clients, products] = await Promise.all([
            db.getAllReparaciones(),
            db.getAllFacturas(),
            db.getAllClientes(),
            db.getAllProducts()
        ]);

        const insights = [];

        // 1. Eficiencia de reparación
        const completed = repairs.filter(r => r.estado === 'entregado' || r.estado === 'listo');
        if (completed.length > 0) {
            const times = completed.map(r => {
                const start = r.fecha_creacion || r.fechaEntrada || Date.now();
                const end = r.fechaEntrega || r.ultima_modificacion || Date.now();
                return Math.max(0, end - start);
            });
            const avgMs = times.reduce((a, b) => a + b, 0) / times.length;
            const avgDays = (avgMs / (1000 * 60 * 60 * 24)).toFixed(1);

            if (avgDays <= 2.5) {
                insights.push({
                    type: 'POSITIVE',
                    icon: '⚡',
                    title: 'Alta Eficiencia en Reparaciones',
                    description: `El tiempo promedio de reparación es de ${avgDays} días. ¡Excelente flujo de trabajo!`,
                    metric: `${avgDays} días`
                });
            } else if (avgDays > 5) {
                insights.push({
                    type: 'WARNING',
                    icon: '⚠️',
                    title: 'Posible Cuello de Botella',
                    description: `El tiempo promedio de reparación ha subido a ${avgDays} días. Revisa las órdenes retenidas.`,
                    metric: `${avgDays} días`
                });
            }
        }

        // 2. Retención de clientes
        const clientRepairCounts = {};
        repairs.forEach(r => {
            if (r.cliente_id) clientRepairCounts[r.cliente_id] = (clientRepairCounts[r.cliente_id] || 0) + 1;
        });
        const recurringClients = Object.values(clientRepairCounts).filter(count => count > 1).length;
        const totalClients = clients.length;
        if (totalClients > 0 && recurringClients > 0) {
            const pct = Math.round((recurringClients / totalClients) * 100);
            insights.push({
                type: 'POSITIVE',
                icon: '👥',
                title: 'Fidelización de Clientes',
                description: `El ${pct}% de tus clientes (${recurringClients}) han realizado más de un servicio en el taller.`,
                metric: `${pct}% fidelidad`
            });
        }

        // 3. Alerta de Stock Crítico
        const lowStockProducts = products.filter(p => (p.stock || 0) <= (p.stock_minimo || 2) && p.deleted !== 1);
        if (lowStockProducts.length > 0) {
            insights.push({
                type: 'WARNING',
                icon: '📦',
                title: 'Repuestos Bajo Stock Mínimo',
                description: `Hay ${lowStockProducts.length} productos o repuestos con existencias críticas.`,
                metric: `${lowStockProducts.length} ítems`
            });
        }

        // 4. Ticket promedio de facturación
        if (facturas.length > 0) {
            const validInvoices = facturas.filter(f => !f.deleted && !f.excluido_fiscal);
            if (validInvoices.length > 0) {
                const totalIncome = validInvoices.reduce((sum, f) => sum + (parseFloat(f.total) || 0), 0);
                const avgTicket = (totalIncome / validInvoices.length).toFixed(2);
                insights.push({
                    type: 'NEUTRAL',
                    icon: '💶',
                    title: 'Ticket Promedio por Factura',
                    description: `El valor promedio de facturación por cliente es de ${avgTicket} €.`,
                    metric: `${avgTicket} €`
                });
            }
        }

        return insights;
    }

    /**
     * Genera la lista de pronóstico de compras recomendada.
     */
    static async generatePurchaseForecast() {
        const [repairs, products, providers] = await Promise.all([
            db.getAllReparaciones(),
            db.getAllProducts(),
            db.getAllProveedores().catch(() => [])
        ]);
        const providerById = new Map((providers || []).map(pr => [String(pr.id), pr]));

        // Filtrar reparaciones activas (recibidas, diagnostico, en proceso, en reparacion)
        const activeRepairs = repairs.filter(r => 
            r.estado === 'recibido' || 
            r.estado === 'diagnostico' || 
            r.estado === 'en_proceso' || 
            r.estado === 'en_reparacion'
        );

        // Agrupar demanda de piezas necesarias
        const neededPartsMap = {};
        activeRepairs.forEach(r => {
            const items = r.items || r.piezas || [];
            items.forEach(item => {
                const name = (item.nombre || item.concepto || item.descripcion || '').trim().toLowerCase();
                if (name) {
                    neededPartsMap[name] = (neededPartsMap[name] || 0) + (parseInt(item.cantidad) || 1);
                }
            });
        });

        const forecastList = [];

        products.forEach(p => {
            if (p.deleted === 1) return;

            const stockActual = parseInt(p.stock) || 0;
            const stockMinimo = parseInt(p.stock_minimo) || 2;
            const nameLower = (p.nombre || '').trim().toLowerCase();
            const unidadesRequeridas = neededPartsMap[nameLower] || 0;

            // Si el stock actual es menor al stock mínimo o no cubre las reparaciones activas
            if (stockActual < stockMinimo || stockActual < unidadesRequeridas) {
                const deficitReparaciones = Math.max(0, unidadesRequeridas - stockActual);
                const deficitStockMinimo = Math.max(0, stockMinimo - stockActual);
                const sugerida = Math.max(deficitReparaciones + deficitStockMinimo, 1);
                const precioCoste = parseFloat(p.precio_compra || p.cost || p.precioCompra || 0);
                const provId = p.proveedor_id || p.proveedorId || '';
                const prov = provId ? providerById.get(String(provId)) : null;

                forecastList.push({
                    proveedorId: provId || null,
                    proveedorNombre: prov?.nombre || '',
                    proveedorTelefono: prov?.telefono || '',
                    productId: p.id,
                    nombre: p.nombre,
                    sku: p.sku || 'SIN-SKU',
                    categoria: p.category || p.categoria || 'General',
                    stockActual,
                    stockMinimo,
                    unidadesEnReparaciones: unidadesRequeridas,
                    cantidadSugerida: sugerida,
                    precioCoste,
                    costeTotalEstimado: (sugerida * precioCoste).toFixed(2)
                });
            }
        });

        // Ordenar por prioridad (mayor sugerida primero)
        forecastList.sort((a, b) => b.cantidadSugerida - a.cantidadSugerida);

        return forecastList;
    }
}

window.BusinessInsightsManager = BusinessInsightsManager;
