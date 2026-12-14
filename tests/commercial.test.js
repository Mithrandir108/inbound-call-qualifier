import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimate, billableFromDurations, inputsFromLog, peopleMinutes, PRICE_BOOK } from '../src/commercial/estimate.js';
import { maturity, parseTargetDate } from '../src/commercial/maturity.js';
import { dealSheet } from '../src/commercial/deal.mjs';

const cfg = (id) => JSON.parse(readFileSync(`agents/${id}/agent-config.json`, 'utf8'));
const today = new Date('2026-12-14');

test('price book carries its date, sources and the illustrative warning', () => {
  assert.equal(PRICE_BOOK.read_on, '2026-12-14');
  assert.equal(PRICE_BOOK.sources.length, 2);
  assert.match(PRICE_BOOK._notice, /illustrative/);
});

test('billing rules: decimal minutes, calls under 15 s are free', () => {
  assert.equal(billableFromDurations([66, 10, 14, 60]), 2.1); // 1.10 + 1.00, 2 calls under 15 s
});

test('estimate picks the cheapest plan after the free minutes', () => {
  const a = estimate({ calls_per_month: 1800, ai_share: 1, ai_minutes_per_call: 1 });
  assert.equal(a.billable_minutes, 1800); assert.equal(a.minutes_after_free, 1750);
  assert.equal(a.best.plan, '1,000-minute bundle'); assert.equal(a.mrr, 467.5); // 250 + 750 × 0.29
  const b = estimate({ calls_per_month: 100, ai_share: 1, ai_minutes_per_call: 1 });
  assert.equal(b.best.plan, 'Pay as you go'); assert.equal(b.mrr, 14.5);
});

test('estimate refuses to guess: every input is required', () => {
  assert.throws(() => estimate({ calls_per_month: 1800, ai_share: 1 }), /ai_minutes_per_call is required/);
  assert.throws(() => estimate({ calls_per_month: 1800, ai_share: 1.5, ai_minutes_per_call: 1 }), /share between 0 and 1/);
});

test('above the largest bundle the figure is flagged as a custom-pricing ceiling', () => {
  const e = estimate({ calls_per_month: 9000, ai_share: 1, ai_minutes_per_call: 2 });
  assert.equal(e.custom_pricing_zone, true); assert.match(e.note, /ceiling/);
});

test('people-minutes freed only with a containment figure given', () => {
  assert.equal(peopleMinutes({ calls_per_month: 1800, ai_share: 1, containment: null, human_aht_s: 240 }), null);
  assert.equal(peopleMinutes({ calls_per_month: 1800, ai_share: 1, containment: 0.5, human_aht_s: 240 }), 3600);
});

test('inputs measured on the synthetic log', () => {
  const rows = readFileSync('fixtures/live-log/nubia-solar-4w.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const i = inputsFromLog(rows);
  assert.equal(i.calls_in_log, 320); assert.ok(i.ai_minutes_per_call > 0); assert.ok(i.short_call_share < 0.05);
});

test('maturity: Alba is Commit, Logística Veloz is Explore with a single-thread risk', () => {
  const a = maturity(cfg('clinicas-alba'), { today });
  assert.equal(a.stage, 'Commit'); assert.equal(a.score, 9); assert.equal(a.weeks_to_target, 9);
  const v = maturity(cfg('logistica-veloz'), { today });
  assert.equal(v.stage, 'Explore');
  assert.ok(v.risks.some((r) => /Single-threaded/.test(r)));
  assert.equal(v.next_actions.length, 4);
});

test('maturity: a go-live date too close is a risk', () => {
  const c = cfg('clinicas-alba');
  const m = maturity(c, { today: new Date('2027-01-20') });
  assert.ok(m.risks.some((r) => /Go-live date in 3 weeks/.test(r)));
  assert.equal(parseTargetDate('Live before Feb 15', today).toISOString().slice(0, 10), '2027-02-15');
});

test('deal sheet: no AI minutes, no MRR; the what-if grid is labelled as such', () => {
  const d = dealSheet(cfg('clinicas-alba'), { aiShare: 1, today });
  assert.equal(d.estimate, null); assert.deepEqual(d.missing, ['ai_minutes_per_call']);
  assert.equal(d.what_if.length, 3);
  const g = dealSheet(cfg('clinicas-alba'), { aiShare: 1, aiMinutes: 2, today });
  assert.equal(g.estimate.best.plan, '3,500-minute bundle');
});
