import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPhone, readEmail, spellName, parseSpokenDigits, parseSpokenEmail, createReadback } from '../src/voice/readback.js';
import { createTurnManager, shapeUtterance } from '../src/voice/turns.js';
import { transferReason, buildHandoff } from '../src/voice/handoff.js';
import { simulate } from '../src/voice/simulate.js';

const scenarios = JSON.parse(readFileSync('fixtures/voice/scenarios.json', 'utf8')).scenarios;
const byId = (id) => scenarios.find((s) => s.id === id);

test('phone readback groups digits the local way in es, pt and en', () => {
  assert.equal(readPhone('+523317000101', 'es'), 'más cinco dos, tres tres, uno siete cero cero, cero uno cero uno');
  assert.equal(readPhone('+5511912345678', 'pt'), 'mais cinco cinco, um um, nove um dois três quatro, cinco seis sete oito');
  assert.equal(readPhone('+12105550109', 'en'), 'plus one, two one zero, five five five, zero one zero nine');
});

test('email readback says symbols as words and providers as names', () => {
  assert.equal(readEmail('mariana.torres@gmail.com', 'es'), 'mariana punto torres arroba gmail punto com');
  assert.equal(readEmail('p_lima@uol.com.br', 'pt'), 'p underline lima arroba uol ponto com ponto br');
  assert.equal(readEmail('dana@brightline-foods.com', 'en'), 'dana at brightline dash foods dot com');
});

test('names can be spelled with a local spelling alphabet', () => {
  assert.equal(spellName('Ruiz', 'es'), 'R de Ramón, U de Ulises, I de Inés, Z de Zaragoza');
  assert.equal(spellName('Lima', 'en'), 'L as in Lima, I as in India, M as in Mike, A as in Alpha');
});

test('spoken digits and emails are parsed from ASR text', () => {
  assert.equal(parseSpokenDigits('cinco cinco, uno dos tres', 'es'), '55123');
  assert.equal(parseSpokenDigits('doble cinco 12', 'es'), '5512');
  assert.equal(parseSpokenDigits('meia meia, um dois', 'pt'), '6612');
  assert.equal(parseSpokenEmail('maria punto lopez arroba gmail punto com', 'es'), 'maria.lopez@gmail.com');
  assert.equal(parseSpokenEmail('joao underline silva arroba uol ponto com ponto br', 'pt'), 'joao_silva@uol.com.br');
  assert.equal(parseSpokenEmail('no idea what my email is', 'en'), null);
});

test('readback loop: a group correction is applied, then confirmed', () => {
  const rb = createReadback({ field: 'phone', value: '+523817000101', lang: 'es' });
  const a = rb.step('No, es tres tres, no tres ocho.');
  assert.equal(a.value, '+523317000101'); assert.equal(a.state, 'confirming');
  assert.match(a.say, /tres tres, uno siete/);
  assert.equal(rb.step('Sí, correcto.').state, 'confirmed');
});

test('readback loop: 2 failed attempts end in the message fallback, never in a write', () => {
  const rb = createReadback({ field: 'email', value: 'a@b.com', lang: 'pt' });
  rb.step('Não.');
  const out = rb.step('Também não.');
  assert.equal(out.state, 'fallback'); assert.match(out.say, /mensagem para confirmar/);
});

test('turns: a backchannel does not interrupt, a real sentence does', () => {
  const tm = createTurnManager({ lang: 'pt' });
  tm.say(0, 'Obrigado por ligar. Com quem eu falo?', 4000);
  assert.equal(tm.caller(1000, 'uhum', 300).ignored, true);
  assert.equal(tm.state, 'speaking');
  const r = tm.caller(2000, 'Oi, sou o Paulo.', 1500);
  assert.equal(r.interrupted, true);
  assert.equal(tm.timeline.find((e) => e.type === 'barge_in').cut_at, 0.5);
});

test('turns: silence gives 2 re-prompts, then a polite close with a callback', () => {
  const tm = createTurnManager({ lang: 'es' });
  tm.caller(0, 'Hola', 500);
  tm.say(600, 'Hola. ¿En qué le ayudo?', 1500); tm.agentDone(2100);
  assert.equal(tm.tick(7000).text, '¿Sigue ahí?');
  assert.equal(tm.tick(13100).close, false);
  const last = tm.tick(19200);
  assert.equal(last.close, true); assert.equal(tm.state, 'ended');
});

test('voice shaping: no markdown, no list, 2 sentences max', () => {
  assert.equal(shapeUtterance('**Claro.** Tenemos 3 planes:\n- Básico\n- Pro. ¿Cuál prefiere? Le explico.'), 'Claro. Tenemos 3 planes: Básico Pro.');
});

test('handoff: request for a person in each language', () => {
  const t = (language, text) => ({ language, segments: [{ speaker: 'caller', start_s: 0, text }] });
  assert.equal(transferReason({ transcript: t('es-MX', '¿Puedo hablar con un asesor?') }), 'caller_request');
  assert.equal(transferReason({ transcript: t('pt-BR', 'quero falar com um atendente') }), 'caller_request');
  assert.equal(transferReason({ transcript: t('en-US', 'Can I talk to a person?') }), 'caller_request');
  assert.equal(transferReason({ transcript: t('es-MX', 'Me cobraron dos veces') }), 'money');
  assert.equal(transferReason({ transcript: t('es-MX', 'Quiero paneles') }), null);
});

test('handoff: queue closed turns the transfer into a 2-hour callback', () => {
  const h = buildHandoff({ reason: 'frustration', lang: 'es', contact: { first_name: 'Ana' }, queueOpen: false });
  assert.equal(h.mode, 'callback'); assert.equal(h.follow_up.due_in_hours, 2); assert.match(h.to_caller, /no hay nadie disponible/);
});

test('scenario es: barge-in, corrected phone, confirmed email, warm transfer with whisper', () => {
  const r = simulate(byId('voice-es'));
  assert.equal(r.timeline.filter((e) => e.type === 'barge_in').length, 2);
  assert.equal(r.timeline.filter((e) => e.type === 'backchannel').length, 1);
  assert.deepEqual(r.crmWrite, { first_name: 'Mariana', last_name: 'Torres', city: 'Guadalajara', phone: '+523317000101', email: 'mariana.torres@gmail.com' });
  assert.equal(r.handoff.mode, 'warm_transfer');
  assert.equal(r.handoff.whisper, 'Mariana Torres · Guadalajara · quiere instalar este mes · SQL · pidió hablar con una persona');
  assert.equal(r.timeline.at(-1).state, 'transferring');
});

test('scenario pt: email never confirmed is never written; after hours means callback', () => {
  const r = simulate(byId('voice-pt'));
  assert.equal(r.crmWrite.email, null);
  assert.equal(r.timeline.filter((e) => e.type === 'reprompt').length, 1);
  assert.equal(r.handoff.mode, 'callback');
  assert.match(r.handoff.whisper, /não confirmado: email/);
});

test('scenario en: same policy in English, warm transfer with an English whisper', () => {
  const r = simulate(byId('voice-en'));
  assert.equal(r.timeline.filter((e) => e.type === 'barge_in').length, 2);
  assert.equal(r.timeline.filter((e) => e.type === 'backchannel').length, 1);
  assert.equal(r.crmWrite.phone, '+523317000101');
  assert.equal(r.crmWrite.email, 'mariana.torres@gmail.com');
  assert.equal(r.handoff.whisper, 'Mariana Torres · Guadalajara · wants to install this month · SQL · asked for a person');
});
