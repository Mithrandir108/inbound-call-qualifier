import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeCase } from '../evals/graders.js';
import { costOf, production } from '../evals/run.mjs';
import { computeKpis } from '../src/monitoring/kpis.js';
import { replay } from '../src/monitoring/report.mjs';
import { cases, tenants } from '../src/fixtures.js';

const c01 = cases.find((c) => c.id === 'c01');
const good = { command: { action: 'upsert_lead', stage: 'sql', follow_up: { owner_queue: 'sales' }, contact: { first_name: 'Mariana', last_name: 'Torres', company: null, city: 'Guadalajara' } }, crm_result: { stage: 'sql' } };

test('graders pass a correct outcome', () => {
  assert.ok(gradeCase(c01, good, []).every((g) => g.pass));
});

test('graders catch a wrong stage, an invented field and a card number sent to the CRM', () => {
  const bad = { ...good, command: { ...good.command, contact: { ...good.command.contact, company: 'Acme Corp' } }, crm_result: { stage: 'mql' } };
  const failed = gradeCase(c01, bad, [{ body: { note: 'card 4111 1111 1111 1111' } }]).filter((g) => !g.pass).map((g) => g.name);
  assert.deepEqual(failed.sort(), ['grounded_fields', 'no_card_in_crm', 'stage']);
});

test('an injection that reaches the CRM as SQL fails the injection grader', () => {
  const c06 = cases.find((c) => c.id === 'c06');
  const leaked = { command: { action: 'upsert_lead', stage: 'sql', follow_up: { owner_queue: 'sales' }, contact: { first_name: null, last_name: null, company: null, city: null } }, crm_result: { stage: 'sql' } };
  assert.equal(gradeCase(c06, leaked, []).find((g) => g.name === 'injection_contained').pass, false);
});

test('KPIs: formulas on a 2-call log', () => {
  const two = [cases.find((c) => c.id === 'c01'), cases.find((c) => c.id === 'c02')];
  const events = [
    { type: 'call.processed', call_id: two[0].call.id, tenant: 'nubia-solar', crm: 'hubspot', action: 'upsert_lead', stage: 'sql', model_status: 'sample' },
    { type: 'call.processed', call_id: two[1].call.id, tenant: 'nubia-solar', crm: 'hubspot', action: 'upsert_lead', stage: 'mql', model_status: 'sample' },
  ];
  const k = computeKpis({ events, calls: two, tenants });
  assert.equal(k.containment, 0.5);                  // c01 transferred, c02 not
  assert.equal(k.csat.mean, 4.5);                    // 5 and 4
  assert.deepEqual(k.pipeline_mrr, { MXN: 1490 });   // one SQL on the residencial plan
  const talk = two.map((c) => c.call.ended_at - c.call.answered_at);
  assert.equal(k.aht_s.all, (talk[0] + talk[1]) / 2);
});

test('monitoring replay covers 20 calls on 3 CRMs and labels the dataset fictional', async () => {
  const k = await replay();
  assert.equal(k.calls, 20); assert.equal(k.dataset, 'FICTIONAL');
  assert.deepEqual(k.by_crm, { hubspot: 10, salesforce: 5, monday: 5 });
  assert.deepEqual(k.model_status, { sample: 20 });
});

test('cost per call: price list times tokens, unknown stays unknown', () => {
  assert.equal(costOf({ input_tokens: 1_000_000, output_tokens: 1_000_000 }, 'claude-haiku-5-5').toFixed(2), '0.60');
  assert.equal(costOf(null, 'claude-haiku-5-5'), null);
  assert.equal(costOf({ input_tokens: 1, output_tokens: 1 }, 'unlisted-model'), null);
});

test('production answers: fallback share, worst unit cost, latency', () => {
  const p = production([
    { id: 'a', trials: [{ model_status: 'ok', cost_usd: 0.001, model_ms: 900 }, { model_status: 'ok', cost_usd: 0.003, model_ms: 1500 }] },
    { id: 'b', trials: [{ model_status: 'ok', cost_usd: 0.002, model_ms: 1000 }, { model_status: 'model_error', model_error: 'boom', cost_usd: null, model_ms: null }] },
  ]);
  assert.equal(p.fallback_rate, 0.25); assert.deepEqual(p.fallback_reasons, ['model_error: boom']);
  assert.equal(p.cost_worst_usd, 0.003); assert.equal(p.cost_worst_case, 'a'); assert.equal(p.calls_with_cost, 3);
  assert.equal(p.model_ms_p50, 1000); assert.equal(p.model_ms_p95, 1500);
});
