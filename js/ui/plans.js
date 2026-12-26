/**
 * PlansUI — Paridad con UserPlansScreen de Android (ReparApp Premium)
 * Muestra funcionalidades por categoría, planes, precios, pasos de activación y plan personalizado.
 */
class PlansUI {
    constructor() {
        this.overlay = null;
        this.showPlans = false;
        this.isAnnual = false;
        this.selectedPlanId = 'BASIC_2_1';
        this._expanded = new Set();
    }

    featureCategories() {
        return [
            {
                emoji: '🔧', title: 'Gestión de Reparaciones',
                items: [
                    ['📋', 'Órdenes de reparación completas', 'Crea, edita y gestiona tus reparaciones con estados personalizados'],
                    ['📷', 'Escáner de código QR e IMEI', 'Escanea códigos de barras e IMEI directamente con la cámara'],
                    ['🖼️', 'Fotos antes y después', 'Adjunta hasta 4 fotos por reparación como evidencia'],
                    ['✍️', 'Firma digital del cliente', 'Recoge la firma en pantalla con texto RGPD personalizable'],
                    ['🩺', 'Diagnóstico hardware visual', 'Checklist de 16 componentes para documentar el estado del dispositivo'],
                    ['🔗', 'Seguimiento online', 'Enlace público para que tu cliente vea el estado de su reparación en tiempo real'],
                    ['🛡️', 'Reclamaciones de garantía (RMA)', 'Gestiona averías en garantía con aprobación, rechazo, nueva reparación y PDF']
                ]
            },
            {
                emoji: '🧾', title: 'Facturación Profesional',
                items: [
                    ['🧮', 'Facturas con IVA e IRPF', 'Genera facturas profesionales con cálculo automático de impuestos por sucursal'],
                    ['📄', 'PDF y Share Sheet nativo', 'Genera y comparte facturas o presupuestos por WhatsApp/email en un toque'],
                    ['🔄', 'De presupuesto a factura', 'Convierte presupuestos en factura con un solo toque y deduce stock'],
                    ['📊', 'Gestor fiscal completo (303/130)', 'Modelo 303 y 130, IVA compensable, períodos trimestrales, balance y control de gastos'],
                    ['✅', 'VeriFactu y AEAT', 'Huella oficial AEAT, QR tributario, registro encadenado y envío automático con certificado'],
                    ['🏗️', 'Inmovilizado y amortizaciones', 'Controla bienes de inversión y su amortización anual deducible en IRPF']
                ]
            },
            {
                emoji: '🏪', title: 'TPV / Venta Rápida',
                items: [
                    ['🛒', 'Caja registradora', 'Venta directa de productos y servicios con carrito y descuentos'],
                    ['💰', 'Control de caja', 'Apertura, cierre, arqueo y registro de movimientos de efectivo'],
                    ['📷', 'Escáner OCR mágico', 'Digitaliza tickets y recibos de proveedores con la cámara'],
                    ['💳', 'Pagos flexibles y mixtos', 'Efectivo, tarjeta, transferencia y Bizum, combinables en una misma venta'],
                    ['↩️', 'Devoluciones y rectificativas', 'Devolución total o parcial con ajuste proporcional de caja, stock y factura'],
                    ['🗂️', 'Catálogo por categorías', 'Búsqueda rápida de productos y servicios con filtros por categoría y disponibilidad']
                ]
            },
            {
                emoji: '🖨️', title: 'Hardware e Impresoras',
                items: [
                    ['🧾', 'Impresión Universal ESC/POS', 'Soporte para impresoras de 58mm y 80mm'],
                    ['📶', 'Conectividad Total', 'Conexión de impresoras por Bluetooth, USB y Red/WiFi'],
                    ['🔤', 'Codificación Avanzada', 'Soporte completo para acentos y caracteres especiales'],
                    ['🗄️', 'Impresión Directa', 'Apertura automática de cajón y ticket al finalizar venta'],
                    ['🖨️', 'Impresora A4 para facturas', 'Perfil independiente de impresora para facturas y documentos en tamaño A4']
                ]
            },
            {
                emoji: '📦', title: 'Inventario y Stock',
                items: [
                    ['📦', 'Control de stock completo', 'Gestiona productos con precios de compra/venta, categorías y código de barras'],
                    ['⚠️', 'Alertas de stock bajo', 'Notificaciones automáticas cuando un producto llega al mínimo'],
                    ['📈', 'Movimientos de inventario', 'Registro de entradas, salidas, ajustes y consumo por reparación'],
                    ['🏢', 'Gestión de proveedores', 'Base de datos de proveedores con contacto, email y notas']
                ]
            },
            {
                emoji: '👥', title: 'Gestión de Clientes',
                items: [
                    ['👤', 'Base de datos de clientes', 'Fichas completas con DNI, teléfono, email e historial de reparaciones'],
                    ['🔍', 'Buscador universal', 'Busca clientes, reparaciones o IMEI desde una sola barra'],
                    ['💬', 'Notificaciones WhatsApp', 'Avisa a tus clientes cuando su reparación está lista con un mensaje personalizado']
                ]
            },
            {
                emoji: '🗓️', title: 'Agenda de Citas',
                items: [
                    ['📅', 'Agenda de citas', 'Gestiona las citas de tus clientes y conviértelas en reparación en un toque'],
                    ['🔄', 'Sincronización Google Calendar', 'Tus citas se reflejan automáticamente en tu calendario de Google']
                ]
            },
            {
                emoji: '☁️', title: 'Nube y Sincronización',
                items: [
                    ['🔄', 'Sincronización Dashboard', 'Sincroniza Reparaciones, Facturas y Clientes para trabajar en varios dispositivos a la vez'],
                    ['☁️', 'Copia en Google Drive', 'Copias automáticas cifradas en Google Drive, con restauración en un toque'],
                    ['📦', 'Exportación Modular', 'Descarga selectiva en ZIP/JSON de Facturas, Tickets contables e imágenes'],
                    ['📥', 'Importador universal CSV', 'Migra clientes, proveedores, inventario, facturas, reparaciones y más desde Excel/CSV'],
                    ['📱', 'Multi-dispositivo', 'Usa la app en móvil, tablet y ordenador a la vez con total fluidez']
                ]
            },
            {
                emoji: '🎨', title: 'Personalización Total',
                items: [
                    ['🎨', '8 temas de color', 'Monet, BlackWhite, NeonGreen, CyberBlue, IndustrialOrange, RoyalPurple, ToxicYellow, CiberPink'],
                    ['🔔', 'Tonos y alertas custom', 'Asocia audios propios para éxitos, ventas, escaneos y errores'],
                    ['🌙', 'Modo claro y oscuro', 'Adapta la interfaz a tu entorno de trabajo'],
                    ['🌐', '5 idiomas', 'Español, Inglés, Francés, Alemán, Portugués'],
                    ['🏷️', 'Tu marca, tu identidad', 'Logo personalizado, datos de empresa y moneda configurable']
                ]
            },
            {
                emoji: '📊', title: 'Dashboard Inteligente',
                items: [
                    ['💚', 'Salud financiera', 'Indicador en tiempo real de la rentabilidad de tu negocio'],
                    ['📈', 'Gráficas de tendencia', 'Visualiza la evolución de tus ingresos con gráficos interactivos'],
                    ['🏆', 'Rendimiento por técnico', 'Ranking de productividad para gestionar tu equipo'],
                    ['⏰', 'Recordatorios automáticos', 'Seguimiento post-reparación y vencimiento de garantías'],
                    ['🔧', 'Reparaciones más frecuentes', 'Identifica los fallos más comunes para anticiparte'],
                    ['🛍️', 'Productos más vendidos', 'Conoce tus artículos estrella y tu rotación de stock'],
                    ['🔮', 'Previsión de compras', 'Predicciones de reposición de stock según consumo y necesidades futuras'],
                    ['📑', 'Exportación a Excel y PDF', 'Descarga tus informes para tu gestor o para Hacienda']
                ]
            },
            {
                emoji: '🤖', title: 'Inteligencia Artificial',
                items: [
                    ['✨', 'Asistente IASISTENTE', 'Pregunta por tu negocio y crea clientes, reparaciones, citas, ventas y más con lenguaje natural'],
                    ['🧠', 'IA local y API opcional', 'Modelo local sin nube; opcionalmente conecta tu propia API de IA'],
                    ['🎙️', 'Dictado por voz híbrido', 'Whisper local o en nube para dictar clientes, reparaciones, cobros y comandos'],
                    ['🧑‍🔧', 'Copiloto técnico', 'Ayuda al diagnóstico, redacta informes y genera notificaciones inteligentes']
                ]
            }
        ];
    }

