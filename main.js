const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const { exec, execSync, execFile } = require('child_process');
const licenseHandler = require('./src/main/license-handler');
const electronOAuth = require('./src/main/electron-oauth');

let mainWindow;
let staticServer = null;
const STATIC_SERVER_PORT = 3456; // Fixed port to keep consistent IndexedDB origin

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

            const filePath = path.join(__dirname, urlPath);
            const ext = path.extname(filePath).toLowerCase();

            // Security: prevent directory traversal
            if (!filePath.startsWith(__dirname)) {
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
                    'Access-Control-Allow-Origin': '*',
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

function createWindow(serverPort) {
    mainWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 800,
        minHeight: 600,
        icon: path.join(__dirname, 'icon.png'),
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false, // preload.js uses require('electron') which needs sandbox off
            preload: path.join(__dirname, 'preload.js'),
            // webSecurity: true // Default
        },
        backgroundColor: '#000000',
        show: false
    });

    mainWindow.loadURL(`http://localhost:${serverPort}/index.html`);

    // mainWindow.webContents.openDevTools(); // Uncomment for debug

    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
    });

    // OPEN LINKS IN BROWSER
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith('https:') || url.startsWith('http:')) {
            shell.openExternal(url);
            return { action: 'deny' };
        }
        return { action: 'allow' };
    });
}

// === userData estable: "ReparApp Premium" ===
// Electron deriva userData de productName. Al renombrar de "ReparApp PRO" a
// "ReparApp Premium" migramos una sola vez la carpeta antigua para no perder
// IndexedDB (GestionAppDB), licencia ni preferencias de instalaciones previas.
(() => {
    try {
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

app.whenReady().then(async () => {
    // Initialize License Handler safely
    licenseHandler.init();

    const port = await startStaticServer();
    createWindow(port);

    // Periodic license revalidation (every 2 hours, like Android LicenseWorker)
    setInterval(() => {
        licenseHandler.revalidateOnline();
    }, 7200000); // 2 hours

    app.on('activate', function () {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

let signatureServer = null;
let signatureServerPort = 8080;

function startSignatureServer() {
    if (signatureServer) return signatureServerPort;

    signatureServer = http.createServer((req, res) => {
        // Simple CORS
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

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
                    res.writeHead(200, { 'Content-Type': 'text/html' });
                    res.end(data);
                }
            });
            return;
        }

        if (req.url === '/upload-signature' && req.method === 'POST') {
            let body = '';
            req.on('data', chunk => { body += chunk.toString(); });
            req.on('end', () => {
                try {
                    const data = JSON.parse(body);
                    console.log('Signature data received in main process for repair:', data.id);

                    const windows = BrowserWindow.getAllWindows();
                    if (windows.length > 0) {
                        windows[0].webContents.send('signature:received', data);
                        console.log('Signal sent to first available window');
                    } else {
                        console.error('No windows available to receive signature');
                    }
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: true }));
                } catch (e) {
                    console.error('Error parsing signature upload:', e);
                    res.writeHead(400);
                    res.end('Bad Request');
                }
            });
            return;
        }

        res.writeHead(404);
        res.end('Not Found');
    });

    signatureServer.on('error', (e) => {
        if (e.code === 'EADDRINUSE') {
            signatureServerPort++;
            startSignatureServer();
        }
    });

    signatureServer.listen(signatureServerPort);
    console.log(`Local Signature Server running on port ${signatureServerPort}`);
    return signatureServerPort;
}

app.on('window-all-closed', function () {
    if (staticServer) {
        staticServer.close();
        staticServer = null;
    }
    if (process.platform !== 'darwin') app.quit();
});

// ==========================================
// IPC HANDLERS
// ==========================================

// --- License Handlers ---
ipcMain.handle('license:check', async () => {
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
    return lic;
});

ipcMain.handle('license:revalidate', async () => {
    return licenseHandler.revalidateOnline();
});

ipcMain.handle('license:trial-start', async () => {
    return licenseHandler.startTrial();
});

