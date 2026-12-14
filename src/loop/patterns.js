// Post-live loop: read the calls, find what the agent hands to people, rank it, propose agent 2.
// Deterministic: word stems, lift against contained calls, greedy clusters. A Claude step could name
// the clusters better; it is optional and pending in showcase mode.

const STOP = new Set('para porque como cuando donde quiero tengo tiene están estoy desde nadie llamado ya que con los las del una uno por favor pero este esta ese esa hoy ayer solo sola aqui alli mis tus sus nos les muy mas más the and for with you your have has did not was are this that what when where time been since they them someone about would could there their will just want need still yesterday today please already does from home some into only than then were said like'.split(' '));
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const stems = (text) => [...new Set(fold(text).replace(/[^a-z0-9ñ ]/g, ' ').split(/\s+/).filter((t) => t.length >= 4 && !STOP.has(t)).map((t) => t.slice(0, 6)))];

// What each topic needs to be automated. Edited per domain by the FDE.
export const SYSTEM_HINTS = {
  instal: 'installation calendar (field service)', fecha: 'installation calendar (field service)', visita: 'installation calendar (field service)', tecnic: 'installation calendar (field service)', reprog: 'installation calendar (field service)',
  resche: 'installation calendar (field service)', visit: 'installation calendar (field service)', techni: 'installation calendar (field service)',
  invers: 'monitoring platform (inverter status)', invert: 'monitoring platform (inverter status)', produc: 'monitoring platform (inverter status)', monito: 'monitoring platform (inverter status)',
  factur: 'billing system', cobrar: 'billing system', antici: 'billing system', invoic: 'billing system', charge: 'billing system', deposi: 'billing system',
};
const HUMAN_ONLY = new Set(['money', 'legal', 'frustration', 'injection']);

export function findPatterns(rows, { minCalls = 8, minLift = 2 } = {}) {
  const handed = rows.filter((r) => r.outcome !== 'contained' && r.transfer_reason !== 'planned_sql');
  const contained = rows.filter((r) => r.outcome === 'contained');
  const count = (set) => { const m = new Map(); for (const r of set) for (const s of stems(r.caller_lines.join(' '))) m.set(s, (m.get(s) ?? 0) + 1); return m; };
  const inHanded = count(handed); const inContained = count(contained);
  const distinctive = [...inHanded].map(([s, n]) => ({ stem: s, n, lift: (n / handed.length) / (((inContained.get(s) ?? 0) + 1) / (contained.length + 1)) }))
    .filter((x) => x.n >= minCalls && x.lift >= minLift).sort((a, b) => b.n - a.n);

  const assigned = new Set(); const clusters = [];
  for (const d of distinctive) {
    const members = handed.filter((r) => !assigned.has(r.call_id) && stems(r.caller_lines.join(' ')).includes(d.stem));
    if (members.length < minCalls) continue;
    members.forEach((r) => assigned.add(r.call_id));
    clusters.push(summarize(d.stem, members, rows.length, handed.length));
  }
  // Clusters that need the same system are one topic for an agent (inverter error + app shows no production).
  const merged = [];
  for (const c of clusters) {
    const twin = merged.find((m) => m.automatable === c.automatable && m.needs.length && m.needs.join() === c.needs.join());
    if (!twin) { merged.push(c); continue; }
    Object.assign(twin, summarize(twin.key, [...twin._members, ...c._members], rows.length, handed.length), { merged: [...(twin.merged ?? [twin.key]), c.key] });
  }
  clusters.length = 0; clusters.push(...merged);
  const rest = handed.filter((r) => !assigned.has(r.call_id));
  return { calls: rows.length, handed: handed.length, contained: contained.length, planned_handoffs: rows.filter((r) => r.transfer_reason === 'planned_sql').length, distinctive, clusters, unclustered: rest.length };
}

function top(arr) { const m = new Map(); for (const x of arr) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; }
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function summarize(stem, members, total, handedTotal) {
  const reason = top(members.map((r) => r.transfer_reason));
  const co = new Map();
  for (const r of members) for (const s of stems(r.caller_lines.join(' '))) if (s !== stem) co.set(s, (co.get(s) ?? 0) + 1);
  const terms = [stem, ...[...co].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([s]) => s)];
  const systems = [...new Set(terms.map((t) => SYSTEM_HINTS[t]).filter(Boolean))];
  const automatable = !HUMAN_ONLY.has(reason);
  const humanMin = members.reduce((a, r) => a + r.human_talk_s, 0) / 60;
  return {
    _members: members,
    key: stem, terms, calls: members.length, share_of_calls: members.length / total, share_of_handoffs: members.length / handedTotal,
    intent: top(members.map((r) => r.intent)), transfer_reason: reason, queue: top(members.map((r) => r.queue)),
    human_minutes: Math.round(humanMin), mean_human_talk_s: Math.round(mean(members.map((r) => r.human_talk_s))),
    csat: mean(members.map((r) => r.csat).filter((x) => x != null)),
    examples: [...new Set(members.flatMap((r) => r.caller_lines))].slice(0, 6),
    automatable, why: automatable ? `Handed over because callers asked (${reason}); needs ${systems.join(', ') || 'a data source'}` : `${reason}: stays with people by policy`,
    needs: systems,
  };
}

/** Ranks automatable clusters by human minutes they cost. */
export function rankCandidates(p) {
  return p.clusters.filter((c) => c.automatable).sort((a, b) => b.human_minutes - a.human_minutes);
}
