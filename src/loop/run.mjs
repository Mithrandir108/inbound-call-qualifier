#!/usr/bin/env node
// npm run loop: reads the live log, writes loop/latest.md and the agent 2 bundle in agents/.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { proposeSecondAgent, toMarkdown } from './propose.js';

const file = process.argv[2] ?? 'fixtures/live-log/nubia-solar-4w.jsonl';
const rows = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const r = proposeSecondAgent(rows);
mkdirSync('loop', { recursive: true });
writeFileSync('loop/latest.md', toMarkdown(r));
if (r.files) {
  const dir = join('agents', r.config.tenant.id); mkdirSync(dir, { recursive: true });
  for (const [f, c] of Object.entries(r.files)) writeFileSync(join(dir, f), c);
  writeFileSync(join(dir, 'handoff-from-agent-1.json'), JSON.stringify(r.handoff, null, 2));
  writeFileSync(join(dir, 'evidence.md'), r.evidence);
}
console.log(toMarkdown(r));
