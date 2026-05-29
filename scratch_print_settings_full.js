const fs = require('fs');

const html = fs.readFileSync('index.html', 'utf8');

const idIdx = html.indexOf('view-settings');
if (idIdx === -1) {
    console.error('Cannot find view-settings string');
    process.exit(1);
}

// Find the opening '<' of this div by backtracking
let startIdx = idIdx;
while (startIdx > 0 && html[startIdx] !== '<') {
    startIdx--;
}

// Find where it ends. It ends right before Auth Screen Overlay or similar.
const authIdx = html.indexOf('auth-screen');
if (authIdx === -1) {
    console.error('Cannot find auth-screen string');
    process.exit(1);
}

let endIdx = authIdx;
while (endIdx > 0 && html[endIdx] !== '<') {
    endIdx--;
}

const settingsPart = html.substring(startIdx, endIdx);
fs.writeFileSync('scratch_settings_raw.html', settingsPart, 'utf8');
console.log('Successfully wrote raw settings section starting from index', startIdx, 'to', endIdx, '. Length:', settingsPart.length);
