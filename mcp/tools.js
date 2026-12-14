// MCP server: the same capabilities as the Custom Actions API, exposed as tools.
// Aircall's public material describes MCP as the way a system's actions reach its AI agents;
// the same server also works from Claude Desktop or Claude Code.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createActions } from '../src/actions.js';
import { createOrchestration } from '../src/orchestration.js';
import { tenants } from '../src/fixtures.js';
import { toE164 } from '../src/phone.js';
import { estimate } from '../src/commercial/estimate.js';
import { maturity } from '../src/commercial/maturity.js';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const agentsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'agents');

const TENANT_IDS = tenants.map((t) => t.id);
const tenantId = z.enum(TENANT_IDS).describe('Which customer account. One CRM per tenant.');
const phone = z.string().describe('Caller number in E.164, e.g. +5215512345678. Spaces are accepted.');

const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
const fail = (message) => ({ isError: true, content: [{ type: 'text', text: message }] });

export function createMcpServer({ crmFor, qualify, log = () => {} }) {
  const server = new McpServer({ name: 'inbound-call-qualifier', version: '0.1.0' }, {
    instructions: 'Tools for an inbound voice agent and its ops team. Look up the caller before asking questions. Write to the CRM only after the caller confirmed their details. Money, legal and angry callers go to a human.',
  });
  const actions = createActions({ crmFor });
  const orch = createOrchestration({ token: 'unused', qualify, crmFor, log });
  const guardPhone = (p) => toE164(p);

  server.registerTool('lookup_contact', {
    title: 'Look up caller',
    description: 'Find the caller in the tenant CRM by phone number. Call it at the start of the call.',
    inputSchema: { tenant_id: tenantId, phone },
    outputSchema: { found: z.boolean(), contact_id: z.string().nullable(), first_name: z.string().nullable().optional(), last_name: z.string().nullable().optional(), company: z.string().nullable().optional(), stage: z.string().optional() },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ tenant_id, phone: p }) => {
    const e164 = guardPhone(p); if (!e164) return fail('phone must be E.164, e.g. +5215512345678');
    return ok(await actions.get_contact({ tenant: tenant_id, phone: e164 }));
  });

  server.registerTool('update_contact', {
    title: 'Update caller record',
    description: 'Write the intake answers after qualification and before any transfer. ready_to_apply "yes" sets SQL, anything else MQL. Never downgrades a stage.',
    inputSchema: {
      tenant_id: tenantId, phone,
      first_name: z.string().max(60).optional(), last_name: z.string().max(60).optional(),
      company: z.string().max(120).optional(), city: z.string().max(80).optional(),
      ready_to_apply: z.enum(['yes', 'no', 'unclear']),
    },
    outputSchema: { ok: z.boolean(), contact_id: z.string(), created: z.boolean(), stage: z.string() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async ({ tenant_id, phone: p, ...rest }) => {
    const e164 = guardPhone(p); if (!e164) return fail('phone must be E.164');
    return ok(await actions.update_contact({ tenant: tenant_id, phone: e164, ...rest }));
  });

  server.registerTool('book_callback', {
    title: 'Book a callback',
    description: 'Create a callback task for the sales queue, due in 2 hours.',
    inputSchema: { tenant_id: tenantId, phone, reason: z.string().max(200).optional() },
    outputSchema: { ok: z.boolean(), task_id: z.string(), due_in_hours: z.number() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async ({ tenant_id, phone: p, reason }) => {
    const e164 = guardPhone(p); if (!e164) return fail('phone must be E.164');
    return ok(await actions.book_callback({ tenant: tenant_id, phone: e164, reason }));
  });

  server.registerTool('read_back', {
    title: 'Read a detail back',
    description: 'Returns how to say a phone number, email or name back to the caller, in their language (digits grouped the local way, @ and dots as words, names spelled). Confirm before any write.',
    inputSchema: { tenant_id: tenantId, phone: phone.optional(), field: z.enum(['phone', 'email', 'name']), value: z.string().max(200).optional(), language: z.enum(['es', 'pt', 'en']) },
    outputSchema: { field: z.string(), spoken: z.string() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ field, phone: p, value, language }) => {
    if (field === 'phone') { const e164 = guardPhone(p ?? value); if (!e164) return fail('phone must be E.164'); return ok(await actions.read_back({ field, phone: e164, language })); }
    if (!value) return fail('value is required for email and name');
    return ok(await actions.read_back({ field, value, language }));
  });

  server.registerTool('prepare_handoff', {
    title: 'Prepare a transfer to a person',
    description: 'Builds the whisper for the person who takes the call, the line to tell the caller, and the target queue. Warm transfer when the queue is open, callback task otherwise.',
    inputSchema: {
      tenant_id: tenantId,
      reason: z.enum(['caller_request', 'frustration', 'money', 'legal', 'injection', 'readback_failed', 'not_understood']),
      language: z.enum(['es', 'pt', 'en']), first_name: z.string().optional(), last_name: z.string().optional(), city: z.string().optional(),
      need: z.string().max(160).optional(), stage: z.enum(['sql', 'mql', 'customer', 'none']).optional(), queue_open: z.boolean(),
      unconfirmed: z.array(z.enum(['phone', 'email', 'name'])).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ tenant_id, ...rest }) => ok(await actions.prepare_handoff(rest)));

  server.registerTool('estimate_minutes_mrr', {
    title: 'Estimate AI minutes & MRR',
    description: 'Billable AI Voice Agent minutes and monthly cost per plan from the public price list (dated, illustrative). Every input is required: nothing is assumed.',
    inputSchema: {
      calls_per_month: z.number().min(0), ai_share: z.number().min(0).max(1).describe('Share of calls the agent answers'),
      ai_minutes_per_call: z.number().min(0), short_call_share: z.number().min(0).max(1).optional(), currency: z.enum(['USD', 'EUR', 'GBP']).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async (args) => { try { return ok(estimate(args)); } catch (e) { return fail(e.message); } });

  server.registerTool('deal_maturity', {
    title: 'Check deal maturity',
    description: 'Decision maker, budget, timeline, champion and success metric from a built agent config, with quotes, stage (Explore, Qualify, Commit), risks and next actions.',
    inputSchema: { agent_id: z.string().regex(/^[a-z0-9-]+$/), today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ agent_id, today }) => {
    const file = join(agentsDir, agent_id, 'agent-config.json');
    if (!existsSync(file)) return fail(`no built agent ${agent_id}`);
    return ok(maturity(JSON.parse(readFileSync(file, 'utf8')), { today: today ? new Date(today) : new Date() }));
  });

  server.registerTool('qualify_call', {
    title: 'Qualify a finished call',
    description: 'Run guards, the Claude step and the business rules on a transcript. Returns the CRM command and why. Writes nothing.',
    inputSchema: {
      tenant_id: tenantId,
      call: z.record(z.string(), z.any()).describe('Call object as sent with call.ended'),
      transcript: z.record(z.string(), z.any()).describe('Normalized transcript: call_id, language, segments'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ tenant_id, call, transcript }) => {
    const r = await orch.qualify({ tenant_id, call, transcript });
    return r.error ? fail(r.error) : ok(r);
  });

  return server;
}
