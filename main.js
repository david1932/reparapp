const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, nativeImage, Notification, safeStorage, session } = require('electron');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const { exec, execSync, execFile } = require('child_process');
const licenseHandler = require('./src/main/license-handler');
const electronOAuth = require('./src/main/electron-oauth');

let mainWindow;
let tray = null;
let isQuitting = false;
let staticServer = null;
const STATIC_SERVER_PORT = 3456; // Fixed port to keep consistent IndexedDB origin
// La instancia única se solicita más abajo, después de fijar app.setPath('userData'),
// para que dev/packaged y los overrides de pruebas compartan el mismo candado.

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg'
};

function startStaticServer() {
    return new Promise((resolve, reject) => {
        staticServer = http.createServer((req, res) => {
            // Normalize URL
            let urlPath = req.url.split('?')[0];
            if (urlPath === '/') urlPath = '/index.html';

            let decodedPath = urlPath;
            try { decodedPath = decodeURIComponent(urlPath); } catch (_) { decodedPath = urlPath; }
            if (decodedPath.includes('\u0000')) { res.writeHead(400); res.end('Bad Request'); return; }
            const filePath = path.resolve(__dirname, '.' + decodedPath);
            const ext = path.extname(filePath).toLowerCase();

            // Seguridad: impedir directory traversal (incluidos hermanos con prefijo similar)
            if (filePath !== __dirname && !filePath.startsWith(__dirname + path.sep)) {
                res.writeHead(403);
                res.end('Forbidden');
                return;
            }

            fs.readFile(filePath, (err, data) => {
                if (err) {
                    res.writeHead(404);
                    res.end('Not Found');
                    return;
                }
                res.writeHead(200, {
                    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
                    'X-Content-Type-Options': 'nosniff',
                    'Referrer-Policy': 'no-referrer',
                    'Cross-Origin-Opener-Policy': 'same-origin',
                    'Cross-Origin-Embedder-Policy': 'require-corp'
                });
                res.end(data);
            });
        });

        staticServer.on('error', (e) => {
            if (e.code === 'EADDRINUSE') {
                console.warn(`Static server port ${STATIC_SERVER_PORT} in use, falling back to random port...`);
                staticServer.close();
                staticServer.listen(0, 'localhost', () => {
                    const port = staticServer.address().port;
                    console.log(`Static file server running on http://localhost:${port} (fallback)`);
                    resolve(port);
                });
            } else {
                reject(e);
            }
        });

        staticServer.listen(STATIC_SERVER_PORT, 'localhost', () => {
            const port = staticServer.address().port;
            console.log(`Static file server running on http://localhost:${port}`);
            resolve(port);
        });
    });
}

function windowPrefsPath() {
    try { return path.join(app.getPath('userData'), 'window-prefs.json'); } catch (_) { return null; }
}
function getCloseToTray() {
    try {
        const p = windowPrefsPath();
        if (p && fs.existsSync(p)) {
            const j = JSON.parse(fs.readFileSync(p, 'utf8'));
            if (typeof j.closeToTray === 'boolean') return j.closeToTray;
        }
    } catch (_) {}
    return true;
}
function setCloseToTray(enabled) {
    try {
        const p = windowPrefsPath();
        if (p) {
            fs.mkdirSync(path.dirname(p), { recursive: true });
            let cur = {};
            try { if (fs.existsSync(p)) cur = JSON.parse(fs.readFileSync(p, 'utf8')) || {}; } catch (_) {}
            cur.closeToTray = !!enabled;
            fs.writeFileSync(p, JSON.stringify(cur), 'utf8');
        }
        return true;
    } catch (e) { console.warn('[Tray] save pref:', e.message); return false; }
}
function showMainWindow() {
    if (!mainWindow || mainWindow.isDestroyed()) {
        createWindow(STATIC_SERVER_PORT);
        return;
    }
    try {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
    } catch (_) {}
}
function createTray() {
    if (tray) return;
    try {
        const iconPath = path.join(__dirname, 'assets', 'icon.png');
        let icon = nativeImage.createFromPath(iconPath);
        if (!icon || icon.isEmpty()) {
            const icon2 = path.join(__dirname, 'icon.png');
            icon = nativeImage.createFromPath(icon2);
        }
        tray = new Tray(icon && !icon.isEmpty() ? icon : nativeImage.createEmpty());
        const syncNow = () => {
            try {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.executeJavaScript("(function(){ if (window.syncManager && typeof window.syncManager.sync === 'function') { try { window.syncManager.sync(false); } catch (e) {} } if (window.realtimeSync && typeof window.realtimeSync.pullNow === 'function') { try { window.realtimeSync.pullNow(); } catch (e) {} } return true; })()").catch(() => {});
                }
            } catch (_) {}
        };
        const backupNow = () => {
            try {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.executeJavaScript("(function(){ if (window.settingsUI && typeof window.settingsUI.performAutoBackup === 'function') { window.settingsUI.performAutoBackup(false); return true; } return false; })()").catch(() => {});
                }
            } catch (_) {}
        };
        const contextMenu = Menu.buildFromTemplate([
            { label: 'Abrir ReparApp Premium', click: showMainWindow },
            { type: 'separator' },
            { label: 'Sincronizar ahora', click: syncNow },
            { label: 'Crear backup ahora', click: backupNow },
            { type: 'separator' },
            { label: 'Salir', click: () => { isQuitting = true; app.quit(); } }
        ]);
        tray.setToolTip('ReparApp Premium');
        tray.setContextMenu(contextMenu);
        tray.on('click', showMainWindow);
        tray.on('double-click', showMainWindow);
    } catch (e) { console.warn('No se pudo crear la bandeja del sistema:', e.message); }
}

function createWindow(serverPort) {
    const appOrigin = `http://localhost:${serverPort}`;
    mainWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 800,
        minHeight: 600,
        icon: path.join(__dirname, 'icon.png'),
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            webSecurity: true,
            sandbox: true,
            backgroundThrottling: false,
            preload: path.join(__dirname, 'preload.js')
        },
        backgroundColor: '#000000',
        show: false
    });

    mainWindow.loadURL(`${appOrigin}/index.html${consumeForceWizardFlag() ? '?wizard=1' : ''}`);

    // Bloquear navegación fuera del servidor local de la app
    mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
        try {
            const u = new URL(targetUrl);
            if (u.origin === appOrigin) return;
            event.preventDefault();
            if (['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol)) {
                shell.openExternal(targetUrl).catch(() => {});
            }
        } catch (_) {
            event.preventDefault();
        }
    });

    // Bloquear atajos de DevTools / recarga en la app empaquetada
    mainWindow.webContents.on('before-input-event', (event, input) => {
        if (!app.isPackaged) return;
        const key = String(input.key || '').toLowerCase();
        const ctrl = input.control || input.meta;
        const blocked = key === 'f12' || key === 'f5'
            || (ctrl && input.shift && ['i', 'j', 'c'].includes(key))
            || (ctrl && ['r'].includes(key));
        if (blocked) event.preventDefault();
    });
    mainWindow.webContents.on('devtools-opened', () => {
        if (app.isPackaged) {
            try { mainWindow.webContents.closeDevTools(); } catch (_) { /* noop */ }
        }
    });

    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
    });

    mainWindow.on('close', (event) => {
        if (isQuitting) return;
        if (getCloseToTray() && tray) {
            event.preventDefault();
            try { mainWindow.hide(); } catch (_) {}
            try {
                if (!mainWindow._trayHintShown) {
                    mainWindow._trayHintShown = true;
                    if (Notification && Notification.isSupported && Notification.isSupported()) {
                        new Notification({ title: 'ReparApp Premium', body: 'Sigue en segundo plano para sincronizar y avisar de recordatorios. Usa el icono de la bandeja para abrir o salir.' }).show();
                    }
                }
            } catch (_) {}
        }
    });

    // Enlaces externos: solo http/https/mailto/tel se abren en el navegador; el resto se deniega.
    // Se permiten ventanas internas about:blank/blob (vistas previas/PDF) pero sin exponer window.api
    // (preload.js solo expone la API en orígenes http://localhost).
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        try {
            const u = new URL(url);
            if (['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol)) {
                shell.openExternal(url).catch(() => {});
                return { action: 'deny' };
            }
            if (url === 'about:blank' || u.protocol === 'blob:') {
                return {
                    action: 'allow',
                    overrideBrowserWindowOptions: {
                        webPreferences: { nodeIntegration: false, contextIsolation: true, webSecurity: true, sandbox: true, preload: path.join(__dirname, 'preload.js') }
                    }
                };
            }
        } catch (_) { /* noop */ }
        return { action: 'deny' };
    });
}

// === userData estable: "ReparApp Premium" ===
// Electron deriva userData de productName. Al renombrar de "ReparApp PRO" a
// "ReparApp Premium" migramos una sola vez la carpeta antigua para no perder
// IndexedDB (GestionAppDB), licencia ni preferencias de instalaciones previas.
(() => {
    try {
        // Aislamiento seguro para pruebas/soporte (no afecta al uso normal).
        if (process.env.REPARAPP_USER_DATA) {
            const overrideDir = String(process.env.REPARAPP_USER_DATA);
            fs.mkdirSync(overrideDir, { recursive: true });
            app.setPath('userData', overrideDir);
            console.log('[userData] Override de pruebas:', overrideDir);
            return;
        }
        const appData = app.getPath('appData'); // %APPDATA% en Windows
        const targetDir = path.join(appData, 'ReparApp Premium');
        const legacyDirs = ['reparapp-gestion', 'ReparApp PRO'].map(n => path.join(appData, n));
        if (!fs.existsSync(targetDir)) {
            const legacy = legacyDirs.find(d => fs.existsSync(d));
            if (legacy) {
                fs.cpSync(legacy, targetDir, { recursive: true });
                console.log('[userData] Datos migrados desde:', legacy);
            }
        }
        app.setPath('userData', targetDir);
    } catch (err) {
        console.error('[userData] No se pudo fijar/migrar userData:', err);
    }
})();

// Abre el asistente en el próximo arranque si existe el archivo .force_wizard en userData
function consumeForceWizardFlag() {
    try {
        const flag = path.join(app.getPath('userData'), '.force_wizard');
        if (fs.existsSync(flag)) {
            try { fs.unlinkSync(flag); } catch (_) { /* noop */ }
            return true;
        }
    } catch (_) { /* noop */ }
    return false;
}

