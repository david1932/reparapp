/**
 * Enlace de seguimiento de reparaciones — misma base por defecto que Android:
 * https://reparapp-track.pages.dev/track.html?id=<reparacionId>
 * Los dominios antiguos/localhost se normalizan automáticamente al enlace canónico.
 */
(function () {
    'use strict';
    const DEFAULT = 'https://reparapp-track.pages.dev/track.html';
    const LEGACY = [
        '127.0.0.1', 'localhost', 'reparapp-gestion',
        'david1932.github.io', 'reparapp.pages.dev',
        'reparapp-premium.pages.dev', 'reparappremium.pages.dev', 'reparappremium.es'
    ];
    function resolve(url) {
        const value = String(url == null ? '' : url).trim();
        if (!value) return DEFAULT;
        const low = value.toLowerCase();
        if (LEGACY.some(d => low.includes(d))) return DEFAULT;
        return value;
    }
    function build(url, id) {
        const base = resolve(url);
        const sep = base.includes('?') ? '&' : '?';
        return `${base}${sep}id=${encodeURIComponent(String(id == null ? '' : id))}`;
    }
    const api = { DEFAULT, resolve, build };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.TrackingLink = api;
})();
