const SoundManager = {
    _enabled: false,
    _paths: { cash: null, scan: null, repair: null, error: null, success: null, declined: null, click: null },
    _enabledIndividual: { cash: true, scan: true, repair: true, error: true, success: true, declined: true, click: true },
    _dataUrls: {},
    _audioContext: null,

    async init() {
        this._enabled = await db.getConfig('system_sounds_enabled') || false;
        
        const types = ['cash', 'scan', 'repair', 'error', 'success', 'declined', 'click'];
        for (const type of types) {
            this._paths[type] = await db.getConfig('sound_' + type + '_path') || null;
            this._dataUrls[type] = await db.getConfig('sound_' + type + '_data') || null;
            const indEnabled = await db.getConfig('sound_' + type + '_enabled');
            this._enabledIndividual[type] = indEnabled !== false; // Default true if not explicitly set to false
        }

        try { this._audioContext = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio context */ }
    },

    async setEnabled(enabled) {
        this._enabled = enabled;
        await db.saveConfig('system_sounds_enabled', enabled);
    },

    async setIndividualEnabled(type, enabled) {
        this._enabledIndividual[type] = enabled;
        await db.saveConfig('sound_' + type + '_enabled', enabled);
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

    _playFallback(freq, duration = 200, waveType = 'sine', secondFreq = null) {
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

            if (secondFreq) {
                setTimeout(() => {
                    if (this._audioContext.state === 'suspended') this._audioContext.resume();
                    const osc2 = this._audioContext.createOscillator();
                    const gain2 = this._audioContext.createGain();
                    osc2.type = waveType;
                    osc2.frequency.value = secondFreq;
                    gain2.gain.value = 0.3;
                    gain2.gain.exponentialRampToValueAtTime(0.001, this._audioContext.currentTime + duration / 1000);
                    osc2.connect(gain2);
                    gain2.connect(this._audioContext.destination);
                    osc2.start();
                    osc2.stop(this._audioContext.currentTime + duration / 1000);
                }, duration / 2);
            }
        } catch (e) { /* ignore */ }
    },

    _playDataUrl(type) {
        if (!this._enabled || this._enabledIndividual[type] === false) return true; // Suppressed if individually disabled
        const dataUrl = this._dataUrls[type];
        if (!dataUrl) return false;
        try {
            const audio = new Audio(dataUrl);
            audio.volume = 0.5;
            audio.play().catch(() => {});
            return true;
        } catch (e) { return false; }
    },

    async playCash() {
        if (!this._enabled || this._enabledIndividual.cash === false) return;
        if (this._playDataUrl('cash')) return;
        this._playFallback(880, 150, 'triangle');
    },

    async playScan() {
        if (!this._enabled || this._enabledIndividual.scan === false) return;
        if (this._playDataUrl('scan')) return;
        this._playFallback(1200, 100, 'sine');
    },

    async playRepair() {
        if (!this._enabled || this._enabledIndividual.repair === false) return;
        if (this._playDataUrl('repair')) return;
        this._playFallback(660, 300, 'triangle');
    },

    async playError() {
        if (!this._enabled || this._enabledIndividual.error === false) return;
        if (this._playDataUrl('error')) return;
        this._playFallback(220, 300, 'sawtooth');
    },

    async playSuccess() {
        if (!this._enabled || this._enabledIndividual.success === false) return;
        if (this._playDataUrl('success')) return;
        this._playFallback(880, 150, 'sine', 1760);
    },

    async playDeclined() {
        if (!this._enabled || this._enabledIndividual.declined === false) return;
        if (this._playDataUrl('declined')) return;
        this._playFallback(300, 250, 'sawtooth', 150);
    },

    async playClick() {
        if (!this._enabled || this._enabledIndividual.click === false) return;
        if (this._playDataUrl('click')) return;
        this._playFallback(950, 45, 'square');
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
