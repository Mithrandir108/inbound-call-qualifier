#!/usr/bin/env node
// Discovery notes -> first agent.
//   node src/builder/cli.mjs fixtures/discovery/clinicas-alba.md [--out agents/] [--mode live|sample]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createGenerator, createSampleGenerator, PROMPT_VERSION } from './generate.js';
import { lint } from './lint.js';
import { compile } from './compile.js';

export async function build(notesPath, { mode = process.env.ANTHROPIC_API_KEY ? 'live' : 'sample', out = 'agents', generator } = {}) {
  const t0 = performance.now();
  const notes = readFileSync(notesPath, 'utf8');
  const id = basename(notesPath, '.md');
  const gen = generator ?? (mode === 'live' ? createGenerator() : createSampleGenerator());
  const g = await gen(notes, { sampleId: id });
  if (!['ok', 'sample'].includes(g.status)) return { status: g.status, id, errors: g.errors ?? [g.error].filter(Boolean) };
  const l = lint(g.config, notes);
  if (!l.ok) return { status: 'blocked', id, errors: l.errors, fixes: l.fixes, warnings: l.warnings };
  const files = compile(l.config, { generatedBy: g.status === 'sample' ? 'sample' : `Claude · ${PROMPT_VERSION}`, notesName: basename(notesPath) });
  const dir = join(out, l.config.tenant.id);
  mkdirSync(dir, { recursive: true });
  for (const [f, content] of Object.entries(files)) writeFileSync(join(dir, f), content);
  writeFileSync(join(dir, 'lint.json'), JSON.stringify({ model_status: g.status, label: g.label ?? null, fixes: l.fixes, warnings: l.warnings }, null, 2));
  return { status: 'built', id, model_status: g.status, dir, files: Object.keys(files), fixes: l.fixes, warnings: l.warnings, ms: Math.round(performance.now() - t0) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const r = await build(process.argv[2], { mode: arg('mode'), out: arg('out') });
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.status === 'built' ? 0 : 1);
}
