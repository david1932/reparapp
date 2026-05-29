const fs = require('fs');
const readline = require('readline');
const path = require('path');

const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';

async function recover() {
    const fileStream = fs.createReadStream(logPath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    let lastWriteContent = null;
    let lastReplacement = null;

    for await (const line of rl) {
        try {
            const step = JSON.parse(line);
            if (step.tool_calls) {
                for (const call of step.tool_calls) {
                    if (call.name === 'write_to_file' && call.args && call.args.TargetFile && call.args.TargetFile.endsWith('index.html')) {
                        lastWriteContent = call.args.CodeContent;
                        console.log(`Found write_to_file for index.html at step ${step.step_index}`);
                    }
                    if (call.name === 'replace_file_content' && call.args && call.args.TargetFile && call.args.TargetFile.endsWith('index.html')) {
                        console.log(`Found replace_file_content for index.html at step ${step.step_index}`);
                    }
                }
            }
        } catch (e) {
            // Ignore parse errors on incomplete lines
        }
    }

    if (lastWriteContent) {
        fs.writeFileSync('index.html.recovered', lastWriteContent, 'utf8');
        console.log('Successfully recovered index.html content to index.html.recovered');
    } else {
        console.log('No write_to_file calls found for index.html in the transcript.');
    }
}

recover();
