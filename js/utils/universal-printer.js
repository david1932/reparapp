/**
 * UniversalPrinter — sistema universal de impresión para Windows.
 * Soporta:
 *  - Bluetooth SPP (COM) / WiFi TCP (ESC/POS raster, igual que Android)
 *  - Impresora instalada en Windows (cola RAW para térmicas o HTML del sistema para A4/A5)
 *  - Detección automática de impresoras Windows, puertos COM Bluetooth y estado de Bluetooth
 *  - Diagnóstico y cadena de respaldo automática (si falla la ruta principal, prueba la siguiente)
 */
class UniversalPrinter {
    normalizeConnectionType(v) {
        const s = String(v || '').trim().toLowerCase();
        if (s.includes('bluetooth') || s === 'bt' || s === 'com' || s === 'serial') return 'bluetooth';
        if (s.includes('wifi') || s.includes('network') || s === 'red' || s.includes('tcp')) return 'wifi';
        return 'system';
    }

    normalizePaperType(v) {
        const s = String(v || '').trim().toLowerCase();
        if (s === 'a4') return 'a4';
        if (s === 'label' || s.includes('etiqueta')) return 'label';
        if (s.includes('80')) return '80mm';
        if (s.includes('57')) return '57mm';
        return '58mm';
    }

    normalizeComPort(v) {
        const m = String(v || '').trim().toUpperCase().match(/COM\s*\d+/);
        return m ? m[0].replace(/\s+/g, '') : '';
    }

    isThermalPrinter(p) {
        if (!p) return false;
        const txt = `${p.name || ''} ${p.driver || ''}`;
        if (/onenote|print to pdf|pdf|xps|fax|send to/i.test(txt)) return false;
        return /pos|thermal|termic|receipt|ticket|58|80|xp[-_ ]?|xprinter|yhk|gp[-_ ]?|tm[-_ ]?|rp[-_ ]?|epos|escpos|star|bixolon|rongta|hoin|gprinter|mini.*print|cash\s*drawer|printer\s*pos/i.test(txt);
    }

    isVirtualPrinter(p) {
        const txt = `${p.name || ''} ${p.driver || ''}`;
        return /onenote|print to pdf|microsoft xps|shared fax|^fax$/i.test(txt);
    }

    async getConfig() {
        const g = async (k) => (await db.getConfig(k)) || '';
        const rawConn = await g('pos_connection_type') || 'system';
        const rawPaper = await g('pos_printer_type') || '58mm';
        const rawCom = await g('pos_printer_com') || '';
        const connectionType = this.normalizeConnectionType(rawConn);
        const paperType = this.normalizePaperType(rawPaper);
        const comPort = this.normalizeComPort(rawCom);
        const baud = parseInt(await g('pos_printer_baud') || '9600', 10) || 9600;
        const ip = String(await g('pos_printer_ip') || '').trim();
        let normalizedIp = ip;
        if (connectionType === 'bluetooth' && /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(ip)) normalizedIp = '';
        const port = parseInt(await g('pos_printer_port') || '9100', 10) || 9100;
        const systemPrinter = String(await g('pos_printer_name') || '').trim();
        const labelPrinter = String(await g('label_printer_name') || '').trim();
        // Auto-normalizar y corregir valores heredados de Android
        const fixes = [];
        if (connectionType !== rawConn) { await db.saveConfig('pos_connection_type', connectionType); fixes.push('pos_connection_type'); }
        if (paperType !== rawPaper) { await db.saveConfig('pos_printer_type', paperType); fixes.push('pos_printer_type'); }
        if (comPort !== rawCom) { await db.saveConfig('pos_printer_com', comPort); fixes.push('pos_printer_com'); }
        if (normalizedIp !== ip) { await db.saveConfig('pos_printer_ip', normalizedIp); fixes.push('pos_printer_ip'); }
        return { connectionType, paperType, comPort, baud, ip: normalizedIp, port, systemPrinter, labelPrinter, fixes };
    }

