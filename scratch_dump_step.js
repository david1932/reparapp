const fs = require('fs');
const readline = require('readline');

const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';

async function dumpStep() {
    const fileStream = fs.createReadStream(logPath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    for await (const line of rl) {
        try {
            const obj = JSON.parse(line);
            if (obj.step_index === 910) {
                console.log(`=== STEP 910 DETAILS ===`);
                console.log(JSON.stringify(obj, null, 2));
                break;
            }
        } catch (e) {
            // Ignore parse errors
        }
    }
}

dumpStep().catch(console.error);