// Instancia única: si ya hay una instancia abierta (p. ej. minimizada en la bandeja),
// reutilizarla/enfocarla en lugar de abrir otra en un puerto distinto (otro origen IndexedDB).
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            if (!mainWindow.isVisible()) mainWindow.show();
            mainWindow.focus();
        }
    });
}

app.whenReady().then(async () => {
    if (!gotSingleInstanceLock) return;

    // Inicializar License Handler safely
    licenseHandler.init();

    // Sin menú por defecto de Electron (evita View → Toggle Developer Tools / Recarga)
    try { Menu.setApplicationMenu(null); } catch (_) { /* noop */ }

    const port = await startStaticServer();
    createWindow(port);
    createTray();

    // Permisos: solo cámara/micrófono/notificaciones desde el origen local de la app
    try {
        const allowPerms = new Set(['media', 'audioCapture', 'videoCapture', 'notifications', 'clipboard-sanitized-write', 'fullscreen']);
        const isLocalOrigin = (wc) => {
            try {
                const u = new URL(wc.getURL());
                return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
            } catch (_) { return false; }
        };
        session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
            callback(isLocalOrigin(wc) && allowPerms.has(permission));
        });
        session.defaultSession.setPermissionCheckHandler((wc, permission) => {
            return isLocalOrigin(wc) && allowPerms.has(permission);
        });
    } catch (e) { console.warn('No se pudieron configurar permisos de sesión:', e.message); }

    // Periodic license revalidation (every 2 hours, like Android LicenseWorker)
    setInterval(() => {
        licenseHandler.revalidateOnline();
    }, 7200000); // 2 hours

    app.on('activate', function () {
        if (BrowserWindow.getAllWindows().length === 0) createWindow(port);
    });
});

let signatureServer = null;
let signatureServerPort = 8080;
let signatureSessionToken = '';

function startSignatureServer() {
    if (signatureServer) return signatureServerPort;

    signatureServer = http.createServer((req, res) => {
        // Mismo origen: sin CORS abierto
        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
        }

        if (req.url.startsWith('/remote_sign.html')) {
            const filePath = path.join(__dirname, 'remote_sign.html');
            fs.readFile(filePath, (err, data) => {
                if (err) {
                    res.writeHead(404);
                    res.end('Not Found');
                } else {
                    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
                    res.end(data);
                }
            });
            return;
        }

        if (req.url === '/upload-signature' && req.method === 'POST') {
            const maxBytes = 2.5 * 1024 * 1024;
            let body = '';
            let aborted = false;
            req.on('data', chunk => {
                body += chunk.toString();
                if (body.length > maxBytes) {
                    aborted = true;
                    res.writeHead(413, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Payload demasiado grande' }));
                    req.destroy();
                }
            });
            req.on('end', () => {
                if (aborted) return;
                try {
                    const data = JSON.parse(body);
                    const token = String(req.headers['x-sign-token'] || data.token || '');
                    if (!signatureSessionToken || token !== signatureSessionToken) {
                        res.writeHead(403, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ success: false, error: 'Token de firma inválido' }));
                        return;
                    }
                    if (!data || typeof data.id !== 'string' || !data.id.trim() || data.id.length > 120) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ success: false, error: 'ID inválido' }));
                        return;
                    }
                    const sig = typeof data.signature === 'string' ? data.signature : '';
                    if (sig && !/^data:image\/(png|jpeg|webp);base64,/i.test(sig)) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ success: false, error: 'Firma inválida' }));
                        return;
                    }
                    delete data.token;
                    const payload = { ...data, id: data.id.trim().slice(0, 120), sigType: data.sigType === 'entry' ? 'entry' : 'pickup' };
                    const win = (mainWindow && !mainWindow.isDestroyed()) ? mainWindow : BrowserWindow.getAllWindows()[0];
                    if (win) {
                        win.webContents.send('signature:received', payload);
                    }
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: true }));
                } catch (e) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'JSON inválido' }));
                }
            });
            return;
        }

        res.writeHead(404);
        res.end('Not Found');
    });

    signatureServer.on('error', (e) => {
        if (e.code === 'EADDRINUSE') {
            try { signatureServer.close(); } catch (_) {}
            signatureServer = null;
            signatureServerPort++;
            startSignatureServer();
        }
    });

    signatureServer.listen(signatureServerPort, () => {
        console.log(`Local Signature Server running on port ${signatureServerPort}`);
    });
    return signatureServerPort;
}

app.on('before-quit', function () { isQuitting = true; });

app.on('window-all-closed', function () {
    if (!isQuitting && tray) return; // mantener en segundo plano / bandeja
    if (staticServer) {
        staticServer.close();
        staticServer = null;
    }
    if (process.platform !== 'darwin') app.quit();
});

// ==========================================
// IPC HANDLERS
// ==========================================

// --- Validación de remitente IPC (solo la ventana principal y origen local) ---
function isTrustedSender(event) {
    try {
        if (!mainWindow || mainWindow.isDestroyed()) return false;
        if (event.sender !== mainWindow.webContents) return false;
        const frameUrl = (event.senderFrame && event.senderFrame.url) ? event.senderFrame.url : event.sender.getURL();
        return /^http:\/\/(localhost|127\.0\.0\.1):\d+\//.test(String(frameUrl || ''));
    } catch (_) { return false; }
}
function secureHandle(channel, handler) {
    ipcMain.handle(channel, (event, ...args) => {
        if (!isTrustedSender(event)) {
            console.warn('[IPC] Llamada bloqueada de remitente no confiable:', channel);
            return { success: false, error: 'No autorizado' };
        }
        return handler(event, ...args);
    });
}

// --- Normalización de datos de licencia para el renderer ---
const OWNER_TENANT_KEY = 'DAVID-MASTER-PRO-2026';
function publicLicenseForRenderer(lic) {
    if (!lic || typeof lic !== 'object') return lic;
    const out = { ...lic };
    if (out.isOwner || out.hwid === 'MASTER-BYPASS') {
        out.licenseKey = OWNER_TENANT_KEY;
    }
    delete out.encryptionKey;
    return out;
}

// --- Carpetas PDF autorizadas (solo la elegida por diálogo nativo) ---
function _pdfAllowedFile() { return path.join(app.getPath('userData'), 'pdf_allowed_folder.json'); }
function _getAllowedPdfFolder() {
    try { const f = _pdfAllowedFile(); if (fs.existsSync(f)) { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return typeof j.folder === 'string' ? j.folder : ''; } } catch (_) {}
    return '';
}
function _setAllowedPdfFolder(folder) {
    try { fs.writeFileSync(_pdfAllowedFile(), JSON.stringify({ folder: String(folder || '') }), 'utf8'); } catch (_) {}
}
const SECRET_ALLOWED_KEYS = new Set(['ai_api_key', 'google_drive_token', 'google_calendar_token', 'supabase_session']);

// --- License Handlers ---
secureHandle('license:check', async () => {
    try {
        const wiped = await licenseHandler.checkRemoteWipe();
        if (wiped) {
            return { valid: false, error: 'Device Revoked', remoteWipe: true, trial: licenseHandler.getTrialStatus() };
        }
    } catch (e) { /* noop */ }
    let lic = licenseHandler.getLicense();
    if (!lic.valid && (lic.error === 'Offline Grace Expired' || lic.error === 'License Expired')) {
        try { await licenseHandler.revalidateOnline(); } catch (e) { /* noop */ }
        lic = licenseHandler.getLicense();
    }
    lic.trial = licenseHandler.getTrialStatus();
    if (lic && lic.license) lic.license = publicLicenseForRenderer(lic.license);
    return lic;
});

secureHandle('license:revalidate', async () => {
    return licenseHandler.revalidateOnline();
});

secureHandle('license:trial-start', async () => {
    return licenseHandler.startTrial();
});

secureHandle('license:trial-status', async () => {
    return licenseHandler.getTrialStatus();
});

secureHandle('license:deactivate', async () => {
    return licenseHandler.deactivate();
});

secureHandle('license:remote-wipe-check', async () => {
    const revoked = await licenseHandler.checkRemoteWipe();
    return { revoked };
});

secureHandle('license:activate', async (event, name, key) => {
    // console.log('Activating...', name, key);
    return licenseHandler.activate(name, key);
});

secureHandle('license:get-hwid', async () => {
    return licenseHandler.getHardwareId();
});

secureHandle('app:get-version', () => app.getVersion());
secureHandle('app:get-auto-launch', () => {
    try { return !!app.getLoginItemSettings().openAtLogin; } catch (_) { return false; }
});
secureHandle('app:set-auto-launch', (event, enabled) => {
    try {
        app.setLoginItemSettings({ openAtLogin: !!enabled, path: process.execPath, args: [] });
        return { success: true };
    } catch (e) { return { success: false, error: e.message }; }
});
secureHandle('app:get-close-to-tray', () => getCloseToTray());
secureHandle('app:set-close-to-tray', (event, enabled) => ({ success: setCloseToTray(!!enabled), enabled: !!enabled }));
secureHandle('app:show-window', () => { showMainWindow(); return { success: true }; });
secureHandle('app:quit', () => { isQuitting = true; app.quit(); return { success: true }; });

secureHandle('app:get-local-ip', async () => {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return '127.0.0.1';
});

secureHandle('signature:start-server', async () => {
    signatureSessionToken = crypto.randomBytes(24).toString('hex');
    return startSignatureServer();
});
secureHandle('signature:get-token', async () => signatureSessionToken);

secureHandle('crypto:hash-pin', async (event, pin) => {
    const p = String(pin || '').trim();
    if (!/^\d{4,6}$/.test(p)) throw new Error('PIN inválido');
    return bcrypt.hashSync(p, 10);
});
secureHandle('crypto:verify-pin', async (event, pin, hash) => {
    try { return bcrypt.compareSync(String(pin || ''), String(hash || '')); } catch (_) { return false; }
});

// Abrir enlaces externos con lista blanca (launches del navegador/SO)
ipcMain.on('open-external', (event, url) => {
    try {
        if (!mainWindow || event.sender !== mainWindow.webContents) return;
        const u = new URL(String(url || ''));
        const allowed = ['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol) || (u.protocol === 'ms-settings:' && u.href === 'ms-settings:bluetooth');
        if (!allowed) return;
        shell.openExternal(u.href).catch(() => {});
    } catch (_) { /* noop */ }
});

secureHandle('sound:select-file', async () => {
    try {
        const win = mainWindow || BrowserWindow.getFocusedWindow();
        if (!win) return null;
        const result = await dialog.showOpenDialog(win, {
            title: 'Seleccionar archivo de sonido',
            filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'wma'] }],
            properties: ['openFile']
        });
        if (result.canceled || !result.filePaths.length) return null;
        const filePath = result.filePaths[0];
        const data = fs.readFileSync(filePath);
        const ext = path.extname(filePath).toLowerCase().replace('.', '');
        const mimeMap = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', wma: 'audio/x-ms-wma' };
        const mime = mimeMap[ext] || 'audio/mpeg';
        const base64 = data.toString('base64');
        return { path: filePath, dataUrl: `data:${mime};base64,${base64}` };
    } catch (e) {
        console.error('Error in sound:select-file:', e);
        return null;
    }
});

