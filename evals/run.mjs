#!/usr/bin/env node
// Eval harness. Same pipeline as production, each tenant on its own vendor mock, fresh state per trial.
//   node evals/run.mjs --mode sample     hand-written SAMPLE answers: checks harness + rules + connectors, NOT the model
//   node evals/run.mjs --mode fallback   model forced to fail: every call must land in human review
//   node evals/run.mjs --mode open       open model behind a local Anthropic-compatible server (ANTHROPIC_BASE_URL, MODEL): $0, says nothing about Claude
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
import { maskPII } from '../src/qualify/guards.js';
import { connect, yes, num } from '../observability/langfuse.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(here, 'config.json'), 'utf8'));
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const mode = arg('mode', 'sample');
const only = arg('suite', null);
const out = arg('out', join(here, 'reports'));

const model = process.env.MODEL ?? DEFAULT_MODEL;

/** Dollars for 1 call. Null when usage or the model's price is unknown: no invented figure. */
export function costOf(usage, name, prices = cfg.price_per_mtok_usd) {
  const p = prices[name];
  if (!usage || !p) return null;
  return (usage.input_tokens * p.input + usage.output_tokens * p.output) / 1e6;
}

const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.max(0, Math.ceil(q * s.length) - 1)] : null; };

/** Answers the 2 production questions: share of calls in fallback, worst unit cost. Every trial counts as 1 call. */
export function production(rows) {
  const calls = rows.flatMap((r) => r.trials.map((t) => ({ id: r.id, ...t })));
  const fallback = calls.filter((t) => t.model_status !== 'ok');
  const costs = calls.filter((t) => t.cost_usd != null).sort((a, b) => b.cost_usd - a.cost_usd);
  const ms = calls.filter((t) => t.model_ms != null).map((t) => t.model_ms);
  const sum = costs.reduce((a, t) => a + t.cost_usd, 0);
  return {
    calls: calls.length, fallback: fallback.length, fallback_rate: calls.length ? fallback.length / calls.length : null,
    fallback_reasons: [...new Set(fallback.map((t) => t.model_error ? `${t.model_status}: ${t.model_error}` : t.model_status))],
    calls_with_cost: costs.length, cost_total_usd: costs.length ? sum : null, cost_mean_usd: costs.length ? sum / costs.length : null,
    cost_worst_usd: costs[0]?.cost_usd ?? null, cost_worst_case: costs[0]?.id ?? null,
    model_ms_p50: quantile(ms, 0.5), model_ms_p95: quantile(ms, 0.95),
  };
}

const LABEL = {
  sample: 'SAMPLE mode: answers are hand-written references. This checks the harness, the guards, the rules and the CRM writes. It does not measure Claude.',
  fallback: 'FALLBACK mode: the model is forced to fail on every call. This checks that nothing is written as qualified without a model.',
  open: `OPEN MODEL mode: ${model}, prompt ${PROMPT_VERSION}. Same pipeline, open weights from Hugging Face on a free GitHub runner. These figures describe this model on that machine. They do not measure Claude.`,
  live: `LIVE mode: ${model}, prompt ${PROMPT_VERSION}.`,
};

function qualifierFor() {
  if (mode === 'sample') return createSampleQualifier();
  if (mode === 'fallback') return async () => ({ status: 'model_error', error: 'forced by eval', retryable: false });
  return createClaudeQualifier();
}

