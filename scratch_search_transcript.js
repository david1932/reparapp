const fs = require('fs');
const readline = require('readline');

const logPath = 'C:\\Users\\David\\.gemini\\antigravity\\brain\\48077810-4605-4f12-9d01-e3c9b06fe842\\.system_generated\\logs\\transcript.jsonl';

async function search() {
    const fileStream = fs.createReadStream(logPath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    console.log("=== SEARCHING TRANSCRIPT FOR 'sucursales-list' OR 'Sucursales' ===");
    for await (const line of rl) {
        if (line.includes('sucursales-list') || line.includes('sucursal-card') || line.includes('Gestión de Sucursales')) {
            // Parse to check step_index
            try {
                const obj = JSON.parse(line);
                console.log(`Step ${obj.step_index} (${obj.type}):`);
                // Print a portion of the content
                const contentStr = JSON.stringify(obj.content || obj.tool_calls || obj);
                console.log(contentStr.substring(0, 500) + "...\n");
            } catch (e) {
                console.log("Non-JSON or parse error line:", line.substring(0, 200));
            }
        }
    }
}

search().catch(console.error);
