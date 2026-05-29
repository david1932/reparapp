const fs = require('fs');
const readline = require('readline');
const { execSync } = require('child_process');
const path = require('path');

const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';

const cleanStr = str => {
    if (typeof str !== 'string') return str;
    let val = str.trim();
    if (val.startsWith('"') && val.endsWith('"')) {
        try {
            return JSON.parse(val);
        } catch (e) {
            try {
                return new Function(`return ${val}`)();
            } catch (err) {
                return val.slice(1, -1)
                    .replace(/\\"/g, '"')
                    .replace(/\\n/g, '\n')
                    .replace(/\\r/g, '\r')
                    .replace(/\\\\/g, '\\');
            }
        }
    }
    return val;
};

const normalizeNewlines = str => {
    if (typeof str !== 'string') return str;
    return str.replace(/\r\n/g, '\n');
};

async function replay() {
    // 1. Reset index.html from git first
    execSync('git checkout index.html', { stdio: 'inherit' });
    let html = fs.readFileSync('index.html', 'utf8');
    html = normalizeNewlines(html);
    
    const fileStream = fs.createReadStream(logPath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    for await (const line of rl) {
        try {
            const step = JSON.parse(line);
            if (step.step_index >= 150 && step.tool_calls) {
                for (const call of step.tool_calls) {
                    // 1. Handle write_to_file
                    if (call.name === 'write_to_file') {
                        const targetFile = cleanStr(call.args.TargetFile);
                        if (targetFile.includes('scratch_reorganize_datos.js') || targetFile.includes('scratch_fix_nesting.js')) {
                            const filename = path.basename(targetFile);
                            fs.writeFileSync(filename, cleanStr(call.args.CodeContent), 'utf8');
                            console.log(`Step ${step.step_index}: Re-created helper script ${filename}`);
                        }
                    }
                    
                    // 2. Handle replace_file_content
                    if (call.name === 'replace_file_content' && call.args.TargetFile) {
                        const targetFile = cleanStr(call.args.TargetFile);
                        if (targetFile.endsWith('index.html')) {
                            const target = normalizeNewlines(cleanStr(call.args.TargetContent));
                            const replacement = normalizeNewlines(cleanStr(call.args.ReplacementContent));
                            if (html.includes(target)) {
                                html = html.replace(target, replacement);
                                console.log(`Step ${step.step_index}: Replayed replace_file_content for index.html`);
                            } else {
                                console.warn(`Step ${step.step_index}: WARNING: Target content for replace_file_content not found!`);
                            }
                        }
                    }
                    
                    // 3. Handle multi_replace_file_content
                    if (call.name === 'multi_replace_file_content' && call.args.TargetFile) {
                        const targetFile = cleanStr(call.args.TargetFile);
                        if (targetFile.endsWith('index.html')) {
                            let chunks = call.args.ReplacementChunks || [];
                            if (typeof chunks === 'string') {
                                try {
                                    chunks = JSON.parse(chunks);
                                } catch (e) {
                                    try {
                                        chunks = new Function(`return ${chunks}`)();
                                    } catch (err) {
                                        console.error(`Step ${step.step_index}: Failed to parse chunks string:`, err);
                                        chunks = [];
                                    }
                                }
                            }
                            console.log(`Step ${step.step_index}: Replaying multi_replace_file_content with ${chunks.length} chunks`);
                            for (let c = 0; c < chunks.length; c++) {
                                const chunk = chunks[c];
                                const target = normalizeNewlines(cleanStr(chunk.TargetContent || chunk.targetContent));
                                const replacement = normalizeNewlines(cleanStr(chunk.ReplacementContent || chunk.replacementContent));
                                if (html.includes(target)) {
                                    html = html.replace(target, replacement);
                                    console.log(`  Chunk ${c} replayed`);
                                } else {
                                    console.warn(`  WARNING: Chunk ${c} target content not found!`);
                                }
                            }
                        }
                    }
                    
                    // 4. Handle run_command
                    if (call.name === 'run_command' && call.args.CommandLine) {
                        const cmd = cleanStr(call.args.CommandLine);
                        if (cmd.includes('scratch_reorganize_datos.js') || cmd.includes('scratch_fix_nesting.js')) {
                            // Save current html state
                            fs.writeFileSync('index.html', html.replace(/\n/g, '\r\n'), 'utf8');
                            console.log(`Step ${step.step_index}: Running command: ${cmd}`);
                            execSync(cmd, { stdio: 'inherit' });
                            html = fs.readFileSync('index.html', 'utf8');
                            html = normalizeNewlines(html);
                        }
                    }
                }
            }
        } catch (e) {
            console.error(`Error processing step:`, e);
        }
    }

    // Convert back to \r\n line endings for Windows consistency
    fs.writeFileSync('index.html', html.replace(/\n/g, '\r\n'), 'utf8');
    console.log('Index.html replay completed and saved successfully!');
}

replay().catch(console.error);
