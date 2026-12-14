// From the top candidate cluster to agent 2: an evidence document built from the real calls,
// a config grounded in it, the same lint and compile as milestone 11, and the transfer edge from agent 1.
import { lint } from '../builder/lint.js';
import { compile } from '../builder/compile.js';
import { findPatterns, rankCandidates } from './patterns.js';

const TOPIC = {
  'installation calendar (field service)': { id: 'installations', label: 'installation desk', company: 'Nubia Solar installation desk' },
  'monitoring platform (inverter status)': { id: 'monitoring', label: 'system monitoring desk', company: 'Nubia Solar monitoring desk' },
};

export function evidenceDoc(c, p, weeks) {
  return [
    `# Post-live evidence · ${c.key}`,
    `${c.calls} handed-over calls in ${weeks} weeks out of ${p.calls} calls.`,
    `People spent ${c.human_minutes} minutes on them.`,
    `Dominant transfer reason: ${c.transfer_reason}.`,
    `Needs: ${c.needs.join(', ')}.`,
    'Caller lines:', ...c.examples.map((e) => `- ${e}`),
  ].join('\n');
}

export function proposeSecondAgent(rows, { tenant = { id: 'nubia-solar', name: 'Nubia Solar (fictional)', country: 'MX', crm: 'hubspot' }, weeks = 4 } = {}) {
  const p = findPatterns(rows);
  const ranked = rankCandidates(p);
  const c = ranked[0];
  if (!c) return { status: 'no_candidate', patterns: p };
  const topic = TOPIC[c.needs[0]] ?? { id: c.key, label: `${c.key} desk`, company: `${tenant.name} ${c.key} desk` };
  const doc = evidenceDoc(c, p, weeks);
  const firstLine = doc.split('\n')[1];
  const config = {
    tenant: { id: `${tenant.id}-${topic.id}`, name: `${tenant.name} · ${topic.label}`, country: tenant.country, languages: [rows[0]?.language ?? 'en-US'], business_hours: null },
    crm: { vendor: tenant.crm, evidence: null },
    persona: { company_line: topic.company, tone: 'warm' },
    intake: [{ key: 'first_name', readback: false }, { key: 'phone', readback: true }, { key: 'order_number', readback: true }, { key: 'need', readback: false }],
    intents: [
      { id: `${topic.id}_status`, description: `Existing customer asks about their ${topic.label.replace(' desk', '')}`, route: 'support', examples: c.examples.slice(0, 4), evidence: c.examples[0] },
      { id: 'talk_to_person', description: 'Caller wants a person', route: 'human', examples: ['I want to talk to a person.'], evidence: null },
    ],
    transfer_rules: [{ when: 'frustration', to: 'support' }],
    guardrails: ['no_delivery_promises'],
    kpis: { calls_per_month: { value: null, evidence: null }, containment_target: { value: null, evidence: null }, aht_s: { value: null, evidence: null }, csat_target: { value: null, evidence: null } },
    commercial: Object.fromEntries(['decision_maker', 'budget', 'timeline', 'champion', 'success_metric'].map((k) => [k, { status: 'missing', detail: null, evidence: null }])),
    open_questions: [`Read access to the ${c.needs.join(' and ')} for the agent.`, 'Shadow mode for 2 weeks before any live call is answered.'],
  };
  config.kpis.calls_per_month = { value: Math.round(c.calls * 4 / weeks), evidence: firstLine };
  config.commercial.success_metric = { status: 'partial', detail: `Fewer of the ${c.human_minutes} people-minutes per ${weeks} weeks`, evidence: `People spent ${c.human_minutes} minutes on them.` };
  const l = lint(config, doc);
  const files = l.ok ? compile(l.config, { generatedBy: 'post-live loop (deterministic)', notesName: `${weeks}-week call log` }) : null;
  const handoff = {
    from: `${tenant.id} agent 1`, to: config.tenant.id,
    when: { intent: c.intent, caller_mentions_any: c.terms, not_flagged: ['frustration', 'money', 'legal', 'injection'] },
    else: 'unchanged: transfer to the human queue',
    mode: 'shadow for 2 weeks: agent 2 drafts, people still answer; switch on per intent when its eval suite passes',
  };
  return { status: l.ok ? 'proposed' : 'blocked', candidate: c, ranked, patterns: p, evidence: doc, config: l.config, lint: { fixes: l.fixes, warnings: l.warnings, errors: l.errors }, files, handoff };
}

export function toMarkdown(r, weeks = 4) {
  const p = r.patterns; const pct = (x) => `${Math.round(x * 100)}%`;
  return [
    '# Post-live loop report · SYNTHETIC log', '',
    `> ${p.calls} synthetic calls over ${weeks} weeks, patterns planted on purpose. This proves the detector and the proposal, not a business result.`, '',
    `${p.contained} contained · ${p.planned_handoffs} planned handoffs to sales · **${p.handed} handed to people** · ${p.unclustered} not clustered`, '',
    '| Topic | Calls | Share of handoffs | People-minutes | Mean talk | Reason | Automatable | Needs |', '|---|---|---|---|---|---|---|---|',
    ...p.clusters.map((c) => `| ${c.terms.slice(0, 3).join(' · ')} | ${c.calls} | ${pct(c.share_of_handoffs)} | ${c.human_minutes} | ${c.mean_human_talk_s} s | ${c.transfer_reason} | ${c.automatable ? 'yes' : 'no'} | ${c.needs.join(', ') || '-'} |`), '',
    r.status === 'proposed' ? `## Proposal: ${r.config.tenant.name}` : '## No proposal', '',
    r.candidate ? `Largest automatable topic: **${r.candidate.calls} calls, ${r.candidate.human_minutes} people-minutes in ${weeks} weeks**. ${r.candidate.why}.` : '',
    '', 'Transfer edge from agent 1:', '', '```json', JSON.stringify(r.handoff, null, 2), '```', '',
    `Files built: ${r.files ? Object.keys(r.files).join(', ') : 'none'}. Eval seeds come from real caller lines of this topic.`,
    '', 'Containment of agent 2 is not estimated: it is measured in shadow mode first.', '',
  ].join('\n');
}
