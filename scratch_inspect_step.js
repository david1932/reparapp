const fs = require('fs');
const readline = require('readline');
const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';

async function run() {
    const fileStream = fs.createReadStream(logPath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    for await (const line of rl) {
        try {
            const step = JSON.parse(line);
            if (step.step_index === 942) {
                console.log('=== STEP 942 TOOL CALL ===');
                console.log(JSON.stringify(step.tool_calls[0], null, 2));
                const code = step.tool_calls[0].args.CodeContent;
                console.log('Type of CodeContent:', typeof code);
                console.log('Starts with quote:', code.startsWith('"'));
                console.log('Ends with quote:', code.endsWith('"'));
                console.log('Length of CodeContent:', code.length);
                console.log('First 50 chars:', JSON.stringify(code.slice(0, 50)));
            }
        } catch (e) {}
    }
}
run();