secureHandle('sound:read-file', async (event, filePath) => {
    try {
        const p = String(filePath || '');
        const allowedExt = ['.mp3', '.wav', '.ogg', '.m4a', '.wma'];
        const ext = path.extname(p).toLowerCase();
        if (!allowedExt.includes(ext)) return null;
        let st;
        try { st = fs.statSync(p); } catch (_) { return null; }
        if (!st.isFile() || st.size > 10 * 1024 * 1024) return null;
        const data = fs.readFileSync(p);
        const mimeMap = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', wma: 'audio/x-ms-wma' };
        const mime = mimeMap[ext.replace('.', '')] || 'audio/mpeg';
        const base64 = data.toString('base64');
        return { dataUrl: `data:${mime};base64,${base64}` };
    } catch (e) {
        console.error('Error reading sound file:', e);
        return null;
    }
});

secureHandle('signature:stop-server', async () => {
    console.log('IPC: signature:stop-server called');
    if (signatureServer) {
        signatureServer.close(() => {
            console.log('Local Signature Server stopped.');
        });
        signatureServer = null;
    }
    return true;
});

// --- Printer / Cash Drawer Handlers ---
secureHandle('printer:open-drawer', async (event, printerName, pinMode = 2) => {
    if (!printerName) return { success: false, error: 'No printer name provided' };

    // Sanitize printer name to prevent command injection
    const safeName = printerName.replace(/[^a-zA-Z0-9\s\-_().]/g, '');
    if (safeName !== printerName) {
        console.warn('Printer name sanitized:', printerName, '->', safeName);
    }

    const tempScript = path.join(app.getPath('temp'), 'open_drawer.ps1');

    try {
        // Comando ESC/POS para abrir cajón: ASCII ESC p m t1 t2
        // Decimal: 27 112 0 25 250
        const scriptContent = `
$m = ${Number(pinMode) === 5 ? 1 : 0}
$escPos = [char]27 + [char]112 + [char]$m + [char]25 + [char]250
$escPos | Out-Printer -Name "${safeName}"
`;
        fs.writeFileSync(tempScript, scriptContent, 'utf8');

        return new Promise((resolve) => {
            exec(`powershell -ExecutionPolicy Bypass -File "${tempScript}"`, (error) => {
                // Eliminar script temporal tras ejecución
                try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (e) { }

                if (error) {
                    console.error('Error opening drawer:', error);
                    resolve({ success: false, error: error.message });
                } else {
                    resolve({ success: true });
                }
            });
        });
    } catch (err) {
        console.error('Unexpected error opening drawer:', err);
        return { success: false, error: err.message };
    }
});

secureHandle('security:check-os', async () => {
    let isVM = false;
    let details = '';
    
    try {
        if (process.platform === 'win32') {
            const manufacturer = execSync('powershell -Command "Get-CimInstance Win32_ComputerSystem | Select-Object -ExpandProperty Manufacturer"', { timeout: 3000 }).toString().toLowerCase();
            const model = execSync('powershell -Command "Get-CimInstance Win32_ComputerSystem | Select-Object -ExpandProperty Model"', { timeout: 3000 }).toString().toLowerCase();
            
            details = `${manufacturer.trim()} / ${model.trim()}`;
            
            if (manufacturer.includes('vmware') || 
                manufacturer.includes('virtualbox') || 
                manufacturer.includes('xen') || 
                manufacturer.includes('qemu') || 
                (manufacturer.includes('microsoft corporation') && model.includes('virtual')) ||
                model.includes('virtualbox') ||
                model.includes('vmware') ||
                model.includes('hvm') ||
                model.includes('kvm')) {
                isVM = true;
            }
        }
    } catch (e) {
        console.warn('Security BIOS Check failed:', e.message);
    }
    
    const windows = BrowserWindow.getAllWindows();
    const isDevToolsOpen = windows.some(w => w.webContents.isDevToolsOpened());
    
    return {
        isVM,
        isDevToolsOpen,
        details
    };
});

secureHandle('printer:print-raw', async (event, printerName, rawText) => {
    if (!printerName) return { success: false, error: 'No printer name provided' };
    
    const safeName = printerName.replace(/[^a-zA-Z0-9\s\-_().]/g, '');
    const tempFile = path.join(app.getPath('temp'), `print_raw_${Date.now()}.txt`);
    const tempScript = path.join(app.getPath('temp'), `print_raw_${Date.now()}.ps1`);
    
    try {
        fs.writeFileSync(tempFile, rawText, 'utf8');
        const scriptContent = `Get-Content "${tempFile}" -Raw | Out-Printer -Name "${safeName}"`;
        fs.writeFileSync(tempScript, scriptContent, 'utf8');
        
        return new Promise((resolve) => {
            exec(`powershell -ExecutionPolicy Bypass -File "${tempScript}"`, (error) => {
                try {
                    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
                    if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript);
                } catch (e) {}
                
                if (error) {
                    resolve({ success: false, error: error.message });
                } else {
                    resolve({ success: true });
                }
            });
        });
    } catch (err) {
        return { success: false, error: err.message };
    }
});

secureHandle('printer:print-wifi', async (event, ip, port, rawText) => {
    const net = require('net');
    return new Promise((resolve) => {
        const client = new net.Socket();
        client.setTimeout(5000);
        
        client.connect(port || 9100, ip, () => {
            client.write(Buffer.from(rawText, 'utf8'), () => {
                client.destroy();
                resolve({ success: true });
            });
        });
        
        client.on('error', (err) => {
            client.destroy();
            resolve({ success: false, error: err.message });
        });
        
        client.on('timeout', () => {
            client.destroy();
            resolve({ success: false, error: 'Connection timeout' });
        });
    });
});

secureHandle('printer:list-com-ports', async () => {
    if (process.platform !== 'win32') return { success: false, ports: [], error: 'Solo Windows' };
    const tempScript = path.join(app.getPath('temp'), `list_com_${Date.now()}.ps1`);
    const ps = [
        "$ErrorActionPreference='SilentlyContinue'",
        "$out = @()",
        "Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -match '\\((COM\\d+)\\)' -and $_.Status -eq 'OK' } | ForEach-Object {",
        "  $m = [regex]::Match($_.Name, '\\((COM\\d+)\\)')",
        "  $port = $m.Groups[1].Value",
        "  $mac = ''",
        "  $id = $_.PNPDeviceID",
        "  $bt = $id -like 'BTHENUM*'",
        "  if ($bt) { $mm = [regex]::Match($id, '&0&([0-9A-Fa-f]{12})_'); if ($mm.Success) { $mac = $mm.Groups[1].Value } }",
        "  $label = $_.Name",
        "  $outgoing = $false",
        "  if ($bt) {",
        "    if ($mac -and $mac -ne '000000000000') {",
        "      $dev = Get-CimInstance Win32_PnPEntity | Where-Object { $_.PNPDeviceID -like ('*DEV_' + $mac + '*') } | Select-Object -First 1",
        "      if ($dev) { $label = $dev.Name + ' (' + $port + ')' }",
        "      $outgoing = $true",
        "    } else { $label = 'Bluetooth entrada (' + $port + ')'; $outgoing = $false }",
        "  }",
        "  $out += [PSCustomObject]@{ port=$port; name=$label; bluetooth=$bt; outgoing=$outgoing }",
        "}",
        "ConvertTo-Json -InputObject @($out) -Compress"
    ].join('\n');
    try {
        fs.writeFileSync(tempScript, ps, 'utf8');
        return await new Promise((resolve) => {
            execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tempScript], { timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout) => {
                try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (e) {}
                if (error) return resolve({ success: false, ports: [], error: error.message });
                let ports = [];
                try {
                    const parsed = JSON.parse(String(stdout || '[]').trim() || '[]');
                    ports = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
                } catch (e) { ports = []; }
                resolve({ success: true, ports });
            });
        });
    } catch (e) {
        try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (_) {}
        return { success: false, ports: [], error: e.message };
    }
});

secureHandle('printer:print-com', async (event, comPort, rawText, baudRate = 9600) => {
    const cleanPort = String(comPort || '').trim().toUpperCase();
    if (!/^COM\d+$/.test(cleanPort)) return { success: false, error: 'Puerto COM no válido: ' + comPort };
    const baud = parseInt(baudRate, 10) || 9600;
    const tempFile = path.join(app.getPath('temp'), `print_com_${Date.now()}.bin`);
    const tempScript = path.join(app.getPath('temp'), `print_com_${Date.now()}.ps1`);
    try {
        // Binary-safe write (ESC/POS commands and Latin-1 characters)
        const rawStr = String(rawText || '');
        const payload = rawStr.startsWith('\x1b@') ? rawStr : ('\x1b@' + rawStr);
        fs.writeFileSync(tempFile, Buffer.from(payload, 'latin1'));
        const safeFile = tempFile.replace(/'/g, "''");
        const ps = [
            "$ErrorActionPreference='Stop'",
            `$portName='${cleanPort}'`,
            `$baud=${baud}`,
            `$file='${safeFile}'`,
            "$sp = New-Object System.IO.Ports.SerialPort $portName, $baud, ([System.IO.Ports.Parity]::None), 8, ([System.IO.Ports.StopBits]::One)",
            "$sp.Handshake = [System.IO.Ports.Handshake]::None",
            "$sp.ReadTimeout = 1000",
            "$sp.WriteTimeout = 5000",
            "$sp.DtrEnable = $true",
            "$sp.RtsEnable = $true",
            "$sp.Open()",
            "Start-Sleep -Milliseconds 200",
            "$bytes = [System.IO.File]::ReadAllBytes($file)",
            "$sp.Write($bytes, 0, $bytes.Length)",
            "$sp.BaseStream.Flush()",
            "Start-Sleep -Milliseconds 500",
            "$sp.Close()"
        ].join('\n');
        fs.writeFileSync(tempScript, ps, 'utf8');
        return await new Promise((resolve) => {
            execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tempScript], { timeout: 15000, windowsHide: true }, (error, stdout, stderr) => {
                try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (e) {}
                try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (e) {}
                if (error) {
                    resolve({ success: false, error: (stderr && String(stderr).trim()) || error.message });
                } else {
                    resolve({ success: true });
                }
            });
        });
    } catch (e) {
        try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (_) {}
        try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (_) {}
        return { success: false, error: e.message };
    }
});

