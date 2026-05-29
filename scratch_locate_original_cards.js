const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8');

const cards = [
    { name: 'Datos Fiscales', pattern: 'set_fiscal_data_title' },
    { name: 'Logo Aplicacion', pattern: 'logo-preview-container' },
    { name: 'Logo Factura', pattern: 'invoice-logo-preview-container' },
    { name: 'Personalizacion Facturacion', pattern: 'invoice-numbering-pattern' },
    { name: 'Licencia', pattern: 'license-info-container' },
    { name: 'Sucursales', pattern: 'set_suc_title' },
    { name: 'Staff', pattern: 'set_sec_staff_title' },
    { name: 'Tema Visual', pattern: 'set_theme_title' },
    { name: 'Idioma', pattern: 'settings_language' },
    { name: 'Impresoras', pattern: 'set_printer_title' },
    { name: 'Sonidos', pattern: 'Sonidos del Sistema' },
    { name: 'WhatsApp', pattern: 'set_tpl_title' },
    { name: 'Textos Legales', pattern: 'Textos Legales' },
    { name: 'Ayuda', pattern: 'set_help_title' },
    { name: 'FAQ', pattern: 'set_faq_title' },
    { name: 'Auto Backup', pattern: 'set_backup_auto_title' },
    { name: 'Backups', pattern: 'set_tab_backup' },
    { name: 'Carpetas Locales', pattern: 'Carpetas Locales' },
    { name: 'Google Drive', pattern: 'set_drive_title' },
    { name: 'Supabase', pattern: 'set_supabase_title' },
    { name: 'Tracking', pattern: 'set_tracking_title' },
    { name: 'Mantenimiento', pattern: 'set_sec_maint_title' },
    { name: 'Diagnóstico', pattern: 'set_sec_diag_title' },
    { name: 'Danger Zone', pattern: 'set_sec_danger_title' }
];

console.log('Locating cards in pristine index.html:');
for (const card of cards) {
    const idx = html.indexOf(card.pattern);
    if (idx !== -1) {
        // Find the parent div with class="card" enclosing this
        let cardStart = html.lastIndexOf('<div class="card"', idx);
        if (cardStart === -1) {
            cardStart = html.lastIndexOf('<div class="card', idx);
        }
        console.log(`- ${card.name}: found pattern at ${idx}, card start at ${cardStart}`);
    } else {
        console.log(`- ${card.name}: NOT FOUND`);
    }
}
