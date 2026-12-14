// MCP server: the same capabilities as the Custom Actions API, exposed as tools.
// Aircall's public material describes MCP as the way a system's actions reach its AI agents;
// the same server also works from Claude Desktop or Claude Code.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createActions } from '../src/actions.js';
import { createOrchestration } from '../src/orchestration.js';
import { tenants } from '../src/fixtures.js';
import { toE164 } from '../src/phone.js';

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
