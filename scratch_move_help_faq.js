const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');

// Find tab-sistema start
const startTabSistemaMarker = 'id="tab-sistema"';
const tabSistemaStartIdx = html.indexOf(startTabSistemaMarker);
if (tabSistemaStartIdx === -1) {
    console.error('Could not find tab-sistema start');
    process.exit(1);
}

// 1. Locate the cards for Ayuda and FAQ relative to tab-sistema
const startHelpMarker = '<!-- Ayuda y Guía de Uso -->';
const helpIdx = html.indexOf(startHelpMarker, tabSistemaStartIdx);
if (helpIdx === -1) {
    console.error('Could not find Ayuda y Guía de Uso card start');
    process.exit(1);
}

// The cards end right before the closing of the right column of tab-sistema.
// Let's locate the next `<!-- TAB 3: DATOS (NUEVO) -->`
const nextTabMarker = '<!-- TAB 3: DATOS (NUEVO) -->';
const nextTabIdx = html.indexOf(nextTabMarker, helpIdx);
if (nextTabIdx === -1) {
    console.error('Could not find next tab marker');
    process.exit(1);
}

// Find the closing divs of the FAQ card and column before nextTabIdx.
// We search backward from nextTabIdx.
const closeRightColIdx = html.lastIndexOf('</div>', nextTabIdx); // closes right column
const closeTabSistemaIdx = html.lastIndexOf('</div>', closeRightColIdx - 6); // closes tab-sistema

// Find the 2nd closing </div> before closeRightColIdx (this is the end of FAQ card):
let pos = closeRightColIdx;
let count = 0;
while (count < 2) {
    pos = html.lastIndexOf('</div>', pos - 1);
    count++;
}
const endOfFAQIdx = pos + 6; // index right after </div>

const cardsContent = html.substring(helpIdx, endOfFAQIdx);

// Remove the cards from their original location (helpIdx to endOfFAQIdx)
let htmlCleaned = html.substring(0, helpIdx) + html.substring(endOfFAQIdx);

// 2. Locate the end of the Left Column of tab-sistema inside htmlCleaned
// Find Columna Derecha of tab-sistema
const rightColMarker = '<!-- Columna Derecha -->';
const rightColIdx = htmlCleaned.indexOf(rightColMarker, tabSistemaStartIdx);
if (rightColIdx === -1) {
    console.error('Could not find Columna Derecha marker');
    process.exit(1);
}

// The closing div of the left column is the </div> right before <!-- Columna Derecha -->
const closeLeftColIdx = htmlCleaned.lastIndexOf('</div>', rightColIdx);
if (closeLeftColIdx === -1) {
    console.error('Could not find closing div of left column');
    process.exit(1);
}

// Insert the cards right before the closing div of the left column
const finalHTML = htmlCleaned.substring(0, closeLeftColIdx) + cardsContent + '\n' + htmlCleaned.substring(closeLeftColIdx);

fs.writeFileSync(htmlPath, finalHTML, 'utf8');
console.log('Successfully relocated Ayuda and FAQ cards below Sonidos del Sistema inside tab-sistema.');