secureHandle('printer:print-com-bytes', async (event, comPort, base64Data, baudRate = 9600) => {
    const cleanPort = String(comPort || '').trim().toUpperCase();
    if (!/^COM\d+$/.test(cleanPort)) return { success: false, error: 'Puerto COM no válido: ' + comPort };
    const baud = parseInt(baudRate, 10) || 9600;
    const tempFile = path.join(app.getPath('temp'), `print_raster_${Date.now()}.bin`);
    const tempScript = path.join(app.getPath('temp'), `print_raster_${Date.now()}.ps1`);
    try {
        const data = Buffer.from(String(base64Data || ''), 'base64');
        if (!data.length) return { success: false, error: 'Datos de impresión vacíos' };
        fs.writeFileSync(tempFile, data);
        const safeFile = tempFile.replace(/'/g, "''");
        const ps = [
            "$ErrorActionPreference='Stop'",
            `$portName='${cleanPort}'`,
            `$baud=${baud}`,
            `$file='${safeFile}'`,
            "$sp = New-Object System.IO.Ports.SerialPort $portName, $baud, ([System.IO.Ports.Parity]::None), 8, ([System.IO.Ports.StopBits]::One)",
            "$sp.Handshake = [System.IO.Ports.Handshake]::None",
            "$sp.ReadTimeout = 1000",
            "$sp.WriteTimeout = 8000",
            "$sp.DtrEnable = $true",
            "$sp.RtsEnable = $true",
            "$sp.Open()",
            "Start-Sleep -Milliseconds 200",
            "$bytes = [System.IO.File]::ReadAllBytes($file)",
            "$chunk = 512",
            "for ($i = 0; $i -lt $bytes.Length; $i += $chunk) {",
            "  $len = [Math]::Min($chunk, $bytes.Length - $i)",
            "  $sp.Write($bytes, $i, $len)",
            "  $sp.BaseStream.Flush()",
            "  Start-Sleep -Milliseconds 25",
            "}",
            "Start-Sleep -Milliseconds 600",
            "$sp.Close()"
        ].join('\n');
        fs.writeFileSync(tempScript, ps, 'utf8');
        return await new Promise((resolve) => {
            execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tempScript], { timeout: 30000, windowsHide: true }, (error, stdout, stderr) => {
                try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (e) {}
                try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (e) {}
                if (error) resolve({ success: false, error: (stderr && String(stderr).trim()) || error.message });
                else resolve({ success: true });
            });
        });
    } catch (e) {
        try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (_) {}
        try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (_) {}
        return { success: false, error: e.message };
    }
});

secureHandle('printer:print-wifi-bytes', async (event, ip, port, base64Data) => {
    const net = require('net');
    return new Promise((resolve) => {
        if (!ip) return resolve({ success: false, error: 'IP no configurada' });
        const data = Buffer.from(String(base64Data || ''), 'base64');
        if (!data.length) return resolve({ success: false, error: 'Datos de impresión vacíos' });
        const client = new net.Socket();
        client.setTimeout(8000);
        client.connect(port || 9100, ip, () => {
            client.write(data, () => {
                client.end();
                resolve({ success: true });
            });
        });
        client.on('error', (err) => { client.destroy(); resolve({ success: false, error: err.message }); });
        client.on('timeout', () => { client.destroy(); resolve({ success: false, error: 'Connection timeout' }); });
    });
});

secureHandle('printer:list-windows-printers', async () => {
    if (process.platform !== 'win32') return { success: false, printers: [], defaultPrinter: '', error: 'Solo Windows' };
    const tempScript = path.join(app.getPath('temp'), `list_printers_${Date.now()}.ps1`);
    const ps = [
        "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
        "$ErrorActionPreference='SilentlyContinue'",
        "$list = @(Get-CimInstance Win32_Printer | ForEach-Object {",
        "  [PSCustomObject]@{ name=$_.Name; driver=$_.DriverName; port=$_.PortName; isDefault=[bool]$_.Default; shared=[bool]$_.Shared; offline=[bool]$_.WorkOffline; status=[int]$_.PrinterStatus; network=[bool]$_.Network }",
        "})",
        "$def = ($list | Where-Object { $_.isDefault } | Select-Object -First 1).name",
        "[PSCustomObject]@{ printers=$list; defaultPrinter=$def } | ConvertTo-Json -Compress -Depth 4"
    ].join('\n');
    try {
        fs.writeFileSync(tempScript, ps, 'utf8');
        return await new Promise((resolve) => {
            execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tempScript], { timeout: 10000, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout) => {
                try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (e) {}
                if (error) return resolve({ success: false, printers: [], defaultPrinter: '', error: error.message });
                try {
                    const txt = String(stdout || '').replace(/^\uFEFF/, '').trim() || '{}';
                    const parsed = JSON.parse(txt);
                    let printers = parsed.printers ?? parsed;
                    if (!Array.isArray(printers)) printers = printers ? [printers] : [];
                    resolve({ success: true, printers, defaultPrinter: parsed.defaultPrinter || (printers.find(p => p.isDefault)?.name || '') });
                } catch (e) {
                    resolve({ success: false, printers: [], defaultPrinter: '', error: 'Respuesta inválida: ' + e.message });
                }
            });
        });
    } catch (e) {
        try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (_) {}
        return { success: false, printers: [], defaultPrinter: '', error: e.message };
    }
});

secureHandle('printer:get-bluetooth-state', async () => {
    if (process.platform !== 'win32') return { success: false, bluetoothOn: false, radios: [], error: 'Solo Windows' };
    const tempScript = path.join(app.getPath('temp'), `bt_state_${Date.now()}.ps1`);
    const ps = [
        "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
        "Add-Type -AssemblyName System.Runtime.WindowsRuntime",
        "$null = [Windows.Devices.Radios.Radio, Windows.Devices.Radios, ContentType=WindowsRuntime]",
        "$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]",
        "$op = [Windows.Devices.Radios.Radio]::GetRadiosAsync()",
        "$task = $asTask.MakeGenericMethod([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]).Invoke($null, @($op))",
        "$task.Wait(8000) | Out-Null",
        "$out = @()",
        "foreach($r in $task.Result){ $out += [PSCustomObject]@{ name=$r.Name; kind=$r.Kind.ToString(); state=$r.State.ToString() } }",
        "ConvertTo-Json -InputObject $out -Compress"
    ].join('\n');
    try {
        fs.writeFileSync(tempScript, ps, 'utf8');
        return await new Promise((resolve) => {
            execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tempScript], { timeout: 12000, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout) => {
                try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (e) {}
                if (error) return resolve({ success: false, bluetoothOn: false, radios: [], error: error.message });
                try {
                    const txt = String(stdout || '').replace(/^\uFEFF/, '').trim() || '[]';
                    const parsed = JSON.parse(txt);
                    const radios = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
                    const bt = radios.find(r => (r.kind || '').toLowerCase() === 'bluetooth');
                    resolve({ success: true, bluetoothOn: bt ? String(bt.state).toLowerCase() === 'on' : false, radios, error: null });
                } catch (e) {
                    resolve({ success: false, bluetoothOn: false, radios: [], error: e.message });
                }
            });
        });
    } catch (e) {
        try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (_) {}
        return { success: false, bluetoothOn: false, radios: [], error: e.message };
    }
});