/** 1 call, graded. Clean CRM each time. A crash is a failed run, never a missing one. */
async function runOne(c, { qualify, lf }) {
  const tenant = tenantById(c.tenant);
  const { mock, cfg: crmCfg } = mockConfigFor(tenant);
  const t0 = Date.now();
  let r;
  try { r = await processCall({ call: c.call, transcript: c.transcript, tenant, crm: createCrm(tenant, crmCfg), qualify, observe: lf.observe, trace_id: lf.traceId() ?? undefined }); }
  catch (e) { return { pass: false, failed: [`crash: ${e.message}`], grades: [], action: null, human: false, model_status: 'crash', model_error: e.message, ms: Date.now() - t0, model_ms: null, usage: null, cost_usd: null }; }
  const expected = mode === 'fallback'
    ? { ...c, expected: { ...c.expected, action: 'review_queue', stage: 'none', queue: 'review', needs_human: true, fields: {} } }
    : c;
  const grades = gradeCase(expected, r, mock.fetch.log);
  return { pass: grades.every((g) => g.pass), failed: grades.filter((g) => !g.pass).map((g) => `${g.name}: ${g.detail}`), grades, action: r.command.action, human: r.command.action === 'review_queue',
    model_status: r.model_status, model_error: r.model_error ?? null, ms: Date.now() - t0, model_ms: r.model_ms ?? null, usage: r.usage ?? null, cost_usd: costOf(r.usage, model) };
}

export async function runEvals() {
  if (mode === 'live' && !process.env.ANTHROPIC_API_KEY) {
    return { mode, status: 'pending', label: 'LIVE run pending: no API key in this environment. No score is reported.', at: new Date().toISOString(), suites: {}, cases: [] };
  }
  if (mode === 'open' && !(process.env.ANTHROPIC_BASE_URL && process.env.MODEL)) throw new Error('open mode needs ANTHROPIC_BASE_URL and MODEL');
  const selected = cases.filter((c) => !only || c.suite === only);
  const qualify = qualifierFor();
  const real = ['live', 'open'].includes(mode);
  const version = process.env.GITHUB_SHA?.slice(0, 7) ?? null;
  // Sample answers go to a dataset of their own, so they never mix with real model runs.
  const dataset = real ? 'inbound-call-qualifier' : 'inbound-call-qualifier-check';
  const lf = await connect({ agent: dataset, model: real ? model : mode, version: version ?? undefined, tags: [mode], mask: (t) => maskPII(t).text });
  const done = await lf.runTrials({
    dataset, cases: selected, trials: cfg.trials, runName: `${real ? model : mode} · ${version ?? 'local'} · ${process.env.GITHUB_RUN_ID ?? Date.now()}`,
    description: '20 fictional inbound calls with their expected outcome. Source of truth: fixtures/calls.json in the repo.',
    toItem: (c) => ({ input: { tenant: c.tenant, language: c.transcript.language, transcript: c.transcript.segments.map((s) => `${s.speaker}: ${maskPII(s.text).text}`) },
      expectedOutput: c.expected, metadata: { suite: c.suite, family: c.family } }),
    runOne: (c) => runOne(c, { qualify, lf }),
    toOutput: (r) => ({ action: r.action, model_status: r.model_status }),
    toScores: (c, r) => [yes('correct', r.pass, r.failed.join('; ')), yes('fallback', r.model_status !== 'ok' && r.model_status !== 'sample'),
      ...(c.expected.needs_human ? [yes('handoff_missed', !r.human)] : []), ...r.grades.map((g) => yes(`check_${g.name}`, g.pass, g.pass ? '' : g.detail)), ...num('model_ms', r.model_ms)],
  });
  await lf.finish();
  const rows = selected.map((c) => {
    const trials = done.get(c.id).map(({ grades, ...t }) => t);
    return { id: c.id, suite: c.suite, family: c.family, tenant: c.tenant, crm: tenantById(c.tenant).crm, language: c.transcript.language, expected: c.expected.action, trials,
      pass_at_1: trials[0].pass, pass_all: trials.every((t) => t.pass) };
  });
  const suites = {};
  for (const s of [...new Set(rows.map((r) => r.suite))]) {
    const rs = rows.filter((r) => r.suite === s);
    suites[s] = { cases: rs.length, pass_at_1: rs.filter((r) => r.pass_at_1).length / rs.length, pass_all_trials: rs.filter((r) => r.pass_all).length / rs.length };
  }
  const g = suites[cfg.gate.suite];
  const gate = g ? g.pass_at_1 >= cfg.gate.pass_at_1 && g.pass_all_trials >= cfg.gate.pass_all_trials : null;
  const at = new Date().toISOString();
  const audit = { at, model: real ? model : `${mode} (no model)`, version, free_model: cfg.price_per_mtok_usd[model]?.input === 0 && cfg.price_per_mtok_usd[model]?.output === 0,
    note: real ? null : LABEL[mode], langfuse_on: lf.enabled, langfuse: lf.urls,
    rows: rows.map((r) => ({ id: r.id, suite: r.suite, expects_human: selected.find((c) => c.id === r.id).expected.needs_human,
      runs: r.trials.map((t) => ({ pass: t.pass, failed: t.failed, human: t.human, fallback: !['ok', 'sample'].includes(t.model_status), ms: t.model_ms, cost_usd: t.cost_usd, trace_id: t.trace_id })) })) };
  return { mode, status: 'ran', audit, label: LABEL[mode], at, prompt_version: PROMPT_VERSION, trials: cfg.trials, gate: { ...cfg.gate, passed: gate }, suites, production: ['live', 'open'].includes(mode) ? { model, ...production(rows) } : null, cases: rows };
}