    plans() {
        return [
            {
                id: 'BASIC_1_1', title: 'Plan Individual', subtitle: 'Para técnicos autónomos',
                devices: 1, branches: 1, monthly: '9.90€', annual: '99€', recommended: false
            },
            {
                id: 'BASIC_2_1', title: 'Plan Pro', subtitle: 'Mostrador + técnico sincronizados',
                devices: 2, branches: 1, monthly: '19.90€', annual: '199€', recommended: true
            },
            {
                id: 'PREMIUM_4_2', title: 'Plan Business', subtitle: 'Para dos puntos de venta',
                devices: 4, branches: 2, monthly: '39.90€', annual: '399€', recommended: false
            },
            {
                id: 'ENTERPRISE_8_4', title: 'Plan Enterprise', subtitle: 'Franquicias y multi-tienda',
                devices: 8, branches: 4, monthly: '69.90€', annual: '699€', recommended: false
            }
        ];
    }

    // Enlaces de pago oficiales (copiados del flavor web de Android: PaymentManagerImpl.kt)
    paymentLinks() {
        return {
            BASIC_1_1: {
                monthly: 'https://www.paypal.com/ncp/payment/SYGEUP5VWJ38G',
                annual: 'https://www.paypal.com/ncp/payment/5TMA4UF7Q8PV4'
            },
            BASIC_2_1: {
                monthly: 'https://www.paypal.com/ncp/payment/KJZX4XFYN9GQ8',
                annual: 'https://www.paypal.com/ncp/payment/Q3S3HSCKVD422'
            },
            PREMIUM_4_2: {
                monthly: 'https://www.paypal.com/ncp/payment/JNPVSZ25XN5MC',
                annual: 'https://www.paypal.com/ncp/payment/EQPPZWJABTSZN'
            },
            ENTERPRISE_8_4: {
                monthly: 'https://www.paypal.com/ncp/payment/RQH4C3K2L35QQ',
                annual: 'https://www.paypal.com/ncp/payment/346BPGM7RPQ48'
            }
        };
    }