secureHandle('printer:print-system-raw', async (event, printerName, base64Data, docName = 'ReparApp Premium') => {
    if (!printerName) return { success: false, error: 'Selecciona una impresora de Windows' };
    const tempFile = path.join(app.getPath('temp'), `system_raw_${Date.now()}.bin`);
    const tempScript = path.join(app.getPath('temp'), `system_raw_${Date.now()}.ps1`);
    try {
        const data = Buffer.from(String(base64Data || ''), 'base64');
        if (!data.length) return { success: false, error: 'Datos de impresión vacíos' };
        fs.writeFileSync(tempFile, data);
        const safePrinter = String(printerName).replace(/'/g, "''");
        const safeFile = tempFile.replace(/'/g, "''");
        const safeDoc = String(docName || 'ReparApp Premium').replace(/'/g, "''");
        const ps = [
            "$ErrorActionPreference='Stop'",
            `$printer='${safePrinter}'`,
            `$file='${safeFile}'`,
            `$doc='${safeDoc}'`,
            "Add-Type -TypeDefinition @\"",
            "using System;",
            "using System.Runtime.InteropServices;",
            "public class RawPrinterHelper {",
            "  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]",
            "  public struct DOCINFOW { [MarshalAs(UnmanagedType.LPWStr)] public string pDocName; [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPWStr)] public string pDataType; }",
            "  [DllImport(\"winspool.drv\", SetLastError=true, CharSet=CharSet.Unicode)] public static extern bool OpenPrinter(string name, out IntPtr h, IntPtr pd);",
            "  [DllImport(\"winspool.drv\", SetLastError=true)] public static extern bool ClosePrinter(IntPtr h);",
            "  [DllImport(\"winspool.drv\", SetLastError=true, CharSet=CharSet.Unicode)] public static extern bool StartDocPrinter(IntPtr h, int level, ref DOCINFOW di);",
            "  [DllImport(\"winspool.drv\", SetLastError=true)] public static extern bool EndDocPrinter(IntPtr h);",
            "  [DllImport(\"winspool.drv\", SetLastError=true)] public static extern bool StartPagePrinter(IntPtr h);",
            "  [DllImport(\"winspool.drv\", SetLastError=true)] public static extern bool EndPagePrinter(IntPtr h);",
            "  [DllImport(\"winspool.drv\", SetLastError=true)] public static extern bool WritePrinter(IntPtr h, IntPtr bytes, int count, out int written);",
            "  public static bool Send(string printerName, byte[] data, string docName) {",
            "    IntPtr h;",
            "    if (!OpenPrinter(printerName, out h, IntPtr.Zero)) return false;",
            "    try {",
            "      DOCINFOW di = new DOCINFOW(); di.pDocName = docName; di.pDataType = \"RAW\";",
            "      if (!StartDocPrinter(h, 1, ref di)) return false;",
            "      try {",
            "        if (!StartPagePrinter(h)) return false;",
            "        IntPtr p = Marshal.AllocCoTaskMem(data.Length);",
            "        try {",
            "          Marshal.Copy(data, 0, p, data.Length);",
            "          int written = 0;",
            "          bool ok = WritePrinter(h, p, data.Length, out written);",
            "          EndPagePrinter(h);",
            "          return ok && written == data.Length;",
            "        } finally { Marshal.FreeCoTaskMem(p); }",
            "      } finally { EndDocPrinter(h); }",
            "    } finally { ClosePrinter(h); }",
            "  }",
            "}",
            "\"@",
            "$bytes=[System.IO.File]::ReadAllBytes($file)",
            "if(-not [RawPrinterHelper]::Send($printer, $bytes, $doc)){ throw 'No se pudo enviar a la cola de impresion de Windows (impresora no disponible o sin permisos)' }"
        ].join('\n').replace(/\u0000/g, '');
        fs.writeFileSync(tempScript, ps, 'utf8');
        return await new Promise((resolve) => {
            execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tempScript], { timeout: 20000, windowsHide: true }, (error, stdout, stderr) => {
                try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (e) {}
                try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (e) {}
                if (error) resolve({ success: false, error: (stderr && String(stderr).trim()) || error.message });
                else resolve({ success: true });
            });
        });
    } catch (e) {
        try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (_) {}
        try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (_) {}
        return { success: false, error: e.message };
    }
});

secureHandle('printer:print-system-html', async (event, printerName, html, opts = {}) => {
    const tempHtml = path.join(app.getPath('temp'), `system_print_${Date.now()}.html`);
    let printWin = null;
    try {
        const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src * data: blob:; style-src 'unsafe-inline' data: blob:; font-src data: blob:; script-src 'none'; connect-src 'none';"><style>@page { size: ${opts.cssPageSize || 'A4'}; margin: 0; } html,body{margin:0;padding:0;background:#fff;}</style></head><body>${html}</body></html>`;
        fs.writeFileSync(tempHtml, fullHtml, 'utf8');
        printWin = new BrowserWindow({
            show: false, width: 900, height: 1200,
            webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
        });
        await printWin.loadFile(tempHtml);
        await new Promise(r => setTimeout(r, 350));
        return await new Promise((resolve) => {
            let done = false;
            const finish = (res) => {
                if (done) return; done = true;
                try { if (printWin && !printWin.isDestroyed()) printWin.close(); } catch (_) {}
                try { if (fs.existsSync(tempHtml)) fs.unlinkSync(tempHtml); } catch (_) {}
                resolve(res);
            };
            const printOpts = {
                silent: true,
                printBackground: true,
                margins: { marginType: 'none' },
                copies: parseInt(opts.copies, 10) || 1
            };
            if (opts.landscape) printOpts.landscape = true;
            if (opts.pageSize) {
                if (typeof opts.pageSize === 'string') printOpts.pageSize = opts.pageSize;
                else if (opts.pageSize.widthMm && opts.pageSize.heightMm) {
                    printOpts.pageSize = { width: Math.round(opts.pageSize.widthMm * 1000), height: Math.round(opts.pageSize.heightMm * 1000) };
                }
            }
            if (printerName) printOpts.deviceName = printerName;
            try {
                printWin.webContents.print(printOpts, (success, failureReason) => {
                    finish({ success: !!success, error: success ? null : (failureReason || 'Error de impresión del sistema') });
                });
            } catch (e) { finish({ success: false, error: e.message }); }
            setTimeout(() => finish({ success: false, error: 'Tiempo de espera agotado en impresión del sistema' }), 30000);
        });
    } catch (e) {
        try { if (printWin && !printWin.isDestroyed()) printWin.close(); } catch (_) {}
        try { if (fs.existsSync(tempHtml)) fs.unlinkSync(tempHtml); } catch (_) {}
        return { success: false, error: e.message };
    }
});

secureHandle('printer:test-route', async (event, payload = {}) => {
    const conn = String(payload.connectionType || '').toLowerCase();
    if (conn === 'bluetooth') {
        const com = String(payload.comPort || '').trim().toUpperCase();
        if (!/^COM\d+$/.test(com)) return { success: false, error: 'Puerto COM no válido' };
        const tempScript = path.join(app.getPath('temp'), `test_com_${Date.now()}.ps1`);
        const ps = [
            "$ErrorActionPreference='Stop'",
            `$sp = New-Object System.IO.Ports.SerialPort '${com}', 9600, ([System.IO.Ports.Parity]::None), 8, ([System.IO.Ports.StopBits]::One)`,
            "$sp.Handshake = [System.IO.Ports.Handshake]::None",
            "$sp.DtrEnable = $true; $sp.RtsEnable = $true",
            "$sp.Open()",
            "Start-Sleep -Milliseconds 150",
            "$sp.Close()"
        ].join('\n');
        try {
            fs.writeFileSync(tempScript, ps, 'utf8');
            return await new Promise((resolve) => {
                execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tempScript], { timeout: 8000, windowsHide: true }, (error, stdout, stderr) => {
                    try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (e) {}
                    if (error) resolve({ success: false, error: (stderr && String(stderr).trim()) || error.message });
                    else resolve({ success: true, message: 'Puerto ' + com + ' accesible' });
                });
            });
        } catch (e) {
            try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (_) {}
            return { success: false, error: e.message };
        }
    }
    if (conn === 'wifi') {
        const net = require('net');
        const ip = String(payload.ip || '').trim();
        const port = parseInt(payload.port || 9100, 10) || 9100;
        if (!ip) return { success: false, error: 'IP no configurada' };
        return new Promise((resolve) => {
            const sock = new net.Socket();
            sock.setTimeout(4000);
            sock.connect(port, ip, () => { sock.destroy(); resolve({ success: true, message: `Conexión TCP correcta ${ip}:${port}` }); });
            sock.on('error', (e) => { sock.destroy(); resolve({ success: false, error: e.message }); });
            sock.on('timeout', () => { sock.destroy(); resolve({ success: false, error: 'Tiempo de espera agotado' }); });
        });
    }
    // system
    if (process.platform !== 'win32') return { success: false, error: 'Solo Windows' };
    const targetName = String(payload.printerName || '').replace(/'/g, "''");
    const tempScript = path.join(app.getPath('temp'), `test_sysprinter_${Date.now()}.ps1`);
    const ps = [
        "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
        "$ErrorActionPreference='SilentlyContinue'",
        `$name='${targetName}'`,
        "$found = @(Get-CimInstance Win32_Printer | Where-Object { ($name -and $_.Name -eq $name) -or (-not $name -and $_.Default) })",
        "if ($found.Count -eq 0) { Write-Output 'NOT_FOUND'; exit 2 }",
        "Write-Output ('OK|' + $found[0].Name + '|' + $found[0].DriverName + '|' + $found[0].PortName)"
    ].join('\n');
    try {
        fs.writeFileSync(tempScript, ps, 'utf8');
        return await new Promise((resolve) => {
            execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tempScript], { timeout: 8000, windowsHide: true }, (error, stdout) => {
                try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (e) {}
                const out = String(stdout || '').trim();
                if (error || out.startsWith('NOT_FOUND')) {
                    resolve({ success: false, error: payload.printerName ? `La impresora "${payload.printerName}" no existe en Windows` : 'No hay impresora predeterminada en Windows' });
                } else {
                    resolve({ success: true, message: 'Impresora Windows lista: ' + out.replace(/^OK\|/, '') });
                }
            });
        });
    } catch (e) {
        try { if (fs.existsSync(tempScript)) fs.unlinkSync(tempScript); } catch (_) {}
        return { success: false, error: e.message };
    }
});


// --- AI Assistant (OpenAI-compatible: Ollama / llama.cpp / LM Studio / OpenAI) ---
secureHandle('ai:transcribe', async (event, payload = {}) => {
    try {
        let base = String(payload.baseUrl || '').trim().replace(/\/+$/, '').replace('://localhost', '://127.0.0.1');
        if (!base) return { success: false, error: 'Configura el servidor Whisper local en Ajustes → IA' };
        const url = /\/audio\/transcriptions$/.test(base) ? base : (base + '/audio/transcriptions');
        const buf = Buffer.from(String(payload.audioBase64 || ''), 'base64');
        if (!buf.length) return { success: false, error: 'Audio vacío' };
        const form = new FormData();
        form.append('file', new Blob([buf], { type: payload.mimeType || 'audio/webm' }), 'audio.webm');
        form.append('model', String(payload.model || 'whisper-1'));
        form.append('language', String(payload.language || 'es'));
        const headers = {};
        if (payload.apiKey) headers['Authorization'] = 'Bearer ' + payload.apiKey;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 90000);
        const res = await fetch(url, { method: 'POST', headers, body: form, signal: controller.signal });
        clearTimeout(timer);
        const text = await res.text();
        if (!res.ok) return { success: false, error: 'HTTP ' + res.status + ': ' + text.slice(0, 200) };
        let data = null; try { data = JSON.parse(text); } catch (_) { data = { text }; }
        const out = data.text || data.transcription || '';
        return { success: true, text: String(out || '').trim() };
    } catch (e) { return { success: false, error: e.name === 'AbortError' ? 'Tiempo agotado' : (e.message || String(e)) }; }
});
secureHandle('ai:speak', async (event, text) => {
    return new Promise((resolve) => {
        try {
            const clean = String(text || '').replace(/[<>]/g, '').slice(0, 800);
            if (!clean.trim()) return resolve({ success: false, error: 'Texto vacío' });
            const tmp = path.join(app.getPath('temp'), 'reparapp_tts_' + Date.now() + '.txt');
            fs.writeFileSync(tmp, clean, 'utf8');
            const safePath = tmp.replace(/'/g, "''");
            const ps = "Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Speak([System.IO.File]::ReadAllText('" + safePath + "', [System.Text.Encoding]::UTF8));";
            execFile('powershell', ['-NoProfile', '-Command', ps], { timeout: 60000, windowsHide: true }, (err) => {
                try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (e) {}
                if (err) resolve({ success: false, error: err.message });
                else resolve({ success: true });
            });
        } catch (e) { resolve({ success: false, error: e.message }); }
    });
});

secureHandle('web:search', async (event, payload = {}) => {
    try {
        const query = String(payload.query || '').trim();
        if (!query) return { success: false, error: 'Consulta vacía' };
        const maxResults = Math.max(1, Math.min(8, Number(payload.maxResults) || 5));
        const count = String(maxResults);
        const sources = [
            'https://searxng.world/search?q=' + encodeURIComponent(query) + '&format=json&language=es&safesearch=0',
            'https://searxng.world/search?q=' + encodeURIComponent(query) + '&format=json&language=es'
        ];
        let lastErr = 'Sin resultados';
        for (const url of sources) {
            try {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 15000);
                const response = await fetch(url, {
                    headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36' },
                    signal: controller.signal
                });
                clearTimeout(timer);
                if (!response.ok) { lastErr = 'HTTP ' + response.status; continue; }
                const data = await response.json();
                const list = Array.isArray(data && data.results) ? data.results : [];
                const results = list
                    .filter(r => r && r.title && r.url)
                    .slice(0, maxResults)
                    .map(r => ({
                        title: String(r.title || '').trim(),
                        url: String(r.url || '').trim(),
                        snippet: String(r.content || r.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 500)
                    }));
                if (results.length) return { success: true, query, results };
                lastErr = 'Sin resultados';
            } catch (e) {
                lastErr = e && e.name === 'AbortError' ? 'Tiempo de espera agotado' : (e.message || String(e));
            }
        }
        return { success: false, error: lastErr };
    } catch (e) {
        return { success: false, error: e.message || String(e) };
    }
});