ipcMain.handle('license:trial-status', async () => {
    return licenseHandler.getTrialStatus();
});

ipcMain.handle('license:deactivate', async () => {
    return licenseHandler.deactivate();
});

ipcMain.handle('license:remote-wipe-check', async () => {
    const revoked = await licenseHandler.checkRemoteWipe();
    return { revoked };
});

ipcMain.handle('license:activate', async (event, name, key) => {
    // console.log('Activating...', name, key);
    return licenseHandler.activate(name, key);
});

ipcMain.handle('license:get-hwid', async () => {
    return licenseHandler.getHardwareId();
});

ipcMain.handle('app:get-version', () => app.getVersion());

ipcMain.handle('app:get-local-ip', async () => {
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

ipcMain.handle('signature:start-server', async () => {
    console.log('IPC: signature:start-server called');
    return startSignatureServer();
});

ipcMain.handle('sound:select-file', async () => {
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

ipcMain.handle('sound:read-file', async (event, filePath) => {
    try {
        const data = fs.readFileSync(filePath);
        const ext = path.extname(filePath).toLowerCase().replace('.', '');
        const mimeMap = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', wma: 'audio/x-ms-wma' };
        const mime = mimeMap[ext] || 'audio/mpeg';
        const base64 = data.toString('base64');
        return { dataUrl: `data:${mime};base64,${base64}` };
    } catch (e) {
        console.error('Error reading sound file:', e);
        return null;
    }
});

ipcMain.handle('signature:stop-server', async () => {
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
ipcMain.handle('printer:open-drawer', async (event, printerName) => {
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
$escPos = [char]27 + [char]112 + [char]0 + [char]25 + [char]250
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

ipcMain.handle('security:check-os', async () => {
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

ipcMain.handle('printer:print-raw', async (event, printerName, rawText) => {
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

ipcMain.handle('printer:print-wifi', async (event, ip, port, rawText) => {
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

ipcMain.handle('printer:print-com', async (event, comPort, rawText) => {
    const tempFile = path.join(app.getPath('temp'), `print_com_${Date.now()}.txt`);
    try {
        fs.writeFileSync(tempFile, rawText, 'utf8');
        return new Promise((resolve) => {
            exec(`cmd.exe /c "copy /b \\"${tempFile}\\" \\"${comPort}\\""`, (error) => {
                try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (e) {}
                if (error) {
                    resolve({ success: false, error: error.message });
                } else {
                    resolve({ success: true });
                }
            });
        });
    } catch (e) {
        return { success: false, error: e.message };
    }
});


// --- AI Assistant (OpenAI-compatible: Ollama / llama.cpp / LM Studio / OpenAI) ---
ipcMain.handle('ai:speak', async (event, text) => {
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

ipcMain.handle('ai:chat', async (event, payload = {}) => {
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

// --- Multimedia Tools (FFmpeg) ---
function resolveFfmpegPath() {
    if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
    try {
        const local = process.env.LOCALAPPDATA;
        if (local) {
            const links = path.join(local, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe');
            if (fs.existsSync(links)) return links;
            const pkgRoot = path.join(local, 'Microsoft', 'WinGet', 'Packages');
            if (fs.existsSync(pkgRoot)) {
                for (const alt of fs.readdirSync(pkgRoot)) {
                    if (!/ffmpeg/i.test(alt)) continue;
                    const pkgDir = path.join(pkgRoot, alt);
                    let subs = [];
                    try { subs = fs.readdirSync(pkgDir); } catch (e) { continue; }
                    for (const sub of subs) {
                        const exe = path.join(pkgDir, sub, 'bin', 'ffmpeg.exe');
                        if (fs.existsSync(exe)) return exe;
                    }
                }
            }
        }
    } catch (e) { /* fallback PATH */ }
    return 'ffmpeg';
}


ipcMain.handle('multimedia:select-file', async (event) => {
    try {
        const result = await dialog.showOpenDialog(mainWindow, {
            title: 'Seleccionar archivo multimedia',
            properties: ['openFile'],
            filters: [
                { name: 'Vídeo', extensions: ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', '3gp'] },
                { name: 'Audio', extensions: ['mp3', 'wav', 'aac', 'm4a', 'ogg', 'flac'] },
                { name: 'Todos', extensions: ['*'] }
            ]
        });
        if (result.canceled || !result.filePaths.length) return { success: false, canceled: true };
        return { success: true, filePath: result.filePaths[0] };
    } catch (e) { return { success: false, error: e.message }; }
});

ipcMain.handle('multimedia:run', async (event, payload) => {
    const action = String(payload && payload.action || '').toUpperCase();
    const inputPath = payload && payload.inputPath;
    if (!inputPath || !fs.existsSync(inputPath)) return { success: false, error: 'El archivo de entrada no existe' };
    const outDir = path.join(app.getPath('temp'), 'reparapp_multimedia');
    try { if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true }); } catch (e) { return { success: false, error: e.message }; }
    const ts = Date.now();
    let outputPath = '';
    let args = [];
    const ext = String(payload.format || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
    if (action === 'EXTRACT_AUDIO') {
        outputPath = path.join(outDir, `audio_${ts}.mp3`);
        args = ['-y', '-i', inputPath, '-vn', '-acodec', 'libmp3lame', outputPath];
    } else if (action === 'COMPRESS_VIDEO') {
        outputPath = path.join(outDir, `video_comp_${ts}.mp4`);
        args = ['-y', '-i', inputPath, '-vcodec', 'libx264', '-crf', '23', outputPath];
    } else if (action === 'CONVERT_FORMAT') {
        const targetExt = ext || 'mp4';
        outputPath = path.join(outDir, `convert_${ts}.${targetExt}`);
        args = ['-y', '-i', inputPath, outputPath];
    } else if (action === 'TRIM_VIDEO') {
        const ss = Number(payload.start || 0);
        const dur = Number(payload.duration || 0);
        if (!(dur > 0)) return { success: false, error: 'Duración inválida' };
        outputPath = path.join(outDir, `video_trim_${ts}.mp4`);
        args = ['-y', '-ss', String(ss), '-i', inputPath, '-t', String(dur), '-c', 'copy', outputPath];
    } else {
        return { success: false, error: 'Acción no soportada' };
    }
    return new Promise((resolve) => {
        try {
            const ffmpegBin = resolveFfmpegPath();
            execFile(ffmpegBin, args, { timeout: 10 * 60 * 1000, windowsHide: true }, (error, stdout, stderr) => {
                if (error) {
                    const missing = error.code === 'ENOENT';
                    const detail = String(stderr || error.message || '').split('\n').slice(-6).join(' | ');
                    resolve({ success: false, error: missing ? 'FFmpeg no está instalado o no está en el PATH del sistema' : (detail || error.message) });
                } else {
                    resolve({ success: true, outputPath });
                }
            });
        } catch (e) { resolve({ success: false, error: e.message }); }
    });
});

ipcMain.handle('multimedia:open-output', async (event, outputPath) => {
    try {
        if (!outputPath || !fs.existsSync(outputPath)) return { success: false, error: 'Archivo no encontrado' };
        const err = await shell.openPath(outputPath);
        return err ? { success: false, error: err } : { success: true };
    } catch (e) { return { success: false, error: e.message }; }
});

// --- Google OAuth Handlers ---
ipcMain.handle('oauth:authenticate', async (event, clientId, scope, clientSecret) => {
    try {
        const result = await electronOAuth.authenticate(clientId, scope, clientSecret);
        return { success: true, data: result };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('oauth:refresh', async (event, clientId, refreshToken, clientSecret) => {
    try {
        const result = await electronOAuth.refreshToken(clientId, refreshToken, clientSecret);
        return { success: true, data: result };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('oauth:revoke', async (event, token) => {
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
process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
});