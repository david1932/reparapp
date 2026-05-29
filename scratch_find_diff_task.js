const fs = require('fs');
const readline = require('readline');

const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';

async function find() {
    const fileStream = fs.createReadStream(logPath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    for await (const line of rl) {
        try {
            const step = JSON.parse(line);
            // Search in step content or tool calls
            const contentStr = JSON.stringify(step);
            if (contentStr.includes('git diff index.html')) {
                console.log(`Step ${step.step_index}: Found git diff index.html`);
                console.log(`  Type: ${step.type}`);
                if (step.tool_calls) {
                    for (const call of step.tool_calls) {
                        console.log(`  Tool: ${call.name}, args: ${JSON.stringify(call.args)}`);
                    }
                }
                // Check if it lists logUri or stdout
                if (step.content && step.content.includes('task-')) {
                    console.log(`  Content mentions task: ${step.content}`);
                }
            }
        } catch (e) {}
    }
}

find();