function aiOllamaRoot(baseUrl) {
    let s = String(baseUrl || 'http://127.0.0.1:11434/v1').trim().replace(/\/+$/, '').replace('://localhost', '://127.0.0.1');
    s = s.replace(/\/chat\/completions$/i, '').replace(/\/v1$/i, '').replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    return s;
}
function whisperLocalDirs() {
    const base = path.join(app.getPath('userData'), 'whisper-local');
    return {
        base,
        bin: path.join(base, 'bin'),
        models: path.join(base, 'models')
    };
}
function findWhisperExe(dir) {
    try {
        if (!fs.existsSync(dir)) return null;
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const e of entries) {
            const full = path.join(dir, e.name);
            if (e.isFile() && /^whisper-cli\.exe$/i.test(e.name)) return full;
            if (e.isDirectory()) { const sub = findWhisperExe(full); if (sub) return sub; }
        }
    } catch (_) {}
    return null;
}
function listWhisperLocalModels() {
    const dirs = whisperLocalDirs();
    try {
        if (!fs.existsSync(dirs.models)) return [];
        return fs.readdirSync(dirs.models, { withFileTypes: true })
            .filter(e => e.isFile() && /\.(bin|gguf)$/i.test(e.name))
            .map(e => { const st = fs.statSync(path.join(dirs.models, e.name)); return { name: e.name, size: st.size }; })
            .sort((a, b) => a.name.localeCompare(b.name));
    } catch (_) { return []; }
}
async function downloadToFile(url, dest, onProgress) {
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20 * 60 * 1000);
    const res = await fetch(url, { redirect: 'follow', signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0 ReparAppPremium' } });
    if (!res.ok) { clearTimeout(timer); throw new Error('HTTP ' + res.status); }
    const total = Number(res.headers.get('content-length') || 0);
    const out = fs.createWriteStream(dest);
    let done = 0;
    try {
        if (res.body && typeof res.body.getReader === 'function') {
            const reader = res.body.getReader();
            while (true) {
                const { value, done: fin } = await reader.read();
                if (fin) break;
                if (value && value.length) {
                    out.write(Buffer.from(value));
                    done += value.length;
                    if (onProgress) onProgress(done, total);
                }
            }
        } else {
            const buf = Buffer.from(await res.arrayBuffer());
            out.write(buf); done = buf.length; if (onProgress) onProgress(done, total);
        }
        await new Promise((resolve, reject) => { out.end(); out.on('finish', resolve); out.on('error', reject); });
    } catch (e) { try { out.destroy(); } catch (_) {} throw e; } finally { clearTimeout(timer); }
    return { done, total };
}
secureHandle('ai:whisper-local-status', async () => {
    const dirs = whisperLocalDirs();
    const exe = findWhisperExe(dirs.bin);
    try { await fs.promises.mkdir(dirs.models, { recursive: true }); } catch (_) {}
    return { success: true, binary: !!exe, exePath: exe || '', models: listWhisperLocalModels(), baseDir: dirs.base };
});
secureHandle('ai:whisper-local-download', async (event, payload = {}) => {
    const dirs = whisperLocalDirs();
    const kind = String(payload.kind || 'all');
    const modelKey = String(payload.model || 'base');
    const modelMap = {
        base: { name: 'ggml-base.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin' },
        small: { name: 'ggml-small.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin' },
        turbo: { name: 'ggml-large-v3-turbo-q5_0.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin' }
    };
    const prog = (stage, done, total) => { try { event.sender.send('ai:whisper-local-progress', { stage, done, total, percent: total ? Math.round(done * 100 / total) : 0 }); } catch (_) {} };
    try {
        await fs.promises.mkdir(dirs.bin, { recursive: true });
        await fs.promises.mkdir(dirs.models, { recursive: true });
        if (kind === 'binary' || kind === 'all') {
            let exe = findWhisperExe(dirs.bin);
            if (!exe) {
                const zip = path.join(dirs.base, 'whisper-bin-x64.zip');
                prog('Descargando whisper.cpp', 0, 0);
                await downloadToFile('https://github.com/ggml-org/whisper.cpp/releases/download/v1.7.6/whisper-bin-x64.zip', zip, (d, t) => prog('Descargando whisper.cpp', d, t));
                prog('Extrayendo whisper.cpp', 1, 1);
                await fs.promises.rm(dirs.bin, { recursive: true, force: true });
                await fs.promises.mkdir(dirs.bin, { recursive: true });
                await new Promise((resolve, reject) => {
                    const safeZip = zip.replace(/'/g, "''");
                    const safeBin = dirs.bin.replace(/'/g, "''");
                    execFile('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${safeZip}', '${safeBin}')`], { timeout: 120000, windowsHide: true }, (err, so, se) => err ? reject(new Error((se || err.message || 'Expand-Archive failed').toString().slice(0, 300))) : resolve());
                });
                try { fs.unlinkSync(zip); } catch (_) {}
                exe = findWhisperExe(dirs.bin);
                if (!exe) throw new Error('No se encontró whisper-cli.exe tras extraer');
            }
            if (kind === 'binary') return { success: true, binary: true, exePath: exe };
        }
        let modelRes = null;
        if (kind === 'model' || kind === 'all') {
            const def = modelMap[modelKey] || modelMap.base;
            const dest = path.join(dirs.models, def.name);
            if (!fs.existsSync(dest) || fs.statSync(dest).size < 1024 * 1024) {
                prog('Descargando modelo ' + def.name, 0, 0);
                await downloadToFile(def.url, dest, (d, t) => prog('Descargando modelo ' + def.name, d, t));
            }
            modelRes = { name: def.name, size: fs.statSync(dest).size };
        }
        return { success: true, binary: true, model: modelRes, models: listWhisperLocalModels() };
    } catch (e) { return { success: false, error: e.message || String(e) }; }
});
secureHandle('ai:whisper-local-import', async (event) => {
    try {
        const win = BrowserWindow.getFocusedWindow() || mainWindow;
        const picked = await dialog.showOpenDialog(win, {
            title: 'Importar modelo Whisper local (.bin / .gguf)',
            properties: ['openFile'],
            filters: [{ name: 'Modelo Whisper', extensions: ['bin', 'gguf'] }, { name: 'Todos', extensions: ['*'] }]
        });
        if (picked.canceled || !picked.filePaths || !picked.filePaths.length) return { success: false, canceled: true };
        const dirs = whisperLocalDirs();
        await fs.promises.mkdir(dirs.models, { recursive: true });
        const src = picked.filePaths[0];
        const name = path.basename(src);
        const dest = path.join(dirs.models, name);
        await fs.promises.copyFile(src, dest);
        return { success: true, model: { name, size: fs.statSync(dest).size }, models: listWhisperLocalModels() };
    } catch (e) { return { success: false, error: e.message || String(e) }; }
});
secureHandle('ai:whisper-local-delete', async (event, payload = {}) => {
    try {
        const dirs = whisperLocalDirs();
        if (payload.model) {
            const safe = path.basename(String(payload.model));
            const target = path.join(dirs.models, safe);
            if (fs.existsSync(target)) fs.unlinkSync(target);
        } else {
            await fs.promises.rm(dirs.base, { recursive: true, force: true });
        }
        return { success: true, binary: !!findWhisperExe(dirs.bin), models: listWhisperLocalModels() };
    } catch (e) { return { success: false, error: e.message || String(e) }; }
});
secureHandle('ai:whisper-local-transcribe', async (event, payload = {}) => {
    const dirs = whisperLocalDirs();
    const exe = findWhisperExe(dirs.bin);
    if (!exe) return { success: false, error: 'Whisper local no instalado. Descárgalo en Ajustes → IA.' };
    const models = listWhisperLocalModels();
    if (!models.length) return { success: false, error: 'No hay modelo Whisper local. Descarga o importa uno en Ajustes → IA.' };
    let chosen = null;
    const reqModel = String(payload.model || '').trim();
    if (reqModel) chosen = models.find(m => m.name === reqModel || m.name.toLowerCase() === reqModel.toLowerCase());
    if (!chosen) {
        const pref = ['ggml-base.bin', 'ggml-small.bin', 'ggml-large-v3-turbo-q5_0.bin'];
        for (const p of pref) { const f = models.find(m => m.name === p); if (f) { chosen = f; break; } }
        if (!chosen) chosen = models[0];
    }
    try {
        const b64 = String(payload.audioBase64 || '').replace(/^data:[^,]+,/, '');
        if (!b64) return { success: false, error: 'Audio vacío' };
        const wav = Buffer.from(b64, 'base64');
        const stamp = Date.now();
        const wavPath = path.join(app.getPath('temp'), 'reparapp_whisper_in_' + stamp + '.wav');
        const outPrefix = path.join(app.getPath('temp'), 'reparapp_whisper_out_' + stamp);
        await fs.promises.writeFile(wavPath, wav);
        const modelPath = path.join(dirs.models, chosen.name);
        const lang = String(payload.language || 'es');
        const args = ['-m', modelPath, '-f', wavPath, '-l', lang, '-otxt', '-of', outPrefix, '-nt'];
        const res = await new Promise((resolve) => {
            execFile(exe, args, { cwd: path.dirname(exe), timeout: 180000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
                resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
            });
        });
        let text = '';
        try { if (fs.existsSync(outPrefix + '.txt')) text = fs.readFileSync(outPrefix + '.txt', 'utf8'); } catch (_) {}
        if (!text.trim() && res.stdout) text = res.stdout.split(/\r?\n/).filter(l => l.trim() && !/^\s*\[\d{2}:\d{2}/.test(l)).join(' ');
        try { fs.unlinkSync(wavPath); } catch (_) {}
        try { fs.unlinkSync(outPrefix + '.txt'); } catch (_) {}
        if (!text.trim()) {
            const msg = res.err && res.err.code === 'ENOENT' ? 'No se pudo ejecutar whisper-cli.exe' : ((res.stderr || res.err?.message || 'Sin transcripción').toString().slice(0, 200));
            return { success: false, error: msg };
        }
        return { success: true, text: text.replace(/\[\d{2}:\d{2}:\d{2}[^\]]*\]/g, '').replace(/\s+/g, ' ').trim(), model: chosen.name };
    } catch (e) { return { success: false, error: e.message || String(e) }; }
});

secureHandle('ai:disk-free', async () => {
    try {
        const dir = app.getPath('userData');
        let free = 0, total = 0;
        if (typeof fs.statfsSync === 'function') {
            const st = fs.statfsSync(dir);
            free = Number(st.bavail || st.bfree || 0) * Number(st.bsize || 0);
            total = Number(st.blocks || 0) * Number(st.bsize || 0);
        }
        return { success: true, freeBytes: free, totalBytes: total };
    } catch (e) { return { success: false, error: e.message || String(e) }; }
});
secureHandle('ai:model-import', async (event, payload = {}) => {
    try {
        const win = BrowserWindow.getFocusedWindow() || mainWindow;
        const picked = await dialog.showOpenDialog(win, {
            title: 'Importar modelo GGUF para Ollama',
            properties: ['openFile'],
            filters: [{ name: 'Modelo GGUF', extensions: ['gguf'] }, { name: 'Todos', extensions: ['*'] }]
        });
        if (picked.canceled || !picked.filePaths || !picked.filePaths.length) return { success: false, canceled: true };
        const file = picked.filePaths[0];
        let name = String(payload.model || '').trim();
        if (!name) name = path.basename(file).replace(/\.gguf$/i, '').replace(/[^A-Za-z0-9._:-]+/g, '-').toLowerCase();
        const tmpDir = path.join(app.getPath('temp'), 'reparapp_ollama_import');
        fs.mkdirSync(tmpDir, { recursive: true });
        const modelfile = path.join(tmpDir, 'Modelfile_' + Date.now());
        fs.writeFileSync(modelfile, 'FROM "' + String(file).replace(/\\/g, '/') + '"\n', 'utf8');
        const result = await new Promise((resolve) => {
            execFile('ollama', ['create', name, '-f', modelfile], { timeout: 15 * 60 * 1000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
                try { fs.unlinkSync(modelfile); } catch (_) {}
                if (err) resolve({ success: false, error: (stderr || err.message || 'ollama create falló').toString().slice(0, 300) });
                else resolve({ success: true, model: name, output: String(stdout || '').slice(0, 200) });
            });
        });
        return result;
    } catch (e) { return { success: false, error: e.message || String(e) }; }
});
secureHandle('ai:models-list', async (event, payload = {}) => {
    try {
        const url = aiOllamaRoot(payload.baseUrl) + '/api/tags';
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const r = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (!r.ok) return { success: false, error: 'HTTP ' + r.status };
        const data = await r.json();
        const models = (Array.isArray(data.models) ? data.models : []).map(m => ({
            name: String(m.name || m.model || ''),
            size: Number(m.size || 0),
            modified_at: m.modified_at || '',
            family: m.details?.family || '',
            parameter_size: m.details?.parameter_size || '',
            quantization: m.details?.quantization_level || ''
        })).filter(m => m.name);
        return { success: true, models };
    } catch (e) { return { success: false, error: e && e.name === 'AbortError' ? 'Tiempo de espera agotado' : (e.message || String(e)) }; }
});
secureHandle('ai:model-pull', async (event, payload = {}) => {
    try {
        const model = String(payload.model || '').trim();
        if (!model) return { success: false, error: 'Indica el nombre del modelo' };
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15 * 60 * 1000);
        const r = await fetch(aiOllamaRoot(payload.baseUrl) + '/api/pull', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: model, stream: false }), signal: controller.signal
        });
        clearTimeout(timer);
        const raw = await r.text();
        let data = null; try { data = JSON.parse(raw); } catch (_) {}
        if (!r.ok) return { success: false, error: 'HTTP ' + r.status + ': ' + String(data?.error || raw.slice(0, 200)) };
        return { success: true, model, status: data?.status || 'success' };
    } catch (e) { return { success: false, error: e && e.name === 'AbortError' ? 'Descarga cancelada por tiempo' : (e.message || String(e)) }; }
});
secureHandle('ai:model-delete', async (event, payload = {}) => {
    try {
        const model = String(payload.model || '').trim();
        if (!model) return { success: false, error: 'Indica el nombre del modelo' };
        const r = await fetch(aiOllamaRoot(payload.baseUrl) + '/api/delete', {
            method: 'DELETE', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: model })
        });
        const raw = await r.text();
        if (!r.ok) return { success: false, error: 'HTTP ' + r.status + ': ' + raw.slice(0, 200) };
        return { success: true, model };
    } catch (e) { return { success: false, error: e.message || String(e) }; }
});
secureHandle('ai:model-load', async (event, payload = {}) => {
    try {
        const model = String(payload.model || '').trim();
        if (!model) return { success: false, error: 'Indica el nombre del modelo' };
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 90000);
        const r = await fetch(aiOllamaRoot(payload.baseUrl) + '/api/generate', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, prompt: '', keep_alive: '30m', stream: false }), signal: controller.signal
        });
        clearTimeout(timer);
        const raw = await r.text();
        if (!r.ok) return { success: false, error: 'HTTP ' + r.status + ': ' + raw.slice(0, 200) };
        return { success: true, model };
    } catch (e) { return { success: false, error: e && e.name === 'AbortError' ? 'Tiempo de espera agotado' : (e.message || String(e)) }; }
});

secureHandle('ai:chat', async (event, payload = {}) => {
    try {
        let baseInput = String(payload.baseUrl || 'http://127.0.0.1:11434/v1').trim().replace(/\/+$/, '');
        baseInput = baseInput.replace('://localhost', '://127.0.0.1');
        const url = /\/chat\/completions$/.test(baseInput) ? baseInput : (baseInput + '/chat/completions');
        const headers = { 'Content-Type': 'application/json' };
        if (payload.apiKey) headers['Authorization'] = 'Bearer ' + payload.apiKey;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 180000);
        const response = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                model: payload.model,
                messages: payload.messages || [],
                max_tokens: payload.maxTokens || 280,
                temperature: payload.temperature !== undefined ? payload.temperature : 0.2,
                stream: false
            }),
            signal: controller.signal
        });
        clearTimeout(timer);
        const raw = await response.text();
        let data = null;
        try { data = JSON.parse(raw); } catch (e) { /* noop */ }
        if (!response.ok) {
            const msg = (data && (data.error?.message || data.error || data.message)) || raw.slice(0, 200) || response.statusText;
            return { success: false, error: 'HTTP ' + response.status + ': ' + String(msg) };
        }
        const content = data?.choices?.[0]?.message?.content ?? data?.message?.content ?? data?.response ?? data?.choices?.[0]?.text;
        if (!content) return { success: false, error: 'Respuesta vacía del modelo' };
        return { success: true, text: String(content).trim() };
    } catch (e) {
        return { success: false, error: e.name === 'AbortError' ? 'Tiempo de espera agotado (180s)' : (e.message || String(e)) };
    }
});

// --- Google OAuth Handlers ---
secureHandle('oauth:authenticate', async (event, clientId, scope, clientSecret) => {
    try {
        const result = await electronOAuth.authenticate(clientId, scope, clientSecret);
        return { success: true, data: result };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

secureHandle('oauth:refresh', async (event, clientId, refreshToken, clientSecret) => {
    try {
        const result = await electronOAuth.refreshToken(clientId, refreshToken, clientSecret);
        return { success: true, data: result };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

secureHandle('oauth:revoke', async (event, token) => {
    try {
        const result = await electronOAuth.revokeToken(token);
        return result;
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// ==========================================
// ERROR HANDLING
// ==========================================

// ==========================================
// VERIFACTU: CERTIFICADO (almacén Windows) Y SOAP AEAT
// ==========================================
const VERIFACTU_PS_SCRIPT = "$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n$ProgressPreference = 'SilentlyContinue'\n$payload = Get-Content -Raw -Encoding UTF8 $env:REPARAPP_VF_PAYLOAD | ConvertFrom-Json\nfunction Get-CertMeta($c) {\n  $nif = ''\n  if ($c.Subject -match 'SERIALNUMBER=IDCES-([A-Z0-9]+)') { $nif = $Matches[1] }\n  elseif ($c.Subject -match '- ([A-Z0-9]{9})(,|$)') { $nif = $Matches[1] }\n  [pscustomobject]@{\n    subject = $c.Subject\n    thumbprint = $c.Thumbprint\n    nif = $nif\n    notBefore = $c.NotBefore.ToString('o')\n    notAfter = $c.NotAfter.ToString('o')\n    expired = ($c.NotAfter -lt (Get-Date))\n    hasPrivateKey = $c.HasPrivateKey\n  }\n}\nfunction Get-OpenStore([bool]$write) {\n  $st = [System.Security.Cryptography.X509Certificates.X509Store]::new('My', 'CurrentUser')\n  $flags = if ($write) { [System.Security.Cryptography.X509Certificates.OpenFlags]::ReadWrite } else { [System.Security.Cryptography.X509Certificates.OpenFlags]::ReadOnly }\n  $st.Open($flags)\n  return $st\n}\nfunction Get-CertByThumb([string]$thumb) {\n  $st = Get-OpenStore $false\n  try { $c = $st.Certificates | Where-Object { $_.Thumbprint -eq $thumb } | Select-Object -First 1 } finally { $st.Close() }\n  if (-not $c) { throw 'Certificado no encontrado en el almacén de Windows' }\n  if (-not $c.HasPrivateKey) { throw 'El certificado no tiene clave privada disponible' }\n  if ($c.NotAfter -lt (Get-Date)) { throw 'El certificado está caducado' }\n  return $c\n}\ntry {\n  switch ($payload.action) {\n    'list' {\n      $st = Get-OpenStore $false\n      $list = @()\n      try {\n        foreach ($c in $st.Certificates) {\n          if ($c.HasPrivateKey) { $list += (Get-CertMeta $c) }\n        }\n      } finally { $st.Close() }\n      @{ success = $true; certificates = $list } | ConvertTo-Json -Depth 6 -Compress\n    }\n    'import' {\n      if (-not $payload.base64) { throw 'Archivo de certificado vacío' }\n      $bytes = [Convert]::FromBase64String([string]$payload.base64)\n      $flags = [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::UserKeySet -bor [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::PersistKeySet\n      $cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($bytes, [string]$payload.password, $flags)\n      if (-not $cert.HasPrivateKey) { throw 'El archivo no contiene una clave privada válida' }\n      $st = Get-OpenStore $true\n      try { $st.Add($cert) } finally { $st.Close() }\n      @{ success = $true; certificate = (Get-CertMeta $cert) } | ConvertTo-Json -Depth 6 -Compress\n    }\n    'probe' {\n      $cert = Get-CertByThumb ([string]$payload.thumbprint)\n      [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12\n      Add-Type -AssemblyName System.Net.Http\n      $handler = [System.Net.Http.HttpClientHandler]::new()\n      $handler.ClientCertificateOptions = [System.Net.Http.ClientCertificateOption]::Manual\n      $handler.ClientCertificates.Add($cert) | Out-Null\n      $client = [System.Net.Http.HttpClient]::new($handler)\n      $client.Timeout = [TimeSpan]::FromSeconds(25)\n      $base = if ([string]$payload.entorno -eq 'pruebas') { 'https://prewww1.aeat.es' } else { 'https://www1.agenciatributaria.gob.es' }\n      $url = $base + '/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP'\n      try {\n        $resp = $client.GetAsync($url).GetAwaiter().GetResult()\n        @{ success = $true; httpStatus = [int]$resp.StatusCode; endpoint = $url } | ConvertTo-Json -Depth 4 -Compress\n      } catch {\n        if ($_.Exception.InnerException) { throw $_.Exception.InnerException.Message } else { throw $_.Exception.Message }\n      }\n    }\n    'send' {\n      $cert = Get-CertByThumb ([string]$payload.thumbprint)\n      [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12\n      Add-Type -AssemblyName System.Net.Http\n      $handler = [System.Net.Http.HttpClientHandler]::new()\n      $handler.ClientCertificateOptions = [System.Net.Http.ClientCertificateOption]::Manual\n      $handler.ClientCertificates.Add($cert) | Out-Null\n      $client = [System.Net.Http.HttpClient]::new($handler)\n      $client.Timeout = [TimeSpan]::FromSeconds(60)\n      $rawXml = ([string]$payload.xml) -replace '^<\\?xml[^>]*\\?>', ''\n      $soap = '<soapenv:Envelope xmlns:soapenv=\"http://schemas.xmlsoap.org/soap/envelope/\"><soapenv:Header/><soapenv:Body>' + $rawXml + '</soapenv:Body></soapenv:Envelope>'\n      $content = [System.Net.Http.StringContent]::new($soap, [System.Text.Encoding]::UTF8, 'text/xml')\n      $base = if ([string]$payload.entorno -eq 'pruebas') { 'https://prewww1.aeat.es' } else { 'https://www1.agenciatributaria.gob.es' }\n      $url = $base + '/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP'\n      $resp = $client.PostAsync($url, $content).GetAwaiter().GetResult()\n      $body = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()\n      @{ success = $true; httpStatus = [int]$resp.StatusCode; responseXml = $body } | ConvertTo-Json -Depth 4 -Compress\n    }\n    default { throw 'Acción de certificado no reconocida' }\n  }\n} catch {\n  $msg = $_.Exception.Message\n  if ($_.Exception.InnerException -and $_.Exception.InnerException.Message) { $msg = $_.Exception.InnerException.Message }\n  @{ success = $false; error = $msg } | ConvertTo-Json -Depth 4 -Compress\n}\n";
function runVerifactuPs(action, payload = {}, timeout = 70000) {
    return new Promise((resolve) => {
        const tmp = path.join(os.tmpdir(), 'reparapp-vf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json');
        try { fs.writeFileSync(tmp, JSON.stringify({ action, ...payload }), 'utf8'); }
        catch (e) { return resolve({ success: false, error: 'No se pudo preparar la operación: ' + e.message }); }
        const encoded = Buffer.from(VERIFACTU_PS_SCRIPT, 'utf16le').toString('base64');
        const cleanup = () => { try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {} };
        try {
            execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
                env: { ...process.env, REPARAPP_VF_PAYLOAD: tmp },
                timeout,
                windowsHide: true,
                encoding: 'utf8',
                maxBuffer: 20 * 1024 * 1024
            }, (err, stdout, stderr) => {
                cleanup();
                const out = String(stdout || '').trim();
                const lines = out.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
                let parsed = null;
                for (let i = lines.length - 1; i >= 0; i--) {
                    try { parsed = JSON.parse(lines[i]); break; } catch (_) {}
                }
                if (parsed) return resolve(parsed);
                if (err) return resolve({ success: false, error: String(stderr || err.message || '').trim().slice(0, 500) });
                return resolve({ success: false, error: 'Respuesta no válida del servicio de certificados' });
            });
        } catch (e) { cleanup(); resolve({ success: false, error: e.message }); }
    });
}
function _secretsFile() { return path.join(app.getPath('userData'), 'secrets.json'); }
function _readSecrets() {
    try { const f = _secretsFile(); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; } catch (_) { return {}; }
}
function _writeSecrets(data) {
    const f = _secretsFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(data || {}), { mode: 0o600 });
}
secureHandle('secrets:set', async (event, key, value) => {
    try {
        const k = String(key || '').trim();
        if (!k) return { success: false, error: 'Clave vacía' };
        if (!SECRET_ALLOWED_KEYS.has(k)) return { success: false, error: 'Clave no permitida' };
        const data = _readSecrets();
        const val = String(value == null ? '' : value);
        delete data[k + '__plain'];
        if (!val) delete data[k];
        else if (safeStorage.isEncryptionAvailable()) data[k] = safeStorage.encryptString(val).toString('base64');
        else data[k + '__plain'] = val;
        _writeSecrets(data);
        return { success: true, encrypted: safeStorage.isEncryptionAvailable() };
    } catch (e) { return { success: false, error: e.message }; }
});
secureHandle('secrets:get', async (event, key) => {
    try {
        const k = String(key || '').trim();
        if (!k || !SECRET_ALLOWED_KEYS.has(k)) return '';
        const data = _readSecrets();
        if (typeof data[k] === 'string' && data[k]) {
            try { return safeStorage.decryptString(Buffer.from(data[k], 'base64')); } catch (_) { return ''; }
        }
        return typeof data[k + '__plain'] === 'string' ? data[k + '__plain'] : '';
    } catch (_) { return ''; }
});
secureHandle('pdf:reveal', async (event, filePath) => {
    try {
        const p = String(filePath || '').trim();
        if (!p || !fs.existsSync(p)) return { success: false, error: 'Archivo no encontrado' };
        shell.showItemInFolder(p);
        return { success: true };
    } catch (e) { return { success: false, error: e.message }; }
});
secureHandle('pdf:choose-folder', async (event, current = '') => {
    try {
        const win = (mainWindow && !mainWindow.isDestroyed()) ? mainWindow : undefined;
        const res = await dialog.showOpenDialog(win, {
            title: 'Elegir carpeta para guardar PDFs de tickets y facturas',
            defaultPath: String(current || '').trim() || app.getPath('downloads'),
            properties: ['openDirectory', 'createDirectory']
        });
        if (res.canceled || !res.filePaths || !res.filePaths.length) return { success: false, canceled: true };
        _setAllowedPdfFolder(res.filePaths[0]);
        return { success: true, path: res.filePaths[0] };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

secureHandle('pdf:save-auto', async (event, payload = {}) => {
    try {
        const kind = payload.kind === 'invoice' ? 'Facturas' : 'Tickets';
        const customFolder = String(payload.folder || '').trim();
        let dir;
        if (customFolder) {
            const allowed = _getAllowedPdfFolder();
            if (!allowed || path.resolve(customFolder) !== path.resolve(allowed)) {
                return { success: false, error: 'Carpeta de PDF no autorizada' };
            }
            dir = path.join(path.resolve(allowed), kind);
        } else {
            dir = path.join(app.getPath('downloads'), 'ReparApp', kind);
        }
        const resolvedDir = path.resolve(dir);
        fs.mkdirSync(resolvedDir, { recursive: true });
        const rawName = String(payload.filename || 'documento.pdf');
        const safeName = path.basename(rawName.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')) || 'documento.pdf';
        const dest = path.resolve(resolvedDir, safeName);
        if (!dest.startsWith(resolvedDir + path.sep)) return { success: false, error: 'Ruta inválida' };
        const bytes = Buffer.from(String(payload.base64 || ''), 'base64');
        if (!bytes.length) return { success: false, error: 'PDF vacío' };
        if (bytes.length > 50 * 1024 * 1024) return { success: false, error: 'PDF demasiado grande' };
        fs.writeFileSync(dest, bytes);
        return { success: true, path: dest };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

secureHandle('verifactu:list-certificates', async () => runVerifactuPs('list', {}, 30000));
secureHandle('verifactu:import-pfx', async (event, payload = {}) => {
    if (!payload.base64) return { success: false, error: 'No se recibió el archivo del certificado' };
    return runVerifactuPs('import', { base64: String(payload.base64), password: String(payload.password || '') }, 60000);
});
secureHandle('verifactu:probe-certificate', async (event, payload = {}) => {
    if (!payload.thumbprint) return { success: false, error: 'Selecciona un certificado' };
    return runVerifactuPs('probe', { thumbprint: String(payload.thumbprint), entorno: payload.entorno === 'pruebas' ? 'pruebas' : 'produccion' }, 40000);
});
secureHandle('verifactu:send', async (event, payload = {}) => {
    if (!payload.thumbprint) return { success: false, error: 'No hay certificado configurado' };
    if (!payload.xml) return { success: false, error: 'XML AEAT vacío' };
    return runVerifactuPs('send', { thumbprint: String(payload.thumbprint), xml: String(payload.xml), entorno: payload.entorno === 'pruebas' ? 'pruebas' : 'produccion' }, 70000);
});

process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
});