const fs = require('fs');

const html = fs.readFileSync('index.html', 'utf8');

// List of element IDs settingsUI.js looks for in loadSettings() and init()
const ids = [
    'settings-tabs-bar',
    'app-language-selector',
    'btn-upload-logo',
    'logo-input',
    'btn-delete-logo',
    'btn-upload-invoice-logo',
    'invoice-logo-input',
    'btn-delete-invoice-logo',
    'btn-entity-autonomo',
    'btn-entity-sociedad',
    'btn-export-backup',
    'btn-export-advanced',
    'backup-input-json',
    'backup-input-zip',
    'btn-deduplicate',
    'btn-setup-autobackup',
    'btn-save-pin',
    'form-company-data',
    'form-templates',
    'btn-reset-templates',
    'check-app-lock',
    'lock-pin',
    'btn-diagnose-data',
    'btn-save-legal',
    'btn-reset-legal',
    'btn-export-universal',
    'settings-pin',
    'company-name',
    'company-legal-name',
    'company-tax-id',
    'company-address',
    'company-phone',
    'company-tax-iva',
    'company-tax-irpf',
    'company-tax-entity',
    'company-accounting-mode',
    'btn-mode-spain',
    'btn-mode-intl',
    'spain-tax-config',
    'intl-tax-config',
    'intl-tax-label',
    'intl-tax-rates',
    'intl-ret-label',
    'intl-ret-rates',
    'company-currency',
    'supabase-url',
    'supabase-key',
    'company-tracking-url',
    'pos-printer-name',
    'pos-printer-type',
    'label-printer-name',
    'pos-connection-type',
    'pos-printer-ip',
    'pos-printer-port',
    'pos-printer-com',
    'system-sounds-toggle',
    'drive-client-id',
    'legal-gdpr-text',
    'legal-warranty-text',
    'company-invoice-digits',
    'company-numbering-model',
    'company-invoice-prefix',
    'company-ticket-prefix',
    'company-budget-prefix',
    'lock-screen',
    'lock-error',
    'btn-unlock',
    'btn-connect-drive',
    'btn-backup-drive',
    'drive-status-text',
    'tpl-pendiente',
    'tpl-entregado',
    'auto-backup-status',
    'invoice-folder-path',
    'ticket-folder-path'
];

console.log('--- Checking missing element IDs in index.html ---');
let missingCount = 0;
ids.forEach(id => {
    // Look for id="id" or id='id' or id=id
    const regex = new RegExp(`id=["']${id}["']`, 'i');
    if (!regex.test(html)) {
        console.log(`❌ Missing element ID: ${id}`);
        missingCount++;
    }
});

if (missingCount === 0) {
    console.log('✅ All element IDs exist in index.html!');
} else {
    console.log(`Total missing elements: ${missingCount}`);
}
