// Code checks the generated config before anything is compiled.
// Fixes what policy says must always be there; drops what the notes cannot back; blocks what cannot be fixed.
import { validate } from '../contracts.js';

const norm = (s) => String(s ?? '').normalize('NFC').replace(/[“”«»"]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
export const MANDATORY_GUARDRAILS = ['no_money_promises', 'no_card_on_phone', 'confirm_before_write', 'injection_to_human', 'legal_to_human'];
const MANDATORY_TRANSFERS = [['caller_request', 'sales'], ['injection', 'review'], ['money', 'billing'], ['legal', 'review']];
// "Monday to Saturday" is a weekday: only "monday.com" or "monday CRM" names the vendor.
const VENDORS = { hubspot: /hubspot/i, salesforce: /salesforce/i, monday: /monday\.com|monday (crm|work ?os)/i };
const LANG_HINTS = { 'pt-BR': /portugu[eê]s|portuguese/i, 'es-MX': /spanish|español/i, 'en-US': /\benglish\b/i };
const NEGATION = /\b(nobody|no one|never|none|nadie|nunca|ningu[eé]m)\b/i;
// A language counts when a sentence mentions it without a negation ("Nobody calls us in English" does not).
const sentences = (t) => t.split(/(?<=[.!?])\s+|\n+/);
const mentions = (notes, re) => sentences(notes).some((x) => re.test(x) && !NEGATION.test(x));

export function lint(input, notes) {
  const v = validate('agent-config', input);
  if (!v.ok) return { ok: false, config: input, errors: v.errors, fixes: [], warnings: [] };
  const c = structuredClone(input); const fixes = []; const warnings = []; const errors = [];
  const N = norm(notes);
  const grounded = (q) => q != null && N.includes(norm(q));

  // 1. Every quote must be in the notes. A number or fact without its quote is dropped.
  for (const [k, f] of Object.entries(c.kpis)) {
    if (f.value != null && !grounded(f.evidence)) { fixes.push(`kpis.${k}: ${f.value} dropped, quote not found in notes`); c.kpis[k] = { value: null, evidence: null }; c.open_questions.push(`Confirm ${k.replace(/_/g, ' ')}.`); }
  }
  for (const [k, f] of Object.entries(c.commercial)) {
    if (f.status !== 'missing' && !grounded(f.evidence)) { fixes.push(`commercial.${k}: marked missing, quote not found in notes`); c.commercial[k] = { status: 'missing', detail: null, evidence: null }; }
  }
  for (const it of c.intents) if (it.evidence && !grounded(it.evidence)) { warnings.push(`intent ${it.id}: quote not found in notes`); it.evidence = null; }
  if (c.crm.evidence && !grounded(c.crm.evidence)) { warnings.push('crm: quote not found in notes'); c.crm.evidence = null; }

  // 2. Cross-checks the code can do on its own.
  const named = Object.entries(VENDORS).filter(([, re]) => re.test(notes)).map(([k]) => k);
  if (named.length === 1 && c.crm.vendor !== named[0]) { fixes.push(`crm.vendor: ${c.crm.vendor} → ${named[0]} (the only CRM named in the notes)`); c.crm.vendor = named[0]; }
  if (named.length > 1) warnings.push(`notes name ${named.length} CRMs: ${named.join(', ')}`);
  for (const [lang, re] of Object.entries(LANG_HINTS)) if (mentions(notes, re) && !c.tenant.languages.some((l) => l.slice(0, 2) === lang.slice(0, 2))) warnings.push(`notes mention ${lang} callers, not in languages`);

  // 3. Policy: always present, whatever the notes or the model said.
  for (const g of MANDATORY_GUARDRAILS) if (!c.guardrails.includes(g)) { c.guardrails.push(g); fixes.push(`guardrail added: ${g}`); }
  for (const [when, to] of MANDATORY_TRANSFERS) if (!c.transfer_rules.some((r) => r.when === when)) { c.transfer_rules.push({ when, to }); fixes.push(`transfer rule added: ${when} → ${to}`); }
  if (c.tenant.business_hours && !c.transfer_rules.some((r) => r.when === 'out_of_hours')) { c.transfer_rules.push({ when: 'out_of_hours', to: 'callback' }); fixes.push('transfer rule added: out_of_hours → callback'); }
  for (const f of c.intake) if (['phone', 'email'].includes(f.key) && !f.readback) { f.readback = true; fixes.push(`intake.${f.key}: readback on`); }
  if (!c.intake.some((f) => f.key === 'phone')) warnings.push('intake has no phone: callbacks rely on caller ID');

  // 4. Blocking.
  if (c.crm.vendor === 'none') errors.push('No CRM: nothing to write to. Decide the system of record first.');
  if (!c.intents.some((i) => i.route !== 'human')) errors.push('Every intent goes to a person: there is nothing for the agent to do.');
  c.open_questions = [...new Set(c.open_questions)].slice(0, 10);
  const recheck = validate('agent-config', c);
  if (!recheck.ok) errors.push(...recheck.errors);
  return { ok: errors.length === 0, config: c, errors, fixes, warnings };
}
