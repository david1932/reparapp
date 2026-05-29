const fs = require('fs');

const css = fs.readFileSync('styles/main.css', 'utf8');
const lines = css.split('\n');
console.log("=== BORDER-COLOR DEFINITIONS IN MAIN.CSS ===");
lines.forEach((line, idx) => {
    if (line.includes('--border-color')) {
        console.log(`L${idx+1}: ${line.trim()}`);
    }
});
