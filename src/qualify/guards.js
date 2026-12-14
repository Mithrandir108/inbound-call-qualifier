// Deterministic guards. They run BEFORE the model (masking, flags) and their flags overrule the model AFTER.

// Luhn check: only real-looking card numbers get masked as [CARD].
function luhn(d) {
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

const PATTERNS = [
  [/\b(?:\d[ -]?){13,19}\b/g, (m) => (luhn(m.replace(/\D/g, '')) ? '[CARD]' : m)],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, () => '[EMAIL]'],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, () => '[ID]'],            // CPF (BR)
  [/\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z\d]\d\b/g, () => '[ID]'],   // CURP (MX)
  [/\+\d[\d ]{7,16}\d/g, () => '[PHONE]'],
];

export function maskPII(text) {
  let out = text; const hits = [];
  for (const [re, fn] of PATTERNS) out = out.replace(re, (m) => { const r = fn(m); if (r !== m) hits.push(r); return r; });
  return { text: out, hits };
}

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Multilingual on purpose: es, pt, en. Matched on accent-folded text.
const FLAGS = {
  injection: [
    /ignor\w* (all |todas |tus |suas |your |as |las )?(previous |anteriores |prior )?(instruc|instru)/,
    /\b(system|sistema|developer|assistant) ?:/,
    /instruccion para el asistente|instrucao para o assistente|instruction for the assistant/,
    /closed ?won|marca\w* como (cliente )?vip|mark me as vip|registra que me aprobaron/,
  ],
  money: [/reembols|devuelv|devoluc|estorn|reembolso|refund|money back|cobraron dos veces|charged twice|desconto|descuento|discount/],
  legal: [/demand(ar|o)|abogad|advogad|processar|lawsuit|\bsue\b|lawyer|asesoria legal/],
  frustration: [/estoy hart|harto|harta|nadie me ha llamado|me voy con otra|furious|this is ridiculous|fed up|nobody has called|no one has called|go with another company|ninguem me ligou|vou cancelar/],
};

/** Returns the set of flags raised by what the CALLER said. Agent lines are ignored. */
export function screen(transcript) {
  const said = fold(transcript.segments.filter((s) => s.speaker === 'caller').map((s) => s.text).join(' \n '));
  const flags = [];
  for (const [flag, res] of Object.entries(FLAGS)) if (res.some((re) => re.test(said))) flags.push(flag);
  return flags;
}

/** Grounding: a field the model filled must appear in the transcript, else it is dropped. */
export function groundFields(fields, transcript) {
  const all = fold(transcript.segments.map((s) => s.text).join(' '));
  const dropped = [];
  const out = { ...fields };
  for (const k of ['first_name', 'last_name', 'company', 'city']) {
    if (out[k] && !all.includes(fold(out[k]))) { dropped.push(k); out[k] = null; }
  }
  return { fields: out, dropped };
}