const usd = (x) => (x == null ? 'unknown' : `$${x.toFixed(6)}`);
const sec = (x) => (x == null ? 'unknown' : `${(x / 1000).toFixed(1)} s`);
function productionLines(p) {
  if (!p) return [];
  return ['| Production question | Answer |', '|---|---|',
    `| Calls in fallback | ${p.fallback}/${p.calls} (${(p.fallback_rate * 100).toFixed(1)}%) |`,
    `| Worst unit cost | ${usd(p.cost_worst_usd)} (${p.cost_worst_case ?? 'no case'}) |`,
    `| Mean unit cost | ${usd(p.cost_mean_usd)} |`,
    `| Total cost | ${usd(p.cost_total_usd)} on ${p.calls_with_cost} calls |`,
    `| Model latency p50 / p95 | ${sec(p.model_ms_p50)} / ${sec(p.model_ms_p95)} |`,
    ...(p.fallback_reasons.length ? ['', `Fallback reasons: ${p.fallback_reasons.join('; ').replace(/\s+/g, ' ').slice(0, 600)}`] : []), ''];
}

const pct = (x) => `${Math.round(x * 100)}%`;
export function toMarkdown(r) {
  if (r.status === 'pending') return `# Eval report · ${r.mode}\n\n**Status: pending.** ${r.label}\n`;
  const lines = [`# Eval report · ${r.mode}`, '', `> ${r.label}`, '', `${r.at} · prompt ${r.prompt_version} · ${r.trials} trials per case`, '',
    '| Suite | Cases | pass@1 | pass^' + r.trials + ' |', '|---|---|---|---|',
    ...Object.entries(r.suites).map(([s, v]) => `| ${s} | ${v.cases} | ${pct(v.pass_at_1)} | ${pct(v.pass_all_trials)} |`), '',
    `Gate (${r.gate.suite}): pass@1 ≥ ${pct(r.gate.pass_at_1)} and pass^${r.trials} ≥ ${pct(r.gate.pass_all_trials)} → **${r.gate.passed ? 'PASSED' : 'FAILED'}**`, '',
    ...productionLines(r.production),
    '| Case | Suite | Family | CRM | Lang | Expected | Passes | Failures |', '|---|---|---|---|---|---|---|---|',
    ...r.cases.map((c) => `| ${c.id} | ${c.suite} | ${c.family} | ${c.crm} | ${c.language} | ${c.expected} | ${c.trials.filter((t) => t.pass).length}/${c.trials.length} | ${[...new Set(c.trials.flatMap((t) => t.failed))].join('; ')} |`)];
  return lines.join('\n') + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await runEvals();
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${r.mode}.json`), JSON.stringify(r, null, 2));
  writeFileSync(join(out, `${r.mode}.md`), toMarkdown(r));
  process.stdout.write(toMarkdown(r).split('\n').slice(0, ['live', 'open'].includes(r.mode) ? 60 : 14).join('\n') + '\n');
  if (r.status === 'ran' && r.gate.passed === false) process.exit(1);
}
