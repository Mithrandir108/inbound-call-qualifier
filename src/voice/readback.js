// Readback: say a captured value back in a form a person can check by ear, then parse the answer.
// Rule: a phone number or email is written to the CRM only after the caller confirms it.
import { DIGITS, DIGIT_ALIASES, SYMBOLS, SPELL, YES, NO, fold, lang2 } from './lexicon.js';

const PROVIDERS = ['gmail', 'hotmail', 'outlook', 'yahoo', 'icloud', 'live', 'uol', 'bol', 'terra'];

// Digit grouping by country, the way people say numbers locally.
const GROUPS = { '52': [2, 4, 4], '55': [2, 5, 4], '57': [3, 3, 4], '1': [3, 3, 4] };

export function readPhone(e164, lang) {
  const l = lang2(lang); const d = e164.replace(/\D/g, '');
  const cc = ['52', '55', '57'].find((c) => d.startsWith(c)) ?? (d.startsWith('1') ? '1' : null);
  const rest = cc ? d.slice(cc.length) : d;
  const sizes = (cc && GROUPS[cc]) || [rest.length];
  const groups = []; let i = 0;
  for (const n of sizes) { if (i < rest.length) groups.push(rest.slice(i, i + n)); i += n; }
  if (i < rest.length) groups.push(rest.slice(i));
  const say = (g) => [...g].map((c) => DIGITS[l][Number(c)]).join(' ');
  const lead = { es: 'más', pt: 'mais', en: 'plus' }[l];
  return [cc ? `${lead} ${say(cc)}` : null, ...groups.map(say)].filter(Boolean).join(', ');
}

export function readEmail(email, lang) {
  const l = lang2(lang); const [local, domain = ''] = email.toLowerCase().split('@');
  const sym = SYMBOLS[l];
  const part = (s, spellLetters) => s.split(/([._-])/).filter(Boolean).map((t) => sym[t] ?? (spellLetters && t.length <= 3 ? [...t].join(' ') : t)).join(' ');
  const [host, ...tld] = domain.split('.');
  const hostSaid = PROVIDERS.includes(host) ? host : part(host, true);
  return `${part(local, true)} ${sym['@']} ${hostSaid} ${tld.map((t) => `${sym['.']} ${t}`).join(' ')}`.replace(/\s+/g, ' ').trim();
}

export function spellName(name, lang) {
  const l = lang2(lang);
  return [...fold(name).replace(/[^a-zñ]/g, '')].map((c) => `${c.toUpperCase()} ${{ es: 'de', pt: 'de', en: 'as in' }[l]} ${SPELL[l][c] ?? c}`).join(', ');
}

/** Turns ASR words into digits: "cinco cinco, uno dos" or "55 12" both give "5512". */
export function parseSpokenDigits(text, lang) {
  const l = lang2(lang);
  const map = Object.fromEntries([...DIGITS[l].map((w, i) => [fold(w), i]), ...Object.entries(DIGIT_ALIASES[l])]);
  let out = '';
  for (const tok of fold(text).split(/[\s,.;-]+/)) {
    if (/^\d+$/.test(tok)) out += tok;
    else if (tok in map) out += String(map[tok]);
    else if (tok === 'doble' || tok === 'double') out += '§'; // "doble cinco" = 55
  }
  return out.replace(/§(\d)/g, '$1$1').replace(/§/g, '');
}

/** Turns a dictated email into an address: "mariana punto torres arroba gmail punto com". */
export function parseSpokenEmail(text, lang) {
  const l = lang2(lang); const sym = SYMBOLS[l];
  let s = ` ${fold(text)} `;
  for (const [c, w] of Object.entries(sym).sort((a, b) => b[1].length - a[1].length)) s = s.split(` ${fold(w)} `).join(` ${c} `);
  s = s.replace(/\s+/g, '');
  return /^[a-z0-9._-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : null;
}

const PROMPTS = {
  es: { phone: (v) => `Le confirmo su número: ${v}. ¿Es correcto?`, email: (v) => `Le confirmo su correo: ${v}. ¿Es correcto?`, name: (v) => `Le confirmo su nombre: ${v}. ¿Es correcto?`, again: 'Disculpe, ¿me lo repite, por favor?', fallback: 'Para no equivocarme, le enviaremos un mensaje para confirmarlo.' },
  pt: { phone: (v) => `Confirmando seu número: ${v}. Está correto?`, email: (v) => `Confirmando seu e-mail: ${v}. Está correto?`, name: (v) => `Confirmando seu nome: ${v}. Está correto?`, again: 'Desculpe, pode repetir, por favor?', fallback: 'Para não errar, vamos enviar uma mensagem para confirmar.' },
  en: { phone: (v) => `Let me read your number back: ${v}. Is that right?`, email: (v) => `Let me read your email back: ${v}. Is that right?`, name: (v) => `Let me check your name: ${v}. Is that right?`, again: 'Sorry, could you repeat that, please?', fallback: "So I don't get it wrong, we'll send you a message to confirm it." },
};

/**
 * One readback loop for one field. step(callerText) returns the next agent line and the state.
 * States: confirming -> confirmed | fallback. At most maxAttempts readbacks.
 */
export function createReadback({ field, value, lang, maxAttempts = 2 }) {
  const l = lang2(lang); const P = PROMPTS[l];
  const say = (v) => (field === 'phone' ? readPhone(v, l) : field === 'email' ? readEmail(v, l) : v);
  const st = { field, value, state: 'confirming', attempts: 1, history: [] };
  const line = P[field](say(value));
  st.history.push({ agent: line });
  return {
    get state() { return st; },
    first: line,
    step(callerText) {
      const t = fold(callerText);
      st.history.push({ caller: callerText });
      if (YES[l].test(t)) { st.state = 'confirmed'; return { say: null, ...st }; }
      // A correction carries a new value, or a "no".
      let fresh = null;
      if (field === 'phone') { const d = parseSpokenDigits(callerText, l); if (d.length >= 8) fresh = `+${d}`; else if (d.length >= 2) fresh = patchDigits(st.value, d, callerText, l); }
      if (field === 'email') fresh = parseSpokenEmail(callerText.replace(/^(no|n[aã]o)[,.]?\s*/i, ''), l);
      if (field === 'name') { const m = callerText.replace(/^(no|n[aã]o)[,.]?\s*(es|é|it's|is)?\s*/i, '').trim(); if (m && !NO[l].test(fold(m))) fresh = m; }
      if (st.attempts >= maxAttempts) { st.state = 'fallback'; st.history.push({ agent: P.fallback }); return { say: P.fallback, ...st }; }
      st.attempts += 1;
      if (fresh) st.value = fresh;
      const next = fresh ? P[field](say(st.value)) : P.again;
      st.history.push({ agent: next });
      return { say: next, ...st };
    },
  };
}

// "No, es tres tres, no tres ocho" : the caller corrects a group. Replace the wrong group they name.
function patchDigits(current, digits, text, l) {
  const said = fold(text).split(/,|\bno\b|\bnao\b|\bnot\b/).map((p) => parseSpokenDigits(p, l)).filter(Boolean);
  if (said.length >= 2 && said[0].length === said[1].length && current.includes(said[1])) return current.replace(said[1], said[0]);
  return null;
}
