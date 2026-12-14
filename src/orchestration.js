// The service side of the low-code tools: same guards, same Claude step, same rules, same connectors.
// The orchestrator (n8n, Zapier, Make, Workato) owns the sequence; this code owns the judgement and the CRM contract.
import { validate } from './contracts.js';
import { screen } from './qualify/guards.js';
import { decide } from './qualify/rules.js';
import { PROMPT_VERSION } from './qualify/claude.js';
import { tenantById, cases } from './fixtures.js';

export function createOrchestration({ token, qualify, crmFor, findTenant = tenantById, log = () => {}, clock = Date.now }) {
  const results = [];
  return {
    token,
    async qualify({ tenant_id, call, transcript }) {
      const tenant = findTenant(tenant_id);
      if (!tenant) return { error: `unknown tenant ${tenant_id}` };
      for (const [id, v] of [['call', call], ['transcript', transcript]]) {
        const r = validate(id, v); if (!r.ok) return { error: `${id}: ${r.errors.join('; ')}` };
      }
      const flags = screen(transcript);
      const model = await qualify(transcript);
      const d = decide({ call, tenant, transcript, flags, model });
      const out = { prompt_version: PROMPT_VERSION, model_status: model.status, sample_label: model.label ?? null, flags, fired: d.fired, needs_human: d.needs_human, command: d.command };
      log('orchestration.qualified', { call_id: call.id, action: d.command.action, model_status: model.status });
      return out;
    },
    async apply(command) {
      const v = validate('crm-command', command);
      if (!v.ok) return { error: v.errors.join('; ') };
      if (command.action === 'discard') return { applied: false, reason: 'discard' };
      const tenant = findTenant(command.tenant_id);
      const crm = crmFor(tenant);
      const up = await crm.upsertContact(command.phone, command.contact, command.stage);
      await crm.logCall(up.id, { call_id: command.call_id, note: command.note });
      const task = command.follow_up ? await crm.createTask(up.id, command.follow_up) : null;
      const r = { applied: true, crm: crm.vendor, record_id: up.id, created: up.created, stage: up.stage, task_id: task?.id ?? null, at: new Date(clock()).toISOString(), call_id: command.call_id, action: command.action };
      results.push(r);
      log('orchestration.applied', r);
      return r;
    },
    results: (since) => results.filter((r) => !since || r.at > since),
  };
}

/** Fixture transcripts in the assumed platform shape (see src/ingress/transcript.js). */
export function mockAircall(callId, transcriptOnly) {
  const c = cases.find((x) => x.call.id === callId);
  if (!c) return null;
  if (!transcriptOnly) return { call: c.call };
  const type = { ai_agent: 'agent', caller: 'external', human_agent: 'internal' };
  return { transcription: { language: c.transcript.language, content: { utterances: c.transcript.segments.map((s) => ({ participant_type: type[s.speaker], start_time: s.start_s, text: s.text })) } } };
}