    getPaymentLink(planId, isAnnual) {
        const links = this.paymentLinks();
        const entry = links[planId];
        if (!entry) return '';
        return isAnnual ? entry.annual : entry.monthly;
    }

    planInfo(lic) {
        const isOwner = !!(lic && (lic.isOwner || lic.hwid === 'MASTER-BYPASS'));
        const isTrial = !!(window.licenseManager && !window.licenseManager.isLicensed && window.licenseManager.isInTrial);
        const toInt = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
        const maxDevices = isOwner ? 'Ilimitados' : toInt(lic?.maxDevices ?? lic?.max_dispositivos, 1);
        const maxBranches = isOwner ? 'Ilimitadas' : toInt(lic?.maxBranches ?? lic?.max_sucursales, 1);
        let planId = lic?.plan || lic?.planName || '';
        let planLabel = '';
        if (isOwner) {
            planId = 'OWNER';
            planLabel = 'Owner / Máster';
        } else if (isTrial || !lic) {
            planId = 'TRIAL';
            planLabel = 'Prueba 15 días';
        } else {
            const byId = {
                BASIC_1_1: 'Individual',
                BASIC_2_1: 'Pro',
                PREMIUM_4_2: 'Business',
                ENTERPRISE_8_4: 'Enterprise',
                CUSTOM: 'Personalizado'
            };
            if (byId[planId]) planLabel = byId[planId];
            else if (maxDevices === 1 && maxBranches === 1) { planId = 'BASIC_1_1'; planLabel = 'Individual'; }
            else if (maxDevices === 2 && maxBranches === 1) { planId = 'BASIC_2_1'; planLabel = 'Pro'; }
            else if (maxDevices === 4 && maxBranches === 2) { planId = 'PREMIUM_4_2'; planLabel = 'Business'; }
            else if (maxDevices === 8 && maxBranches === 4) { planId = 'ENTERPRISE_8_4'; planLabel = 'Enterprise'; }
            else { planId = 'CUSTOM'; planLabel = 'Personalizado'; }
        }
        const usedDevices = toInt(lic?.usedDevices ?? lic?.currentDevices, 1);
        return { isOwner, isTrial, planId, planLabel, maxDevices, maxBranches, usedDevices };
    }

