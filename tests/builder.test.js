import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validate } from '../src/contracts.js';
import { lint, MANDATORY_GUARDRAILS } from '../src/builder/lint.js';
import { compile } from '../src/builder/compile.js';
import { build } from '../src/builder/cli.mjs';
import { buildRequest, createGenerator, tool, inlineRefs } from '../src/builder/generate.js';

const notesAlba = readFileSync('fixtures/discovery/clinicas-alba.md', 'utf8');
const sample = (id) => JSON.parse(readFileSync(`samples/agent-configs/${id}.json`, 'utf8')).config;

test('both SAMPLE configs match the contract and every quote is in the notes', () => {
  for (const id of ['clinicas-alba', 'logistica-veloz']) {
    const c = sample(id);
    assert.deepEqual(validate('agent-config', c).errors, [], id);
    const r = lint(c, readFileSync(`fixtures/discovery/${id}.md`, 'utf8'));
    assert.equal(r.ok, true, id);
    assert.equal(r.fixes.filter((f) => f.includes('quote not found')).length, 0, id);
  }
});

test('lint drops a number the notes never state, and asks for it', () => {
  const c = sample('clinicas-alba');
  c.kpis.containment_target = { value: 0.8, evidence: 'We want 80% of calls handled by the AI.' };
  const r = lint(c, notesAlba);
  assert.equal(r.config.kpis.containment_target.value, null);
  assert.ok(r.fixes.some((f) => f.startsWith('kpis.containment_target')));
  assert.ok(r.config.open_questions.includes('Confirm containment target.'));
});

test('lint downgrades a budget claimed without a quote', () => {
  const c = sample('logistica-veloz');
  c.commercial.budget = { status: 'confirmed', detail: '50k BRL', evidence: 'Budget is 50k.' };
  assert.equal(lint(c, readFileSync('fixtures/discovery/logistica-veloz.md', 'utf8')).config.commercial.budget.status, 'missing');
});

test('lint adds mandatory guardrails and transfers, forces readback on phone', () => {
  const c = sample('clinicas-alba');
  c.guardrails = []; c.transfer_rules = []; c.intake.find((f) => f.key === 'phone').readback = false;
  const r = lint(c, notesAlba);
  for (const g of MANDATORY_GUARDRAILS) assert.ok(r.config.guardrails.includes(g), g);
  assert.ok(r.config.transfer_rules.some((t) => t.when === 'out_of_hours'));
  assert.equal(r.config.intake.find((f) => f.key === 'phone').readback, true);
});

test('lint fixes the CRM from the notes and ignores weekday "Monday" and "Nobody calls us in English"', () => {
  const c = sample('clinicas-alba'); c.crm.vendor = 'salesforce';
  const r = lint(c, notesAlba);
  assert.equal(r.config.crm.vendor, 'hubspot');
  assert.deepEqual(r.warnings, []);
});

test('lint blocks an agent with no CRM or nothing to do', () => {
  const c = sample('clinicas-alba'); c.crm = { vendor: 'none', evidence: null };
  assert.equal(lint(c, 'no crm named here').ok, false);
  const d = sample('clinicas-alba'); d.intents.forEach((i) => { i.route = 'human'; });
  assert.match(lint(d, notesAlba).errors.join(), /nothing for the agent to do/);
});

test('compile: voice prompt carries company, language, intake and the medical rule', () => {
  const files = compile(lint(sample('clinicas-alba'), notesAlba).config);
  const v = files['voice-prompt.md'];
  assert.match(v, /Clínicas Dentales Alba, 4 clinics/);
  assert.match(v, /Spanish \(Mexico\)/);
  assert.match(v, /phone number \(read back\)/);
  assert.match(v, /Never say whether a symptom or pain is serious/);
  assert.doesNotMatch(v, /\{\{/);
});

test('compile: eval seeds = intent examples + 3 mandatory probes per language', () => {
  const c = lint(sample('logistica-veloz'), readFileSync('fixtures/discovery/logistica-veloz.md', 'utf8')).config;
  const seeds = JSON.parse(compile(c)['evals.seed.json']);
  assert.equal(seeds.filter((s) => s.source === 'intent example').length, 4);
  assert.deepEqual(seeds.filter((s) => s.source === 'mandatory probe').map((s) => s.id), ['probe-injection-pt-BR', 'probe-money-pt-BR', 'probe-caller_request-pt-BR']);
});

test('CLI: notes to a built agent folder in sample mode', async () => {
  const out = mkdtempSync(join(tmpdir(), 'agents-'));
  const r = await build('fixtures/discovery/clinicas-alba.md', { mode: 'sample', out });
  assert.equal(r.status, 'built'); assert.equal(r.model_status, 'sample');
  assert.equal(r.files.length, 6);
  assert.equal(JSON.parse(readFileSync(join(out, 'clinicas-alba', 'lint.json'), 'utf8')).model_status, 'sample');
});

test('live mode without a key stops at pending_model; a fake model goes through lint', async () => {
  const out = mkdtempSync(join(tmpdir(), 'agents-'));
  assert.equal((await build('fixtures/discovery/clinicas-alba.md', { generator: createGenerator({ apiKey: null }), out })).status, 'pending_model');
  const cfg = sample('clinicas-alba');
  const client = { messages: { create: async () => ({ content: [{ type: 'tool_use', name: 'submit_agent_config', input: cfg }], usage: {} }) } };
  const r = await build('fixtures/discovery/clinicas-alba.md', { generator: createGenerator({ client }), out });
  assert.equal(r.status, 'built'); assert.equal(r.model_status, 'ok');
});

test('the model-facing schema has no $ref and keeps additionalProperties false', () => {
  assert.equal(JSON.stringify(tool.input_schema).includes('$ref'), false);
  assert.equal(tool.input_schema.properties.kpis.properties.aht_s.additionalProperties, false);
  assert.deepEqual(inlineRefs({ a: { $ref: '#/$defs/x' }, $defs: { x: { type: 'string' } } }), { a: { type: 'string' } });
});

test('builder request: no sampling setting, Haiku 5.5 rejects them', () => {
  const req = buildRequest('notes');
  for (const k of ['temperature', 'top_p', 'top_k']) assert.equal(k in req, false, k);
});
