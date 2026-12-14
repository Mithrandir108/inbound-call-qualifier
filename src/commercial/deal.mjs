#!/usr/bin/env node
// Deal sheet for one agent: minutes, MRR and maturity.
//   node src/commercial/deal.mjs agents/clinicas-alba [--ai-share 1] [--ai-minutes 2.1] [--log file.jsonl] [--today 2026-12-14]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { estimate, inputsFromLog, PRICE_BOOK } from './estimate.js';
import { maturity } from './maturity.js';

const money = (x, cur) => `${cur === 'USD' ? '$' : ''}${x.toLocaleString('en-US', { maximumFractionDigits: 0 })}${cur === 'USD' ? '' : ` ${cur}`}`;

export function dealSheet(config, { aiShare, aiMinutes, log, today = new Date(), currency = 'USD' } = {}) {
  const m = maturity(config, { today });
  const calls = config.kpis.calls_per_month.value;
  const fromLog = log ? inputsFromLog(log) : null;
  const inputs = { calls_per_month: calls, ai_share: aiShare, ai_minutes_per_call: aiMinutes ?? fromLog?.ai_minutes_per_call, short_call_share: fromLog?.short_call_share ?? 0, currency };
  const missing = Object.entries({ calls_per_month: inputs.calls_per_month, ai_share: inputs.ai_share, ai_minutes_per_call: inputs.ai_minutes_per_call }).filter(([, v]) => v == null).map(([k]) => k);
  const est = missing.length ? null : estimate(inputs);
  const grid = calls != null && inputs.ai_share != null ? [1, 2, 3].map((min) => ({ ai_minutes_per_call: min, ...pick(estimate({ ...inputs, ai_minutes_per_call: min })) })) : null;
  return { tenant: config.tenant.name, maturity: m, inputs, sources: { calls_per_month: config.kpis.calls_per_month.evidence, ai_minutes: aiMinutes != null ? 'given' : fromLog ? `measured on ${fromLog.calls_in_log} logged calls` : null }, missing, estimate: est, what_if: grid };
}
const pick = (e) => ({ billable_minutes: e.billable_minutes, plan: e.best.plan, mrr: e.mrr });

export function toMarkdown(d) {
  const m = d.maturity; const cur = d.inputs.currency;
  const L = [`# Deal sheet · ${d.tenant}`, '', '> Fictional company. Prices: public list read on ' + PRICE_BOOK.read_on + ', illustrative, contract rates differ.', '',
    `## Maturity: **${m.stage}** · ${m.score}/${m.max}`, '', '| Fact | Status | Detail | Quote |', '|---|---|---|---|',
    ...m.facts.map((f) => `| ${f.label} | ${f.status} | ${f.detail ?? '-'} | ${f.evidence ? `"${f.evidence}"` : '-'} |`), ''];
  if (m.weeks_to_target != null) L.push(`Target date in ${m.weeks_to_target} weeks.`, '');
  if (m.risks.length) L.push('Risks:', ...m.risks.map((r) => `- ${r}`), '');
  if (m.next_actions.length) L.push('Next actions:', ...m.next_actions.map((a) => `- ${a}`), '');
  L.push('## Minutes & MRR', '');
  if (d.estimate) {
    const e = d.estimate;
    L.push(`${d.inputs.calls_per_month} calls/month × ${d.inputs.ai_share} answered by the agent (deployment choice) × ${d.inputs.ai_minutes_per_call} min (${d.sources.ai_minutes}) = **${e.billable_minutes} billable minutes**.`, '',
      '| Plan | Monthly | Detail |', '|---|---|---|', ...e.options.map((o) => `| ${o.plan}${o === e.best ? ' ✓' : ''} | ${money(o.monthly, cur)} | ${o.detail} |`), '',
      `**MRR ${money(e.mrr, cur)} · ARR ${money(e.arr, cur)}** on the cheapest plan.${e.note ? ` ${e.note}` : ''}`, '');
  } else {
    L.push(`Pending: ${d.missing.join(', ')} not known yet. No MRR is shown without them.`, '');
  }
  if (d.what_if) {
    L.push('What-if grid (inputs chosen to frame the conversation, not estimates):', '', '| AI min per call | Billable min | Cheapest plan | MRR |', '|---|---|---|---|',
      ...d.what_if.map((w) => `| ${w.ai_minutes_per_call} | ${w.billable_minutes} | ${w.plan} | ${money(w.mrr, cur)} |`), '');
  }
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const dir = process.argv[2];
  const config = JSON.parse(readFileSync(join(dir, 'agent-config.json'), 'utf8'));
  const log = arg('log') ? readFileSync(arg('log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : null;
  const d = dealSheet(config, { aiShare: arg('ai-share') != null ? Number(arg('ai-share')) : undefined, aiMinutes: arg('ai-minutes') != null ? Number(arg('ai-minutes')) : undefined, log, today: arg('today') ? new Date(arg('today')) : new Date() });
  mkdirSync('commercial/deals', { recursive: true });
  const out = join('commercial/deals', `${basename(dir)}.md`);
  writeFileSync(out, toMarkdown(d));
  console.log(toMarkdown(d));
}
