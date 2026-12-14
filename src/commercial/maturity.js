// Deal maturity from the discovery facts. Rules, no model: each fact is confirmed, partial or missing,
// with the quote that backs it (milestone 11 lint drops facts without a quote).

const CORE = ['decision_maker', 'budget', 'timeline'];
const LABEL = { decision_maker: 'Decision maker', budget: 'Budget', timeline: 'Timeline', champion: 'Champion', success_metric: 'Success metric' };
const NEXT = {
  decision_maker: 'Ask who signs and what they need to see. Offer a 20-minute call with them before the pilot plan.',
  budget: 'Share the minute estimate and ask for the budget range and who owns it.',
  timeline: 'Ask for the date that matters to them (season, launch, contract end) and work back to a go-live date.',
  champion: 'Find the person who feels the pain daily; give them the pilot dashboard to own.',
  success_metric: 'Agree 1 number and its baseline before the pilot (e.g. abandoned calls, people-minutes on 1 topic).',
};
const SCORE = { confirmed: 2, partial: 1, missing: 0 };
const MONTHS = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11, jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** "Live before Feb 15" -> next occurrence of that date after today. */
export function parseTargetDate(text, today) {
  const m = String(text ?? '').toLowerCase().match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\w*\.?\s+(\d{1,2})\b/);
  if (!m) return null;
  const month = MONTHS[m[1]]; const day = Number(m[2]);
  let d = new Date(Date.UTC(today.getUTCFullYear(), month, day));
  if (d < today) d = new Date(Date.UTC(today.getUTCFullYear() + 1, month, day));
  return d;
}

/**
 * @param {object} config   agent config (milestone 11), after lint
 * @param {Date} today
 * @param {number} buildWeeks  weeks from signature to go-live in the delivery plan (input, default 4: prototype in days, production in 4 to 6 weeks)
 */
export function maturity(config, { today = new Date(), buildWeeks = 4 } = {}) {
  const f = config.commercial;
  const facts = Object.entries(LABEL).map(([k, label]) => ({ key: k, label, status: f[k].status, detail: f[k].detail, evidence: f[k].evidence, next: f[k].status === 'confirmed' ? null : NEXT[k] }));
  const score = facts.reduce((a, x) => a + SCORE[x.status], 0);
  const core = CORE.map((k) => f[k].status);
  const stage = core.every((s) => s === 'confirmed') && f.success_metric.status !== 'missing' ? 'Commit'
    : core.filter((s) => s !== 'missing').length >= 2 ? 'Qualify' : 'Explore';

  const risks = [];
  const target = f.timeline.status !== 'missing' ? parseTargetDate(`${f.timeline.detail} ${f.timeline.evidence}`, today) : null;
  let weeks = null;
  if (target) {
    weeks = Math.floor((target - today) / (7 * 86400e3));
    if (weeks < buildWeeks + 2) risks.push(`Go-live date in ${weeks} weeks: under ${buildWeeks} build weeks + 2 weeks of pilot.`);
  }
  if (config.open_questions.some((q) => /api|access|object|read/i.test(q))) risks.push('Data access is still an open question: it gates the first test call.');
  if (config.kpis.calls_per_month.value == null) risks.push('Call volume unknown: no minute estimate possible yet.');
  if (f.decision_maker.status !== 'confirmed' && f.champion.status === 'confirmed') risks.push('Single-threaded through the champion: the signer has not been met.');

  return { tenant: config.tenant.name, stage, score, max: facts.length * 2, facts, risks, weeks_to_target: weeks, next_actions: facts.filter((x) => x.next).map((x) => `${x.label}: ${x.next}`) };
}
