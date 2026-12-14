// Runs a scripted live call through the voice layer: turn-taking, readback loops, handoff.
// The script holds what the caller says (as ASR text) and when. Agent lines for readback and handoff
// come from the modules, so the test checks the policy, not a recording.
import { createTurnManager } from './turns.js';
import { createReadback, parseSpokenDigits, parseSpokenEmail } from './readback.js';
import { transferReason, buildHandoff } from './handoff.js';
import { toE164 } from '../phone.js';

const speakMs = (text) => Math.max(1200, text.length * 62); // about 16 characters a second

export function simulate(script) {
  const tm = createTurnManager({ lang: script.language });
  const captured = { first_name: null, last_name: null, city: null, phone: null, email: null, confirmed: {} };
  const transcript = { call_id: 0, language: script.language, segments: [] };
  let loop = null; let readbackFailures = 0; let handoff = null;
  const lead = { es: '52', pt: '55', en: '1' }[script.language.slice(0, 2)];

  for (const s of script.steps) {
    tm.agentDone(s.at);
    if (s.agent) { const text = tm.say(s.at, s.agent, s.ms ?? speakMs(s.agent)); transcript.segments.push({ speaker: 'ai_agent', start_s: s.at / 1000, text }); }
    if (s.readback) {
      loop = createReadback({ field: s.readback, value: captured[s.readback], lang: script.language });
      tm.say(s.at, loop.first, s.ms ?? speakMs(loop.first), { kind: 'readback', field: s.readback });
      transcript.segments.push({ speaker: 'ai_agent', start_s: s.at / 1000, text: loop.first });
    }
    if (s.caller) {
      const r = tm.caller(s.at, s.caller, s.ms ?? speakMs(s.caller));
      if (r.ignored) continue;
      transcript.segments.push({ speaker: 'caller', start_s: s.at / 1000, text: s.caller });
      if (s.capture === 'phone') { const d = parseSpokenDigits(s.caller, script.language); captured.phone = toE164(`+${d.length === 10 ? lead + d : d}`); }
      if (s.capture === 'email') captured.email = parseSpokenEmail(s.caller, script.language);
      if (s.capture === 'name') Object.assign(captured, s.name);
      if (loop && loop.state.state === 'confirming') {
        const out = loop.step(s.caller);
        const field = loop.state.field;
        if (out.state === 'confirmed') { captured[field] = out.value; captured.confirmed[field] = true; tm.timeline.push({ t: s.at, state: tm.state, type: 'confirmed', field, value: out.value }); loop = null; }
        else if (out.state === 'fallback') { captured.confirmed[field] = false; readbackFailures += 1; tm.say(s.at + 400, out.say, speakMs(out.say), { kind: 'fallback', field }); loop = null; }
        else if (out.say) tm.say(s.at + 400, out.say, speakMs(out.say), { kind: 'readback', field });
      }
    }
    if (s.tick) { const r = tm.tick(s.at); if (r && !r.close) tm.say(s.at, r.text, speakMs(r.text), { kind: 'reprompt' }); }
    if (s.checkHandoff) {
      const reason = transferReason({ transcript, readbackFailures });
      if (reason) {
        handoff = buildHandoff({ reason, lang: script.language, contact: captured, need: s.need, stage: s.stage, queueOpen: s.queueOpen !== false });
        tm.say(s.at + 300, handoff.to_caller, speakMs(handoff.to_caller), { kind: 'handoff' });
        if (handoff.mode === 'warm_transfer') tm.transfer(s.at + 300 + speakMs(handoff.to_caller), reason);
      }
    }
  }
  // What update_contact receives: only confirmed contact details.
  const crmWrite = {
    first_name: captured.first_name, last_name: captured.last_name, city: captured.city,
    phone: captured.confirmed.phone ? captured.phone : null,
    email: captured.confirmed.email ? captured.email : null,
  };
  return { id: script.id, language: script.language, timeline: tm.timeline, captured, crmWrite, handoff, transcript };
}
