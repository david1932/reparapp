class GoogleCalendarManager {
    constructor() {
        this.DEFAULT_CLIENT_ID = '296031856546-dta7bl2o7nlk817sregs385tunah8bnt.apps.googleusercontent.com';
        this.DEFAULT_CLIENT_SECRET = ''; // El secreto por defecto vive solo en el proceso principal
        this.CLIENT_ID = this.DEFAULT_CLIENT_ID;
        this.CLIENT_SECRET = this.DEFAULT_CLIENT_SECRET;
        this.SCOPE = 'https://www.googleapis.com/auth/calendar.events openid https://www.googleapis.com/auth/userinfo.email';
        this.CALENDAR_ID = 'primary';
        this.accessToken = null;
        this.refreshToken = null;
        this.tokenExpiry = 0;
        this.userEmail = null;
        this.isInitialized = false;
    }

    async init() {
        if (this.isInitialized) return;

        const stored = await db.getConfig('google_client_id');
        if (stored && stored.trim() !== '' && !stored.includes('@')) {
            this.CLIENT_ID = stored.trim();
        }

        const storedSecret = await db.getConfig('google_client_secret');
        if (storedSecret && storedSecret.trim() !== '') {
            this.CLIENT_SECRET = storedSecret.trim();
        }

        try {
            let saved = '';
            if (window.api?.secrets?.get) saved = await window.api.secrets.get('google_calendar_token').catch(() => '');
            if (!saved) {
                const legacy = await db.getConfig('google_calendar_token');
                if (legacy) {
                    saved = typeof legacy === 'string' ? legacy : JSON.stringify(legacy);
                    if (window.api?.secrets?.set) {
                        await window.api.secrets.set('google_calendar_token', saved).catch(() => {});
                        await db.saveConfig('google_calendar_token', null);
                    }
                }
            }
            if (saved) {
                const data = typeof saved === 'string' ? JSON.parse(saved) : saved;
                this.accessToken = data.access_token;
                this.refreshToken = data.refresh_token || null;
                this.tokenExpiry = data.expiry || 0;
                this.userEmail = data.email || null;
            }
        } catch (e) { console.warn('Invalid saved calendar token'); }

        this.isInitialized = true;
    }

    async authenticate() {
        if (!window.oauthAPI) {
            if (typeof app !== 'undefined') app.showToast('API de OAuth no disponible en este entorno.', 'error');
            return false;
        }

        console.log('Calendar: Solicitando autenticación OAuth...');
        const result = await window.oauthAPI.authenticate(this.CLIENT_ID, this.SCOPE, this.CLIENT_SECRET);

        if (!result.success) {
            if (result.error && !result.error.includes('was closed')) {
                if (typeof app !== 'undefined') app.showToast('Error de autenticación Calendar: ' + result.error, 'error');
            }
            return false;
        }

        if (!result.data || !result.data.access_token) {
            return false;
        }

        this.accessToken = result.data.access_token;
        this.refreshToken = result.data.refresh_token || null;
        this.tokenExpiry = Date.now() + (result.data.expires_in || 3600) * 1000;
        this.userEmail = result.data.email || null;
        this._saveToken();
        return true;
    }

    async ensureToken() {
        if (this.accessToken && Date.now() < this.tokenExpiry) return true;
        if (!this.refreshToken) return false;

        if (!window.oauthAPI) return false;

        const result = await window.oauthAPI.refresh(this.CLIENT_ID, this.refreshToken);
        if (!result.success) {
            this.accessToken = null;
            this.refreshToken = null;
            this.tokenExpiry = 0;
            this._saveToken();
            return false;
        }

        this.accessToken = result.data.access_token;
        this.tokenExpiry = Date.now() + (result.data.expires_in || 3600) * 1000;
        this._saveToken();
        return true;
    }

    _saveToken() {
        const payload = JSON.stringify({
            access_token: this.accessToken,
            refresh_token: this.refreshToken,
            expiry: this.tokenExpiry,
            email: this.userEmail
        });
        if (window.api?.secrets?.set) {
            window.api.secrets.set('google_calendar_token', payload).catch(() => {});
        } else {
            db.saveConfig('google_calendar_token', payload);
        }
    }

    clearToken() {
        this.accessToken = null;
        this.refreshToken = null;
        this.tokenExpiry = 0;
        this.userEmail = null;
        if (window.api?.secrets?.set) window.api.secrets.set('google_calendar_token', '').catch(() => {});
        db.saveConfig('google_calendar_token', null);
    }

    isConnected() {
        return !!this.accessToken;
    }

    async _request(method, path, body = null) {
        if (!await this.ensureToken()) throw new Error('Calendar not connected');
        const url = `https://www.googleapis.com/calendar/v3${path}`;
        const opts = {
            method,
            headers: { 'Authorization': `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' }
        };
        if (body) opts.body = JSON.stringify(body);
        const res = await fetch(url, opts);
        if (!res.ok) {
            const err = await res.text().catch(() => '');
            throw new Error(`Calendar API ${res.status}: ${err}`);
        }
        return res.status === 204 ? null : res.json();
    }

    _citaToEvent(cita) {
        const dateStr = cita.fecha;
        const timeStr = cita.hora || '09:00';
        const start = new Date(`${dateStr}T${timeStr}:00`);
        const end = new Date(start.getTime() + 60 * 60 * 1000);

        return {
            summary: `\uD83D\uDD27 ReparApp: ${cita.cliente_nombre}`,
            description: [cita.motivo, cita.notas].filter(Boolean).join('\n\n'),
            start: { dateTime: start.toISOString(), timeZone: 'Europe/Madrid' },
            end: { dateTime: end.toISOString(), timeZone: 'Europe/Madrid' },
            extendedProperties: {
                private: { citaId: cita.id }
            }
        };
    }

    async createEvent(cita) {
        if (!this.accessToken) return null;
        const event = this._citaToEvent(cita);
        const result = await this._request('POST', `/calendars/${encodeURIComponent(this.CALENDAR_ID)}/events`, event);
        if (result && result.id) {
            await db.saveCita({ ...cita, googleEventId: result.id });
        }
        return result;
    }

    async updateEvent(cita) {
        if (!this.accessToken || !cita.googleEventId) return null;
        const event = this._citaToEvent(cita);
        return this._request('PATCH', `/calendars/${encodeURIComponent(this.CALENDAR_ID)}/events/${cita.googleEventId}`, event);
    }

    async deleteEvent(googleEventId) {
        if (!this.accessToken || !googleEventId) return;
        try {
            await this._request('DELETE', `/calendars/${encodeURIComponent(this.CALENDAR_ID)}/events/${googleEventId}`);
        } catch (e) {
            if (!String(e).includes('410')) throw e;
        }
    }

    async syncAfterSave(cita) {
        if (!this.accessToken) return;
        try {
            const stored = cita.id ? await db.getCita(cita.id) : null;
            const googleEventId = cita.googleEventId || (stored ? stored.googleEventId : null);

            if (cita.deleted) {
                if (googleEventId) await this.deleteEvent(googleEventId);
            } else if (googleEventId) {
                await this.updateEvent({ ...cita, googleEventId });
            } else {
                await this.createEvent(cita);
            }
        } catch (e) {
            console.error('Calendar sync error:', e);
        }
    }

    async syncAfterDelete(cita) {
        if (!this.accessToken || !cita.googleEventId) return;
        try {
            await this.deleteEvent(cita.googleEventId);
        } catch (e) {
            console.error('Calendar delete sync error:', e);
        }
    }

    async syncAllExisting() {
        if (!this.accessToken) {
            if (typeof app !== 'undefined') app.showToast('Conecta Google Calendar primero', 'warning');
            return;
        }
        const all = await db.getAllCitas();
        let count = 0;
        for (const c of all) {
            if (c.deleted) continue;
            try {
                if (c.googleEventId) {
                    await this.updateEvent(c);
                } else {
                    await this.createEvent(c);
                }
                count++;
            } catch (e) {
                console.error(`Error syncing cita ${c.id}:`, e);
            }
        }
        if (typeof app !== 'undefined') app.showToast(`Sincronizadas ${count} citas con Google Calendar`, 'success');
    }
}

window.googleCalendar = new GoogleCalendarManager();
