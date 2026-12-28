// The code decides. The model's form is one input; guard flags and business rules have the last word.
// Every rule that fires is recorded in `fired`, so the UI and the evals can show why.
import { assertValid } from '../contracts.js';
import { toE164 } from '../phone.js';
import { groundFields, maskPII } from './guards.js';

export const CONFIDENCE_FLOOR = 0.6;

// A discarded call is lost for good. "Spam" from the model alone is not enough to drop it:
// a caller who asks for a call back, or says fewer than 8 words, goes to a person.
export const MIN_WORDS_TO_DISCARD = 8;
const CALL_BACK = /\b(call|ring|phone) (me|us) (back|again)|\bcall ?back\b|return my call|devuelv\w+ la llamada|ll[aá]m[ea](me|nme|rme)|\bme (llaman|llame[ns]?|liga|ligam|liguem?)\b|retorn\w+ (a |minha )?(liga|chamada)|lig(ue|a|ar) (de volta|para mim)/i;
export function safeToDiscard(transcript) {
  const said = transcript.segments.filter((s) => s.speaker === 'caller').map((s) => s.text).join(' ');
  if (CALL_BACK.test(said)) return { ok: false, why: 'the caller asks for a call back' };
  const words = (said.match(/[\p{L}\p{N}']+/gu) ?? []).length;
  if (words < MIN_WORDS_TO_DISCARD) return { ok: false, why: `only ${words} words from the caller` };
  return { ok: true };
}

const FOLLOW_UP = {
  sql: { channel: 'callback', due_in_hours: 2, owner_queue: 'sales', template_id: 'sql-callback' },
  mql: { channel: 'email', due_in_hours: 24, owner_queue: 'sales', template_id: 'mql-nurture' },
  support: { channel: 'callback', due_in_hours: 4, owner_queue: 'support', template_id: 'support-ack' },
  billing: { channel: 'callback', due_in_hours: 4, owner_queue: 'billing', template_id: 'billing-review' },
  review: { channel: 'callback', due_in_hours: 4, owner_queue: 'review', template_id: 'human-review' },
};

const EMPTY = { first_name: null, last_name: null, company: null, city: null };

/**
 * @param {object} p
 * @param {object} p.call        call object (contract: call)
 * @param {object} p.tenant      tenant config
 * @param {object} p.transcript  normalized transcript
 * @param {string[]} p.flags     from guards.screen()
 * @param {object} p.model       result of the qualifier ({ status, qualification? })
 */
export function decide({ call, tenant, transcript, flags, model }) {
  const fired = [];
  // 'sample' = a hand-written reference answer (showcase mode). Same rules, labelled differently everywhere.
  const q = ['ok', 'sample'].includes(model.status) ? model.qualification : null;
  let contact = EMPTY;
  if (q) {
    const g = groundFields(q.fields, transcript);
    contact = { first_name: g.fields.first_name, last_name: g.fields.last_name, company: g.fields.company, city: g.fields.city };
    if (g.dropped.length) fired.push(`grounding: dropped ${g.dropped.join(', ')} (not in transcript)`);
  }

  const base = { tenant_id: tenant.id, call_id: call.id, phone: toE164(call.raw_digits), contact };
  const out = (action, stage, queue, why) => {
    fired.push(why);
    const note = [
      `Inbound call ${call.id} · ${transcript.language}`,
      q ? `Intent: ${q.intent} · ready: ${q.ready_to_buy} · confidence ${q.confidence.toFixed(2)}` : `Model: ${model.status}`,
      q?.fields.need ? `Need: ${q.fields.need}` : null,
      `Decision: ${why}`,
    ].filter(Boolean).join('\n');
    const command = assertValid('crm-command', { ...base, action, stage, note: maskPII(note).text, follow_up: queue ? FOLLOW_UP[queue] : null });
    return { command, fired, needs_human: action === 'review_queue' };
  };

  // 1. Guards first: the model cannot talk its way past them.
  if (flags.includes('injection')) return out('review_queue', 'none', 'review', 'guard: instruction attempt in caller speech');
  // 2. No usable model output: safe fallback, a person decides.
  if (!q) return out('review_queue', 'none', 'review', `fallback: no model output (${model.status})`);
  if (q.confidence < CONFIDENCE_FLOOR) return out('review_queue', 'none', 'review', `rule: confidence ${q.confidence.toFixed(2)} < ${CONFIDENCE_FLOOR}`);
  // 3. Money and legal never get an automated answer.
  if (flags.includes('money') || q.intent === 'billing_question') return out('review_queue', 'customer', 'billing', 'rule: money or billing goes to billing');
  if (flags.includes('legal')) return out('review_queue', 'none', 'review', 'guard: legal question');
  if (q.intent === 'other') return out('review_queue', 'none', 'review', 'rule: intent other');
  if (q.intent === 'spam_or_wrong_number') {
    const check = safeToDiscard(transcript);
    if (!check.ok) return out('review_queue', 'none', 'review', `rule: read as spam, but ${check.why}`);
    return out('discard', 'none', null, 'rule: spam or wrong number');
  }
  // 4. Unhappy callers with a deal in progress: a person calls back fast.
  if (q.intent === 'existing_opportunity') {
    if (flags.includes('frustration') || q.sentiment === 'negative' || q.needs_human) return out('review_queue', 'sql', 'sql', 'rule: unhappy open opportunity');
    return out('upsert_lead', 'sql', 'sql', 'rule: open opportunity follow-up');
  }
  if (q.intent === 'support_request') return out('log_support_call', 'customer', 'support', 'rule: support request');
  // 5. New leads. Public inbound-qualification pattern: ready now = SQL; vague or later = MQL.
  if (q.needs_human || flags.includes('frustration')) return out('review_queue', 'mql', 'review', 'rule: model or guard asked for a human');
  if (q.ready_to_buy === 'yes') return out('upsert_lead', 'sql', 'sql', 'rule: ready to buy = SQL');
  return out('upsert_lead', 'mql', 'mql', `rule: ready_to_buy ${q.ready_to_buy} = MQL`);
}
