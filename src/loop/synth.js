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
  [0.40, 'new_lead', 'contained', null, null, [70, 150], [4, 5], ['Quiero cotizar paneles para mi casa.', 'Estoy viendo opciones de paneles solares, ¿qué precio tienen?', '¿Instalan en Querétaro? Quiero información.', 'Me interesa un sistema solar para mi negocio.']],
  [0.15, 'new_lead', 'transferred', 'planned_sql', 'sales', [120, 200], [4, 5], ['Ya lo decidí, quiero instalar este mes.', 'Tenemos el presupuesto aprobado, ¿cuándo pueden venir?', 'Quiero firmar ya, pásame con un asesor.']],
  [0.22, 'support_request', 'transferred', 'caller_request', 'support', [240, 420], [2, 4], ['¿Cuándo vienen a instalar? Ya pagué el anticipo.', 'Quiero cambiar la fecha de instalación, no estaré ese día.', 'Me dijeron que instalaban el martes y nadie ha llamado para confirmar la fecha de instalación.', '¿Ya tienen fecha de instalación para mi pedido?', 'Necesito reprogramar la visita de instalación.', '¿A qué hora llega el técnico para la instalación?']],
  [0.09, 'support_request', 'transferred', 'caller_request', 'support', [300, 540], [3, 4], ['El inversor marca un error rojo.', 'La app no muestra la producción de los paneles desde ayer.', 'El inversor se apaga solo en la tarde.']],
  [0.07, 'billing_question', 'review', 'money', 'billing', [180, 300], [2, 3], ['Me cobraron dos veces la mensualidad.', 'Quiero que me devuelvan el anticipo.', 'La factura salió con el RFC equivocado.']],
  [0.04, 'existing_opportunity', 'transferred', 'frustration', 'sales', [200, 360], [1, 3], ['Nadie me ha llamado en dos semanas, estoy harto.', 'Si no me atienden hoy me voy con otra empresa.']],
  [0.03, 'spam_or_wrong_number', 'contained', null, null, [10, 25], [null, null], ['¿Es la pizzería?', 'Perdón, me equivoqué de número.']],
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
      language: 'es-MX', intent, outcome, transfer_reason: reason, queue,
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