    async detectAll() {
        const api = window.api?.printer || {};
        const safe = async (p, fallback) => { try { return await p(); } catch (e) { return fallback; } };
        const [comRes, printersRes, btRes] = await Promise.all([
            safe(() => api.listComPorts ? api.listComPorts() : Promise.resolve({ success: false, ports: [] }), { success: false, ports: [] }),
            safe(() => api.listWindowsPrinters ? api.listWindowsPrinters() : Promise.resolve({ success: false, printers: [] }), { success: false, printers: [] }),
            safe(() => api.getBluetoothState ? api.getBluetoothState() : Promise.resolve({ success: false, bluetoothOn: false, radios: [] }), { success: false, bluetoothOn: false, radios: [] })
        ]);
        const comPorts = (comRes?.ports || []).map(p => ({ ...p, port: this.normalizeComPort(p.port), outgoing: !!p.outgoing, bluetooth: !!p.bluetooth }));
        const btPorts = comPorts.filter(p => p.bluetooth);
        const outgoingCom = (btPorts.find(p => p.outgoing) || {}).port || '';
        const windowsPrinters = (printersRes?.printers || []).map(p => ({
            name: String(p.name || ''),
            driver: String(p.driver || ''),
            port: String(p.port || ''),
            isDefault: !!p.isDefault,
            offline: !!p.offline,
            network: !!p.network,
            status: p.status || 0
        })).filter(p => p.name);
        const defaultPrinter = printersRes?.defaultPrinter || (windowsPrinters.find(p => p.isDefault) || {}).name || '';
        const thermalPrinters = windowsPrinters.filter(p => this.isThermalPrinter(p));
        const virtualPrinters = windowsPrinters.filter(p => this.isVirtualPrinter(p));
        const realPrinters = windowsPrinters.filter(p => !this.isVirtualPrinter(p));
        return {
            bluetoothOn: !!btRes?.bluetoothOn,
            bluetoothSupported: !!(btRes?.radios || []).some(r => String(r.kind || '').toLowerCase() === 'bluetooth'),
            radios: btRes?.radios || [],
            comPorts,
            btPorts,
            outgoingCom,
            windowsPrinters,
            thermalPrinters,
            virtualPrinters,
            realPrinters,
            defaultPrinter
        };
    }

    async diagnose() {
        const cfg = await this.getConfig();
        const det = await this.detectAll();
        const issues = [];
        const add = (severity, code, message, action = null) => issues.push({ severity, code, message, action });

        if (cfg.connectionType === 'bluetooth') {
            if (!det.bluetoothOn) {
                add('error', 'BT_OFF', 'El Bluetooth de Windows está apagado. Actívalo en Configuración → Bluetooth y dispositivos.', { type: 'open-bluetooth' });
            } else if (!det.outgoingCom && !cfg.comPort) {
                add('error', 'NO_COM', 'No se detecta ningún puerto COM de salida Bluetooth. Enciende/empareja la impresora en Bluetooth de Windows.', { type: 'detect' });
            } else if (cfg.comPort) {
                const info = det.comPorts.find(p => p.port === cfg.comPort);
                if (!info) {
                    add('error', 'COM_MISSING', `El puerto ${cfg.comPort} no está activo ahora mismo.${det.outgoingCom ? ` Detectado puerto de salida: ${det.outgoingCom}.` : ''}`,
                        det.outgoingCom ? { type: 'fix-com', value: det.outgoingCom } : { type: 'detect' });
                } else if (info.bluetooth && !info.outgoing) {
                    add('error', 'COM_INCOMING', `${cfg.comPort} es el puerto de ENTRADA Bluetooth. Debes usar el de salida${det.outgoingCom ? `: ${det.outgoingCom}` : ''}.`,
                        det.outgoingCom ? { type: 'fix-com', value: det.outgoingCom } : { type: 'detect' });
                }
            } else if (det.outgoingCom) {
                add('error', 'COM_EMPTY', `Falta seleccionar el puerto COM. Puerto recomendado: ${det.outgoingCom}.`, { type: 'fix-com', value: det.outgoingCom });
            }
        } else if (cfg.connectionType === 'wifi') {
            if (!cfg.ip) add('error', 'NO_IP', 'Falta la dirección IP de la impresora WiFi.', { type: 'detect' });
            else if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(cfg.ip) && !/^[a-zA-Z0-9.-]+$/.test(cfg.ip)) add('error', 'BAD_IP', 'La dirección IP no tiene un formato válido.');
        } else {
            const exists = cfg.systemPrinter && det.windowsPrinters.some(p => p.name === cfg.systemPrinter);
            if (cfg.systemPrinter && !exists) {
                add('error', 'SYS_MISSING', `La impresora Windows "${cfg.systemPrinter}" no existe.${det.thermalPrinters[0] ? ` Térmica detectada: ${det.thermalPrinters[0].name}.` : ''}`,
                    det.thermalPrinters[0] ? { type: 'fix-system', value: det.thermalPrinters[0].name } : { type: 'detect' });
            } else if (!cfg.systemPrinter && !det.realPrinters.length) {
                add('error', 'NO_SYS_DEFAULT', 'No hay impresora predeterminada de Windows configurada.', { type: 'detect' });
            }
        }

