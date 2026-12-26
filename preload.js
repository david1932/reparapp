const { contextBridge, ipcRenderer } = require('electron');

// La API solo se expone en el origen local de la app (no en about:blank/blob/hijos).
const isTrustedPage = (() => {
    try {
        const href = String((typeof window !== 'undefined' && window.location && window.location.href) || '');
        return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(href);
    } catch (_) { return false; }
})();

if (isTrustedPage) {
    contextBridge.exposeInMainWorld('api', {
        license: {
            check: () => ipcRenderer.invoke('license:check'),
            activate: (name, key) => ipcRenderer.invoke('license:activate', name, key),
            getHwid: () => ipcRenderer.invoke('license:get-hwid'),
            trialStart: () => ipcRenderer.invoke('license:trial-start'),
            trialStatus: () => ipcRenderer.invoke('license:trial-status'),
            deactivate: () => ipcRenderer.invoke('license:deactivate'),
            remoteWipeCheck: () => ipcRenderer.invoke('license:remote-wipe-check'),
            revalidate: () => ipcRenderer.invoke('license:revalidate')
        },
        crypto: {
            hashPin: (pin) => ipcRenderer.invoke('crypto:hash-pin', pin),
            verifyPin: (pin, hash) => ipcRenderer.invoke('crypto:verify-pin', pin, hash)
        },
        app: {
            getVersion: () => ipcRenderer.invoke('app:get-version'),
            reload: () => ipcRenderer.send('app:reload'),
            toggleFullScreen: () => ipcRenderer.send('app:toggle-fullscreen'),
            quit: () => ipcRenderer.send('app:quit'),
            getAutoLaunch: () => ipcRenderer.invoke('app:get-auto-launch'),
            setAutoLaunch: (enabled) => ipcRenderer.invoke('app:set-auto-launch', enabled),
            getCloseToTray: () => ipcRenderer.invoke('app:get-close-to-tray'),
            setCloseToTray: (enabled) => ipcRenderer.invoke('app:set-close-to-tray', enabled),
            showWindow: () => ipcRenderer.invoke('app:show-window')
        },
        printer: {
            openDrawer: (printerName, pinMode = 2) => ipcRenderer.invoke('printer:open-drawer', printerName, pinMode),
            printRaw: (printerName, rawText) => ipcRenderer.invoke('printer:print-raw', printerName, rawText),
            printWifi: (ip, port, rawText) => ipcRenderer.invoke('printer:print-wifi', ip, port, rawText),
            printCom: (comPort, rawText, baudRate = 9600) => ipcRenderer.invoke('printer:print-com', comPort, rawText, baudRate),
            printComBytes: (comPort, base64Data, baudRate = 9600) => ipcRenderer.invoke('printer:print-com-bytes', comPort, base64Data, baudRate),
            printWifiBytes: (ip, port, base64Data) => ipcRenderer.invoke('printer:print-wifi-bytes', ip, port, base64Data),
            listComPorts: () => ipcRenderer.invoke('printer:list-com-ports'),
            listWindowsPrinters: () => ipcRenderer.invoke('printer:list-windows-printers'),
            getBluetoothState: () => ipcRenderer.invoke('printer:get-bluetooth-state'),
            printSystemRaw: (printerName, base64Data, docName) => ipcRenderer.invoke('printer:print-system-raw', printerName, base64Data, docName),
            printSystemHtml: (printerName, html, opts) => ipcRenderer.invoke('printer:print-system-html', printerName, html, opts),
            testRoute: (payload) => ipcRenderer.invoke('printer:test-route', payload)
        },
        pdf: {
            saveAuto: (payload) => ipcRenderer.invoke('pdf:save-auto', payload),
            chooseFolder: (current) => ipcRenderer.invoke('pdf:choose-folder', current),
            reveal: (filePath) => ipcRenderer.invoke('pdf:reveal', filePath)
        },
        secrets: {
            set: (key, value) => ipcRenderer.invoke('secrets:set', key, value),
            get: (key) => ipcRenderer.invoke('secrets:get', key)
        },
        security: {
            checkOSSecurity: () => ipcRenderer.invoke('security:check-os')
        },
        signature: {
            getLocalIp: () => ipcRenderer.invoke('app:get-local-ip'),
            startServer: () => ipcRenderer.invoke('signature:start-server'),
            stopServer: () => ipcRenderer.invoke('signature:stop-server'),
            getToken: () => ipcRenderer.invoke('signature:get-token'),
            onReceived: (callback) => ipcRenderer.on('signature:received', (event, data) => callback(data))
        },
        openExternal: (url) => ipcRenderer.send('open-external', url),
        sound: {
            selectFile: () => ipcRenderer.invoke('sound:select-file'),
            readFile: (filePath) => ipcRenderer.invoke('sound:read-file', filePath)
        },
        web: {
            search: (payload) => ipcRenderer.invoke('web:search', payload)
        },
        ai: {
            chat: (payload) => ipcRenderer.invoke('ai:chat', payload),
            listModels: (payload) => ipcRenderer.invoke('ai:models-list', payload),
            pullModel: (payload) => ipcRenderer.invoke('ai:model-pull', payload),
            deleteModel: (payload) => ipcRenderer.invoke('ai:model-delete', payload),
            loadModel: (payload) => ipcRenderer.invoke('ai:model-load', payload),
            importModel: (payload) => ipcRenderer.invoke('ai:model-import', payload),
            diskFree: () => ipcRenderer.invoke('ai:disk-free'),
            whisperLocalStatus: () => ipcRenderer.invoke('ai:whisper-local-status'),
            whisperLocalDownload: (payload) => ipcRenderer.invoke('ai:whisper-local-download', payload),
            whisperLocalImport: () => ipcRenderer.invoke('ai:whisper-local-import'),
            whisperLocalDelete: (payload) => ipcRenderer.invoke('ai:whisper-local-delete', payload),
            whisperLocalTranscribe: (payload) => ipcRenderer.invoke('ai:whisper-local-transcribe', payload),
            onWhisperLocalProgress: (cb) => ipcRenderer.on('ai:whisper-local-progress', (_e, data) => cb(data)),
            transcribe: (payload) => ipcRenderer.invoke('ai:transcribe', payload),
            speak: (text) => ipcRenderer.invoke('ai:speak', text)
        },
        verifactu: {
            listCertificates: () => ipcRenderer.invoke('verifactu:list-certificates'),
            importPfx: (base64, password) => ipcRenderer.invoke('verifactu:import-pfx', { base64, password }),
            probeCertificate: (thumbprint, entorno) => ipcRenderer.invoke('verifactu:probe-certificate', { thumbprint, entorno }),
            send: (thumbprint, xml, entorno) => ipcRenderer.invoke('verifactu:send', { thumbprint, xml, entorno })
        }
    });

    contextBridge.exposeInMainWorld('oauthAPI', {
        authenticate: (clientId, scope, clientSecret) => ipcRenderer.invoke('oauth:authenticate', clientId, scope, clientSecret),
        refresh: (clientId, refreshToken, clientSecret) => ipcRenderer.invoke('oauth:refresh', clientId, refreshToken, clientSecret),
        revoke: (token) => ipcRenderer.invoke('oauth:revoke', token)
    });
}
