const fs = require('fs');
const readline = require('readline');

const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';

async function extract() {
    const fileStream = fs.createReadStream(logPath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    for await (const line of rl) {
        try {
            const step = JSON.parse(line);
            const toolCalls = step.tool_calls || [];
            for (const call of toolCalls) {
                if (call.args && call.args.TargetFile) {
                    const targetFile = call.args.TargetFile.replace(/^"|"$/g, '');
                    if (targetFile.endsWith('index.html')) {
                        console.log(`\n### STEP ${step.step_index} (${call.name}) ###`);
                        if (call.name === 'replace_file_content') {
                            console.log('--- TARGET ---');
                            console.log(call.args.TargetContent);
                            console.log('--- REPLACEMENT ---');
                            console.log(call.args.ReplacementContent);
                        } else if (call.name === 'multi_replace_file_content') {
                            const chunks = call.args.ReplacementChunks || [];
                            for (let c = 0; c < chunks.length; c++) {
                                console.log(`--- CHUNK ${c} TARGET ---`);
                                console.log(chunks[c].TargetContent);
                                console.log(`--- CHUNK ${c} REPLACEMENT ---`);
                                console.log(chunks[c].ReplacementContent);
                            }
                        }
                    }
                }
            }
        } catch (e) {
            // Ignore
        }
    }
}

extract();
