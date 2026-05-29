const fs = require('fs');
const readline = require('readline');

const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';
const targetSteps = [906, 910, 916, 920, 926];

async function extract() {
    const fileStream = fs.createReadStream(logPath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    for await (const line of rl) {
        try {
            const step = JSON.parse(line);
            if (targetSteps.includes(step.step_index)) {
                console.log(`\n==================== STEP ${step.step_index} ====================`);
                if (step.tool_calls) {
                    for (const call of step.tool_calls) {
                        console.log(`Tool: ${call.name}`);
                        if (call.args) {
                            console.log(`StartLine: ${call.args.StartLine}, EndLine: ${call.args.EndLine}`);
                            console.log(`TargetContent:\n${call.args.TargetContent}`);
                            console.log(`ReplacementContent:\n${call.args.ReplacementContent}`);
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