        // Avisos útiles de compatibilidad universal
        if (cfg.connectionType !== 'system') {
            if (det.thermalPrinters.length && !det.thermalPrinters.some(p => p.name === cfg.systemPrinter)) {
                add('info', 'FALLBACK_RAW', `Respaldo disponible: impresora térmica Windows "${det.thermalPrinters[0].name}" (cola RAW).`);
            } else if (det.realPrinters.length) {
                add('info', 'FALLBACK_SYS', `Respaldo disponible: impresora Windows "${det.realPrinters[0].name}".`);
            }
        }
        if (det.btPorts.length > 1 && cfg.connectionType === 'bluetooth') {
            add('info', 'COM_LIST', 'Puertos Bluetooth: ' + det.btPorts.map(p => `${p.port} (${p.name}${p.outgoing ? ' salida' : ' entrada'})`).join(' · '));
        }
        var ok = !issues.some(i => i.severity === 'error');
        const cfgOk = cfg.connectionType === 'bluetooth' ? (det.bluetoothOn && !!cfg.comPort && det.comPorts.some(p => p.port === cfg.comPort && p.outgoing))
            : cfg.connectionType === 'wifi' ? !!cfg.ip
            : !!((cfg.systemPrinter && det.windowsPrinters.some(p => p.name === cfg.systemPrinter)) || (!cfg.systemPrinter && det.realPrinters.length));
        return { ok, cfgOk, issues, config: cfg, detected: det };
    }

    async autoConfigure() {
        const cfg = await this.getConfig();
        const det = await this.detectAll();
        const updates = {};
        let routeLabel = '';
        if (det.bluetoothOn && det.outgoingCom) {
            updates.pos_connection_type = 'bluetooth';
            updates.pos_printer_com = det.outgoingCom;
            updates.pos_printer_baud = cfg.baud || 9600;
            routeLabel = `Bluetooth (${det.outgoingCom})`;
        } else if (det.thermalPrinters.length) {
            const chosen = det.thermalPrinters.find(p => p.name === cfg.systemPrinter) || det.thermalPrinters[0];
            updates.pos_connection_type = 'system';
            updates.pos_printer_name = chosen.name;
            routeLabel = `Impresora Windows térmica (${chosen.name})`;
        } else if (cfg.connectionType === 'wifi' && cfg.ip) {
            routeLabel = `WiFi (${cfg.ip}:${cfg.port})`;
        } else if (det.realPrinters.length) {
            const chosen = det.realPrinters.find(p => p.isDefault) || det.realPrinters.find(p => p.name === cfg.systemPrinter) || det.realPrinters[0];
            updates.pos_connection_type = 'system';
            updates.pos_printer_name = chosen.name;
            routeLabel = `Impresora Windows (${chosen.name})`;
        } else if (cfg.systemPrinter) {
            updates.pos_connection_type = 'system';
            routeLabel = `Windows (${cfg.systemPrinter})`;
        } else {
            return { success: false, error: 'No se encontró ninguna impresora Bluetooth ni impresora instalada en Windows.' };
        }
        for (const [k, v] of Object.entries(updates)) await db.saveConfig(k, v);
        const updated = await this.getConfig();
        // Limpiar clave legado MAC que no sirve como IP en Bluetooth
        if (updated.connectionType === 'bluetooth') {
            const maybeIp = String(await db.getConfig('pos_printer_ip') || '');
            if (/^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/i.test(maybeIp)) await db.saveConfig('pos_printer_ip', '');
        }
        return { success: true, routeLabel, updates, config: updated, detected: det };
    }

    inferKind(html, opts = {}) {
        if (opts.kind) return opts.kind;
        const s = String(html || '');
        if (/ap-repair-a5/.test(s)) return 'page-a5';
        if (/ap-invoice|ap-repair-a4/.test(s)) return 'page';
        if (/ap-receipt|ap-repair-receipt|ap-repair-mini|ap-repair-sticker|ap-stock-label|ap-test-page|ap-ticket/.test(s)) return 'thermal';
        if (/width:\s*(80|58|57)mm/.test(s)) return 'thermal';
        return 'thermal';
    }

    paperWidthPx(cfg, html, kind) {
        const s = String(html || '');
        if (/ap-repair-sticker|ap-stock-label/.test(s)) return 384;
        if (cfg.paperType === '80mm') return 576;
        return 384;
    }

    async buildRaster(html, cfg, kind) {
        if (!window.AndroidPrintTemplates?.rasterizeToEscPos) throw new Error('Motor de rasterizado no disponible');
        const widthPx = this.paperWidthPx(cfg, html, kind);
        const esc = await window.AndroidPrintTemplates.rasterizeToEscPos(html, { widthPx });
        return esc;
    }

    measureThermalSizeMm(html, cfg) {
        const temp = document.createElement('div');
        temp.style.cssText = 'position:fixed;left:-10000px;top:0;width:0;height:0;overflow:visible;';
        temp.innerHTML = html;
        document.body.appendChild(temp);
        const doc = temp.querySelector('.ap-doc') || temp.firstElementChild;
        let widthMm = cfg.paperType === '80mm' ? 80 : (cfg.paperType === '57mm' ? 57 : 58);
        if (/ap-repair-sticker|ap-stock-label/.test(html)) { widthMm = 60; }
        let heightMm = 100;
        try {
            if (doc) {
                const w = doc.offsetWidth || 302;
                const h = doc.offsetHeight || doc.scrollHeight || 400;
                widthMm = Math.round((w * 0.264583) * 10) / 10 || widthMm;
                heightMm = Math.max(30, Math.ceil(h * 25.4 / 96) + 4);
            }
        } catch (_) {}
        temp.remove();
        return { widthMm, heightMm };
    }

    buildRoutes(cfg, det, html, kind, opts = {}) {
        const routes = [];
        const seen = new Set();
        const add = (r) => { const k = `${r.type}|${r.com || r.printer || r.ip || ''}`; if (!seen.has(k)) { seen.add(k); routes.push(r); } };
        const sysName = cfg.systemPrinter && det.windowsPrinters.some(p => p.name === cfg.systemPrinter) ? cfg.systemPrinter : '';
        const fallbackDefault = (det.realPrinters.find(p => p.isDefault) || det.realPrinters[0] || {}).name || '';
        const defaultName = sysName || fallbackDefault;
        const thermalQueue = (() => {
            if (sysName) {
                const p = det.windowsPrinters.find(x => x.name === sysName);
                if (this.isThermalPrinter(p)) return sysName;
            }
            if (det.thermalPrinters.length) return det.thermalPrinters[0].name;
            return '';
        })();
        const isPage = kind === 'page' || kind === 'page-a5';
        const pageInfo = kind === 'page-a5'
            ? { cssPageSize: '210mm 148mm', pageOpts: { widthMm: 210, heightMm: 148 }, landscape: true }
            : { cssPageSize: '210mm 297mm', pageOpts: { widthMm: 210, heightMm: 297 }, landscape: false };
        const thermalSize = isPage ? null : this.measureThermalSizeMm(html, cfg);

        const addSystemFallback = () => {
            if (isPage) {
                const target = defaultName || thermalQueue;
                if (target) add({ type: 'system-html', printer: target, pageOpts: pageInfo.pageOpts, cssPageSize: pageInfo.cssPageSize, landscape: pageInfo.landscape, label: 'Windows ' + target });
            } else if (thermalQueue) {
                add({ type: 'system-raw', printer: thermalQueue, widthPx: this.paperWidthPx(cfg, html, kind), label: 'Windows RAW ' + thermalQueue });
                if (defaultName) add({ type: 'system-html', printer: defaultName, pageOpts: { widthMm: thermalSize.widthMm, heightMm: thermalSize.heightMm }, cssPageSize: `${thermalSize.widthMm}mm ${thermalSize.heightMm}mm`, landscape: false, label: 'Windows ' + defaultName });
            } else if (defaultName) {
                add({ type: 'system-html', printer: defaultName, pageOpts: { widthMm: thermalSize.widthMm, heightMm: thermalSize.heightMm }, cssPageSize: `${thermalSize.widthMm}mm ${thermalSize.heightMm}mm`, landscape: false, label: 'Windows ' + defaultName });
            }
        };

        if (cfg.connectionType === 'bluetooth') {
            if (det.bluetoothOn) {
                const active = det.comPorts.find(p => p.port === cfg.comPort && (!p.bluetooth || p.outgoing));
                const com = active ? active.port : (det.outgoingCom || '');
                if (com) add({ type: 'bluetooth', com, baud: cfg.baud, label: `Bluetooth ${com}` });
            }
            addSystemFallback();
        } else if (cfg.connectionType === 'wifi') {
            if (cfg.ip) add({ type: 'wifi', ip: cfg.ip, port: cfg.port, label: `WiFi ${cfg.ip}:${cfg.port}` });
            addSystemFallback();
        } else {
            // system
            if (isPage) {
                const target = defaultName || thermalQueue;
                if (target) add({ type: 'system-html', printer: target, pageOpts: pageInfo.pageOpts, cssPageSize: pageInfo.cssPageSize, landscape: pageInfo.landscape, label: 'Windows ' + target });
            } else if (thermalQueue) {
                add({ type: 'system-raw', printer: thermalQueue, widthPx: this.paperWidthPx(cfg, html, kind), label: 'Windows RAW ' + thermalQueue });
                if (defaultName) add({ type: 'system-html', printer: defaultName, pageOpts: { widthMm: thermalSize.widthMm, heightMm: thermalSize.heightMm }, cssPageSize: `${thermalSize.widthMm}mm ${thermalSize.heightMm}mm`, landscape: false, label: 'Windows ' + defaultName });
            } else if (defaultName) {
                add({ type: 'system-html', printer: defaultName, pageOpts: { widthMm: thermalSize.widthMm, heightMm: thermalSize.heightMm }, cssPageSize: `${thermalSize.widthMm}mm ${thermalSize.heightMm}mm`, landscape: false, label: 'Windows ' + defaultName });
            }
        }
        return routes;
    }

    async executeRoute(route, html, cfg, kind, opts = {}) {
        const dryRun = !!opts.dryRun;
        if (route.type === 'bluetooth') {
            if (!window.api?.printer?.printComBytes) return { success: false, error: 'API Bluetooth no disponible' };
            const esc = await this.buildRaster(html, cfg, kind);
            if (dryRun) return { success: true, dryRun: true, meta: { width: esc.width, height: esc.height, bytes: esc.bytes, route: route.label } };
            const res = await window.api.printer.printComBytes(route.com, esc.base64, route.baud || cfg.baud || 9600);
            return { ...res, meta: { width: esc.width, height: esc.height, bytes: esc.bytes } };
        }
        if (route.type === 'wifi') {
            if (!window.api?.printer?.printWifiBytes) return { success: false, error: 'API WiFi no disponible' };
            const esc = await this.buildRaster(html, cfg, kind);
            if (dryRun) return { success: true, dryRun: true, meta: { width: esc.width, height: esc.height, bytes: esc.bytes, route: route.label } };
            const res = await window.api.printer.printWifiBytes(route.ip, route.port, esc.base64);
            return { ...res, meta: { width: esc.width, height: esc.height, bytes: esc.bytes } };
        }
        if (route.type === 'system-raw') {
            if (!window.api?.printer?.printSystemRaw) return { success: false, error: 'API impresión RAW Windows no disponible' };
            const localCfg = { ...cfg, paperType: route.widthPx === 576 ? '80mm' : cfg.paperType };
            const esc = await this.buildRaster(html, localCfg, kind);
            if (dryRun) return { success: true, dryRun: true, meta: { width: esc.width, height: esc.height, bytes: esc.bytes, route: route.label } };
            const res = await window.api.printer.printSystemRaw(route.printer, esc.base64, opts.title || 'ReparApp Premium');
            return { ...res, meta: { width: esc.width, height: esc.height, bytes: esc.bytes } };
        }
        if (route.type === 'system-html') {
            if (!window.api?.printer?.printSystemHtml) return { success: false, error: 'API impresión Windows no disponible' };
            const printOpts = {
                pageSize: route.pageOpts,
                cssPageSize: route.cssPageSize,
                landscape: !!route.landscape,
                copies: opts.copies || 1
            };
            if (dryRun) return { success: true, dryRun: true, meta: { route: route.label, pageOpts: route.pageOpts } };
            const res = await window.api.printer.printSystemHtml(route.printer, html, printOpts);
            return res;
        }
        return { success: false, error: 'Ruta de impresión desconocida' };
    }

    async print(html, opts = {}) {
        const cfg = await this.getConfig();
        const det = await this.detectAll();
        const kind = this.inferKind(html, opts);

        // Manejo de acción correctiva inmediata en config
        if (cfg.connectionType === 'bluetooth' && det.bluetoothOn && !det.comPorts.some(p => p.port === cfg.comPort && (!p.bluetooth || p.outgoing))) {
            if (det.outgoingCom) {
                await db.saveConfig('pos_printer_com', det.outgoingCom);
                cfg.comPort = det.outgoingCom;
            }
        }

        const routes = this.buildRoutes(cfg, det, html, kind, opts);
        const attempts = [];
        if (!routes.length) {
            let msg = 'No hay ruta de impresión disponible. ';
            if (cfg.connectionType === 'bluetooth' && !det.bluetoothOn) msg += 'Activa el Bluetooth de Windows.';
            else if (cfg.connectionType === 'bluetooth') msg += 'Enciende/empareja la impresora Bluetooth y pulsa DETECTAR.';
            else if (cfg.connectionType === 'wifi') msg += 'Configura la IP de la impresora WiFi.';
            else msg += 'Selecciona o instala una impresora en Windows.';
            if (!opts.silent && !opts.dryRun) app.showToast(msg, 'error');
            return { success: false, error: msg, attempts, kind };
        }

        for (const route of routes) {
            try {
                const res = await this.executeRoute(route, html, cfg, kind, opts);
                attempts.push({ route: route.type, target: route.com || route.printer || route.ip, success: !!res.success, error: res.error || null });
                if (res.success) {
                    if (!opts.dryRun && !opts.silent) {
                        if (attempts.length > 1) app.showToast(`Impreso con respaldo: ${route.label}`, 'success');
                        else {
                            const label = route.type === 'bluetooth' ? `Bluetooth (${route.com})` : route.type === 'wifi' ? `WiFi (${route.ip})` : `Windows (${route.printer})`;
                            app.showToast(`Ticket enviado a impresora ${label}`, 'success');
                        }
                    }
                    return { ...res, success: true, route: route.type, routeLabel: route.label, attempts, usedFallback: attempts.length > 1, kind, config: cfg, detected: det };
                }
                if (opts.dryRun) return { ...res, success: false, route: route.type, routeLabel: route.label, attempts, plannedRoutes: routes, kind };
            } catch (e) {
                attempts.push({ route: route.type, target: route.com || route.printer || route.ip, success: false, error: e.message || String(e) });
            }
        }
        const lastErr = attempts.filter(a => !a.success).slice(-1)[0]?.error || 'Error desconocido';
        if (!opts.silent && !opts.dryRun) {
            app.showToast('No se pudo imprimir: ' + lastErr, 'error');
        }
        return { success: false, error: lastErr, attempts, kind, config: cfg, detected: det };
    }

    async openDrawer() {
        try {
            const cfg = await this.getConfig();
            const pin = parseInt(await db.getConfig('cash_drawer_pin') || '2', 10) || 2;
            const pinByte = pin === 5 ? 1 : 0;
            const bytes = new Uint8Array([0x1B, 0x40, 0x1B, 0x70, pinByte, 0x19, 0xFA]);
            let binary = '';
            for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
            const base64 = btoa(binary);
            if (cfg.connectionType === 'bluetooth') {
                const det = await this.detectAll();
                let com = cfg.comPort;
                if (!com || !det.comPorts.some(p => p.port === com && (!p.bluetooth || p.outgoing))) com = det.outgoingCom || com;
                if (!det.bluetoothOn) { app.showToast('Activa el Bluetooth de Windows para abrir el cajón', 'error'); return { success: false, error: 'Bluetooth apagado' }; }
                if (!com) { app.showToast('No hay puerto COM Bluetooth para el cajón', 'error'); return { success: false, error: 'Sin COM' }; }
                const res = await window.api.printer.printComBytes(com, base64, cfg.baud || 9600);
                if (res.success) app.showToast('Comando de apertura de cajón enviado (' + com + ')', 'success');
                else app.showToast('Error cajón: ' + res.error, 'error');
                return res;
            }
            if (cfg.connectionType === 'wifi') {
                if (!cfg.ip) { app.showToast('Configura la IP de la impresora WiFi', 'error'); return { success: false, error: 'Sin IP' }; }
                const res = await window.api.printer.printWifiBytes(cfg.ip, cfg.port, base64);
                if (res.success) app.showToast('Comando de apertura de cajón enviado (WiFi)', 'success');
                else app.showToast('Error cajón: ' + res.error, 'error');
                return res;
            }
            // Ruta Windows: usar cola RAW del sistema si está configurada, o impresora predeterminada
            const det = await this.detectAll();
            const printerName = cfg.systemPrinter || det.defaultPrinter;
            if (!printerName) { app.showToast('No hay impresora Windows configurada para el cajón', 'error'); return { success: false, error: 'Sin impresora' }; }
            if (window.api?.printer?.printSystemRaw) {
                const raw = await window.api.printer.printSystemRaw(printerName, base64, 'Abrir cajón');
                if (raw.success) app.showToast('Comando de apertura de cajón enviado (' + printerName + ')', 'success');
                else app.showToast('Error cajón: ' + raw.error, 'error');
                return raw;
            }
            return { success: false, error: 'API de cajón no disponible' };
        } catch (e) {
            app.showToast('Error cajón: ' + (e.message || e), 'error');
            return { success: false, error: e.message };
        }
    }

    async testPrint() {
        if (!window.AndroidPrintTemplates) throw new Error('Plantillas de impresión no disponibles');
        const html = await window.AndroidPrintTemplates.testPage();
        return await this.print(html, { kind: 'thermal', title: 'ReparApp Premium - Test de impresión' });
    }

    renderDiagnosticsHtml(diag) {
        const { issues, config, detected } = diag;
        const html = [];
        if (!issues.length) html.push('<div style="color:var(--status-completed,#10b981);font-weight:700;">✅ Impresión lista</div>');
        for (const issue of issues) {
            const color = issue.severity === 'error' ? 'var(--status-rejected,#ef4444)' : issue.severity === 'warning' ? 'var(--status-pending,#f59e0b)' : 'var(--text-secondary,#9ca3af)';
            const icon = issue.severity === 'error' ? '❌' : issue.severity === 'warning' ? '⚠️' : 'ℹ️';
            let actionHtml = '';
            if (issue.action?.type === 'open-bluetooth') actionHtml = ` <button type="button" class="btn btn-secondary btn-sm" onclick="window.settingsUI.openBluetoothSettings()">Abrir Bluetooth</button>`;
            else if (issue.action?.type === 'detect') actionHtml = ` <button type="button" class="btn btn-secondary btn-sm" onclick="window.settingsUI.detectComPorts()">Detectar</button>`;
            else if (issue.action?.type === 'fix-com') actionHtml = ` <button type="button" class="btn btn-secondary btn-sm" onclick="window.settingsUI.applySuggestedCom('${issue.action.value}')">Usar ${issue.action.value}</button>`;
            else if (issue.action?.type === 'fix-system') actionHtml = ` <button type="button" class="btn btn-secondary btn-sm" onclick="window.settingsUI.applySuggestedPrinter('${issue.action.value.replace(/'/g, "\\'")}')">Usar ${issue.action.value}</button>`;
            html.push(`<div style="display:flex;gap:8px;align-items:flex-start;padding:5px 0;border-bottom:1px dashed var(--border-color,#333);font-size:.8rem;color:${color};"><span>${icon}</span><div style="flex:1;">${issue.message}${actionHtml}</div></div>`);
        }
        const devices = [];
        if (detected.btPorts.length) devices.push('Bluetooth: ' + detected.btPorts.map(p => `${p.port}${p.outgoing ? ' (salida)' : ' (entrada)'}`).join(', '));
        if (detected.windowsPrinters.length) devices.push('Windows: ' + detected.windowsPrinters.map(p => p.name + (p.isDefault ? ' ★' : '')).join(', '));
        if (detected.bluetoothOn === false) devices.push('Bluetooth Windows: APAGADO');
        if (config.connectionType) devices.push('Ruta actual: ' + config.connectionType.toUpperCase() + (config.connectionType === 'bluetooth' ? ' ' + (config.comPort || '—') : config.connectionType === 'wifi' ? ' ' + (config.ip || '—') : ' ' + (config.systemPrinter || '(predeterminada)')));
        const summary = devices.length ? `<div style="margin-top:8px;font-size:.75rem;color:var(--text-tertiary,#9ca3af);line-height:1.5;">${devices.join('<br>')}</div>` : '';
        return `<div>${html.join('')}${summary}</div>`;
    }

    async refreshSettingsUI() {
        const box = document.getElementById('printer-universal-status');
        if (!box) return null;
        try {
            box.innerHTML = '<div style="font-size:.8rem;color:var(--text-tertiary);">Analizando impresoras...</div>';
            const diag = await this.diagnose();
            box.innerHTML = this.renderDiagnosticsHtml(diag);
            const hint = document.getElementById('pos-printer-com-hint');
            if (hint && diag.detected.btPorts.length) {
                hint.textContent = 'Detectado: ' + diag.detected.btPorts.map(p => `${p.port}${p.outgoing ? ' ' + p.name + ' (salida)' : ' (entrada)'}`).join(' | ');
            }
            const sysHint = document.getElementById('pos-printer-name-hint');
            if (sysHint && diag.detected.windowsPrinters.length) {
                sysHint.textContent = 'Impresoras Windows: ' + diag.detected.windowsPrinters.map(p => p.name + (p.isDefault ? ' ★' : '')).join(' | ');
            }
            const dl = document.getElementById('windows-printers-datalist');
            if (dl) dl.innerHTML = diag.detected.windowsPrinters.map(p => `<option value="${p.name.replace(/"/g, '&quot;')}"></option>`).join('');
            return diag;
        } catch (e) {
            box.innerHTML = `<div style="color:var(--status-rejected);font-size:.8rem;">Error de diagnóstico: ${e.message || e}</div>`;
            return null;
        }
    }
}

// Evitar ReferenceError en executeRoute (sin lógica extra)
window.universalPrinter = new UniversalPrinter();
