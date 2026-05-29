const fs = require('fs');

const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';

const buffer = fs.readFileSync(logPath);
console.log('Buffer length:', buffer.length);
console.log('First 20 bytes (hex):', buffer.toString('hex', 0, 20));
console.log('UTF-8 check:', buffer.toString('utf8', 0, 100));
console.log('UTF-16LE check:', buffer.toString('utf16le', 0, 100));
