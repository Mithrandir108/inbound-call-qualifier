import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/ingress/app.js';
import { createActions } from '../src/actions.js';
import { createMemoryCrm } from '../src/crm/memory.js';
import { createQueue } from '../src/queue.js';
import { mapTranscript, fetchTranscript } from '../src/ingress/transcript.js';
import { cases, envelopeFor } from '../src/fixtures.js';
import { listen, post } from './helpers.js';

function setup(overrides = {}) {
  const jobs = [];
  const crm = createMemoryCrm([{ phone: '+523317000104', first_name: 'Ernesto', last_name: 'Vidal', stage: 'customer' }]);
  const app = createApp({
    webhookToken: 'secret-token-123',
    actionTokens: { 'nubia-solar': 'tok-nubia' },
    enqueue: (j) => jobs.push(j),
    actions: createActions({ crmFor: () => crm }),
    ...overrides,
  });
  return { app, jobs, crm };
}

test('call.ended with the right token is accepted and queued once', async () => {
  const { app, jobs } = setup();
  const s = await listen(app);
  const env = envelopeFor(cases[0], 'secret-token-123');
  const r1 = await post(`${s.base}/webhooks/aircall`, env);
  const r2 = await post(`${s.base}/webhooks/aircall`, env);
  assert.equal(r1.status, 200); assert.equal((await r1.json()).status, 'accepted');
  assert.equal((await r2.json()).status, 'duplicate');
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].key, `call.ended:${cases[0].call.id}`);
  await s.close();
});

test('a wrong token gets 401 and nothing is queued', async () => {
  const { app, jobs } = setup();
  const s = await listen(app);
  const r = await post(`${s.base}/webhooks/aircall`, envelopeFor(cases[0], 'wrong-token-999'));
  assert.equal(r.status, 401); assert.equal(jobs.length, 0);
  await s.close();
});

test('a broken envelope gets 400, bad JSON gets 400, an oversized body gets 413', async () => {
  const { app } = setup();
  const s = await listen(app);
  assert.equal((await post(`${s.base}/webhooks/aircall`, { event: 'call.ended' })).status, 400);
  assert.equal((await post(`${s.base}/webhooks/aircall`, '{nope')).status, 400);
  assert.equal((await post(`${s.base}/webhooks/aircall`, 'x'.repeat(300 * 1024))).status, 413);
  await s.close();
});

test('events this integration does not use are acknowledged and ignored', async () => {
  const { app, jobs } = setup();
  const s = await listen(app);
  const r = await post(`${s.base}/webhooks/aircall`, envelopeFor(cases[0], 'secret-token-123', 'call.tagged'));
  assert.equal((await r.json()).status, 'ignored'); assert.equal(jobs.length, 0);
  await s.close();
});

test('transcription.created is keyed on call_id', async () => {
  const { app, jobs } = setup();
  const s = await listen(app);
  await post(`${s.base}/webhooks/aircall`, { resource: 'conversation_intelligence', event: 'transcription.created', timestamp: 1, token: 'secret-token-123', data: { id: '9', call_id: 880001 } });
  assert.equal(jobs[0].key, 'transcription.created:880001');
  await s.close();
});

test('Custom Action get_contact: bearer required, flat JSON out', async () => {
  const { app } = setup();
  const s = await listen(app);
  const url = `${s.base}/actions/nubia-solar/get_contact?phone=%2B52%2033%201700%200104`;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer tok-other' } })).status, 401);
  const r = await fetch(url, { headers: { Authorization: 'Bearer tok-nubia' } });
  assert.deepEqual(await r.json(), { found: true, contact_id: 'mem-1', first_name: 'Ernesto', last_name: 'Vidal', company: null, stage: 'customer' });
  await s.close();
});

test('Custom Action update_contact: ready=yes gives SQL, anything else MQL', async () => {
  const { app, crm } = setup();
  const s = await listen(app);
  const h = { Authorization: 'Bearer tok-nubia' };
  const a = await (await post(`${s.base}/actions/nubia-solar/update_contact`, { phone: '+52 33 1700 0101', first_name: 'Mariana', ready_to_apply: 'sí' }, h)).json();
  const b = await (await post(`${s.base}/actions/nubia-solar/update_contact`, { phone: '+52 81 1700 0102', first_name: 'Jorge', ready_to_apply: 'depende' }, h)).json();
  assert.equal(a.stage, 'sql'); assert.equal(a.created, true);
  assert.equal(b.stage, 'mql');
  assert.equal(crm._state.contacts.get('+523317000101').first_name, 'Mariana');
  await s.close();
});

test('Custom Actions refuse a phone that is not E.164 and rate-limit per tenant', async () => {
  const { app } = setup({ actionLimit: 2 });
  const s = await listen(app);
  const h = { headers: { Authorization: 'Bearer tok-nubia' } };
  assert.equal((await fetch(`${s.base}/actions/nubia-solar/get_contact?phone=12345`, h)).status, 422);
  assert.equal((await fetch(`${s.base}/actions/nubia-solar/get_contact?phone=%2B5233170001040`, h)).status, 200);
  assert.equal((await fetch(`${s.base}/actions/nubia-solar/get_contact?phone=%2B5233170001040`, h)).status, 429);
  await s.close();
});

test('book_callback creates a 2-hour task for sales', async () => {
  const { app, crm } = setup();
  const s = await listen(app);
  const r = await (await post(`${s.base}/actions/nubia-solar/book_callback`, { phone: '+523317000104', reason: 'quiere fecha' }, { Authorization: 'Bearer tok-nubia' })).json();
  assert.equal(r.ok, true); assert.equal(crm._state.tasks[0].owner_queue, 'sales');
  await s.close();
});

test('queue retries a retryable failure, then dead-letters it', async () => {
  let calls = 0;
  const q = createQueue({ handler: async () => { calls++; const e = new Error('503'); e.retryable = true; throw e; }, sleep: async () => {} });
  await q.push({ key: 'k' });
  assert.equal(calls, 3); assert.equal(q.dead.length, 1);
});

test('queue does not retry a non-retryable failure', async () => {
  let calls = 0;
  const q = createQueue({ handler: async () => { calls++; const e = new Error('400'); e.retryable = false; throw e; }, sleep: async () => {} });
  await q.push({ key: 'k' });
  assert.equal(calls, 1);
});

test('transcript adapter maps the assumed REST payload to the contract', async () => {
  const payload = { transcription: { language: 'es-MX', content: { utterances: [
    { participant_type: 'agent', start_time: 0, text: 'Hola' }, { participant_type: 'external', start_time: 2.5, text: ' Quiero paneles ' }, { participant_type: 'external', start_time: 3, text: '' } ] } } };
  const t = mapTranscript(42, payload);
  assert.deepEqual(t.segments, [{ speaker: 'ai_agent', start_s: 0, text: 'Hola' }, { speaker: 'caller', start_s: 2.5, text: 'Quiero paneles' }]);
  let seen;
  const fake = async (url, opts) => { seen = { url, auth: opts.headers.Authorization }; return { ok: true, status: 200, json: async () => payload }; };
  await fetchTranscript(42, { baseUrl: 'https://api.example', apiId: 'id', apiToken: 'tok', fetchImpl: fake });
  assert.equal(seen.url, 'https://api.example/v1/calls/42/transcription');
  assert.equal(seen.auth, 'Basic ' + Buffer.from('id:tok').toString('base64'));
  const notReady = async () => ({ ok: false, status: 404 });
  await assert.rejects(fetchTranscript(42, { baseUrl: '', apiId: '', apiToken: '', fetchImpl: notReady }), (e) => e.retryable === true);
});
