const fs = require('fs');
const readline = require('readline');

const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';

async function extract() {
    const fileStream = fs.createReadStream(logPath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    let foundStep = false;
    let count = 0;
    for await (const line of rl) {
        try {
            const step = JSON.parse(line);
            if (step.step_index === 1135) {
                foundStep = true;
                console.log(`Found step 1135 line.`);
            }
            if (foundStep) {
                count++;
                if (count > 5) break; // Print next 5 lines
                console.log(`\n--- STEP ${step.step_index} (${step.type}) ---`);
                console.log(JSON.stringify(step).substring(0, 1000));
            }
        } catch (e) {}
    }
}

extract();
