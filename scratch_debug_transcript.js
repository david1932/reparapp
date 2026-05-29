const fs = require('fs');
const readline = require('readline');

const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';

async function test() {
    const fileStream = fs.createReadStream(logPath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    let count = 0;
    for await (const line of rl) {
        count++;
        try {
            const step = JSON.parse(line);
            if (step.tool_calls) {
                for (const call of step.tool_calls) {
                    if (call.name.includes('write') || call.name.includes('replace')) {
                        console.log(`Step ${step.step_index} (Line ${count}): name=${call.name}, file=${call.args ? call.args.TargetFile : 'unknown'}`);
                    }
                }
            }
        } catch (e) {
            // Ignore
        }
    }
    console.log('Total lines processed:', count);
}

test();
