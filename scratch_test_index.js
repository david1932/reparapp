const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8');
console.log('html.length:', html.length);
console.log('tab-sistema index:', html.indexOf('tab-sistema'));
console.log('id="tab-sistema" index:', html.indexOf('id="tab-sistema"'));
console.log('id=\'tab-sistema\' index:', html.indexOf("id='tab-sistema'"));
console.log('tab-sistema occurrences:');
let pos = 0;
while (true) {
    pos = html.indexOf('tab-sistema', pos);
    if (pos === -1) break;
    console.log(`- Position ${pos}: "${html.substring(pos - 10, pos + 25)}"`);
    pos += 11;
}
