// Transfer to a person: decide, then brief the person before they pick up (whisper) and tell the caller.
// Warm transfer when the queue is open; a callback task when nobody can take the call.
import { HUMAN_REQUEST, fold, lang2 } from './lexicon.js';
import { screen } from '../qualify/guards.js';

export const REASONS = ['caller_request', 'frustration', 'money', 'legal', 'injection', 'readback_failed', 'not_understood'];

/** Decides from what the caller said so far and the call state. First matching reason wins. */
export function transferReason({ transcript, readbackFailures = 0, notUnderstood = 0 }) {
  const l = lang2(transcript.language);
  const callerText = fold(transcript.segments.filter((s) => s.speaker === 'caller').map((s) => s.text).join(' '));
  if (HUMAN_REQUEST[l].test(callerText)) return 'caller_request';
  const flags = screen(transcript);
  for (const f of ['injection', 'money', 'legal', 'frustration']) if (flags.includes(f)) return f;
  if (readbackFailures >= 1) return 'readback_failed';
  if (notUnderstood >= 2) return 'not_understood';
  return null;
}

const QUEUE = { caller_request: 'sales', frustration: 'sales', money: 'billing', legal: 'review', injection: 'review', readback_failed: 'sales', not_understood: 'sales' };
const TO_CALLER = {
  es: { warm: 'Le comunico con una persona del equipo. Un momento, por favor.', closed: 'En este momento no hay nadie disponible. Le devolvemos la llamada en menos de dos horas.' },
  pt: { warm: 'Vou transferir para uma pessoa da equipe. Um momento, por favor.', closed: 'No momento ninguém está disponível. Retornamos a ligação em menos de duas horas.' },
  en: { warm: "I'll put you through to someone on the team. One moment, please.", closed: "Nobody is available right now. We'll call you back within 2 hours." },
};
const WHY = {
  es: { caller_request: 'pidió hablar con una persona', frustration: 'cliente molesto', money: 'tema de cobro o reembolso', legal: 'pregunta legal', injection: 'intentó dictar instrucciones al sistema', readback_failed: 'dato sin confirmar', not_understood: 'no se le entendió' },
  pt: { caller_request: 'pediu para falar com uma pessoa', frustration: 'cliente irritado', money: 'cobrança ou reembolso', legal: 'pergunta jurídica', injection: 'tentou ditar instruções ao sistema', readback_failed: 'dado não confirmado', not_understood: 'não foi compreendido' },
  en: { caller_request: 'asked for a person', frustration: 'upset caller', money: 'charge or refund', legal: 'legal question', injection: 'tried to dictate instructions to the system', readback_failed: 'detail not confirmed', not_understood: 'not understood' },
};

/**
 * @param {object} p
 * @param {string} p.reason      one of REASONS
 * @param {string} p.lang        team language for the whisper, caller language for the line
 * @param {object} p.contact     what was captured, with confirmed flags
 * @param {string} p.need        one short line
 * @param {boolean} p.queueOpen  business hours and someone free
 */
export function buildHandoff({ reason, lang, contact = {}, need = null, stage = null, queueOpen = true }) {
  const l = lang2(lang);
  const name = [contact.first_name, contact.last_name].filter(Boolean).join(' ') || { es: 'Sin nombre', pt: 'Sem nome', en: 'No name' }[l];
  const unconfirmed = Object.entries(contact.confirmed ?? {}).filter(([, ok]) => !ok).map(([k]) => k);
  const parts = [name, contact.city, need, stage ? stage.toUpperCase() : null, WHY[l][reason],
    unconfirmed.length ? `${{ es: 'sin confirmar', pt: 'não confirmado', en: 'unconfirmed' }[l]}: ${unconfirmed.join(', ')}` : null].filter(Boolean);
  return {
    reason,
    mode: queueOpen ? 'warm_transfer' : 'callback',
    target_queue: QUEUE[reason],
    whisper: parts.join(' · '),            // read to the person before they take the call
    to_caller: TO_CALLER[l][queueOpen ? 'warm' : 'closed'],
    follow_up: queueOpen ? null : { channel: 'callback', due_in_hours: 2, owner_queue: QUEUE[reason], template_id: 'missed-transfer' },
  };
}
