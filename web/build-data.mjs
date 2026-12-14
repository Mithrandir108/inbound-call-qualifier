#!/usr/bin/env node
// Records real pipeline runs for the demo page: same code, vendor mocks, SAMPLE answers.
// The page replays these traces; it calls no API. Re-run after any change: npm run demo:data
import { writeFileSync } from 'node:fs';
import { cases, tenantById } from '../src/fixtures.js';
import { processCall } from '../src/pipeline.js';
import { createCrm } from '../src/crm/index.js';
import { mockConfigFor } from '../mocks/index.js';
import { createSampleQualifier, SAMPLE_LABEL } from '../src/qualify/samples.js';
import { buildRequest } from '../src/qualify/claude.js';
import { readFileSync } from 'node:fs';
import { simulate } from '../src/voice/simulate.js';
import { copyFileSync } from 'node:fs';
import { maturity } from '../src/commercial/maturity.js';

// Calculator page: same pricing module and price book as the tests; deal cards from the built agents.
copyFileSync(new URL('../src/commercial/pricing.js', import.meta.url), new URL('./pricing.js', import.meta.url));
copyFileSync(new URL('../commercial/price-book.json', import.meta.url), new URL('./price-book.json', import.meta.url));
const deals = ['clinicas-alba', 'logistica-veloz'].map((id) => {
  const c = JSON.parse(readFileSync(new URL(`../agents/${id}/agent-config.json`, import.meta.url), 'utf8'));
  return { id, calls: c.kpis.calls_per_month, ...maturity(c, { today: new Date('2026-12-14') }) };
});
writeFileSync(new URL('./deals.json', import.meta.url), JSON.stringify({ as_of: '2026-12-14', deals }, null, 2));

const voiceScripts = JSON.parse(readFileSync(new URL('../fixtures/voice/scenarios.json', import.meta.url), 'utf8')).scenarios;
const voice = Object.fromEntries(voiceScripts.map((v) => { const r = simulate(v); return [v.language.slice(0, 2), { title: v.title, tenant: tenantById(v.tenant), ...r }]; }));

const sample = createSampleQualifier();
const failing = async () => ({ status: 'model_error', error: 'Claude API unreachable (simulated 529)', retryable: true });

async function record(id, qualify) {
  const c = cases.find((x) => x.id === id);
  const tenant = tenantById(c.tenant);
  const { mock, cfg } = mockConfigFor(tenant);
  const r = await processCall({ call: c.call, transcript: c.transcript, tenant, crm: createCrm(tenant, cfg), qualify });
  const req = buildRequest(c.transcript);
  return {
    case_id: id, tenant: { id: tenant.id, name: tenant.name, crm: tenant.crm, country: tenant.country },
    call: c.call, transcript: c.transcript,
    model_request: { model: req.model, tool: req.tools[0].name, strict: req.tools[0].strict, tool_choice: req.tool_choice.type, user_content: req.messages[0].content },
    result: { model_status: r.model_status, qualification: r.qualification, flags: r.flags, fired: r.fired, command: r.command, crm_result: r.crm_result, trace: r.trace },
    crm_requests: mock.fetch.log.map((l) => ({ method: l.method, path: l.path + (l.search ? decodeURIComponent(l.search) : ''), body: l.body })),
  };
}

const data = {
  sample_label: SAMPLE_LABEL,
  generated_at: new Date().toISOString(),
  scenarios: {
    nominal: { hubspot: await record('c01', sample), salesforce: await record('c11', sample), monday: await record('c16', sample) },
    escalation: await record('c06', sample),
    outage: await record('c01', failing),
    voice,
  },
};
writeFileSync(new URL('./scenarios.json', import.meta.url), JSON.stringify(data, null, 2));
console.log('web/scenarios.json written');
