// Runs the Zapier app with Zapier's own app tester against the real service on a local port.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const zapier = require('zapier-platform-core');
const App = require('./index');
const appTester = zapier.createAppTester(App);

let srv; let base;
before(async () => {
  process.env.SHOWCASE = 'samples';
  process.env.ORCH_TOKEN = 'zap-test-token';
  const { start } = await import('../../src/server.js');
  srv = start({ port: 0 });
  await new Promise((r) => srv.server.once('listening', r));
  base = `http://127.0.0.1:${srv.server.address().port}`;
});
after(() => srv.server.close());

const fixtures = () => import('../../src/fixtures.js');
const auth = () => ({ authData: { base_url: base, api_token: 'zap-test-token' } });

test('auth test passes with the right token and fails with a wrong one', async () => {
  await appTester(App.authentication.test, auth());
  await assert.rejects(appTester(App.authentication.test, { authData: { base_url: base, api_token: 'nope' } }), /refused/);
});

test('Qualify Call then Apply CRM Command, then the trigger sees the call', async () => {
  const { cases } = await fixtures();
  const c = cases.find((x) => x.id === 'c11');
  const q = await appTester(App.creates.qualify_call.operation.perform, { ...auth(), inputData: { tenant_id: 'rota-fretes', call: JSON.stringify(c.call), transcript: JSON.stringify(c.transcript) } });
  assert.equal(q.action, 'upsert_lead'); assert.equal(q.stage, 'sql'); assert.equal(q.model_status, 'sample');
  const a = await appTester(App.creates.apply_crm_command.operation.perform, { ...auth(), inputData: { command: JSON.stringify(q.command) } });
  assert.equal(a.crm, 'salesforce'); assert.equal(a.created, true);
  const items = await appTester(App.triggers.new_processed_call.operation.perform, auth());
  assert.ok(items.some((i) => i.id === String(c.call.id)));
});

test('a bad command surfaces a contract error to the Zap owner', async () => {
  await assert.rejects(appTester(App.creates.apply_crm_command.operation.perform, { ...auth(), inputData: { command: '{"action":"upsert_lead"}' } }), /Rejected by the contract/);
});

test('the app definition passes Zapier schema validation', () => {
  const schema = require('zapier-platform-schema');
  // Functions are serialized the way the CLI does before upload ($func$<arity>$<f|t>$).
  const serialized = JSON.parse(JSON.stringify(App, (k, v) => (typeof v === 'function' ? `$func$${v.length}$f$` : v)));
  const r = schema.validateAppDefinition(serialized);
  assert.deepEqual(r.errors.map((e) => e.stack), []);
});
