// Turn-taking policy for a live call. Events come with timestamps (ms). Output: the state timeline.
// States: listening · thinking · speaking · transferring · ended.
import { BACKCHANNEL, fold, lang2 } from './lexicon.js';

export const POLICY = {
  bargeInMinMs: 300,     // caller speech shorter than this, or a backchannel word, does not stop the agent
  silenceRepromptMs: 6000,
  maxReprompts: 2,       // then the agent closes politely and books a callback
  maxSentences: 2,       // per agent turn, voice channel
};

const REPROMPT = { es: '¿Sigue ahí?', pt: 'Você ainda está aí?', en: 'Are you still there?' };
const CLOSE = { es: 'No le escucho bien. Le devolvemos la llamada en breve. Gracias.', pt: 'Não estou ouvindo bem. Vamos retornar a ligação em breve. Obrigado.', en: "I can't hear you well. We'll call you back shortly. Thank you." };

/** Voice shaping: no markdown, no lists, at most 2 sentences. */
export function shapeUtterance(text, max = POLICY.maxSentences) {
  const clean = text.replace(/[*_#`>]/g, '').replace(/^\s*[-•]\s*/gm, '').replace(/\s*\n+\s*/g, ' ').trim();
  const sentences = clean.match(/[^.!?¿¡]*[¿¡]?[^.!?]*[.!?]+|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [clean];
  return sentences.slice(0, max).join(' ');
}

export function createTurnManager({ lang = 'es', policy = POLICY } = {}) {
  const l = lang2(lang);
  let state = 'listening'; let speaking = null; let lastCallerAt = 0; let reprompts = 0;
  const timeline = [];
  const mark = (t, type, detail = {}) => { timeline.push({ t, state, type, ...detail }); };
  const set = (t, next, why) => { if (next !== state) { state = next; mark(t, 'state', { why }); } };

  return {
    get state() { return state; },
    timeline,
    /** Agent starts a line that lasts durationMs. */
    say(t, text, durationMs, meta = {}) {
      const shaped = shapeUtterance(text);
      speaking = { text: shaped, from: t, to: t + durationMs, meta };
      set(t, 'speaking', 'agent turn');
      mark(t, 'agent_say', { text: shaped, ...meta });
      return shaped;
    },
    /** Caller speech segment (from ASR). Returns { interrupted, ignored }. */
    caller(t, text, durationMs) {
      lastCallerAt = t + durationMs; reprompts = 0;
      if (speaking && t < speaking.to) {
        const backchannel = BACKCHANNEL[l].test(fold(text));
        if (backchannel || durationMs < policy.bargeInMinMs) {
          mark(t, 'backchannel', { text });
          return { interrupted: false, ignored: true };
        }
        const heard = (t - speaking.from) / (speaking.to - speaking.from);
        mark(t, 'barge_in', { text, cut_at: Math.round(heard * 100) / 100, was: speaking.meta.kind ?? 'line' });
        const wasReadback = speaking.meta.kind === 'readback';
        speaking = null;
        set(t, 'listening', 'caller interrupted');
        mark(t, 'caller', { text });
        set(t + durationMs, 'thinking', 'caller finished');
        return { interrupted: true, ignored: false, readbackUnconfirmed: wasReadback };
      }
      speaking = null;
      set(t, 'listening', 'caller turn');
      mark(t, 'caller', { text });
      set(t + durationMs, 'thinking', 'caller finished');
      return { interrupted: false, ignored: false };
    },
    agentDone(t) { if (speaking && t >= speaking.to) { speaking = null; set(t, 'listening', 'agent finished'); } },
    /** Called on a clock tick while listening. Returns a line to say, or null. */
    tick(t) {
      if (state !== 'listening' || t - lastCallerAt < policy.silenceRepromptMs) return null;
      lastCallerAt = t;
      if (reprompts >= policy.maxReprompts) { set(t, 'ended', 'silence'); mark(t, 'close', { text: CLOSE[l], action: 'book_callback' }); return { close: true, text: CLOSE[l] }; }
      reprompts += 1;
      mark(t, 'reprompt', { n: reprompts });
      return { close: false, text: REPROMPT[l] };
    },
    transfer(t, why) { set(t, 'transferring', why); },
  };
}
