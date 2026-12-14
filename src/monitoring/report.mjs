#!/usr/bin/env node
// Replays the 20 fictional calls through the pipeline (SAMPLE answers, vendor mocks), then computes the KPIs from the log.
import { writeFileSync, mkdirSync } from 'node:fs';
import { cases, tenants, tenantById } from '../fixtures.js';
import { processCall } from '../pipeline.js';
import { createCrm } from '../crm/index.js';
import { mockConfigFor } from '../../mocks/index.js';
import { createSampleQualifier } from '../qualify/samples.js';
import { createLogger } from '../log.js';
import { computeKpis } from './kpis.js';

export async function replay() {
  const log = createLogger({ sink: () => {} });
  const qualify = createSampleQualifier();
  const crms = new Map();
  for (const c of cases) {
    const t = tenantById(c.tenant);
    if (!crms.has(t.id)) crms.set(t.id, createCrm(t, mockConfigFor(t).cfg));
    await processCall({ call: c.call, transcript: c.transcript, tenant: t, crm: crms.get(t.id), qualify, log });
  }
  return computeKpis({ events: log.events, calls: cases, tenants });
}

const pct = (x) => (x == null ? 'n/a' : `${Math.round(x * 100)}%`);
export function toMarkdown(k) {
  const money = Object.entries(k.pipeline_mrr).map(([cur, v]) => `${v.toLocaleString('en-US')} ${cur}`).join(' · ') || 'n/a';
  return `# Monitoring snapshot · FICTIONAL dataset

> Computed from ${k.calls} made-up calls replayed with SAMPLE answers. These numbers prove the formulas and the wiring. They are no measurement of any product.

| KPI | Value | Formula |
|---|---|---|
| Containment | ${pct(k.containment)} | calls with no transfer to a person / calls handled by the AI agent |
| AHT (talk time) | ${k.aht_s.all.toFixed(0)} s · AI-only ${k.aht_s.ai_only.toFixed(0)} s · transferred ${k.aht_s.transferred.toFixed(0)} s | mean(ended_at − answered_at) |
| CSAT | ${k.csat.mean.toFixed(2)} / 5 · ${pct(k.csat.top2_share)} at 4-5 · ${k.csat.responses} responses | post-call survey |
| Automation rate | ${pct(k.automation_rate)} | written to CRM without review / processed |
| Human review rate | ${pct(k.human_review_rate)} | review_queue / processed |
| SQL created | ${k.sql_created} | upsert_lead with stage SQL |
| Pipeline MRR | ${money} | Σ monthly plan price of each SQL (fictional price list) |
| Calls per CRM | HubSpot ${k.by_crm.hubspot} · Salesforce ${k.by_crm.salesforce} · monday.com ${k.by_crm.monday} | |
| Model status | ${Object.entries(k.model_status).map(([s, n]) => `${s} ${n}`).join(' · ')} | |

Alerts: ${k.alerts.length ? k.alerts.join('; ') : 'none'}

Note on containment: in this flow a ready-to-buy caller is handed to a sales advisor on purpose (public inbound-qualification pattern). A real dashboard splits planned handoffs from failed containment.
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const k = await replay();
  mkdirSync('monitoring', { recursive: true });
  writeFileSync('monitoring/latest.json', JSON.stringify(k, null, 2));
  writeFileSync('monitoring/latest.md', toMarkdown(k));
  process.stdout.write(toMarkdown(k));
}
