const { BrowserWindow, app, safeStorage } = require('electron');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const url = require('url');
const path = require('path');
const fs = require('fs');

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
function _loadDefaultClientSecret() {
    if (process.env.GOOGLE_CLIENT_SECRET) return process.env.GOOGLE_CLIENT_SECRET;
    try {
        // Secreto guardado cifrado con DPAPI en userData/secrets.json (nunca en el código ni en el instalador)
        const f = path.join(app.getPath('userData'), 'secrets.json');
        if (fs.existsSync(f)) {
            const data = JSON.parse(fs.readFileSync(f, 'utf8')) || {};
            const enc = data.google_oauth_client_secret;
            if (typeof enc === 'string' && enc) {
                if (safeStorage && safeStorage.isEncryptionAvailable()) {
                    return safeStorage.decryptString(Buffer.from(enc, 'base64')).trim();
                }
            }
        }
    } catch (_) { /* noop */ }
    return '';
}
// El secreto se carga en tiempo de ejecución (DPAPI/userData) para no depender del orden de inicialización

function base64URLEncode(buf) {
    return buf.toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

function generateCodeVerifier() {
    return base64URLEncode(crypto.randomBytes(48));
}

async function generateCodeChallenge(verifier) {
    const hash = crypto.createHash('sha256').update(verifier).digest();
    return base64URLEncode(hash);
}

function postToGoogle(urlStr, params) {
    return new Promise((resolve, reject) => {
        const body = new URLSearchParams(params).toString();
        const opts = {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        };
        const req = https.request(urlStr, opts, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                // No registrar respuestas OAuth (contienen tokens)
                try {
                    const parsed = JSON.parse(data);
                    if (res.statusCode >= 400) {
                        reject(new Error(`Google token error ${res.statusCode}: ${parsed.error_description || parsed.error || data.slice(0, 200)}`));
                    } else {
                        resolve(parsed);
                    }
                } catch (e) {
                    reject(new Error(`Token response parse error (${res.statusCode}): ${data.slice(0, 200)}`));
                }
            });
        });
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

function findAvailablePort(startFrom) {
    return new Promise((resolve, reject) => {
        const server = http.createServer();
        server.listen(startFrom, '127.0.0.1', () => {
            const port = server.address().port;
            server.close(() => resolve(port));
        });
        server.on('error', (e) => {
            if (e.code === 'EADDRINUSE') {
                resolve(findAvailablePort(startFrom + 1));
            } else {
                reject(e);
            }
        });
    });
}

function buildSuccessHtml() {
    const htmlPath = path.join(__dirname, '..', '..', 'oauth_success.html');
    if (fs.existsSync(htmlPath)) {
        return fs.readFileSync(htmlPath, 'utf8');
    }
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Auth OK</title><style>body{font-family:sans-serif;display:flex;justify-content:center;align-items:center;height:100vh;margin:0;background:#1a1a2e;color:#fff;}h1{color:#4ade80;}</style></head><body><h1>✓ Autenticación completada</h1><p>Ya puedes cerrar esta ventana.</p></body></html>`;
}

function getUserEmail(accessToken) {
    return new Promise((resolve, reject) => {
        const opts = {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${accessToken}` }
        };
        const req = https.request('https://www.googleapis.com/oauth2/v2/userinfo', opts, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(data);
                    if (res.statusCode !== 200) {
                        reject(new Error(`userinfo error ${res.statusCode}: ${parsed.error || data.slice(0, 100)}`));
                    } else {
                        resolve(parsed.email || '');
                    }
                } catch (e) {
                    reject(e);
                }
            });
        });
        req.on('error', reject);
        req.end();
    });
}

async function authenticate(clientId, scope, clientSecret) {
    const port = await findAvailablePort(18432);
    const redirectUri = `http://127.0.0.1:${port}/`;
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = await generateCodeChallenge(codeVerifier);
    const state = base64URLEncode(crypto.randomBytes(16));

    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?` + new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: scope,
        state: state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        access_type: 'offline',
        prompt: 'consent'
    }).toString();

    return new Promise((resolve, reject) => {
        let server = null;
        let timeoutId = null;
        let resolved = false;
        let authWindow = null;

        const cleanup = () => {
            if (resolved) return;
            if (timeoutId) clearTimeout(timeoutId);
            if (server) {
                try { server.close(); } catch (e) { /* ignore */ }
                server = null;
            }
            if (authWindow && !authWindow.isDestroyed()) {
                try { authWindow.close(); } catch (e) { /* ignore */ }
                authWindow = null;
            }
        };

        const exchangeCode = (authCode) => {
            if (resolved) return;
            resolved = true;
            console.log(`OAuth: Intercambiando código por tokens...`);
            postToGoogle(TOKEN_ENDPOINT, {
                code: authCode,
                client_id: clientId,
                client_secret: clientSecret || _loadDefaultClientSecret(),
                redirect_uri: redirectUri,
                grant_type: 'authorization_code',
                code_verifier: codeVerifier
            }).then(async (tokenData) => {
                console.log('OAuth: Tokens recibidos correctamente');
                // Get user email
                try {
                    const email = await getUserEmail(tokenData.access_token);
                    console.log(`OAuth: Email obtenido: ${email}`);
                    tokenData.email = email;
                } catch (e) {
                    console.error(`OAuth: Error obteniendo email: ${e.message}`);
                }
                cleanup();
                resolve(tokenData);
            }).catch(err => {
                console.error(`OAuth: Error intercambiando código: ${err.message}`);
                cleanup();
                reject(err);
            });
        };

        server = http.createServer((req, res) => {
            const parsed = url.parse(req.url, true);
            console.log(`OAuth: Petición al servidor local: ${req.url}`);

            if (parsed.query.code && parsed.query.state === state) {
                console.log(`OAuth: Código recibido vía servidor HTTP`);
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(buildSuccessHtml());
                exchangeCode(parsed.query.code);
                return;
            }

            if (parsed.query.error) {
                const escHtml = (v) => String(v || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
                res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(`<h1>Error: ${escHtml(parsed.query.error)}</h1><p>${escHtml(parsed.query.error_description)}</p>`);
                if (parsed.query.state !== state) { cleanup(); reject(new Error('Estado OAuth inválido')); return; }
                cleanup();
                reject(new Error(parsed.query.error_description || parsed.query.error));
                return;
            }

            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<html><body><h1>Esperando autenticación...</h1><p>Si ves esto, cierra la ventana e inténtalo de nuevo.</p></body></html>`);
        });

        server.listen(port, '127.0.0.1', () => {
            console.log(`OAuth: Servidor local en http://127.0.0.1:${port}`);
            console.log(`OAuth: Redirect URI: ${redirectUri}`);

            authWindow = new BrowserWindow({
                width: 600,
                height: 700,
                title: 'ReparApp Premium - Google Auth',
                show: true,
                webPreferences: {
                    nodeIntegration: false,
                    contextIsolation: true,
                    webSecurity: true,
                    sandbox: true
                },
                autoHideMenuBar: true
            });

            // Método 1: webRequest.onBeforeRequest (el más fiable)
            const filter = { urls: [`http://127.0.0.1:${port}/*`] };
            authWindow.webContents.session.webRequest.onBeforeRequest(filter, (details, callback) => {
                console.log(`OAuth: webRequest interceptó: ${details.url}`);
                try {
                    const parsed = new URL(details.url);
                    if (parsed.searchParams.has('code') && parsed.searchParams.get('state') === state) {
                        console.log(`OAuth: Código capturado via webRequest`);
                        exchangeCode(parsed.searchParams.get('code'));
                    }
                } catch (e) {
                    console.error(`OAuth: Error en webRequest: ${e.message}`);
                }
                callback({ cancel: true });
            });

            // Método 2: will-redirect (fallback)
            authWindow.webContents.on('will-redirect', (event, redirectUrl) => {
                console.log(`OAuth: will-redirect: ${redirectUrl.substring(0, 100)}`);
                try {
                    const parsed = new URL(redirectUrl);
                    if (parsed.hostname === '127.0.0.1' && parsed.searchParams.has('code')) {
                        event.preventDefault();
                        const returnedState = parsed.searchParams.get('state');
                        if (returnedState === state) {
                            console.log(`OAuth: Código capturado via will-redirect`);
                            exchangeCode(parsed.searchParams.get('code'));
                        }
                    }
                } catch (e) { console.error(`OAuth: Error will-redirect: ${e.message}`); }
            });

            // Método 3: will-navigate (fallback)
            authWindow.webContents.on('will-navigate', (event, navigateUrl) => {
                console.log(`OAuth: will-navigate: ${navigateUrl.substring(0, 100)}`);
                try {
                    const parsed = new URL(navigateUrl);
                    if (parsed.hostname === '127.0.0.1' && parsed.searchParams.has('code')) {
                        event.preventDefault();
                        const returnedState = parsed.searchParams.get('state');
                        if (returnedState === state) {
                            console.log(`OAuth: Código capturado via will-navigate`);
                            exchangeCode(parsed.searchParams.get('code'));
                        }
                    }
                } catch (e) { console.error(`OAuth: Error will-navigate: ${e.message}`); }
            });

            authWindow.__oauthWindow = true;
            console.log(`OAuth: Cargando URL de auth...`);
            authWindow.loadURL(authUrl);

            authWindow.on('closed', () => {
                const wins = BrowserWindow.getAllWindows();
                const main = wins.find(w => !w.__oauthWindow);
                if (main) main.focus();
                if (resolved) return;
                cleanup();
                reject(new Error('Authentication window was closed by user'));
            });
        });

        timeoutId = setTimeout(() => {
            cleanup();
            reject(new Error('Authentication timed out after 5 minutes'));
        }, 300000);
    });
}

async function refreshToken(clientId, refreshToken, clientSecret) {
    const body = {
        client_id: clientId,
        refresh_token: refreshToken,
        grant_type: 'refresh_token'
    };
    const sec = clientSecret || _loadDefaultClientSecret();
    if (sec) body.client_secret = sec;
    const data = await postToGoogle(TOKEN_ENDPOINT, body);
    return data;
}

async function revokeToken(token) {
    return new Promise((resolve, reject) => {
        const body = new URLSearchParams({ token }).toString();
        const opts = {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        };
        const req = https.request('https://oauth2.googleapis.com/revoke', opts, (res) => {
            resolve({ success: res.statusCode === 200 });
        });
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

module.exports = { authenticate, refreshToken, revokeToken };
