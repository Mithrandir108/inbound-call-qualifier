import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { synth } from '../src/loop/synth.js';
import { findPatterns, rankCandidates, stems } from '../src/loop/patterns.js';
import { proposeSecondAgent } from '../src/loop/propose.js';
import { validate } from '../src/contracts.js';

const rows = readFileSync('fixtures/live-log/nubia-solar-4w.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('the synthetic log is reproducible from its seed', () => {
  assert.deepEqual(synth(), rows);
});

test('stems merge word forms: install, installation', () => {
  assert.deepEqual(stems('When do you install? The installation date'), ['instal', 'date']); // 'when' is a stop word
});

test('planned SQL handoffs are excluded; the planted installation topic is found first', () => {
  const p = findPatterns(rows);
  assert.equal(p.handed + p.contained + p.planned_handoffs, p.calls);
  assert.equal(p.clusters[0].key, 'instal');
  assert.equal(p.clusters[0].needs[0], 'installation calendar (field service)');
});

test('inverter errors and "no production in the app" merge into 1 monitoring topic', () => {
  const m = findPatterns(rows).clusters.find((c) => c.needs.includes('monitoring platform (inverter status)'));
  assert.deepEqual(m.merged, ['invert', 'monito']);
});

test('angry callers and money stay with people, whatever their volume', () => {
  const p = findPatterns(rows);
  for (const c of p.clusters.filter((x) => ['frustration', 'money'].includes(x.transfer_reason))) assert.equal(c.automatable, false);
  assert.ok(rankCandidates(p).every((c) => c.automatable));
});

test('agent 2 proposal: valid config, grounded examples, shadow-mode handoff, eval seeds from real lines', () => {
  const r = proposeSecondAgent(rows);
  assert.equal(r.status, 'proposed');
  assert.deepEqual(validate('agent-config', r.config).errors, []);
  const lines = new Set(rows.flatMap((x) => x.caller_lines));
  for (const ex of r.config.intents[0].examples) assert.ok(lines.has(ex), ex);
  assert.match(r.handoff.mode, /^shadow/);
  assert.deepEqual(r.handoff.when.not_flagged, ['frustration', 'money', 'legal', 'injection']);
  const seeds = JSON.parse(r.files['evals.seed.json']);
  assert.ok(seeds.filter((s) => s.source === 'intent example').every((s) => lines.has(s.caller) || s.caller === 'I want to talk to a person.'));
  assert.equal(r.config.kpis.calls_per_month.value, r.candidate.calls);
});

test('no automatable topic, no proposal', () => {
  const angry = rows.filter((r) => r.transfer_reason === 'frustration' || r.outcome === 'contained');
  assert.equal(proposeSecondAgent(angry).status, 'no_candidate');
});
