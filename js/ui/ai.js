/**
 * AiUI — Interfaz de IA en Windows:
 *  - IASISTENTE (chat, chips, comandos con confirmación, LLM opcional, TTS/voz)
 *  - Escáner de tickets/facturas (Tesseract.js OCR dinámico + parser AiInvoiceExtractor)
 *  - Copiloto Técnico dentro del modal de reparación (soluciones históricas + redactar informe)
 */
class AiUI {
    constructor() {
        this.tab = 'assistant';
        this.messages = [];
        this.history = [];
        this.busy = false;
        this.ttsEnabled = false;
        this.recognition = null;
        this.lastReceipt = null;
        this.scanImageDataUrl = null;
        this._listening = false;
        this._editingField = null;
    }

    esc(v) {
        return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
    }

    _simplifyTrackingUrls(text) {
        const s = String(text == null ? '' : text);
        return s.replace(/https?:\/\/[^\s<>"']+/g, (rawUrl) => {
            if (!/track(?:ing)?\.html/i.test(rawUrl)) return rawUrl;
            try {
                if (window.TrackingLink && typeof window.TrackingLink.simplify === 'function') {
                    return window.TrackingLink.simplify(rawUrl);
                }
                const u = new URL(rawUrl);
                u.searchParams.delete('u');
                u.searchParams.delete('k');
                return u.toString();
            } catch (_) {
                return rawUrl.replace(/([?&])(?:u|k)=[^&\s]*/gi, '$1').replace(/[?&]+$/, '');
            }
        });
    }

    toast(msg, type = 'info') {
        if (window.app && window.app.showToast) window.app.showToast(msg, type);
    }

    init() {
        if (this._inited) return;
        this._inited = true;
    }

    async render() {
        const container = document.getElementById('view-ia');
        if (!container) return;
        const isA = this.tab === 'assistant';
        container.innerHTML = `
            <header class="content-header" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <h1 class="page-title">🤖 Inteligencia Artificial</h1>
                <div style="display:flex;gap:8px;">
                    <button type="button" class="btn btn-sm ${isA ? 'btn-primary' : 'btn-secondary'}" id="ai-tab-assistant">💬 IASISTENTE</button>
                    <button type="button" class="btn btn-sm ${!isA ? 'btn-primary' : 'btn-secondary'}" id="ai-tab-scanner">📷 Escáner de Tickets</button>
                </div>
            </header>
            <div class="content-body" style="padding:10px; height:calc(100% - 62px); overflow:hidden;">
                ${isA ? this._renderAssistantPane() : this._renderScannerPane()}
            </div>`;
        document.getElementById('ai-tab-assistant')?.addEventListener('click', () => { this.tab = 'assistant'; this.render(); });
        document.getElementById('ai-tab-scanner')?.addEventListener('click', () => { this.tab = 'scanner'; this.render(); });
        if (isA) this._bindAssistant(); else this._bindScanner();
    }

    // ═══════════════════════ IASISTENTE ═══════════════════════
    _renderAssistantPane() {
        const chips = [
            ['ventas','💰 Ventas'],['stock','📦 Stock bajo'],['pendientes','🔧 Pendientes'],['listas','✅ Listas'],
            ['caja','🧾 Caja'],['repuestos','🧩 Repuestos'],['pedidos','🚚 Pedidos'],['garantias','🛡️ Garantías'],
            ['recordatorios','⏰ Recordatorios'],['iva','📊 IVA'],['briefing','☀️ Briefing'],['sugerencias','💡 Sugerencias'],['migrar','📥 Migrar CSV']
        ];
        return `
            <div style="display:flex;flex-direction:column;height:100%;max-width:1100px;margin:0 auto;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:16px;overflow:hidden;box-shadow:0 8px 28px rgba(0,0,0,0.18);">
                <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid var(--border-color);background:var(--card-bg);gap:8px;">
                    <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                        <span style="font-size:1.15rem;">🤖</span>
                        <div style="min-width:0;">
                            <div style="font-weight:700;font-size:1.05rem;color:var(--text-primary);line-height:1.15;">IASISTENTE</div>
                            <div style="font-size:0.80rem;color:var(--text-muted);">Asistente del taller</div>
                        </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:4px;">
                        <button type="button" class="btn btn-secondary btn-sm" id="ai-tts-toggle" title="Leer respuestas en voz alta" style="padding:4px 8px;font-size:0.88rem;">${this.ttsEnabled ? '🔊' : '🔇'}</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="ai-open-help" title="Ayuda" style="padding:4px 8px;font-size:0.88rem;">❓</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="ai-clear-chat" title="Nueva conversación" style="padding:4px 8px;font-size:0.88rem;">🆕</button>
                    </div>
                </div>
                <div id="ai-chat-messages" style="flex:1;overflow-y:auto;padding:14px 12px;display:flex;flex-direction:column;gap:8px;background:var(--bg-primary);"></div>
                <div id="ai-chat-chips" style="display:flex;gap:6px;overflow-x:auto;white-space:nowrap;padding:7px 10px;border-top:1px solid var(--border-color);background:var(--card-bg);scrollbar-width:none;">
                    ${chips.map(([k,label]) => `<button type="button" class="btn btn-secondary btn-sm ai-chip" data-ai-chip="${k}" style="flex:0 0 auto;font-size:0.84rem;padding:5px 11px;border-radius:999px;">${label}</button>`).join('')}
                </div>
                <div style="display:flex;gap:6px;padding:8px 10px;border-top:1px solid var(--border-color);align-items:flex-end;background:var(--card-bg);">
                    <button type="button" class="btn btn-secondary btn-sm" id="ai-plus-btn" title="Escanear ticket/factura" style="border-radius:999px;padding:6px 10px;">＋</button>
                    <textarea id="ai-chat-input" class="form-input" rows="1" placeholder="Escribe un mensaje…" style="flex:1;resize:none;min-height:38px;max-height:110px;border-radius:20px;padding:8px 12px;font-size:1.04rem;"></textarea>
                    <button type="button" class="btn btn-secondary btn-sm" id="ai-mic-btn" title="Dictar por voz" style="border-radius:999px;padding:6px 10px;">🎤</button>
                    <button type="button" class="btn btn-primary btn-sm" id="ai-send-btn" style="border-radius:999px;padding:8px 14px;">➤</button>
                </div>
            </div>`;
    }

