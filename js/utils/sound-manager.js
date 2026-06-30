const SoundManager = {
    _enabled: false,
    _paths: { cash: null, scan: null, repair: null, error: null },
    _dataUrls: {},
    _audioContext: null,

    async init() {
        this._enabled = await db.getConfig('system_sounds_enabled') || false;
        this._paths.cash = await db.getConfig('sound_cash_path') || null;
        this._paths.scan = await db.getConfig('sound_scan_path') || null;
        this._paths.repair = await db.getConfig('sound_repair_path') || null;
        this._paths.error = await db.getConfig('sound_error_path') || null;
        this._dataUrls.cash = await db.getConfig('sound_cash_data') || null;
        this._dataUrls.scan = await db.getConfig('sound_scan_data') || null;
        this._dataUrls.repair = await db.getConfig('sound_repair_data') || null;
        this._dataUrls.error = await db.getConfig('sound_error_data') || null;
        try { this._audioContext = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio context */ }
    },

    async setEnabled(enabled) {
        this._enabled = enabled;
        await db.saveConfig('system_sounds_enabled', enabled);
    },

    async setSound(type, path, dataUrl) {
        this._paths[type] = path || null;
        this._dataUrls[type] = dataUrl || null;
        await db.saveConfig('sound_' + type + '_path', path || null);
        await db.saveConfig('sound_' + type + '_data', dataUrl || null);
    },

    async clearSound(type) {
        this._paths[type] = null;
        this._dataUrls[type] = null;
        await db.saveConfig('sound_' + type + '_path', null);
        await db.saveConfig('sound_' + type + '_data', null);
    },

    _playFallback(freq, duration = 200, waveType = 'sine') {
        if (!this._enabled || !this._audioContext) return;
        try {
            if (this._audioContext.state === 'suspended') this._audioContext.resume();
            const osc = this._audioContext.createOscillator();
            const gain = this._audioContext.createGain();
            osc.type = waveType;
            osc.frequency.value = freq;
            gain.gain.value = 0.3;
            gain.gain.exponentialRampToValueAtTime(0.001, this._audioContext.currentTime + duration / 1000);
            osc.connect(gain);
            gain.connect(this._audioContext.destination);
            osc.start();
            osc.stop(this._audioContext.currentTime + duration / 1000);
        } catch (e) { /* ignore */ }
    },

    _playDataUrl(dataUrl) {
        if (!this._enabled || !dataUrl) return false;
        try {
            const audio = new Audio(dataUrl);
            audio.volume = 0.5;
            audio.play().catch(() => {});
            return true;
        } catch (e) { return false; }
    },

    async playCash() {
        if (this._playDataUrl(this._dataUrls.cash)) return;
        this._playFallback(880, 150, 'triangle');
    },

    async playScan() {
        if (this._playDataUrl(this._dataUrls.scan)) return;
        this._playFallback(1200, 100, 'sine');
    },

    async playRepair() {
        if (this._playDataUrl(this._dataUrls.repair)) return;
        this._playFallback(660, 300, 'triangle');
    },

    async playError() {
        if (this._playDataUrl(this._dataUrls.error)) return;
        this._playFallback(220, 300, 'sawtooth');
    },

    async preview(dataUrl) {
        if (!dataUrl) return;
        try {
            const audio = new Audio(dataUrl);
            audio.volume = 0.5;
            audio.play().catch(() => {});
        } catch (e) { /* ignore */ }
    }
};
