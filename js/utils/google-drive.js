class GoogleDriveManager {
    constructor() {
        this.DEFAULT_CLIENT_ID = '296031856546-dta7bl2o7nlk817sregs385tunah8bnt.apps.googleusercontent.com';
        this.DEFAULT_CLIENT_SECRET = ''; // El secreto por defecto vive solo en el proceso principal
        this.CLIENT_ID = this.DEFAULT_CLIENT_ID;
        this.CLIENT_SECRET = this.DEFAULT_CLIENT_SECRET;
        this.SCOPES = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.appdata openid https://www.googleapis.com/auth/userinfo.email';

        this.accessToken = null;
        this.refreshToken = null;
        this.tokenExpiry = 0;
        this.userEmail = null;
        this.isInitialized = false;

        // Cache de folder IDs para evitar búsquedas repetidas
        this._folderCache = {};
    }

    async init() {
        if (this.isInitialized) return;

        if (typeof db !== 'undefined') {
            try {
                const stored = await db.getConfig('google_client_id');
                if (stored && stored.trim() !== '' && !stored.includes('@')) {
                    this.CLIENT_ID = stored.trim();
                } else {
                    this.CLIENT_ID = this.DEFAULT_CLIENT_ID;
                }
            } catch (e) { console.error(e); }
            try {
                const storedSecret = await db.getConfig('google_client_secret');
                if (storedSecret && storedSecret.trim() !== '') {
                    this.CLIENT_SECRET = storedSecret.trim();
                } else {
                    this.CLIENT_SECRET = this.DEFAULT_CLIENT_SECRET;
                }
            } catch (e) { console.error(e); }
        }

        if (!this.CLIENT_ID) {
            console.warn('Google Client ID not configured');
            if (typeof app !== 'undefined') {
                app.showToast('\u26A0\uFE0F Error interno: ID de Google no disponible.', 'error');
            }
            return;
        }

        try {
            let saved = '';
            if (window.api?.secrets?.get) {
                saved = await window.api.secrets.get('google_drive_token').catch(() => '');
            }
            if (!saved) {
                // Migración desde config en claro (versiones antiguas)
                const legacy = await db.getConfig('google_drive_token');
                if (legacy) {
                    saved = typeof legacy === 'string' ? legacy : JSON.stringify(legacy);
                    if (window.api?.secrets?.set) {
                        await window.api.secrets.set('google_drive_token', saved).catch(() => {});
                        await db.saveConfig('google_drive_token', null);
                    }
                }
            }
            if (saved) {
                const data = typeof saved === 'string' ? JSON.parse(saved) : saved;
                this.accessToken = data.access_token;
                this.refreshToken = data.refresh_token || null;
                this.tokenExpiry = data.expiry || 0;
                this.userEmail = data.email || null;
                if (Date.now() >= this.tokenExpiry && !this.refreshToken) {
                    this.accessToken = null;
                    this.refreshToken = null;
                    this.tokenExpiry = 0;
                    this.userEmail = null;
                    this._saveToken();
                }
            }
        } catch (e) { console.warn('Error loading saved Drive token:', e); }

        // Cargar cache de folders
        try {
            const cached = await db.getConfig('drive_folder_cache');
            if (cached) this._folderCache = typeof cached === 'string' ? JSON.parse(cached) : cached;
        } catch (e) { /* ignore */ }

        this.isInitialized = true;
    }

    // ── Autenticación ──────────────────────────────────────────────────────

    async authenticate(callback) {
        this.onAuthSuccessCallback = callback;
        await this.init();

        if (!window.oauthAPI) {
            if (typeof app !== 'undefined') app.showToast('Error: API de OAuth no disponible en este entorno.', 'error');
            return;
        }

        const result = await window.oauthAPI.authenticate(this.CLIENT_ID, this.SCOPES, this.CLIENT_SECRET);

        if (!result.success) {
            if (result.error && !result.error.includes('was closed')) {
                if (typeof app !== 'undefined') app.showToast('Error de autenticación: ' + result.error, 'error');
            }
            return;
        }

        if (!result.data || !result.data.access_token) {
            if (typeof app !== 'undefined') app.showToast('Error: No se recibió token de acceso', 'error');
            return;
        }

        this.accessToken = result.data.access_token;
        this.refreshToken = result.data.refresh_token || null;
        this.tokenExpiry = Date.now() + (result.data.expires_in || 3600) * 1000;
        this.userEmail = result.data.email || null;

        this._saveToken();
        this.onAuthSuccess();
    }

    async ensureToken() {
        if (this.accessToken && Date.now() < this.tokenExpiry) return true;
        if (!this.refreshToken) {
            if (typeof app !== 'undefined') app.showToast('Sesión expirada. Conecta Google Drive de nuevo.', 'warning');
            return false;
        }

        const result = await window.oauthAPI.refresh(this.CLIENT_ID, this.refreshToken, this.CLIENT_SECRET);
        if (!result.success) {
            this.accessToken = null;
            this.refreshToken = null;
            this.tokenExpiry = 0;
            this._saveToken();
            if (typeof app !== 'undefined') app.showToast('Sesión expirada. Conecta Google Drive de nuevo.', 'warning');
            return false;
        }

        this.accessToken = result.data.access_token;
        this.tokenExpiry = Date.now() + (result.data.expires_in || 3600) * 1000;
        this._saveToken();
        return true;
    }

    isConnected() {
        return !!this.accessToken && Date.now() < this.tokenExpiry;
    }

    _saveToken() {
        const payload = JSON.stringify({
            access_token: this.accessToken,
            refresh_token: this.refreshToken,
            expiry: this.tokenExpiry,
            email: this.userEmail
        });
        // Guardar cifrado con DPAPI (safeStorage) en el proceso principal; nunca en claro en IndexedDB
        if (window.api?.secrets?.set) {
            window.api.secrets.set('google_drive_token', payload).catch(() => {});
        } else {
            db.saveConfig('google_drive_token', payload);
        }
    }

    clearToken() {
        this.accessToken = null;
        this.refreshToken = null;
        this.tokenExpiry = 0;
        this.userEmail = null;
        this._folderCache = {};
        if (window.api?.secrets?.set) window.api.secrets.set('google_drive_token', '').catch(() => {});
        db.saveConfig('google_drive_token', null);
        db.saveConfig('drive_folder_cache', null);
    }

    onAuthSuccess() {
        if (typeof app !== 'undefined') app.showToast('\u00A1Autenticado con \u00E9xito!', 'success');
        if (this.onAuthSuccessCallback) {
            this.onAuthSuccessCallback(this.accessToken);
        }
    }

    // ── Helper genérico para API Drive ─────────────────────────────────────

    async _driveFetch(method, endpoint, body = null) {
        if (!await this.ensureToken()) throw new Error('Not authenticated');
        const url = `https://www.googleapis.com${endpoint}`;
        const opts = {
            method,
            headers: { 'Authorization': 'Bearer ' + this.accessToken }
        };
        if (body) {
            opts.headers['Content-Type'] = 'application/json';
            opts.body = JSON.stringify(body);
        }
        const res = await fetch(url, opts);
        if (!res.ok) {
            const err = await res.text().catch(() => '');
            throw new Error(`Drive API error ${res.status}: ${err.slice(0, 200)}`);
        }
        const text = await res.text();
        return text ? JSON.parse(text) : null;
    }

    async _driveUpload(metadata, fileBlob) {
        if (!await this.ensureToken()) throw new Error('Not authenticated');
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
        form.append('file', fileBlob);
        const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + this.accessToken },
            body: form
        });
        if (!res.ok) {
            const err = await res.text().catch(() => '');
            throw new Error(`Drive upload error ${res.status}: ${err.slice(0, 200)}`);
        }
        return await res.json();
    }

    async _driveDownload(fileId) {
        if (!await this.ensureToken()) throw new Error('Not authenticated');
        const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
            headers: { 'Authorization': 'Bearer ' + this.accessToken }
        });
        if (!res.ok) throw new Error(`Download failed: ${res.status}`);
        return await res.blob();
    }

    // ── Gestión de carpetas compartidas (drive.file) ───────────────────────

    async _saveFolderCache() {
        db.saveConfig('drive_folder_cache', this._folderCache).catch(() => {});
    }

    async findFolder(name, parentId) {
        const query = `mimeType='application/vnd.google-apps.folder' and name='${name.replace(/'/g, "\\'")}' and trashed=false` +
            (parentId ? ` and '${parentId}' in parents` : '');
        const data = await this._driveFetch('GET', `/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=1`);
        return data?.files?.[0] || null;
    }

    async createFolder(name, parentId) {
        const meta = {
            name,
            mimeType: 'application/vnd.google-apps.folder',
            parents: parentId ? [parentId] : []
        };
        return await this._driveFetch('POST', '/drive/v3/files?fields=id,name', meta);
    }

    async findOrCreateFolder(name, parentId) {
        const cacheKey = `${parentId || 'root'}__${name}`;
        if (this._folderCache[cacheKey]) return this._folderCache[cacheKey];

        let folder = await this.findFolder(name, parentId);
        if (!folder) folder = await this.createFolder(name, parentId);

        this._folderCache[cacheKey] = folder;
        this._saveFolderCache();
        return folder;
    }

    async ensureRepairFolderStructure(sucursalId, repairId) {
        // ReparApp/ → Sucursales/{sucursalId}/ → Reparaciones/{repairId}/
        const rootFolder = await this.findOrCreateFolder('ReparApp', null);
        const sucFolder = await this.findOrCreateFolder('Sucursales', rootFolder.id);
        const branchFolder = await this.findOrCreateFolder(sucursalId, sucFolder.id);
        const reparacionesFolder = await this.findOrCreateFolder('Reparaciones', branchFolder.id);
        const repairFolder = await this.findOrCreateFolder(repairId, reparacionesFolder.id);
        return {
            rootFolderId: rootFolder.id,
            sucursalFolderId: branchFolder.id,
            repairFolderId: repairFolder.id
        };
    }

    // ── Fotos de reparaciones ──────────────────────────────────────────────

    async uploadRepairPhoto(base64DataUrl, fileName, parentFolderId, repairId, sucursalId) {
        // Convertir Base64 a Blob
        const res = await fetch(base64DataUrl);
        const blob = await res.blob();
        const metadata = {
            name: fileName,
            mimeType: 'image/jpeg',
            parents: [parentFolderId],
            description: `ReparApp:repair=${repairId}:sucursal=${sucursalId}`
        };
        return await this._driveUpload(metadata, blob);
    }

    async uploadRepairPhotosToDrive(sucursalId, repairId, photos) {
        // photos: array de Base64 dataURLs
        if (!photos || !photos.length) return [];
        const folders = await this.ensureRepairFolderStructure(sucursalId, repairId);
        const driveIds = [];
        for (let i = 0; i < photos.length; i++) {
            try {
                const result = await this.uploadRepairPhoto(
                    photos[i], `foto_${i}.jpg`, folders.repairFolderId, repairId, sucursalId
                );
                driveIds.push(result.id);
            } catch (e) {
                console.error(`Error uploading photo ${i} for repair ${repairId}:`, e);
                driveIds.push(null);
            }
        }
        return { folderId: folders.repairFolderId, driveIds };
    }

    async downloadRepairPhotoAsBase64(fileId) {
        const blob = await this._driveDownload(fileId);
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }

    async downloadRepairPhotosFromDrive(fotosDriveIds) {
        // fotosDriveIds: array de file IDs de Drive
        if (!fotosDriveIds || !fotosDriveIds.length) return [];
        const results = [];
        for (const fileId of fotosDriveIds) {
            if (!fileId) { results.push(null); continue; }
            try {
                const base64 = await this.downloadRepairPhotoAsBase64(fileId);
                results.push(base64);
            } catch (e) {
                console.error(`Error downloading photo ${fileId}:`, e);
                results.push(null);
            }
        }
        return results;
    }

    async deleteRepairFolder(folderId) {
        await this._driveFetch('DELETE', `/drive/v3/files/${folderId}`);
    }

    // ── Firmas ──────────────────────────────────────────────────────────────

    async uploadSignaturesToDrive(sucursalId, repairId, firmaEntrada, firmaRecogida) {
        if (!firmaEntrada && !firmaRecogida) return {};
        const folders = await this.ensureRepairFolderStructure(sucursalId, repairId);
        const result = {};
        if (firmaEntrada) {
            try {
                const r = await this.uploadSignature(firmaEntrada, 'firma_entrada.png', folders.repairFolderId, repairId, sucursalId);
                result.firmaEntradaDriveId = r.id;
            } catch (e) { console.error('Error uploading entry signature:', e); }
        }
        if (firmaRecogida) {
            try {
                const r = await this.uploadSignature(firmaRecogida, 'firma_recogida.png', folders.repairFolderId, repairId, sucursalId);
                result.firmaRecogidaDriveId = r.id;
            } catch (e) { console.error('Error uploading pickup signature:', e); }
        }
        result.folderId = folders.repairFolderId;
        return result;
    }

    async downloadSignatureAsBase64(fileId) {
        const blob = await this._driveDownload(fileId);
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }

    // ── Subir firma individual ──────────────────────────────────────────────

    async uploadSignature(dataUrl, fileName, parentFolderId, repairId, sucursalId) {
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        const metadata = {
            name: fileName,
            mimeType: 'image/png',
            parents: [parentFolderId],
            description: `ReparApp:repair=${repairId}:sucursal=${sucursalId}`
        };
        return await this._driveUpload(metadata, blob);
    }

    // ── Backups en carpeta visible: ReparApp/Sucursales/<sucursal>/Backups ──

    async _getCurrentBranchInfo() {
        let sucursalId = 'default';
        let sucursalNombre = '';
        try {
            if (window.sucursalesUI && window.sucursalesUI.selectedSucursalId) {
                sucursalId = window.sucursalesUI.selectedSucursalId;
            } else if (typeof db !== 'undefined' && db.getSelectedSucursalId) {
                sucursalId = await db.getSelectedSucursalId();
            }
            if (!sucursalId || sucursalId === 'all') sucursalId = 'default';
            if (typeof db !== 'undefined' && db.getAllSucursales) {
                const sucursales = await db.getAllSucursales().catch(() => []);
                let s = sucursales.find(x => String(x.id) === String(sucursalId));
                if (!s) s = sucursales.find(x => x.esCentral) || sucursales[0];
                if (s) {
                    if (sucursalId === 'default') sucursalId = s.id;
                    sucursalNombre = s.nombre || '';
                }
            }
        } catch (e) { /* noop */ }
        return { sucursalId: sucursalId || 'default', sucursalNombre: sucursalNombre || sucursalId || 'default' };
    }

    async ensureBranchBackupsFolder(sucursalId = null, sucursalNombre = null) {
        if (!sucursalId) {
            const info = await this._getCurrentBranchInfo();
            sucursalId = info.sucursalId;
            if (!sucursalNombre) sucursalNombre = info.sucursalNombre;
        }
        const root = await this.findOrCreateFolder('ReparApp', null);
        const sucursalesFolder = await this.findOrCreateFolder('Sucursales', root.id);
        const branchName = (sucursalNombre || sucursalId || 'default').trim();
        const branchFolder = await this.findOrCreateFolder(branchName, sucursalesFolder.id);
        return await this.findOrCreateFolder('Backups', branchFolder.id);
    }

    async uploadFile(content, fileName, mimeType = 'application/json') {
        if (!await this.ensureToken()) throw new Error('Not authenticated');
        const file = new Blob([content], { type: mimeType });
        let parents = ['appDataFolder'];
        try {
            const backupsFolder = await this.ensureBranchBackupsFolder();
            parents = [backupsFolder.id];
        } catch (folderErr) {
            console.warn('Drive: no se pudo preparar carpeta visible, usando appDataFolder:', folderErr.message);
        }
        const metadata = {
            'name': fileName,
            'mimeType': mimeType,
            'parents': parents
        };
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
        form.append('file', file);
        const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime,size,mimeType', {
            method: 'POST',
            headers: new Headers({ 'Authorization': 'Bearer ' + this.accessToken }),
            body: form
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Upload failed: ${response.status} ${response.statusText} - ${errorText}`);
        }
        return await response.json();
    }

    async uploadZip(blob, fileName) {
        return this.uploadFile(blob, fileName, 'application/zip');
    }

    async _listFolderFiles(folderId) {
        const files = [];
        let pageToken = null;
        do {
            const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
            const fields = encodeURIComponent('nextPageToken,files(id,name,createdTime,size,mimeType)');
            let url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&pageSize=100&orderBy=createdTime desc`;
            if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;
            const response = await fetch(url, {
                method: 'GET',
                headers: new Headers({ 'Authorization': 'Bearer ' + this.accessToken })
            });
            if (!response.ok) throw new Error('List failed: ' + response.statusText);
            const data = await response.json();
            for (const f of (data.files || [])) {
                if (f.mimeType !== 'application/vnd.google-apps.folder') files.push(f);
            }
            pageToken = data.nextPageToken || null;
        } while (pageToken);
        return files;
    }

    async listBackups() {
        if (!await this.ensureToken()) throw new Error('Not authenticated');
        let visibleFiles = [];
        try {
            const backupsFolder = await this.ensureBranchBackupsFolder();
            visibleFiles = await this._listFolderFiles(backupsFolder.id);
        } catch (e) {
            console.warn('Drive listBackups carpeta visible error:', e.message);
        }
        // Compatibilidad con backups antiguos en appDataFolder
        let legacyFiles = [];
        try {
            const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id, name, createdTime, size)&orderBy=createdTime desc`;
            const response = await fetch(url, {
                method: 'GET',
                headers: new Headers({ 'Authorization': 'Bearer ' + this.accessToken })
            });
            if (response.ok) {
                const data = await response.json();
                legacyFiles = data.files || [];
            }
        } catch (e) { /* noop */ }
        const byId = new Map();
        for (const f of [...visibleFiles, ...legacyFiles]) {
            if (f && f.id && !byId.has(f.id)) byId.set(f.id, f);
        }
        return [...byId.values()].sort((a, b) => new Date(b.createdTime || 0) - new Date(a.createdTime || 0));
    }

    async downloadFileAsBlob(fileId) {
        if (!await this.ensureToken()) throw new Error('Not authenticated');
        const url = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`;
        const response = await fetch(url, {
            method: 'GET',
            headers: new Headers({ 'Authorization': 'Bearer ' + this.accessToken })
        });
        if (!response.ok) throw new Error('Download failed: ' + response.statusText);
        return await response.blob();
    }

    async downloadFile(fileId) {
        const blob = await this.downloadFileAsBlob(fileId);
        const text = await blob.text();
        try {
            return JSON.parse(text);
        } catch {
            return text;
        }
    }

    async deleteFile(fileId) {
        if (!await this.ensureToken()) throw new Error('Not authenticated');
        const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
            method: 'DELETE',
            headers: new Headers({ 'Authorization': 'Bearer ' + this.accessToken })
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Delete failed: ${response.status} - ${errorText}`);
        }
        return true;
    }
}

window.googleDriveManager = new GoogleDriveManager();
