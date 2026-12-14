// Static and behavioural checks of the low-code artefacts. Zapier and Workato have their own runtime tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mockAircall } from '../src/orchestration.js';
import { validate } from '../src/contracts.js';
import { cases } from '../src/fixtures.js';

const wf = JSON.parse(readFileSync('orchestration/n8n/inbound-call-qualifier.workflow.json', 'utf8'));
const node = (name) => wf.nodes.find((n) => n.name === name);

test('n8n: every connection points to an existing node, every node is reachable', () => {
  const names = new Set(wf.nodes.map((n) => n.name));
  const reached = new Set(['Aircall webhook']);
  for (const [from, out] of Object.entries(wf.connections)) {
    assert.ok(names.has(from), from);
    for (const branch of out.main) for (const c of branch) { assert.ok(names.has(c.node), c.node); reached.add(c.node); }
  }
  assert.deepEqual([...names].filter((n) => !reached.has(n)), []);
});

test('n8n: the webhook answers at once, every HTTP call retries, the AI step is one node', () => {
  assert.equal(node('Aircall webhook').parameters.responseMode ?? 'onReceived', 'onReceived');
  const http = wf.nodes.filter((n) => n.type === 'n8n-nodes-base.httpRequest');
  assert.equal(http.length, 5);
  for (const n of http) { assert.equal(n.retryOnFail, true, n.name); assert.equal(n.maxTries, 3, n.name); }
  assert.equal(http.filter((n) => n.parameters.url.includes('/v1/qualify')).length, 1);
});

test('n8n: the Code node maps the platform transcript to a valid contract', async () => {
  const c = cases.find((x) => x.id === 'c13');
  const js = node('Map transcript & tenant').parameters.jsCode;
  const run = new Function('$', '$input', `return (() => { ${js} })();`);
  const $ = () => ({ first: () => ({ json: mockAircall(c.call.id, false) }) });
  const $input = { first: () => ({ json: mockAircall(c.call.id, true) }) };
  const [{ json }] = run($, $input);
  assert.equal(json.tenant_id, 'rota-fretes');
  assert.deepEqual(validate('transcript', json.transcript).errors, []);
  assert.deepEqual(json.transcript, c.transcript);
});

test('Make: every {{parameters.x}} in a module is a declared parameter', () => {
  const app = JSON.parse(readFileSync('orchestration/make/app.json', 'utf8'));
  for (const [key, m] of Object.entries(app.modules)) {
    const declared = new Set([...(m.mappableParameters ?? []), ...(m.staticParameters ?? [])].map((p) => p.name));
    const used = [...JSON.stringify(m.communication).matchAll(/\{\{parameters\.(\w+)\}\}/g)].map((x) => x[1]);
    for (const u of used) assert.ok(declared.has(u), `${key}: ${u}`);
    assert.ok(m.communication.url.startsWith('/v1/'), key);
  }
});

test('Salesforce Flow: record-triggered on Lead, creates a Task, stays Draft', () => {
  const xml = readFileSync('orchestration/crm-native/Inbound_SQL_Callback.flow-meta.xml', 'utf8');
  assert.match(xml, /<object>Lead<\/object>/);
  assert.match(xml, /<triggerType>RecordAfterSave<\/triggerType>/);
  assert.match(xml, /<object>Task<\/object>/);
  assert.match(xml, /<status>Draft<\/status>/);
});
