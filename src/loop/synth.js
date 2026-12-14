#!/usr/bin/env node
// SYNTHETIC call log for the post-live loop: 4 weeks of agent 1 at Nubia Solar (fictional).
// Patterns are planted on purpose so the detector can be tested. Seeded: same file every run.
import { writeFileSync } from 'node:fs';

let seed = 20261214;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (a, b) => Math.round(a + rnd() * (b - a));

// [share, intent, outcome, transfer_reason, queue, talk seconds range, csat range, caller lines]
const MIX = [
  [0.40, 'new_lead', 'contained', null, null, [70, 150], [4, 5], ['I want a quote for solar panels for my house.', 'I am looking at solar options, what do panels cost?', 'Do you install in Querétaro? I would like some information.', 'I am interested in a solar system for my business.']],
  [0.15, 'new_lead', 'transferred', 'planned_sql', 'sales', [120, 200], [4, 5], ['I have decided, I want to install this month.', 'Our budget is approved, when can you come?', 'I want to sign now, put me through to an advisor.']],
  [0.22, 'support_request', 'transferred', 'caller_request', 'support', [240, 420], [2, 4], ['When are you coming to install? I already paid the deposit.', 'I need to change my installation date, I will not be home that day.', 'You said the installation was on Tuesday and nobody called to confirm the installation date.', 'Do you have an installation date for my order yet?', 'I need to reschedule the installation visit.', 'What time does the technician arrive for the installation?']],
  [0.09, 'support_request', 'transferred', 'caller_request', 'support', [300, 540], [3, 4], ['The inverter shows a red error.', 'The monitoring app has not shown the panel production since yesterday.', 'The inverter switches itself off in the afternoon.']],
  [0.07, 'billing_question', 'review', 'money', 'billing', [180, 300], [2, 3], ['I was charged twice for the monthly fee.', 'I want my deposit back.', 'The invoice has the wrong tax ID.']],
  [0.04, 'existing_opportunity', 'transferred', 'frustration', 'sales', [200, 360], [1, 3], ['Nobody has called me back in two weeks, I am fed up.', 'If nobody helps me today I will go with another company.']],
  [0.03, 'spam_or_wrong_number', 'contained', null, null, [10, 25], [null, null], ['Is this the pizza place?', 'Sorry, wrong number.']],
];

export function synth({ calls = 320, start = Date.UTC(2026, 10, 16, 15) } = {}) {
  const out = []; let id = 990000;
  for (let i = 0; i < calls; i++) {
    let r = rnd(); let row = MIX[MIX.length - 1];
    for (const m of MIX) { if (r < m[0]) { row = m; break; } r -= m[0]; }
    const [, intent, outcome, reason, queue, talk, csat, lines] = row;
    const ai_s = outcome === 'contained' ? between(...talk) : between(40, 90);
    out.push({
      call_id: ++id,
      at: new Date(start + i * (28 * 86400e3 / calls)).toISOString(),
      language: 'en-US', intent, outcome, transfer_reason: reason, queue,
      ai_talk_s: ai_s,
      human_talk_s: outcome === 'contained' ? 0 : between(...talk),
      csat: csat[0] == null || rnd() < 0.55 ? null : between(...csat),
      caller_lines: [pick(lines)],
    });
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = synth();
  writeFileSync('fixtures/live-log/nubia-solar-4w.jsonl', rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log(`${rows.length} SYNTHETIC calls written`);
}
