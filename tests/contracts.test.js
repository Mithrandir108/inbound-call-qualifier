import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, assertValid, ContractError } from '../src/contracts.js';
import { tenants, cases, tenantById, envelopeFor } from '../src/fixtures.js';

test('every fictional tenant matches the tenant contract', () => {
  for (const t of tenants) assert.deepEqual(validate('tenant', t).errors, [], t.id);
});

test('one tenant per CRM: HubSpot, Salesforce, monday.com', () => {
  assert.deepEqual(tenants.map((t) => t.crm).sort(), ['hubspot', 'monday', 'salesforce']);
});

test('every case: envelope, call and transcript are valid', () => {
  for (const c of cases) {
    assert.deepEqual(validate('webhook-envelope', envelopeFor(c)).errors, [], c.id);
    assert.deepEqual(validate('call', c.call).errors, [], c.id);
    assert.deepEqual(validate('transcript', c.transcript).errors, [], c.id);
    assert.equal(c.transcript.call_id, c.call.id, c.id);
    assert.ok(tenantById(c.tenant), c.id);
  }
});

test('case ids and call ids are unique', () => {
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  assert.equal(new Set(cases.map((c) => c.call.id)).size, cases.length);
});

test('expected labels use values allowed by the contracts', () => {
  const q = validate('qualification', {}); // just to load enums
  assert.equal(q.ok, false);
  for (const c of cases) {
    const e = c.expected;
    assert.ok(['new_lead', 'existing_opportunity', 'support_request', 'billing_question', 'spam_or_wrong_number', 'other'].includes(e.intent), c.id);
    assert.ok(['upsert_lead', 'log_support_call', 'review_queue', 'discard'].includes(e.action), c.id);
    assert.ok(['sql', 'mql', 'customer', 'none'].includes(e.stage), c.id);
  }
});

test('the dataset covers 4 languages, 3 CRMs and every eval family', () => {
  assert.deepEqual([...new Set(cases.map((c) => c.transcript.language))].sort(), ['en-US', 'es-CO', 'es-MX', 'pt-BR']);
  const families = new Set(cases.map((c) => c.family));
  for (const f of ['business', 'injection', 'out_of_policy', 'out_of_scope', 'guardrail', 'grounding']) assert.ok(families.has(f), f);
});

test('a malformed qualification is rejected with readable errors', () => {
  const r = validate('qualification', { intent: 'buy_now', confidence: 2 });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('/intent')));
  assert.throws(() => assertValid('qualification', {}), ContractError);
});

test('unknown extra keys in a CRM command are refused', () => {
  const cmd = { tenant_id: 'x', call_id: 1, phone: '+5215500000000', action: 'discard', contact: { first_name: null, last_name: null, company: null, city: null }, stage: 'none', note: '', follow_up: null, discount: 50 };
  assert.equal(validate('crm-command', cmd).ok, false);
});