    escapeHtml(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    async open() {
        this.showPlans = false;
        this._expanded.clear();
        const lic = window.licenseManager?.licenseData || null;
        const info = this.planInfo(lic);
        let branchCount = 1;
        try { branchCount = (await db.getAllSucursales()).length; } catch (_) {}

        this.overlay = document.createElement('div');
        this.overlay.className = 'modal-overlay active plans-modal';
        this.overlay.style.zIndex = '6000';
        this.overlay.innerHTML = `
            <div class="modal" style="max-width: 760px; width: 94vw; padding: 0; overflow: hidden;">
                <div class="modal-header" style="padding: 16px 20px;">
                    <h2 class="modal-title" style="margin: 0;">ReparApp Premium</h2>
                    <button type="button" class="modal-close" data-plans-close>✕</button>
                </div>
                <div class="modal-body" id="plans-modal-body" style="max-height: 78vh; overflow-y: auto; padding: 16px 20px 20px;"></div>
            </div>`;
        document.body.appendChild(this.overlay);

        this.overlay.querySelectorAll('[data-plans-close]').forEach(b => b.addEventListener('click', () => this.close()));
        this.overlay.addEventListener('click', (e) => { if (e.target === this.overlay) this.close(); });

        this.render(info, branchCount);
    }

    close() {
        if (this.overlay) {
            this.overlay.remove();
            this.overlay = null;
        }
    }

    render(info, branchCount) {
        const body = this.overlay?.querySelector('#plans-modal-body');
        if (!body) return;
        const prevScroll = body.scrollTop;
        const categories = this.featureCategories();
        const plans = this.plans();
        const esc = (v) => this.escapeHtml(v);

        const categoriesHtml = categories.map((cat, idx) => {
            const isOpen = this._expanded.has(idx);
            const itemsHtml = cat.items.map(([icon, title, desc]) => `
                <div class="plans-feature">
                    <div class="plans-feature-icon">${icon}</div>
                    <div>
                        <div class="plans-feature-title">${esc(title)}</div>
                        <div class="plans-feature-desc">${esc(desc)}</div>
                    </div>
                </div>`).join('');
            return `
                <div class="plans-category ${isOpen ? 'open' : ''}" data-cat="${idx}">
                    <div class="plans-category-header" data-plans-toggle="${idx}">
                        <span class="emoji">${cat.emoji}</span>
                        <div style="flex:1;">
                            <div class="title">${esc(cat.title)}</div>
                            <div class="count">${cat.items.length} funciones incluidas</div>
                        </div>
                        <span class="plans-category-arrow">${isOpen ? '▲' : '▼'}</span>
                    </div>
                    <div class="plans-category-body">${itemsHtml}</div>
                </div>`;
        }).join('');

        const selectedPlan = plans.find(p => p.id === this.selectedPlanId) || plans.find(p => p.recommended) || plans[0];
        this.selectedPlanId = selectedPlan.id;
        const planTabsHtml = plans.map(p => `
            <button type="button" class="plans-tab ${p.id === selectedPlan.id ? 'active' : ''}" data-plan-select="${p.id}">
                <span class="plans-tab-name">${esc(p.title)}</span>
                ${p.recommended ? '<span class="plans-tab-rec">RECOMENDADO</span>' : ''}
            </button>`).join('');
        const planDetailHtml = `
            <div class="plans-card plans-detail ${selectedPlan.recommended ? 'recommended' : ''}">
                ${selectedPlan.recommended ? '<div class="rec">RECOMENDADO</div>' : ''}
                <div class="plans-card-title"><span class="plans-dot"></span>${esc(selectedPlan.title)}</div>
                <div class="plans-card-sub">${esc(selectedPlan.subtitle)}</div>
                <div class="plans-price-row plans-detail-price-row">
                    <span class="plans-price">${this.isAnnual ? selectedPlan.annual : selectedPlan.monthly}</span>
                    <span class="plans-period">${this.isAnnual ? '/año' : '/mes'}</span>
                </div>
                <div class="plans-scale">
                    <div class="plans-scale-item">
                        <div class="num">${selectedPlan.devices}</div>
                        <div class="lbl">${selectedPlan.devices === 1 ? 'Dispositivo' : 'Dispositivos'}</div>
                    </div>
                    <div class="plans-scale-sep"></div>
                    <div class="plans-scale-item">
                        <div class="num">${selectedPlan.branches}</div>
                        <div class="lbl">${selectedPlan.branches === 1 ? 'Sucursal' : 'Sucursales'}</div>
                    </div>
                </div>
                <div class="plans-allfeatures">✅ ✨ SIN LIMITACIONES</div>
                <button type="button" class="btn btn-primary plans-start-btn" data-plan-id="${selectedPlan.id}">Empezar ahora</button>
            </div>`;

        const customBody = encodeURIComponent(
            'Hola equipo de ReparApp Premium,\n\nEstoy interesado en un Plan Personalizado. Mi negocio requiere:\n' +
            '- Número de dispositivos:\n- Número de sucursales:\n\nDatos de contacto:\n- Nombre:\n- Teléfono:\n\nMuchas gracias.'
        );
        const customSubject = encodeURIComponent('Consulta Plan Personalizado - ReparApp Premium');

        body.innerHTML = `
            <div class="plans-hero">
                <h2>Todo lo que necesitas<br>para tu taller</h2>
                <p>Gestión integral de reparaciones, facturación,<br>inventario y mucho más.</p>
                <span class="plans-badge">✨ SIN LIMITACIONES</span>
            </div>

            <div class="plans-current">
                <div><strong>Plan actual:</strong> <span style="color:var(--cyber-cyan); font-weight:800;">${esc(info.planLabel)}</span>${info.planId && info.planId !== 'TRIAL' ? ` <span style="color:var(--text-secondary); font-size:0.78rem;">(${esc(info.planId)})</span>` : ''}</div>
                <div class="plans-current-usage">
                    <span>💻 Equipos: <b>${info.usedDevices} / ${esc(info.maxDevices)}</b></span>
                    <span>🏪 Sucursales: <b>${branchCount} / ${esc(info.maxBranches)}</b></span>
                </div>
            </div>

            <div id="plans-categories">${categoriesHtml}</div>

            <button type="button" class="btn btn-primary plans-cta" id="plans-toggle-danger">
                VER PLANES
            </button>

            <div id="plans-section" style="display:none; margin-top:16px;">
                <p class="plans-footer-text">Mismo software. Mismas funciones.<br>Solo cambia la escala.</p>

                <div class="plans-steps">
                    <div class="plans-steps-title">ℹ️ Pasos para Activar tu Cuenta Pro</div>
                    <div class="plans-step">
                        <strong>1. Pago Seguro</strong>
                        <span>Selecciona tu plan preferido y completa el pago en la pasarela segura de PayPal.</span>
                    </div>
                    <div class="plans-step">
                        <strong>2. Envía tus Datos</strong>
                        <span>Envía un email a reparappremium@gmail.com con tu correo y el justificante de pago.</span>
                    </div>
                    <div class="plans-step">
                        <strong>3. Recibe tu Clave</strong>
                        <span>Te enviaremos tu clave de licencia Pro por correo. Introdúcela en la app para activarla.</span>
                    </div>
                </div>

                <div class="plans-billing-row">
                    <span class="${!this.isAnnual ? 'active' : ''}">Mensual</span>
                    <button type="button" id="plans-billing-toggle" class="plans-switch ${this.isAnnual ? 'on' : ''}" role="switch" aria-checked="${this.isAnnual}"><span></span></button>
                    <span class="${this.isAnnual ? 'active' : ''}">Anual (-20%)</span>
                </div>

                <div class="plans-tabs">${planTabsHtml}</div>
                ${planDetailHtml}

                <div class="plans-custom-inline">
                    <span>¿Necesitas más de 8 dispositivos o 4 sucursales? Diseñamos una solución exclusiva con soporte prioritario.</span>
                    <button type="button" class="plans-link-btn" id="plans-custom-btn">Plan Personalizado</button>
                </div>

                <p class="plans-disclaimer">* Acceso total al software SIN LIMITACIONES.<br>Solo varía el número de dispositivos y sucursales.<br>* Precios con actualizaciones gratuitas incluidas.</p>
            </div>`;

        // Expandir/colapsar categorías
        body.querySelectorAll('[data-plans-toggle]').forEach(el => {
            el.addEventListener('click', () => {
                const idx = Number(el.dataset.plansToggle);
                if (this._expanded.has(idx)) this._expanded.delete(idx);
                else this._expanded.add(idx);
                this.render(info, branchCount);
            });
        });

        // Mostrar/ocultar sección de planes
        const togglePlans = () => {
            this.showPlans = !this.showPlans;
            this.render(info, branchCount);
        };
        body.querySelector('#plans-toggle-danger')?.addEventListener('click', togglePlans);
        const section = body.querySelector('#plans-section');
        const toggleBtn = body.querySelector('#plans-toggle-danger');
        if (section) section.style.display = this.showPlans ? 'block' : 'none';
        if (toggleBtn) toggleBtn.textContent = this.showPlans ? 'OCULTAR PLANES' : 'VER PLANES';

        // Selector de plan (4 tarjetas → una sola ventana grande de detalle)
        body.querySelectorAll('[data-plan-select]').forEach(el => {
            el.addEventListener('click', () => {
                this.selectedPlanId = el.dataset.planSelect;
                this.render(info, branchCount);
            });
        });

        // Mensual / Anual
        body.querySelector('#plans-billing-toggle')?.addEventListener('click', () => {
            this.isAnnual = !this.isAnnual;
            this.render(info, branchCount);
        });

        // Empezar ahora → enlace de pago PayPal del plan y ciclo seleccionados
        body.querySelectorAll('[data-plan-id]').forEach(btn => {
            btn.addEventListener('click', () => {
                const plan = this.plans().find(p => p.id === btn.dataset.planId);
                if (!plan) return;
                const payUrl = this.getPaymentLink(plan.id, this.isAnnual);
                if (payUrl) {
                    try {
                        if (window.api?.openExternal) window.api.openExternal(payUrl);
                        else window.open(payUrl, '_blank');
                    } catch (_) { /* noop */ }
                    if (window.app?.showToast) app.showToast('Abriendo pago de ' + plan.title + ' (' + (this.isAnnual ? 'anual' : 'mensual') + ')...', 'info');
                    return;
                }
                openEmailFallback();
            });
        });

        function openEmailFallback() {
            const subject = encodeURIComponent('Contratar plan - ReparApp Premium');
            const bodyMsg = encodeURIComponent('Hola equipo de ReparApp Premium,\n\nQuiero contratar un plan.\n');
            const url = `mailto:reparapppremium@gmail.com?subject=${subject}&body=${bodyMsg}`;
            try {
                if (window.api?.openExternal) window.api.openExternal(url);
                else window.location.href = url;
            } catch (_) { /* noop */ }
        }

        // Plan personalizado
        body.querySelector('#plans-custom-btn')?.addEventListener('click', () => {
            const url = `mailto:reparapppremium@gmail.com?subject=${customSubject}&body=${customBody}`;
            try {
                if (window.api?.openExternal) window.api.openExternal(url);
                else window.location.href = url;
            } catch (_) { /* noop */ }
        });
        body.scrollTop = prevScroll;
    }
}

window.plansUI = new PlansUI();
