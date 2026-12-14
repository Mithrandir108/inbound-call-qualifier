#!/usr/bin/env node
// Drives a live n8n instance: posts call.ended + transcription.created for each fictional call to the
// workflow's webhook, then reads what the service wrote (GET /v1/results) and compares with the labels.
//   N8N_WEBHOOK=http://127.0.0.1:5678/webhook/aircall-inbound QUALIFIER_URL=http://127.0.0.1:8787 \
//   ORCH_TOKEN=... AIRCALL_WEBHOOK_TOKEN=... node orchestration/n8n/run-live.mjs
import { writeFileSync } from 'node:fs';
import { cases } from '../../src/fixtures.js';

const hook = process.env.N8N_WEBHOOK; const svc = process.env.QUALIFIER_URL;
const token = process.env.AIRCALL_WEBHOOK_TOKEN; const orch = process.env.ORCH_TOKEN;
const post = (body) => fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.status);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const started = new Date().toISOString();
const statuses = [];
statuses.push({ what: 'bad token', status: await post({ resource: 'call', event: 'call.ended', timestamp: 1, token: 'wrong-token-000', data: cases[0].call }) });
for (const c of cases) {
  statuses.push({ what: `${c.id} call.ended`, status: await post({ resource: 'call', event: 'call.ended', timestamp: c.call.ended_at + 30, token, data: c.call }) });
  statuses.push({ what: `${c.id} transcription.created`, status: await post({ resource: 'conversation_intelligence', event: 'transcription.created', timestamp: c.call.ended_at + 90, token, data: { id: `tr-${c.call.id}`, call_id: c.call.id } }) });
}
await sleep(8000);
const results = await (await fetch(`${svc}/v1/results?since=${started}`, { headers: { Authorization: `Bearer ${orch}` } })).json();
const rows = cases.map((c) => {
  const r = results.find((x) => x.call_id === c.call.id);
  const got = r ? r.action : 'discard (no write)';
  const want = c.expected.action === 'discard' ? 'discard (no write)' : c.expected.action;
  return { id: c.id, crm: r?.crm ?? '-', expected: want, got, stage: r?.stage ?? '-', match: got === want };
});
const ok = rows.filter((r) => r.match).length;
const md = [`# Live n8n run`, '', `> n8n ${process.env.N8N_VERSION ?? ''} on the build machine, workflow imported from \`inbound-call-qualifier.workflow.json\`. Model answers: SAMPLE (hand-written, not Claude). CRMs: vendor mocks behind the service.`, '',
  `${started} · ${statuses.length} webhooks posted · all answered ${[...new Set(statuses.map((s) => s.status))].join('/')} · **${ok}/${rows.length} calls routed as labelled**`, '',
  '| Case | CRM | Expected | Written by n8n | Stage |', '|---|---|---|---|---|', ...rows.map((r) => `| ${r.id} | ${r.crm} | ${r.expected} | ${r.got} | ${r.stage} |`), ''].join('\n');
writeFileSync(new URL('./live-run.md', import.meta.url), md);
console.log(md.split('\n').slice(0, 5).join('\n'));
process.exit(ok === rows.length ? 0 : 1);
