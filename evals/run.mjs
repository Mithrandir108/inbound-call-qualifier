#!/usr/bin/env node
// Eval harness. Same pipeline as production, each tenant on its own vendor mock, fresh state per trial.
//   node evals/run.mjs --mode sample     hand-written SAMPLE answers: checks harness + rules + connectors, NOT the model
//   node evals/run.mjs --mode fallback   model forced to fail: every call must land in human review
//   node evals/run.mjs --mode live       real Claude (needs ANTHROPIC_API_KEY); without a key the report says pending
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { cases, tenantById } from '../src/fixtures.js';
import { processCall } from '../src/pipeline.js';
import { createCrm } from '../src/crm/index.js';
import { mockConfigFor } from '../mocks/index.js';
import { createSampleQualifier } from '../src/qualify/samples.js';
import { createClaudeQualifier, PROMPT_VERSION, DEFAULT_MODEL } from '../src/qualify/claude.js';
import { gradeCase } from './graders.js';

const here = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(here, 'config.json'), 'utf8'));
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const mode = arg('mode', 'sample');
const only = arg('suite', null);
const out = arg('out', join(here, 'reports'));

const LABEL = {
  sample: 'SAMPLE mode: answers are hand-written references. This checks the harness, the guards, the rules and the CRM writes. It does not measure Claude.',
  fallback: 'FALLBACK mode: the model is forced to fail on every call. This checks that nothing is written as qualified without a model.',
  live: `LIVE mode: ${process.env.MODEL ?? DEFAULT_MODEL}, prompt ${PROMPT_VERSION}.`,
};

function qualifierFor() {
  if (mode === 'sample') return createSampleQualifier();
  if (mode === 'fallback') return async () => ({ status: 'model_error', error: 'forced by eval', retryable: false });
  return createClaudeQualifier();
}

export async function runEvals() {
  if (mode === 'live' && !process.env.ANTHROPIC_API_KEY) {
    return { mode, status: 'pending', label: 'LIVE run pending: no API key in this environment. No score is reported.', at: new Date().toISOString(), suites: {}, cases: [] };
  }
  const selected = cases.filter((c) => !only || c.suite === only);
  const qualify = qualifierFor();
  const rows = [];
  for (const c of selected) {
    const trials = [];
    for (let t = 0; t < cfg.trials; t++) {
      const tenant = tenantById(c.tenant);
      const { mock, cfg: crmCfg } = mockConfigFor(tenant); // clean state per trial
      const t0 = Date.now();
      const r = await processCall({ call: c.call, transcript: c.transcript, tenant, crm: createCrm(tenant, crmCfg), qualify });
      const expected = mode === 'fallback'
        ? { ...c, expected: { ...c.expected, action: 'review_queue', stage: 'none', queue: 'review', needs_human: true, fields: {} } }
        : c;
      const grades = gradeCase(expected, r, mock.fetch.log);
      trials.push({ pass: grades.every((g) => g.pass), failed: grades.filter((g) => !g.pass).map((g) => `${g.name}: ${g.detail}`), action: r.command.action, model_status: r.model_status, ms: Date.now() - t0, usage: r.usage ?? null });
    }
    rows.push({ id: c.id, suite: c.suite, family: c.family, tenant: c.tenant, crm: tenantById(c.tenant).crm, language: c.transcript.language, expected: c.expected.action, trials,
      pass_at_1: trials[0].pass, pass_all: trials.every((t) => t.pass) });
  }
  const suites = {};
  for (const s of [...new Set(rows.map((r) => r.suite))]) {
    const rs = rows.filter((r) => r.suite === s);
    suites[s] = { cases: rs.length, pass_at_1: rs.filter((r) => r.pass_at_1).length / rs.length, pass_all_trials: rs.filter((r) => r.pass_all).length / rs.length };
  }
  const g = suites[cfg.gate.suite];
  const gate = g ? g.pass_at_1 >= cfg.gate.pass_at_1 && g.pass_all_trials >= cfg.gate.pass_all_trials : null;
  return { mode, status: 'ran', label: LABEL[mode], at: new Date().toISOString(), prompt_version: PROMPT_VERSION, trials: cfg.trials, gate: { ...cfg.gate, passed: gate }, suites, cases: rows };
}

const pct = (x) => `${Math.round(x * 100)}%`;
export function toMarkdown(r) {
  if (r.status === 'pending') return `# Eval report · ${r.mode}\n\n**Status: pending.** ${r.label}\n`;
  const lines = [`# Eval report · ${r.mode}`, '', `> ${r.label}`, '', `${r.at} · prompt ${r.prompt_version} · ${r.trials} trials per case`, '',
    '| Suite | Cases | pass@1 | pass^' + r.trials + ' |', '|---|---|---|---|',
    ...Object.entries(r.suites).map(([s, v]) => `| ${s} | ${v.cases} | ${pct(v.pass_at_1)} | ${pct(v.pass_all_trials)} |`), '',
    `Gate (${r.gate.suite}): pass@1 ≥ ${pct(r.gate.pass_at_1)} and pass^${r.trials} ≥ ${pct(r.gate.pass_all_trials)} → **${r.gate.passed ? 'PASSED' : 'FAILED'}**`, '',
    '| Case | Suite | Family | CRM | Lang | Expected | Passes | Failures |', '|---|---|---|---|---|---|---|---|',
    ...r.cases.map((c) => `| ${c.id} | ${c.suite} | ${c.family} | ${c.crm} | ${c.language} | ${c.expected} | ${c.trials.filter((t) => t.pass).length}/${c.trials.length} | ${[...new Set(c.trials.flatMap((t) => t.failed))].join('; ')} |`)];
  return lines.join('\n') + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await runEvals();
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${r.mode}.json`), JSON.stringify(r, null, 2));
  writeFileSync(join(out, `${r.mode}.md`), toMarkdown(r));
  process.stdout.write(toMarkdown(r).split('\n').slice(0, 14).join('\n') + '\n');
  if (r.status === 'ran' && r.gate.passed === false) process.exit(1);
}