    _bindAssistant() {
        const box = document.getElementById('ai-chat-messages');
        if (box) this._renderMessages();
        document.getElementById('ai-tts-toggle')?.addEventListener('click', (e) => { this.ttsEnabled = !this.ttsEnabled; if (e.currentTarget) e.currentTarget.textContent = this.ttsEnabled ? '🔊' : '🔇'; });
        document.getElementById('ai-clear-chat')?.addEventListener('click', () => {
            this.messages = []; this.history = []; this._renderMessages();
        });
        document.getElementById('ai-open-help')?.addEventListener('click', () => this._handleUserText('ayuda'));
        document.getElementById('ai-plus-btn')?.addEventListener('click', () => { this.tab = 'scanner'; this.render(); });
        const input = document.getElementById('ai-chat-input');
        const send = () => {
            const text = (input?.value || '').trim();
            if (!text || this.busy) return;
            if (input) { input.value = ''; input.style.height = 'auto'; }
            this._handleUserText(text);
        };
        document.getElementById('ai-send-btn')?.addEventListener('click', send);
        input?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
        });
        input?.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(110, input.scrollHeight) + 'px'; });
        document.querySelectorAll('[data-ai-chip]').forEach(btn => {
            btn.addEventListener('click', () => this._sendChip(btn.dataset.aiChip));
        });
        document.getElementById('ai-mic-btn')?.addEventListener('click', () => this._startVoice());
    }

    _renderMessages() {
        const box = document.getElementById('ai-chat-messages');
        if (!box) return;
        if (this.messages.length === 0) {
            box.innerHTML = `<div style="margin:auto;max-width:460px;text-align:center;color:var(--text-muted);font-size:0.98rem;line-height:1.55;padding:24px 12px;">
                <div style="font-size:2rem;margin-bottom:6px;">🤖</div>
                <div style="font-weight:600;color:var(--text-primary);margin-bottom:4px;">¿En qué te ayudo?</div>
                <div>Escribe o dicta una pregunta, un comando o pídeme migrar un CSV.</div>
            </div>`;
            return;
        }
        box.innerHTML = this.messages.map((m, idx) => {
            if (m.role === 'user') {
                return `<div style="align-self:flex-end;max-width:78%;background:var(--primary,#2563eb);color:#fff;padding:7px 12px;border-radius:16px 16px 4px 16px;white-space:pre-wrap;font-size:1.12rem;line-height:1.48;word-break:break-word;">${this.esc(this._simplifyTrackingUrls(m.text))}</div>`;
            }
            if (m.pending) {
                const preview = m.action ? this._renderActionPreview(m.action, idx) : '';
                return `<div style="align-self:flex-start;width:${m.action ? '46%' : 'auto'};max-width:${m.action ? '460px' : '84%'};min-width:${m.action ? '300px' : '0'};box-sizing:border-box;background:var(--card-bg);border:1px solid var(--border-color);padding:8px 11px;border-radius:16px 16px 16px 4px;font-size:1.06rem;line-height:1.45;">
                    <div style="white-space:pre-wrap;">${this.esc(this._simplifyTrackingUrls(m.text))}</div>
                    ${preview}
                    ${m.action ? `<div style="margin-top:8px;display:flex;gap:6px;">
                        <button type="button" class="btn btn-primary btn-sm" data-ai-confirm="${idx}">✅ Confirmar</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-ai-cancel="${idx}">Cancelar</button>
                    </div>` : ''}
                </div>`;
            }
            return `<div style="align-self:flex-start;max-width:84%;background:var(--card-bg);border:1px solid var(--border-color);padding:7px 12px;border-radius:16px 16px 16px 4px;white-space:pre-wrap;font-size:1.12rem;line-height:1.5;word-break:break-word;">${this.esc(this._simplifyTrackingUrls(m.text))}</div>`;
        }).join('');
        box.querySelectorAll('[data-ai-confirm]').forEach(btn => btn.addEventListener('click', () => this._confirmAction(parseInt(btn.dataset.aiConfirm, 10))));
        box.querySelectorAll('[data-ai-cancel]').forEach(btn => btn.addEventListener('click', () => this._cancelAction(parseInt(btn.dataset.aiCancel, 10))));
        box.querySelectorAll('[data-ai-field-edit]').forEach(btn => btn.addEventListener('click', (e) => {
            e.preventDefault();
            const idx = parseInt(btn.dataset.aiFieldEdit, 10);
            const key = btn.dataset.aiFieldKey;
            this._editingField = { idx, key };
            this._renderMessages();
            const inp = document.getElementById('ai-field-input');
            if (inp) { inp.focus(); if (inp.select) inp.select(); }
        }));
        box.querySelectorAll('[data-ai-field-cancel]').forEach(btn => btn.addEventListener('click', (e) => {
            e.preventDefault();
            this._editingField = null;
            this._renderMessages();
        }));
        box.querySelectorAll('[data-ai-field-save]').forEach(btn => btn.addEventListener('click', async (e) => {
            e.preventDefault();
            await this._saveFieldEdit(parseInt(btn.dataset.aiFieldSave, 10), btn.dataset.aiFieldKey);
        }));
        box.querySelectorAll('[data-ai-check]').forEach(chk => chk.addEventListener('change', () => {
            this._toggleChecklistField(parseInt(chk.dataset.aiCheck, 10), chk.dataset.aiFieldKey, chk.checked);
        }));
        const editInput = document.getElementById('ai-field-input');
        if (editInput) {
            editInput.addEventListener('keydown', async (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    const st = this._editingField;
                    if (st) await this._saveFieldEdit(st.idx, st.key);
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    this._editingField = null;
                    this._renderMessages();
                }
            });
        }
        box.scrollTop = box.scrollHeight;
    }

    _fmtMoney(v) {
        const n = Number(v);
        if (!Number.isFinite(n)) return '—';
        return n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
    }

    _fmtDateTime(ms) {
        const d = new Date(Number(ms));
        if (!Number.isFinite(d.getTime())) return '—';
        return d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    _toLocalInput(ms) {
        const d = new Date(Number(ms));
        if (!Number.isFinite(d.getTime())) return '';
        const pad = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    _previewFields(action) {
        const a = action || {};
        const p = a.payload || {};
        const fields = [];
        const text = (key, label, val, opts = {}) => ({
            key, label, type: 'text', value: val ?? '',
            display: (val == null || val === '') ? '—' : String(val),
            editValue: (val == null) ? '' : String(val), ...opts
        });
        const numberField = (key, label, val, opts = {}) => ({
            key, label, type: 'number', value: val ?? '',
            display: (val == null || val === '') ? '—' : (opts.money ? this._fmtMoney(val) : `${val}${opts.suffix || ''}`),
            editValue: (val == null) ? '' : String(val), ...opts
        });
        const select = (key, label, val, options, opts = {}) => {
            const found = options.find(o => String(o.value) === String(val));
            return { key, label, type: 'select', value: val ?? '', display: found ? found.label : ((val == null || val === '') ? '—' : String(val)), editValue: val == null ? '' : String(val), options, ...opts };
        };
        const clientField = (val) => text('cliente', 'Cliente', val || '—', { allowClient: true });
        const checklistLabels = [
            ['screen', 'Pantalla'], ['touch', 'Táctil'], ['speaker', 'Altavoz'], ['mic', 'Micrófono'],
            ['buttons', 'Botones'], ['back_camera', 'Cámara trasera'], ['front_camera', 'Cámara frontal'],
            ['wifi', 'WiFi'], ['bluetooth', 'Bluetooth'], ['battery', 'Batería'],
            ['charging_port', 'Puerto de carga'], ['earpiece', 'Auricular'], ['vibration', 'Vibración'],
            ['flash', 'Flash / Linterna'], ['sensors', 'Sensores'], ['back_cover', 'Tapa trasera']
        ];

        if (a.type === 'create_client') {
            fields.push(
                text('nombre', 'Nombre', p.nombre), text('apellidos', 'Apellidos', p.apellidos),
                text('telefono', 'Teléfono', p.telefono), text('dni', 'DNI / NIF', p.dni),
                text('email', 'Email', p.email), text('tipoVia', 'Tipo de vía', p.tipoVia || p.tipo_via || ''),
                text('direccion', 'Dirección', p.direccion), text('cp', 'Código postal', p.cp),
                text('notas', 'Notas', p.notas)
            );
            return fields;
        }
        if (a.type === 'create_repair') {
            const cli = p.clienteNombre || '';
            fields.push(
                clientField(cli),
                select('tipoDispositivo', 'Tipo de dispositivo', p.tipoDispositivo || p.dispositivo || 'movil', [
                    { value: 'movil', label: 'Móvil' }, { value: 'tablet', label: 'Tablet' },
                    { value: 'ordenador', label: 'Ordenador / Portátil' }, { value: 'consola', label: 'Consola' }
                ]),
                text('marca', 'Marca', p.marca), text('modelo', 'Modelo', p.modelo),
                text('problema', 'Problema / avería', p.problema), text('color', 'Color', p.color),
                text('imei', 'IMEI / Nº serie', p.imei), text('contrasena', 'Contraseña / PIN / Patrón', p.contrasena),
                numberField('garantiaMeses', 'Garantía', p.garantiaMeses, { suffix: ' meses', integer: true }),
                numberField('precioTotal', 'Precio total', p.precioTotal, { money: true }),
                numberField('presupuestoMaximo', 'Presupuesto máximo autorizado', p.presupuestoMaximo, { money: true }),
                text('accesorios', 'Accesorios entregados', Array.isArray(p.accesorios) ? p.accesorios.join(', ') : (p.accesorios || ''), { isList: true }),
                { section: '🔧 Checklist de recepción' }
            );
            const chk = (p.checklist && typeof p.checklist === 'object') ? p.checklist : {};
            for (const [ck, label] of checklistLabels) {
                const has = Object.prototype.hasOwnProperty.call(chk, ck);
                const val = has ? String(!!chk[ck]) : '';
                fields.push(select(`checklist.${ck}`, label, val, [
                    { value: '', label: 'Sin revisar' }, { value: 'true', label: '✅ OK' }, { value: 'false', label: '❌ FALLA' }
                ]));
            }
            fields.push(text('telefono', 'Teléfono de contacto', p.telefono), text('notas', 'Notas', p.notas));
            return fields;
        }
        if (a.type === 'create_invoice' || a.type === 'create_budget') {
            const esFactura = a.type === 'create_invoice';
            fields.push(
                clientField(p.clienteNombre || ''),
                text('numero', esFactura ? 'Número de factura' : 'Número de presupuesto', p.numero),
                text('concepto', 'Concepto', p.concepto || (p.lineas && p.lineas[0] && (p.lineas[0].descripcion || p.lineas[0].concepto)) || ''),
                numberField('base', 'Base imponible', p.base, { money: true }),
                numberField('porcentajeIVA', '% IVA', p.porcentajeIVA ?? 21, { suffix: ' %' }),
                numberField('iva', 'IVA', p.iva, { money: true }),
                numberField('total', 'Total', p.total, { money: true }),
                text('notas', 'Notas', p.notas)
            );
            return fields;
        }
        if (a.type === 'create_appointment') {
            fields.push(
                clientField(p.clienteNombre || ''),
                { key: 'inicio', label: 'Fecha y hora', type: 'datetime-local', value: p.inicio, display: this._fmtDateTime(p.inicio), editValue: this._toLocalInput(p.inicio) },
                numberField('duracionMinutos', 'Duración', p.duracionMinutos ?? 60, { suffix: ' min', integer: true }),
                text('servicio', 'Servicio', p.servicio)
            );
            return fields;
        }
        if (a.type === 'caja_operacion') {
            fields.push(
                select('accion', 'Operación', p.accion, [
                    { value: 'abrir', label: 'Abrir caja' }, { value: 'cerrar', label: 'Cerrar caja' },
                    { value: 'retirar', label: 'Retirar de caja' }, { value: 'ingresar', label: 'Ingresar en caja' }
                ]),
                numberField('importe', 'Importe', p.importe, { money: true })
            );
            return fields;
        }
        if (a.type === 'stock_add') {
            fields.push(
                text('productoNombre', 'Artículo', p.productoNombre || '', { readonly: true }),
                numberField('cantidad', 'Cantidad a sumar', p.cantidad, { integer: true })
            );
            return fields;
        }
        if (a.type === 'product_create') {
            fields.push(
                text('nombre', 'Nombre del artículo', p.nombre),
                numberField('coste', 'Coste', p.coste, { money: true }),
                numberField('venta', 'Precio de venta', p.venta, { money: true }),
                numberField('stock', 'Stock inicial', p.stock, { integer: true }),
                numberField('stockMinimo', 'Stock mínimo', p.stockMinimo, { integer: true })
            );
            return fields;
        }
        if (a.type === 'assign_piece') {
            fields.push(
                text('piezaNombre', 'Pieza', p.piezaNombre || '', { readonly: true }),
                text('reparacionNombre', 'Reparación', p.reparacionNombre || '', { readonly: true }),
                numberField('cantidad', 'Cantidad', p.cantidad, { integer: true })
            );
            return fields;
        }
        if (a.type === 'checkout_sale') {
            const items = Array.isArray(p.items) ? p.items : [];
            fields.push(
                text('items', 'Artículos', items.map(it => `${it.cantidad || 1} × ${it.nombre || 'Artículo'} (${this._fmtMoney(it.precio)})`).join('\n'), { readonly: true }),
                select('metodo', 'Método de pago', p.metodo || 'EFECTIVO', [
                    { value: 'EFECTIVO', label: 'Efectivo' }, { value: 'TARJETA', label: 'Tarjeta' },
                    { value: 'BIZUM', label: 'Bizum' }, { value: 'TRANSFERENCIA', label: 'Transferencia' }
                ]),
                numberField('total', 'Total', p.total, { money: true, readonly: true })
            );
            return fields;
        }
        if (a.type === 'edit_repair_price') {
            fields.push(
                text('equipoNombre', 'Reparación', p.equipoNombre || '', { readonly: true }),
                numberField('precio', 'Nuevo precio', p.precio, { money: true })
            );
            return fields;
        }
        if (a.type === 'edit_repair_note') {
            fields.push(
                text('equipoNombre', 'Reparación', p.equipoNombre || '', { readonly: true }),
                text('texto', 'Nota', p.texto)
            );
            return fields;
        }
        if (a.type === 'edit_client_contact') {
            fields.push(
                clientField(p.clienteNombre || ''),
                select('campo', 'Campo a cambiar', p.campo || 'telefono', [
                    { value: 'telefono', label: 'Teléfono' }, { value: 'email', label: 'Email' }
                ]),
                text('valor', 'Nuevo valor', p.valor)
            );
            return fields;
        }
        if (a.type === 'create_reminder') {
            fields.push(
                text('message', 'Recordatorio', p.message),
                { key: 'triggerDate', label: 'Fecha y hora', type: 'datetime-local', value: p.triggerDate, display: this._fmtDateTime(p.triggerDate), editValue: this._toLocalInput(p.triggerDate) },
                text('phone', 'Teléfono', p.phone || '')
            );
            return fields;
        }
        if (a.type === 'whatsapp') {
            fields.push(
                text('clienteNombre', 'Cliente', p.clienteNombre || '', { readonly: true }),
                text('phone', 'Teléfono', p.phone),
                text('message', 'Mensaje', p.message)
            );
            return fields;
        }
        if (a.type === 'change_status') {
            fields.push(
                text('equipoNombre', 'Reparación', p.equipoNombre || '', { readonly: true }),
                select('estado', 'Nuevo estado', p.estado, [
                    { value: 'recibido', label: 'Recibido' }, { value: 'diagnostico', label: 'Diagnóstico' },
                    { value: 'en_proceso', label: 'En proceso' }, { value: 'reparando', label: 'Reparando' },
                    { value: 'listo', label: 'Listo' }, { value: 'entregado', label: 'Entregado' },
                    { value: 'garantia', label: 'Garantía' }, { value: 'cancelado', label: 'Cancelado' }
                ])
            );
            return fields;
        }
        return fields;
    }

    _renderActionPreview(action, idx) {
        const fields = this._previewFields(action);
        if (!fields || !fields.length) return '';
        const isEditing = (f) => this._editingField && this._editingField.idx === idx && this._editingField.key === f.key;
        const renderEditor = (f, extra = '') => {
            let editor;
            if (f.type === 'select') {
                editor = `<select id="ai-field-input" class="form-input" style="padding:5px 7px;font-size:0.95rem;min-width:90px;flex:1;">${(f.options || []).map(o => `<option value="${this.esc(String(o.value))}" ${String(f.value ?? '') === String(o.value) ? 'selected' : ''}>${this.esc(o.label)}</option>`).join('')}</select>`;
            } else {
                const inputType = f.type === 'number' ? 'number' : (f.type === 'datetime-local' ? 'datetime-local' : 'text');
                editor = `<input id="ai-field-input" class="form-input" type="${inputType}" ${f.type === 'number' ? 'step="any"' : ''} value="${this.esc(f.editValue ?? '')}" style="padding:5px 7px;font-size:0.95rem;min-width:90px;flex:1;" />`;
            }
            return `<div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;background:var(--bg-secondary,rgba(127,127,127,.08));border:1px solid var(--primary,#2563eb);border-radius:6px;padding:3px 5px;${extra}">
                <span style="font-size:0.84rem;color:var(--text-muted);min-width:104px;flex:0 0 104px;">${this.esc(f.label)}</span>
                ${editor}
                <button type="button" class="btn btn-primary btn-sm" data-ai-field-save="${idx}" data-ai-field-key="${this.esc(f.key)}" title="Guardar cambio" style="padding:2px 7px;font-size:0.82rem;">✓</button>
                <button type="button" class="btn btn-secondary btn-sm" data-ai-field-cancel="${idx}" title="Cancelar edición" style="padding:2px 7px;font-size:0.82rem;">✕</button>
            </div>`;
        };
        const renderRow = (f) => {
            if (isEditing(f)) return renderEditor(f);
            const valTxt = (f.display == null || f.display === '') ? '—' : String(f.display);
            const empty = valTxt === '—';
            return `<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:5px;background:var(--bg-secondary,rgba(127,127,127,.05));border:1px solid var(--border-color);border-radius:6px;padding:2px 5px;">
                <div style="display:flex;align-items:baseline;gap:5px;min-width:0;flex:1;overflow-wrap:anywhere;">
                    <span style="font-size:0.84rem;color:var(--text-muted);min-width:120px;flex:0 0 120px;line-height:1.25;">${this.esc(f.label)}</span>
                    <span style="font-size:0.98rem;color:${empty ? 'var(--text-muted)' : 'var(--text-primary)'};line-height:1.35;word-break:break-word;white-space:pre-wrap;">${this.esc(this._simplifyTrackingUrls(valTxt))}</span>
                </div>
                ${f.readonly ? '' : `<button type="button" class="btn btn-secondary btn-sm" data-ai-field-edit="${idx}" data-ai-field-key="${this.esc(f.key)}" title="Editar ${this.esc(f.label)}" style="padding:3px 6px;font-size:0.78rem;line-height:1;flex:0 0 auto;">✏️</button>`}
            </div>`;
        };
        const renderChecklistGrid = (items) => {
            const cells = items.map(f => {
                if (isEditing(f)) return renderEditor(f, 'grid-column:1 / -1;');
                const valTxt = (f.display == null || f.display === '') ? '—' : String(f.display);
                const empty = valTxt === '—';
                const color = empty ? 'var(--text-muted)' : (f.value === 'true' ? '#16a34a' : (f.value === 'false' ? '#dc2626' : 'var(--text-primary)'));
                const checked = f.value === 'true';
                return `<label style="display:flex;align-items:center;gap:4px;background:var(--card-bg);border:1px solid var(--border-color);border-radius:5px;padding:3px 5px;min-width:0;cursor:pointer;user-select:none;" title="Marcar como correcto o con falla">
                    <input type="checkbox" data-ai-check="${idx}" data-ai-field-key="${this.esc(f.key)}" ${checked ? 'checked' : ''} style="width:15px;height:15px;margin:0;flex:0 0 auto;accent-color:#16a34a;cursor:pointer;">
                    <span style="font-size:0.81rem;color:var(--text-primary);line-height:1.2;flex:1;min-width:0;overflow-wrap:anywhere;">${this.esc(f.label)}</span>
                    <span style="font-size:0.82rem;font-weight:600;color:${color};white-space:nowrap;line-height:1.2;">${empty ? '—' : this.esc(valTxt)}</span>
                </label>`;
            }).join('');
            return `<div style="border:1px solid var(--border-color);border-radius:7px;padding:4px;background:var(--bg-secondary,rgba(127,127,127,.04));">
                <div style="font-size:0.76rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.03em;margin:0 1px 4px;">🔧 Diagnóstico hardware / checklist</div>
                <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;">${cells}</div>
            </div>`;
        };
        const blocks = [];
        let checklist = [];
        const flushChecklist = () => {
            if (!checklist.length) return;
            blocks.push(renderChecklistGrid(checklist));
            checklist = [];
        };
        for (const f of fields) {
            if (f.key && f.key.startsWith('checklist.')) { checklist.push(f); continue; }
            if (f.section && /checklist/i.test(f.section)) continue;
            flushChecklist();
            if (f.section) {
                blocks.push(`<div style="font-size:0.78rem;font-weight:700;color:var(--text-muted);margin:6px 0 1px;text-transform:uppercase;letter-spacing:.03em;">${this.esc(f.section)}</div>`);
            } else {
                blocks.push(renderRow(f));
            }
        }
        flushChecklist();
        return `<div style="margin-top:7px;border-top:1px dashed var(--border-color);padding-top:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap;">
                <span style="font-size:0.90rem;font-weight:700;color:var(--text-secondary);">📋 Vista previa · revisa los datos antes de confirmar</span>
                <span style="font-size:0.80rem;color:var(--text-muted);">✏️ editar campo</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:3px;">${blocks.join('')}</div>
        </div>`;
    }

    _refreshActionLabel(a) {
        const p = (a && a.payload) || {};
        const tipo = a && a.type;
        const numOr = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
        if (tipo === 'create_client') {
            a.label = `Crear cliente: ${p.nombre || ''} ${p.apellidos || ''}`.trim() + `${p.telefono ? ' · ' + p.telefono : ''}${p.dni ? ' · ' + p.dni : ''}`;
        } else if (tipo === 'create_repair') {
            a.label = `Crear reparación: ${p.marca || ''} ${p.modelo || ''} — ${p.problema || 'Revisar'}${p.clienteNombre ? ' (' + p.clienteNombre + ')' : ''}`;
        } else if (tipo === 'create_invoice') {
            a.label = `Crear factura: ${p.numero || ''} · ${p.clienteNombre || ''} · ${this._fmtMoney(numOr(p.total))}`;
        } else if (tipo === 'create_budget') {
            a.label = `Crear presupuesto: ${p.numero || ''} · ${p.clienteNombre || ''} · ${this._fmtMoney(numOr(p.total))}`;
        } else if (tipo === 'create_appointment') {
            a.label = `Crear cita: ${p.clienteNombre || ''} · ${this._fmtDateTime(p.inicio)} · ${p.servicio || 'Cita taller'}`;
        } else if (tipo === 'caja_operacion') {
            const verb = { abrir: 'Abrir caja con', cerrar: 'Cerrar caja con', retirar: 'Retirar', ingresar: 'Ingresar' }[p.accion] || 'Caja';
            a.label = p.accion === 'abrir' ? `Abrir caja con ${this._fmtMoney(p.importe)} de fondo` : p.accion === 'cerrar' ? `Cerrar caja con ${this._fmtMoney(p.importe)} contados` : `${verb} ${this._fmtMoney(p.importe)} ${p.accion === 'retirar' ? 'de' : 'en'} la caja`;
        } else if (tipo === 'stock_add') {
            a.label = `Sumar ${numOr(p.cantidad)} a ${p.productoNombre || 'artículo'}`;
        } else if (tipo === 'product_create') {
            a.label = `Crear artículo: ${p.nombre || ''} · coste ${this._fmtMoney(p.coste)} · venta ${this._fmtMoney(p.venta)} · stock ${numOr(p.stock)}`;
        } else if (tipo === 'assign_piece') {
            a.label = `Asignar ${numOr(p.cantidad, 1)} × ${p.piezaNombre || 'pieza'} a ${p.reparacionNombre || 'reparación'}`;
        } else if (tipo === 'checkout_sale') {
            const etiqueta = { EFECTIVO: 'Efectivo', TARJETA: 'Tarjeta', BIZUM: 'Bizum', TRANSFERENCIA: 'Transferencia' }[p.metodo] || p.metodo || '';
            a.label = `Cobrar ${this._fmtMoney(p.total)} € con ${etiqueta}`.replace(' € €', ' €');
        } else if (tipo === 'edit_repair_price') {
            a.label = `Cambiar precio de ${p.equipoNombre || 'reparación'} a ${this._fmtMoney(p.precio)}`;
        } else if (tipo === 'edit_repair_note') {
            a.label = `Añadir nota a ${p.equipoNombre || 'reparación'}: «${p.texto || ''}»`;
        } else if (tipo === 'edit_client_contact') {
            a.label = `Cambiar ${p.campo || ''} de ${p.clienteNombre || 'cliente'} a ${p.valor || ''}`;
        } else if (tipo === 'create_reminder') {
            a.label = `Crear recordatorio: «${p.message || ''}» para el ${this._fmtDateTime(p.triggerDate)}`;
        } else if (tipo === 'whatsapp') {
            a.label = `Enviar WhatsApp a ${p.clienteNombre || ''} (${p.phone || ''}): «${p.message || ''}»`;
        } else if (tipo === 'change_status') {
            const labels = { recibido: 'Recibido', diagnostico: 'Diagnóstico', en_proceso: 'En proceso', reparando: 'Reparando', listo: 'Listo', entregado: 'Entregado', garantia: 'Garantía', cancelado: 'Cancelado' };
            a.label = `Cambiar ${p.equipoNombre || 'reparación'} a estado ${labels[p.estado] || p.estado || ''}`;
        }
    }

    async _applyFieldEdit(action, key, raw) {
        const p = action && action.payload;
        if (!p) return { ok: false, error: 'Acción sin datos editables.' };
        const str = String(raw == null ? '' : raw).trim();
        const parseNum = (v) => {
            if (v == null || String(v).trim() === '') return null;
            const n = Number(String(v).replace(',', '.'));
            return Number.isFinite(n) ? n : NaN;
        };
        const round2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
        const syncInvoiceLine = () => {
            if (!Array.isArray(p.lineas) || !p.lineas.length) return;
            const l = p.lineas[0];
            l.descripcion = p.concepto || l.descripcion || '';
            l.concepto = p.concepto || l.concepto || l.descripcion || '';
            l.precio = Number(p.total) || 0;
            l.precioUnitario = Number(p.total) || 0;
            l.total = Number(p.total) || 0;
        };

        if (key === 'cliente') {
            if (!str) return { ok: false, error: 'Indica el nombre de un cliente existente.' };
            const clientes = await db.getAllClientes() || [];
            let match = null;
            try { match = window.AiAssistant && AiAssistant._matchClientFromText ? AiAssistant._matchClientFromText(str, clientes) : null; } catch (_) { match = null; }
            if (!match) {
                const n = String(str).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                match = clientes.find(c => {
                    const full = `${c.nombre || ''} ${c.apellidos || c.apellido || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                    return full.includes(n) || n.includes(full.trim());
                }) || null;
            }
            if (!match) return { ok: false, error: `No encontré un cliente que coincida con «${str}».` };
            const nombre = `${match.nombre || ''} ${match.apellidos || match.apellido || ''}`.trim() || 'Cliente';
            if (action.type === 'create_repair') {
                p.cliente_id = match.id; p.clienteId = match.id; p.clienteNombre = nombre;
                p.telefono = match.telefono || p.telefono || '';
            } else {
                p.clienteId = match.id; p.clienteId = match.id; p.clienteNombre = nombre;
                if (action.type === 'edit_client_contact') p.clienteId = match.id;
            }
            this._refreshActionLabel(action);
            return { ok: true };
        }

        if (key.startsWith('checklist.')) {
            const comp = key.slice('checklist.'.length);
            p.checklist = (p.checklist && typeof p.checklist === 'object') ? { ...p.checklist } : {};
            if (str === '') delete p.checklist[comp];
            else p.checklist[comp] = str === 'true';
            return { ok: true };
        }
        if (key === 'accesorios') {
            p.accesorios = str ? str.split(',').map(x => x.trim()).filter(Boolean) : [];
            return { ok: true };
        }
        if (key === 'tipoVia') {
            p.tipoVia = str; p.tipo_via = str;
            return { ok: true };
        }
        if (key === 'inicio' || key === 'triggerDate') {
            const ms = new Date(str).getTime();
            if (!Number.isFinite(ms)) return { ok: false, error: 'Fecha u hora no válida.' };
            p[key] = ms;
            this._refreshActionLabel(action);
            return { ok: true };
        }
        if (key === 'total' || key === 'base' || key === 'iva' || key === 'porcentajeIVA') {
            const n = parseNum(str);
            if (n == null || Number.isNaN(n)) return { ok: false, error: 'Importe no válido.' };
            const pct = Number(p.porcentajeIVA ?? 21);
            if (key === 'total') {
                p.total = round2(n);
                p.base = round2(p.total / (1 + pct / 100));
                p.iva = round2(p.total - p.base);
            } else if (key === 'base') {
                p.base = round2(n);
                p.iva = round2(p.base * pct / 100);
                p.total = round2(p.base + p.iva);
            } else if (key === 'iva') {
                p.iva = round2(n);
                p.total = round2(Number(p.base || 0) + p.iva);
            } else {
                p.porcentajeIVA = n; p.porcentaje_iva = n; p.impuestos = n;
                const total = Number(p.total || 0);
                p.base = round2(total / (1 + n / 100));
                p.iva = round2(total - p.base);
            }
            if (action.type === 'create_invoice' || action.type === 'create_budget') syncInvoiceLine();
            this._refreshActionLabel(action);
            return { ok: true };
        }
        if (key === 'concepto') {
            p.concepto = str;
            if (Array.isArray(p.lineas) && p.lineas[0]) {
                p.lineas[0].descripcion = str; p.lineas[0].concepto = str;
            }
            return { ok: true };
        }
        if (key === 'numero' || key === 'notas' || key === 'texto' || key === 'message' || key === 'servicio' ||
            key === 'telefono' || key === 'phone' || key === 'dni' || key === 'email' || key === 'direccion' ||
            key === 'cp' || key === 'nombre' || key === 'apellidos' || key === 'marca' || key === 'modelo' ||
            key === 'problema' || key === 'color' || key === 'imei' || key === 'contrasena' || key === 'valor' ||
            key === 'diagnosticoResumen' || key === 'accion' || key === 'metodo' || key === 'campo' ||
            key === 'estado' || key === 'tipoDispositivo' || key === 'clienteNombre' || key === 'productoNombre') {
            if (key === 'dni') p.dni = str.toUpperCase();
            else if (key === 'imei') p.imei = str.replace(/\D/g, '');
            else if (key === 'cp') p.cp = str.replace(/\D/g, '').slice(0, 5);
            else if (key === 'phone' || key === 'telefono') p[key] = str.replace(/[^\d+]/g, '');
            else if (key === 'estado') { p.estado = str; this._refreshActionLabel(action); }
            else p[key] = str;
            if (key === 'nombre' || key === 'apellidos' || key === 'telefono' || key === 'dni' || key === 'numero') {
                if (action.type === 'create_client' || action.type === 'create_invoice' || action.type === 'create_budget') this._refreshActionLabel(action);
            }
            return { ok: true };
        }
        if (['precioTotal', 'presupuestoMaximo', 'garantiaMeses', 'precio', 'cantidad', 'coste', 'venta', 'stock', 'stockMinimo', 'importe', 'duracionMinutos'].includes(key)) {
            const n = parseNum(str);
            if (n == null) { p[key] = (key === 'precioTotal' || key === 'presupuestoMaximo' || key === 'garantiaMeses') ? null : 0; }
            else if (Number.isNaN(n)) return { ok: false, error: 'Valor numérico no válido.' };
            else p[key] = (['garantiaMeses', 'cantidad', 'stock', 'stockMinimo', 'duracionMinutos'].includes(key)) ? Math.max(0, Math.round(n)) : n;
            this._refreshActionLabel(action);
            return { ok: true };
        }
        p[key] = str;
        return { ok: true };
    }


    _speak(text) {
        try {
            if (window.api && window.api.ai && typeof window.api.ai.speak === 'function') {
                window.api.ai.speak(String(text || '').slice(0, 800));
                return true;
            }
            if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return false;
            const clean = String(text || '').replace(/[•*_`#]/g, '').slice(0, 600);
            window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(clean);
            u.lang = 'es-ES'; u.rate = 1.0;
            window.speechSynthesis.speak(u);
            return true;
        } catch (e) { return false; }
    }

    async _sendChip(tool) {
        if (this.busy || !window.AiAssistant) return;
        if (tool === 'migrar') {
            this.messages.push({ role: 'user', text: 'Migrar CSV' });
            this._renderMessages();
            if (window.universalImportUI && window.universalImportUI.openMigrationWizard) window.universalImportUI.openMigrationWizard();
            this._pushAssistant('He abierto el asistente de migración CSV con IA local. Selecciona los CSV de clientes y/o facturación de la otra app; revisa la vista previa y genera la copia compatible para restaurarla en Ajustes → Importar.');
            return;
        }
        const labels = { ventas: 'Ventas de hoy', stock: 'Stock bajo', pendientes: 'Reparaciones pendientes', listas: 'Listas para entregar', caja: 'Caja', repuestos: 'Repuestos que faltan', pedidos: 'Pedidos a proveedor', garantias: 'Garantías abiertas', recordatorios: 'Recordatorios', iva: 'IVA del trimestre', briefing: 'Briefing del día', sugerencias: 'Sugerencias' };
        this.messages.push({ role: 'user', text: labels[tool] || tool });
        this._renderMessages();
        this.busy = true;
        try {
            const answer = await window.AiAssistant.chipAnswer(tool);
            this._pushAssistant(answer);
        } catch (e) { this._pushAssistant('Error: ' + (e.message || e)); }
        finally { this.busy = false; }
    }

    _pushAssistant(text) {
        const clean = String(text || '').trim() || 'Sin respuesta.';
        this.messages.push({ role: 'assistant', text: clean });
        this._renderMessages();
        if (this.ttsEnabled) this._speak(clean);
    }

    async _handleUserText(text) {
        if (this.busy || !window.AiAssistant) return;
        const raw = String(text || '').trim();
        if (!raw) return;
        if (/(migrar|migraci[oó]n|importar|transformar|convertir).*(csv|clientes|facturaci[oó]n|facturas|datos)/i.test(raw) || /^csv\b/i.test(raw)) {
            this.messages.push({ role: 'user', text: raw });
            this._renderMessages();
            if (window.universalImportUI && window.universalImportUI.openMigrationWizard) window.universalImportUI.openMigrationWizard();
            this._pushAssistant('Modo migración CSV activado. Selecciona los CSV de la app anterior (clientes y/o facturación). Puedo reconstruir el mapeo automáticamente; si tienes LLM local configurado, pulsa «Reanalizar con IA local». Después genera la copia compatible y restáurala en Ajustes → Importar.');
            return;
        }
        this.messages.push({ role: 'user', text: raw });
        this._renderMessages();
        this.busy = true;
        try {
            const parsed = await window.AiAssistant.parseCommand(raw);
            if (parsed) {
                if (parsed.type === 'clear') { this.messages = []; this.history = []; this._renderMessages(); return; }
                if (parsed.type === 'info' || parsed.type === 'answer') {
                    this._pushAssistant(parsed.answer || parsed.text || '');
                    this.history.push({ user: raw, assistant: parsed.answer || parsed.text || '' });
                    return;
                }
                if (parsed.type === 'action') {
                    this.messages.push({ role: 'assistant', text: parsed.action.label, action: parsed.action, pending: true });
                    this._renderMessages();
                    return;
                }
            }
            // Sin regla local: intentar LLM si está configurado
            const cfg = await window.AiAssistant.getConfig();
            if (cfg.enabled && cfg.model) {
                this._pushAssistant('Consultando modelo IA…');
                const res = await window.AiAssistant.askLLM(raw, { history: this.history });
                // quitar burbuja "Consultando..."
                this.messages.pop();
                if (res && res.success && res.text) {
                    this._pushAssistant(res.text);
                    this.history.push({ user: raw, assistant: res.text });
                } else {
                    this._pushAssistant('No pude consultar el modelo IA: ' + ((res && res.error) || 'sin respuesta') + '\n\n' + (await window.AiAssistant.chipAnswer('sugerencias')));
                }
            } else {
                this._pushAssistant('No he entendido la consulta o comando. Escribe «ayuda» para ver lo que puedo hacer, o configura un modelo IA en Ajustes → IA para preguntas libres.');
            }
        } catch (e) {
            this.messages.pop();
            this._pushAssistant('Error: ' + (e.message || e));
        } finally { this.busy = false; }
    }

    async _confirmAction(index) {
        const m = this.messages[index];
        if (!m || !m.action) return;
        this._editingField = null;
        this.messages[index].pending = false;
        this._renderMessages();
        try {
            const result = await window.AiAssistant.executeAction(m.action);
            this._pushAssistant(result);
        } catch (e) { this._pushAssistant('Error ejecutando acción: ' + (e.message || e)); }
    }

    _cancelAction(index) {
        const m = this.messages[index];
        if (!m) return;
        this._editingField = null;
        m.pending = false; delete m.action;
        this._renderMessages();
        this._pushAssistant('Acción cancelada.');
    }

    async _saveFieldEdit(index, key) {
        const m = this.messages[index];
        const inp = document.getElementById('ai-field-input');
        if (!m || !m.action || !inp) return;
        const res = await this._applyFieldEdit(m.action, key, inp.value);
        if (!res || !res.ok) {
            this.toast((res && res.error) || 'No se pudo guardar el campo.', 'error');
            return;
        }
        m.text = m.action.label || m.text;
        this._editingField = null;
        this._renderMessages();
        this.toast('Campo actualizado', 'success');
    }

    _toggleChecklistField(index, key, checked) {
        const m = this.messages[index];
        if (!m || !m.action) return;
        const p = m.action.payload || {};
        const comp = String(key || '').startsWith('checklist.') ? String(key).slice('checklist.'.length) : String(key || '');
        if (!comp) return;
        p.checklist = (p.checklist && typeof p.checklist === 'object') ? { ...p.checklist } : {};
        p.checklist[comp] = !!checked;
        const etiquetas = {
            screen: 'pantalla', touch: 'táctil', speaker: 'altavoz', mic: 'micrófono',
            buttons: 'botones', back_camera: 'cámara trasera', front_camera: 'cámara frontal',
            wifi: 'wifi', bluetooth: 'bluetooth', battery: 'batería', charging_port: 'puerto de carga',
            earpiece: 'auricular', vibration: 'vibración', flash: 'flash', sensors: 'sensores', back_cover: 'tapa trasera'
        };
        p.diagnosticoResumen = Object.keys(etiquetas)
            .filter(k => Object.prototype.hasOwnProperty.call(p.checklist, k))
            .map(k => `${etiquetas[k]} ${p.checklist[k] ? 'OK' : 'FALLA'}`)
            .join(', ');
        this._editingField = null;
        this._renderMessages();
    }

    async _startWhisperVoice(baseUrl) {
        const btn = document.getElementById('ai-mic-btn');
        if (this._mediaRecorder && this._mediaRecorder.state === 'recording') {
            this._mediaRecorder.stop();
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const chunks = [];
            const rec = new MediaRecorder(stream);
            this._mediaRecorder = rec;
            rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
            rec.onstop = async () => {
                try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
                this._mediaRecorder = null;
                if (btn) { btn.textContent = '🎤'; btn.style.color = ''; }
                try {
                    const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
                    const buf = await blob.arrayBuffer();
                    let binary = ''; const bytes = new Uint8Array(buf);
                    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
                    const audioBase64 = btoa(binary);
                    const model = await db.getConfig('ai_whisper_model').catch(() => '') || 'whisper-1';
                    const apiKey = await db.getConfig('ai_api_key').catch(() => '') || '';
                    if (btn) btn.textContent = '⏳';
                    const res = await window.api?.ai?.transcribe?.({ baseUrl, audioBase64, mimeType: rec.mimeType || 'audio/webm', model, apiKey, language: 'es' });
                    if (res && res.success && res.text) {
                        const input = document.getElementById('ai-chat-input');
                        if (input) input.value = res.text;
                        this._handleUserText(res.text);
                    } else {
                        this.toast('Whisper: ' + ((res && res.error) || 'sin transcripción'), 'error');
                    }
                } catch (e) { this.toast('Error Whisper: ' + (e.message || e), 'error'); }
                if (btn) { btn.textContent = '🎤'; btn.style.color = ''; }
            };
            rec.start();
            if (btn) { btn.textContent = '⏺'; btn.style.color = '#ff5252'; }
            this.toast('Grabando voz… pulsa de nuevo para transcribir', 'info');
        } catch (e) { this.toast('No se pudo grabar audio: ' + (e.message || e), 'error'); }
    }

    _encodeWav16k(samples, inputRate) {
        let pcm = samples;
        if (inputRate && Math.abs(inputRate - 16000) > 50) {
            const ratio = inputRate / 16000;
            const outLen = Math.max(1, Math.floor(samples.length / ratio));
            const res = new Float32Array(outLen);
            for (let i = 0; i < outLen; i++) {
                const pos = i * ratio, i0 = Math.floor(pos), frac = pos - i0;
                const a = samples[i0] || 0, b = samples[Math.min(samples.length - 1, i0 + 1)] || 0;
                res[i] = a * (1 - frac) + b * frac;
            }
            pcm = res;
        }
        const buf = new ArrayBuffer(44 + pcm.length * 2);
        const v = new DataView(buf);
        const wstr = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
        wstr(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); wstr(8, 'WAVE'); wstr(12, 'fmt ');
        v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
        wstr(36, 'data'); v.setUint32(40, pcm.length * 2, true);
        for (let i = 0; i < pcm.length; i++) {
            const s = Math.max(-1, Math.min(1, pcm[i]));
            v.setInt16(44 + i * 2, s < 0 ? s * 32768 : s * 32767, true);
        }
        const bytes = new Uint8Array(buf);
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return btoa(binary);
    }

    async _startLocalWhisperVoice() {
        const btn = document.getElementById('ai-mic-btn');
        if (this._localWhisperRec && this._localWhisperRec.recording) {
            try { this._localWhisperRec.stop(); } catch (_) {}
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const AC = window.AudioContext || window.webkitAudioContext;
            const ctx = new AC();
            const source = ctx.createMediaStreamSource(stream);
            const processor = ctx.createScriptProcessor(4096, 1, 1);
            const gain = ctx.createGain();
            gain.gain.value = 0;
            const chunks = [];
            let total = 0;
            const rec = { recording: true, streams: [stream], ctx };
            this._localWhisperRec = rec;
            processor.onaudioprocess = (e) => {
                if (!rec.recording) return;
                const data = e.inputBuffer.getChannelData(0);
                const copy = new Float32Array(data.length);
                copy.set(data);
                chunks.push(copy); total += copy.length;
            };
            source.connect(processor); processor.connect(gain); gain.connect(ctx.destination);
            rec.stop = () => {
                if (!rec.recording) return;
                rec.recording = false;
                try { processor.disconnect(); source.disconnect(); gain.disconnect(); } catch (_) {}
                try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
                try { ctx.close(); } catch (_) {}
                if (btn) { btn.textContent = '🎤'; btn.style.color = ''; }
                if (total < 8000) { this.toast('Grabación demasiado corta', 'warning'); this._localWhisperRec = null; return; }
                const all = new Float32Array(total);
                let off = 0;
                for (const c of chunks) { all.set(c, off); off += c.length; }
                this._procesarWhisperLocal(all, ctx.sampleRate || 48000, btn);
            };
            rec.start();
            if (btn) { btn.textContent = '⏺'; btn.style.color = '#ff5252'; }
            this.toast('Grabando para Whisper local… pulsa de nuevo para transcribir', 'info');
        } catch (e) {
            this._localWhisperRec = null;
            this.toast('No se pudo grabar audio: ' + (e.message || e), 'error');
        }
    }

    async _procesarWhisperLocal(samples, sampleRate, btn) {
        try {
            if (btn) btn.textContent = '⏳';
            this.toast('Transcribiendo con Whisper local…', 'info');
            const wavB64 = this._encodeWav16k(samples, sampleRate);
            const modelKey = await db.getConfig('ai_whisper_local_model').catch(() => 'base') || 'base';
            const modelMap = { base: 'ggml-base.bin', small: 'ggml-small.bin', turbo: 'ggml-large-v3-turbo-q5_0.bin' };
            const res = await window.api?.ai?.whisperLocalTranscribe?.({ audioBase64: wavB64, language: 'es', model: modelMap[modelKey] || modelKey });
            if (res && res.success && res.text) {
                const input = document.getElementById('ai-chat-input');
                if (input) input.value = res.text;
                this._handleUserText(res.text);
            } else {
                this.toast('Whisper local: ' + ((res && res.error) || 'sin transcripción'), 'error');
            }
        } catch (e) { this.toast('Error Whisper local: ' + (e.message || e), 'error'); }
        finally { if (btn) { btn.textContent = '🎤'; btn.style.color = ''; } }
    }

    async _startVoice() {
        try {
            const mode = (await db.getConfig('ai_voice_mode').catch(() => '') || 'auto');
            if (mode === 'local') { return this._startLocalWhisperVoice(); }
            const wUrl = await db.getConfig('ai_whisper_url').catch(() => '');
            if (mode === 'whisper') {
                if (!wUrl) { this.toast('Modo Whisper activado pero falta la URL del servidor Whisper en Ajustes → IA', 'warning'); return; }
                return this._startWhisperVoice(wUrl);
            }
            if (mode !== 'live' && wUrl) { return this._startWhisperVoice(wUrl); }
        } catch (_) {}
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            this.toast('Dictado por voz no disponible en este entorno. Usa el campo de texto.', 'warning');
            return;
        }
        if (this._listening && this.recognition) {
            try { this.recognition.stop(); } catch (e) {}
            return;
        }
        try {
            const rec = new SR();
            rec.lang = 'es-ES'; rec.interimResults = false; rec.continuous = false; rec.maxAlternatives = 1;
            this.recognition = rec;
            this._listening = true;
            const btn = document.getElementById('ai-mic-btn');
            if (btn) { btn.textContent = '⏺'; btn.style.color = '#ff5252'; }
            rec.onresult = (ev) => {
                const text = ev.results?.[0]?.[0]?.transcript || '';
                if (text) {
                    const input = document.getElementById('ai-chat-input');
                    if (input) input.value = text;
                    this._handleUserText(text);
                }
            };
            rec.onerror = (ev) => { this.toast('Error de voz: ' + (ev.error || 'desconocido'), 'error'); };
            rec.onend = () => {
                this._listening = false;
                const b = document.getElementById('ai-mic-btn');
                if (b) { b.textContent = '🎤'; b.style.color = ''; }
            };
            rec.start();
            this.toast('Escuchando… habla ahora', 'info');
        } catch (e) {
            this._listening = false;
            this.toast('No se pudo iniciar el dictado: ' + (e.message || e), 'error');
        }
    }

    // ═══════════════════════ ESCÁNER DE TICKETS ═══════════════════════
    _renderScannerPane() {
        return `
            <div style="max-width:1050px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;">
                <div style="background:var(--card-bg);border:1px solid var(--border-color);border-radius:12px;padding:14px;">
                    <h3 style="margin:0 0 8px;font-size:1rem;">📷 Ticket / Factura</h3>
                    <p style="font-size:0.82rem;color:var(--text-muted);margin:0 0 10px;">Selecciona una foto o captura del ticket; el OCR extrae proveedor, CIF, fecha, base, IVA, total y líneas.</p>
                    <input type="file" id="ai-scan-file" accept="image/*" capture="environment" class="form-input" style="padding:6px;">
                    <div id="ai-scan-preview" style="margin-top:10px;text-align:center;"></div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
                        <button type="button" class="btn btn-primary btn-sm" id="ai-scan-analyze">🔍 Analizar con OCR</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="ai-scan-reset">🧹 Limpiar</button>
                    </div>
                    <div id="ai-scan-status" style="margin-top:8px;font-size:0.82rem;color:var(--text-secondary);"></div>
                    <label class="form-label" style="margin-top:12px;">Texto OCR (puedes editarlo o pegarlo manualmente)</label>
                    <textarea id="ai-scan-text" class="form-input" rows="10" placeholder="Pega aquí el texto del ticket si no usas OCR…"></textarea>
                    <button type="button" class="btn btn-secondary btn-sm" id="ai-scan-parse-text" style="margin-top:8px;">📝 Extraer datos del texto</button>
                </div>
                <div style="background:var(--card-bg);border:1px solid var(--border-color);border-radius:12px;padding:14px;">
                    <h3 style="margin:0 0 10px;font-size:1rem;">🧾 Datos detectados</h3>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                        <div><label class="form-label">Proveedor</label><input id="scan-provider" class="form-input"></div>
                        <div><label class="form-label">CIF/NIF</label><input id="scan-cif" class="form-input"></div>
                        <div><label class="form-label">Nº factura</label><input id="scan-invoice-number" class="form-input"></div>
                        <div><label class="form-label">Fecha</label><input id="scan-date" class="form-input" placeholder="dd/mm/aaaa"></div>
                        <div><label class="form-label">Base imponible</label><input id="scan-base" class="form-input" type="number" step="0.01"></div>
                        <div><label class="form-label">IVA</label><input id="scan-iva" class="form-input" type="number" step="0.01"></div>
                        <div><label class="form-label">Total</label><input id="scan-total" class="form-input" type="number" step="0.01"></div>
                        <div><label class="form-label">Categoría</label>
                            <select id="scan-category" class="form-input">
                                <option>Materia Prima</option><option>Compras/Material</option><option>Herramientas</option><option>Suministros</option><option>Transporte</option><option>Alquiler</option><option>Servicios Profesionales</option><option>Otros Gastos</option>
                            </select>
                        </div>
                    </div>
                    <label class="form-label" style="margin-top:8px;">Detalle / líneas</label>
                    <textarea id="scan-details" class="form-input" rows="4"></textarea>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
                        <button type="button" class="btn btn-primary btn-sm" id="ai-scan-save-expense">💾 Guardar como gasto</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="ai-scan-save-stock">📦 Volcar artículos a stock</button>
                    </div>
                    <div id="ai-scan-result" style="margin-top:10px;font-size:0.82rem;color:var(--status-completed);"></div>
                </div>
            </div>`;
    }

    _bindScanner() {
        document.getElementById('ai-scan-file')?.addEventListener('change', (e) => this._loadScanFile(e.target.files?.[0]));
        document.getElementById('ai-scan-analyze')?.addEventListener('click', () => this._analyzeReceipt());
        document.getElementById('ai-scan-reset')?.addEventListener('click', () => { this.scanImageDataUrl = null; this.lastReceipt = null; this.render(); });
        document.getElementById('ai-scan-parse-text')?.addEventListener('click', () => this._parseReceiptFromText());
        document.getElementById('ai-scan-save-expense')?.addEventListener('click', () => this._saveReceiptExpense());
        document.getElementById('ai-scan-save-stock')?.addEventListener('click', () => this._saveReceiptStock());
    }

    _loadScanFile(file) {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            this.scanImageDataUrl = reader.result;
            const prev = document.getElementById('ai-scan-preview');
            if (prev) prev.innerHTML = `<img src="${reader.result}" style="max-width:100%;max-height:280px;border-radius:8px;border:1px solid var(--border-color);">`;
            document.getElementById('ai-scan-status').textContent = 'Imagen cargada. Pulsa «Analizar con OCR».';
        };
        reader.onerror = () => this.toast('No se pudo leer la imagen', 'error');
        reader.readAsDataURL(file);
    }

    _loadTesseract() {
        if (window.Tesseract) return Promise.resolve(window.Tesseract);
        if (this._tessPromise) return this._tessPromise;
        this._tessPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
            s.async = true;
            const timer = setTimeout(() => { s.remove(); this._tessPromise = null; reject(new Error('No se pudo cargar Tesseract.js (revisa internet)')); }, 25000);
            s.onload = () => { clearTimeout(timer); window.Tesseract ? resolve(window.Tesseract) : reject(new Error('Tesseract.js no disponible')); };
            s.onerror = () => { clearTimeout(timer); this._tessPromise = null; reject(new Error('No se pudo descargar Tesseract.js')); };
            document.head.appendChild(s);
        });
        return this._tessPromise;
    }

    async _analyzeReceipt() {
        const status = document.getElementById('ai-scan-status');
        if (!this.scanImageDataUrl) { this.toast('Selecciona una imagen primero', 'warning'); return; }
        const btn = document.getElementById('ai-scan-analyze');
        if (btn) btn.disabled = true;
        try {
            if (status) status.textContent = 'Cargando motor OCR…';
            const Tesseract = await this._loadTesseract();
            if (status) status.textContent = 'Reconociendo texto… 0%';
            const res = await Tesseract.recognize(this.scanImageDataUrl, 'spa', {
                logger: (m) => { if (m && m.status === 'recognizing text' && status) status.textContent = `Reconociendo texto… ${Math.round((m.progress || 0) * 100)}%`; }
            });
            const text = (res && res.data && res.data.text) || '';
            const ta = document.getElementById('ai-scan-text');
            if (ta) ta.value = text;
            if (status) status.textContent = text.trim() ? 'Texto reconocido. Extrayendo datos…' : 'No se detectó texto en la imagen.';
            if (text.trim()) this._parseReceiptFromText();
        } catch (e) {
            console.error('OCR error:', e);
            if (status) status.textContent = 'OCR no disponible: ' + (e.message || e) + '. Puedes pegar el texto manualmente.';
            this.toast('OCR no disponible: ' + (e.message || e), 'error');
        } finally { if (btn) btn.disabled = false; }
    }

    _parseReceiptFromText() {
        const text = document.getElementById('ai-scan-text')?.value || '';
        if (!text.trim()) { this.toast('Introduce o reconoce texto del ticket primero', 'warning'); return; }
        const receipt = window.AiAssistant.parseReceiptText(text);
        this.lastReceipt = receipt;
        const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val ?? ''; };
        set('scan-provider', receipt.provider);
        set('scan-cif', receipt.cif || '');
        set('scan-invoice-number', receipt.invoiceNumber || '');
        set('scan-date', receipt.date || '');
        set('scan-base', receipt.base || 0);
        set('scan-iva', receipt.iva || 0);
        set('scan-total', receipt.total || 0);
        const cat = document.getElementById('scan-category');
        if (cat) {
            const wanted = receipt.suggestedCategory || 'Compras/Material';
            if (![...cat.options].some(o => o.value === wanted)) {
                const opt = document.createElement('option'); opt.textContent = wanted; opt.value = wanted; cat.appendChild(opt);
            }
            cat.value = wanted;
        }
        set('scan-details', receipt.details || '');
        const status = document.getElementById('ai-scan-status');
        if (status) status.textContent = `Datos extraídos: ${receipt.provider} · Total ${receipt.total} €`;
    }

    _receiptFromForm() {
        const v = (id) => document.getElementById(id)?.value ?? '';
        const numV = (id) => parseFloat(String(v(id)).replace(',', '.')) || 0;
        const dateStr = String(v('scan-date') || '').trim();
        let fecha = Date.now();
        const m = dateStr.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
        if (m) {
            let yy = parseInt(m[3], 10); if (yy < 100) yy += 2000;
            const dt = new Date(yy, parseInt(m[2], 10) - 1, parseInt(m[1], 10));
            if (!isNaN(dt.getTime())) fecha = dt.getTime();
        } else if (dateStr) { const t = Date.parse(dateStr); if (!isNaN(t)) fecha = t; }
        return {
            provider: String(v('scan-provider') || '').trim(),
            cif: String(v('scan-cif') || '').trim(),
            invoiceNumber: String(v('scan-invoice-number') || '').trim(),
            date: dateStr,
            base: numV('scan-base'), iva: numV('scan-iva'), total: numV('scan-total'),
            categoria: String(v('scan-category') || 'Compras/Material'),
            details: String(v('scan-details') || ''),
            fecha,
            items: this.lastReceipt?.items || []
        };
    }

    async _saveReceiptExpense() {
        const r = this._receiptFromForm();
        if (!r.provider) { this.toast('Indica el proveedor', 'warning'); return; }
        if (r.total <= 0) { this.toast('El total debe ser mayor que 0', 'warning'); return; }
        try {
            const sid = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
            const gasto = {
                id: crypto.randomUUID(), fecha: r.fecha, proveedor: r.provider, numero_factura: r.invoiceNumber || '',
                concepto: r.details ? r.details.replace(/^•\s*/gm, '').replace(/\n/g, ' · ').slice(0, 240) : 'Factura ' + r.provider,
                base_imponible: r.base, base: r.base, iva_cuota: r.iva, iva: r.iva, total: r.total,
                categoria: r.categoria, porcentajeDeducible: 100, porcentaje_deducible: 100, excluido_fiscal: false,
                fotoUri: this.scanImageDataUrl || '', foto_uri: this.scanImageDataUrl || '',
                sucursal_id: sid, sucursalId: sid, ultima_modificacion: Date.now(), deleted: 0
            };
            await db.addGasto(gasto);
            const res = document.getElementById('ai-scan-result');
            if (res) res.textContent = `✅ Gasto guardado: ${r.provider} · ${r.total.toFixed(2)} €`;
            this.toast('Gasto guardado correctamente', 'success');
        } catch (e) { console.error(e); this.toast('Error guardando gasto: ' + (e.message || e), 'error'); }
    }

    async _saveReceiptStock() {
        const r = this._receiptFromForm();
        if (!r.items || !r.items.length) { this.toast('No hay artículos detectados en las líneas del ticket', 'warning'); return; }
        try {
            const sid = await db.getSelectedSucursalId().catch(() => 'default') || 'default';
            let created = 0, updated = 0;
            const existing = await db.getAllProducts().catch(() => []);
            for (const it of r.items) {
                const name = String(it.name || '').trim();
                if (name.length < 2 || !(it.quantity > 0)) continue;
                const found = existing.find(p => String(p.nombre || p.name || '').trim().toLowerCase() === name.toLowerCase());
                if (found) {
                    const curStock = Number(found.stock || 0) || 0;
                    await db.saveProduct({ ...found, stock: curStock + Number(it.quantity), ultima_modificacion: Date.now() });
                    updated++;
                } else {
                    const prod = {
                        nombre: name, name, type: 'product', price: Number(it.price || 0) || 0, precio: Number(it.price || 0) || 0,
                        cost: Number(it.price || 0) || 0, precioCompra: Number(it.price || 0) || 0,
                        stock: Number(it.quantity || 1), minStock: 1, stock_minimo: 1,
                        category: 'general', categoria: 'general', barcode: '', proveedor_id: '',
                        sucursal_id: sid, sucursalId: sid, ultima_modificacion: Date.now(), deleted: 0
                    };
                    await db.saveProduct(prod);
                    created++;
                }
            }
            const res = document.getElementById('ai-scan-result');
            if (res) res.textContent = `✅ Stock actualizado: ${created} artículo(s) creado(s), ${updated} actualizado(s).`;
            this.toast('Artículos volcados a stock', 'success');
        } catch (e) { console.error(e); this.toast('Error actualizando stock: ' + (e.message || e), 'error'); }
    }

    // ═══════════════════════ COPILOTO TÉCNICO ═══════════════════════
    async renderCopilotForRepair(repair, container) {
        if (!container) return;
        container.innerHTML = '';
        if (!repair || !window.AiAssistant) return;
        try {
            const solutions = await window.AiAssistant.solucionesHistoricas(repair);
            const cfg = await window.AiAssistant.getConfig().catch(() => ({ enabled: false }));
            if (!solutions.length && !(cfg.enabled && cfg.model)) return;
            container.innerHTML = `<div style="background:var(--bg-secondary);border:1px solid rgba(0,240,255,0.35);border-radius:8px;padding:12px;">
                <div style="font-weight:700;font-size:0.9rem;color:var(--electric-cyan);margin-bottom:8px;">🤖 Copiloto Técnico</div>
                ${solutions.length ? `<div style="font-size:0.82rem;color:var(--text-secondary);margin-bottom:6px;">Soluciones anteriores similares:</div>
                    <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px;">
                        ${solutions.map(s => `<div style="font-size:0.82rem;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:6px;padding:6px 8px;">${this.esc(s.linea)}</div>`).join('')}
                    </div>` : ''}
                ${cfg.enabled && cfg.model ? `<button type="button" class="btn btn-secondary btn-sm" id="ai-copilot-draft">✨ Redactar informe con IA</button>
                    <span id="ai-copilot-status" style="font-size:0.78rem;color:var(--text-muted);margin-left:8px;"></span>` : ''}
            </div>`;
            const btn = document.getElementById('ai-copilot-draft');
            if (btn) btn.addEventListener('click', async () => {
                const status = document.getElementById('ai-copilot-status');
                btn.disabled = true;
                if (status) status.textContent = 'Generando…';
                try {
                    const equipo = `${repair.marca || ''} ${repair.modelo || ''}`.trim() || 'Equipo';
                    const notes = document.getElementById('reparacion-solucion')?.value || repair.solucion || '';
                    const res = await window.AiAssistant.askLLM(
                        `Redacta en español, en 2-4 frases, el trabajo realizado de forma clara y profesional, en pasado, para el resguardo y la garantía del cliente. Usa SOLO la información dada. Equipo: ${equipo}\nAvería: ${repair.problema || repair.descripcion || 'no indicada'}\nApuntes del técnico: ${notes || 'sin apuntes'}`,
                        { context: 'Sin datos adicionales; usa solo la información del mensaje.', maxTokens: 180, temperature: 0.2 }
                    );
                    if (res && res.success && res.text) {
                        const ta = document.getElementById('reparacion-solucion');
                        if (ta) { ta.value = res.text; ta.dispatchEvent(new Event('input', { bubbles: true })); }
                        if (status) status.textContent = 'Informe redactado ✓';
                    } else {
                        if (status) status.textContent = 'Error: ' + ((res && res.error) || 'sin respuesta');
                        this.toast('IA no disponible: ' + ((res && res.error) || 'sin respuesta'), 'error');
                    }
                } catch (e) { if (status) status.textContent = 'Error: ' + (e.message || e); }
                finally { btn.disabled = false; }
            });
        } catch (e) { console.warn('Copiloto error:', e); }
    }
}

window.aiUI = new AiUI();
