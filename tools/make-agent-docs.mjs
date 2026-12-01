// Writes agent.md, the guide an AI agent reads, from the command registry.
// Run after changing commands: node tools/make-agent-docs.mjs
import './agent-env.mjs';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { guide } = await import('../js/agent/engine.js');
const { COMMANDS } = await import('../js/agent/commands.js');
const base = process.argv[2] || 'https://solussapientia.github.io/life-os/';
const out = fileURLToPath(new URL('../agent.md', import.meta.url));
writeFileSync(out, guide({ base, key: 'YOUR_KEY' }) + '\n');
console.log(`agent.md written: ${COMMANDS.size} commands for ${base}`);
