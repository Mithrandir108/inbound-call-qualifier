// One call, end to end. Each step is timed and traced: the trace feeds the UI's "Under the hood" panel and the logs.
import { randomUUID } from 'node:crypto';
import { screen, maskPII } from './qualify/guards.js';
import { decide } from './qualify/rules.js';
import { PROMPT_VERSION, renderTranscript } from './qualify/claude.js';

const newTraceId = () => randomUUID().replaceAll('-', '');
const runOnly = (_meta, fn) => fn();
// What a monitoring tool may see of the model step: the masked transcript, never the raw one.
const seenByModel = (transcript) => maskPII(renderTranscript(transcript)).text;

/** trace_id: 1 id per call, in the result & in every log line, also when the call fails.
 *  observe(meta, fn, describe): optional hook for a monitoring tool. Default: runs the step, sends nothing. */
export async function processCall({ call, transcript, tenant, crm, qualify, log = () => {}, clock = Date.now, trace_id = newTraceId(), observe = runOnly }) {
  const trace = [];
  const step = async (name, fn, { type = 'span', input, describe } = {}) => {
    const t0 = clock();
    try { const r = await observe({ name, type, input }, fn, (x) => (describe ? describe(x.value) : { output: x.value })); trace.push({ step: name, ms: clock() - t0, ok: true, detail: r?.detail }); return r?.value ?? r; }
    catch (e) {
      trace.push({ step: name, ms: clock() - t0, ok: false, detail: e.message });
      log('call.failed', { trace_id, call_id: call.id, tenant: tenant.id, crm: crm.vendor, step: name, error: e.message });
      throw e;
    }
  };

  const flags = await step('guards', () => { const f = screen(transcript); return { value: f, detail: f.length ? f.join(', ') : 'none' }; },
    { type: 'guardrail', input: { transcript: seenByModel(transcript) } });
  const model = await step('claude', async () => {
    const m = await qualify(transcript);
    return { value: m, detail: m.status === 'ok' ? `${m.qualification.intent} · ${m.qualification.confidence}`
      : m.status === 'sample' ? `SAMPLE (not model output) · ${m.qualification.intent}` : m.status };
  }, { type: 'generation', input: { prompt_version: PROMPT_VERSION, transcript: seenByModel(transcript) },
    describe: (m) => ({ output: m.qualification ?? { status: m.status, error: m.error ?? m.errors ?? null }, model: m.model ?? m.status,
      ...(m.usage ? { usageDetails: { input: m.usage.input_tokens, output: m.usage.output_tokens } } : {}),
      ...(['ok', 'sample'].includes(m.status) ? {} : { level: 'WARNING', statusMessage: m.error ?? m.status }) }) });
  const decision = await step('rules', () => { const d = decide({ call, tenant, transcript, flags, model }); return { value: d, detail: d.fired.at(-1) }; },
    { input: { flags, model_status: model.status, qualification: model.qualification ?? null }, describe: (d) => ({ output: { action: d.command.action, stage: d.command.stage, needs_human: d.needs_human, fired: d.fired } }) });
  const { command } = decision;

  let crmResult = null;
  if (command.action !== 'discard') {
    crmResult = await step(`crm:${crm.vendor}`, async () => {
      const up = await crm.upsertContact(command.phone, command.contact, command.stage);
      await crm.logCall(up.id, { call_id: command.call_id, note: command.note });
      const task = command.follow_up ? await crm.createTask(up.id, command.follow_up) : null;
      return { value: { record_id: up.id, created: up.created, stage: up.stage, task_id: task?.id ?? null }, detail: `${up.created ? 'created' : 'updated'} ${up.id}` };
    }, { type: 'tool', input: { action: command.action, stage: command.stage, queue: command.follow_up?.owner_queue ?? null } });
  }

  const result = {
    trace_id, call_id: call.id, tenant_id: tenant.id, crm: crm.vendor, prompt_version: PROMPT_VERSION,
    model_status: model.status, model_error: model.error ?? null, usage: model.usage ?? null, model_ms: model.ms ?? null,
    qualification: model.qualification ?? null,
    flags, fired: decision.fired, command, crm_result: crmResult, trace,
  };
  log('call.processed', {
    trace_id, call_id: call.id, tenant: tenant.id, crm: crm.vendor, action: command.action, stage: crmResult?.stage ?? command.stage,
    needs_human: decision.needs_human, model_status: model.status, flags,
    talk_s: call.answered_at ? call.ended_at - call.answered_at : 0, usage: model.usage ?? null,
    ms: trace.reduce((a, t) => a + t.ms, 0),
  });
  return result;
}
