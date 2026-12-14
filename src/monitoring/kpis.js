// KPIs from the event log (call.processed) joined with call data and post-call surveys.
// Every figure here is computed on the FICTIONAL dataset. It shows the formulas and the wiring; it is no result.
//
// containment      = calls handled by the AI agent with no transfer to a person / calls handled by the AI agent
// AHT (talk time)  = mean(ended_at - answered_at), split AI-only vs transferred (public docs: duration includes ring time)
// CSAT             = mean survey score (1-5) and share of 4-5, with the response count
// automation rate  = calls written to the CRM without human review / processed calls
// pipeline MRR     = sum of the monthly plan price of each SQL created, per currency (plan from the dataset)

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const quantile = (xs, q) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

export const THRESHOLDS = { human_review_rate_max: 0.3, model_error_rate_max: 0.02, csat_min: 4.0 };

export function computeKpis({ events, calls, tenants }) {
  const processed = events.filter((e) => e.type === 'call.processed');
  const byId = new Map(calls.map((c) => [c.call.id, c]));
  const rows = processed.map((e) => ({ e, c: byId.get(e.call_id) })).filter((r) => r.c);

  const transferred = rows.filter((r) => r.c.meta.transferred_to_human);
  const talk = (r) => (r.c.call.answered_at ? r.c.call.ended_at - r.c.call.answered_at : 0);
  const surveys = rows.map((r) => r.c.meta.csat).filter((x) => x != null);
  const review = rows.filter((r) => r.e.action === 'review_queue');
  const written = rows.filter((r) => ['upsert_lead', 'log_support_call'].includes(r.e.action));
  const modelErrors = rows.filter((r) => ['model_error', 'invalid_output'].includes(r.e.model_status));

  const mrr = {};
  for (const r of rows.filter((x) => x.e.stage === 'sql' && x.e.action === 'upsert_lead')) {
    const t = tenants.find((x) => x.id === r.e.tenant);
    const plan = r.c.expected.plan_hint;
    if (!plan || t.plans[plan] == null) continue;
    mrr[t.currency] = (mrr[t.currency] ?? 0) + t.plans[plan];
  }

  const k = {
    dataset: 'FICTIONAL',
    calls: rows.length,
    containment: rows.length ? 1 - transferred.length / rows.length : null,
    aht_s: { all: mean(rows.map(talk)), ai_only: mean(rows.filter((r) => !r.c.meta.transferred_to_human).map(talk)), transferred: mean(transferred.map(talk)) },
    csat: { mean: mean(surveys), top2_share: surveys.length ? surveys.filter((x) => x >= 4).length / surveys.length : null, responses: surveys.length },
    automation_rate: rows.length ? written.length / rows.length : null,
    human_review_rate: rows.length ? review.length / rows.length : null,
    model_status: Object.fromEntries([...new Set(rows.map((r) => r.e.model_status))].map((s) => [s, rows.filter((r) => r.e.model_status === s).length])),
    sql_created: rows.filter((r) => r.e.stage === 'sql' && r.e.action === 'upsert_lead').length,
    pipeline_mrr: mrr,
    by_crm: Object.fromEntries(['hubspot', 'salesforce', 'monday'].map((v) => [v, rows.filter((r) => r.e.crm === v).length])),
    pipeline_ms_p95: quantile(processed.map((e) => e.ms ?? 0), 0.95),
  };
  k.alerts = [
    k.human_review_rate > THRESHOLDS.human_review_rate_max && `human review rate ${(k.human_review_rate * 100).toFixed(0)}% > ${THRESHOLDS.human_review_rate_max * 100}%`,
    rows.length && modelErrors.length / rows.length > THRESHOLDS.model_error_rate_max && `model error rate above ${THRESHOLDS.model_error_rate_max * 100}%`,
    k.csat.mean != null && k.csat.mean < THRESHOLDS.csat_min && `CSAT ${k.csat.mean.toFixed(2)} < ${THRESHOLDS.csat_min}`,
  ].filter(Boolean);
  return k;
}
