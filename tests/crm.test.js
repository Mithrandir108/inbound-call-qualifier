// One contract suite, run against every connector. If a vendor connector passes, the pipeline cannot tell them apart.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createCrm } from '../src/crm/index.js';
import { mergeStage, CrmError } from '../src/crm/interface.js';
import { mockConfigFor } from '../mocks/index.js';

const vendors = ['hubspot', 'salesforce', 'monday', 'memory'];
const PHONE = '+5215512345678';

function build(crm) {
  const tenant = { id: 't', crm, country: 'MX' };
  if (crm === 'memory') return { crm: createCrm(tenant), mock: null };
  const { mock, cfg } = mockConfigFor(tenant);
  return { crm: createCrm(tenant, cfg), mock };
}

for (const vendor of vendors) {
  describe(`CRM contract · ${vendor}`, () => {
    test('unknown phone returns null', async () => {
      assert.equal(await build(vendor).crm.findContactByPhone(PHONE), null);
    });

    test('upsert creates, then updates the same record', async () => {
      const { crm } = build(vendor);
      const a = await crm.upsertContact(PHONE, { first_name: 'Mariana', last_name: 'Torres', company: null, city: 'Guadalajara' }, 'mql');
      assert.equal(a.created, true);
      const b = await crm.upsertContact(PHONE, { first_name: null, last_name: null, company: 'Casa Torres', city: null }, 'sql');
      assert.equal(b.created, false); assert.equal(b.id, a.id);
      const c = await crm.findContactByPhone(PHONE);
      assert.deepEqual({ ...c, id: undefined }, { id: undefined, first_name: 'Mariana', last_name: 'Torres', company: 'Casa Torres', city: 'Guadalajara', stage: 'sql' });
    });

    test('stage never moves backwards (SQL stays SQL after an MQL call)', async () => {
      const { crm } = build(vendor);
      await crm.upsertContact(PHONE, { first_name: 'Ana', last_name: 'Ruiz', company: null, city: null }, 'sql');
      const r = await crm.upsertContact(PHONE, { first_name: null, last_name: null, company: null, city: null }, 'mql');
      assert.equal(r.stage, 'sql');
      assert.equal((await crm.findContactByPhone(PHONE)).stage, 'sql');
    });

    test('call log and follow-up task attach to the record', async () => {
      const { crm, mock } = build(vendor);
      const { id } = await crm.upsertContact(PHONE, { first_name: 'Ana', last_name: 'Ruiz', company: null, city: null }, 'sql');
      assert.ok((await crm.logCall(id, { call_id: 880001, note: 'Wants a quote this month.' })).id);
      assert.ok((await crm.createTask(id, { channel: 'callback', due_in_hours: 2, owner_queue: 'sales', template_id: 'sql-callback' })).id);
      if (vendor === 'hubspot') { assert.equal(mock.state.calls.length, 1); assert.equal(mock.state.tasks[0].properties.hs_task_priority, 'HIGH'); }
      if (vendor === 'salesforce') { assert.equal(mock.state.tasks.length, 2); assert.equal(mock.state.tasks[0].CallType, 'Inbound'); }
      if (vendor === 'monday') { assert.equal(mock.state.updates.length, 1); assert.equal(mock.state.subitems.length, 1); }
    });

    if (vendor !== 'memory') {
      test('429 and 5xx are retryable, 400 is not', async () => {
        const { crm, mock } = build(vendor);
        mock.fetch.failNext(429);
        await assert.rejects(crm.findContactByPhone(PHONE), (e) => e instanceof CrmError && e.retryable === true);
        mock.fetch.failNext(503);
        await assert.rejects(crm.findContactByPhone(PHONE), (e) => e.retryable === true);
        mock.fetch.failNext(400, vendor === 'salesforce' ? [{ message: 'bad', errorCode: 'X' }] : { message: 'bad' });
        await assert.rejects(crm.findContactByPhone(PHONE), (e) => e.retryable === false);
      });

      test('a wrong token is refused by the vendor', async () => {
        const tenant = { id: 't', crm: vendor, country: 'MX' };
        const { cfg } = mockConfigFor(tenant);
        const crm = createCrm(tenant, { ...cfg, token: 'wrong' });
        await assert.rejects(crm.findContactByPhone(PHONE), (e) => e.status === 401 && e.retryable === false);
      });
    }
  });
}

test('Salesforce: Lead insert fills required LastName and Company with a placeholder', async () => {
  const { crm, mock } = build('salesforce');
  await crm.upsertContact(PHONE, { first_name: 'Luz', last_name: null, company: null, city: null }, 'mql');
  const lead = [...mock.state.leads.values()][0];
  assert.equal(lead.LastName, '[not provided]'); assert.equal(lead.LeadSource, 'Phone Inquiry');
  assert.equal((await crm.findContactByPhone(PHONE)).last_name, null);
});

test("Salesforce: a quote in the phone value is escaped in SOQL", async () => {
  const { mock } = build('salesforce');
  const { createSalesforceCrm } = await import('../src/crm/salesforce.js');
  const raw = createSalesforceCrm({ instanceUrl: 'https://example.my.salesforce.com', token: mock.token, fetchImpl: mock.fetch });
  assert.equal(await raw.findContactByPhone("+52' OR Phone != '"), null);
  assert.match(decodeURIComponent(mock.fetch.log.at(-1).search), /Phone = '\+52\\' OR Phone != \\''/);
});

test('monday: GraphQL errors arriving with HTTP 200 are surfaced as failures', async () => {
  const tenant = { id: 't', crm: 'monday', country: 'CO' };
  const { cfg } = mockConfigFor(tenant);
  const crm = createCrm(tenant, { ...cfg, boardId: '999' });
  await assert.rejects(crm.findContactByPhone(PHONE), (e) => /Board 999 not found/.test(e.message) && e.retryable === false);
});

test('monday: every query the connector sends validates against the schema', async () => {
  const { crm, mock } = build('monday');
  const { id } = await crm.upsertContact(PHONE, { first_name: 'Valentina', last_name: 'Rojas', company: 'Kumbia Studio', city: 'Bogotá' }, 'sql');
  await crm.logCall(id, { call_id: 1, note: 'n' });
  await crm.createTask(id, { channel: 'email', due_in_hours: 24, owner_queue: 'sales', template_id: 'x' });
  const ops = mock.fetch.log.map((l) => l.body.query.match(/^(query|mutation) (\w+)/)[2]);
  assert.deepEqual(ops, ['FindByPhone', 'CreateLead', 'LogCall', 'CreateFollowUp']);
  const item = [...mock.state.items.values()][0];
  assert.deepEqual(item.cols.status, { label: 'SQL' });
  assert.deepEqual(item.cols.phone, { phone: PHONE, countryShortName: 'MX' });
});

test('mergeStage keeps the higher stage', () => {
  assert.equal(mergeStage('customer', 'mql'), 'customer');
  assert.equal(mergeStage('mql', 'sql'), 'sql');
  assert.equal(mergeStage(undefined, 'none'), 'none');
});

test('a new caller costs one lookup, not two (stage guard passes its result down)', async () => {
  for (const vendor of ['hubspot', 'salesforce', 'monday']) {
    const { crm, mock } = build(vendor);
    await crm.upsertContact(PHONE, { first_name: 'Ana', last_name: 'Ruiz', company: null, city: null }, 'mql');
    const lookups = mock.fetch.log.filter((l) => l.path.endsWith('/search') || l.path.endsWith('/query') || l.body?.query?.startsWith('query FindByPhone'));
    assert.equal(lookups.length, 1, vendor);
  }
});
