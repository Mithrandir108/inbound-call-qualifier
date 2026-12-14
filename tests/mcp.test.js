import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createMcpServer } from '../mcp/tools.js';
import { startHttp } from '../mcp/server.js';
import { createSampleQualifier } from '../src/qualify/samples.js';
import { createMemoryCrm } from '../src/crm/memory.js';
import { cases } from '../src/fixtures.js';

async function connect() {
  const crm = createMemoryCrm([{ phone: '+523317000104', first_name: 'Ernesto', last_name: 'Vidal', stage: 'customer' }]);
  const server = createMcpServer({ crmFor: () => crm, qualify: createSampleQualifier() });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, crm };
}

test('lists 8 tools with read-only and write hints', async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['book_callback', 'deal_maturity', 'estimate_minutes_mrr', 'lookup_contact', 'prepare_handoff', 'qualify_call', 'read_back', 'update_contact']);
  const hint = Object.fromEntries(tools.map((t) => [t.name, t.annotations.readOnlyHint]));
  assert.deepEqual(hint, { lookup_contact: true, update_contact: false, book_callback: false, qualify_call: true, read_back: true, prepare_handoff: true, estimate_minutes_mrr: true, deal_maturity: true });
  assert.ok(tools.find((t) => t.name === 'lookup_contact').outputSchema);
});

test('lookup then update then lookup: structured content round-trips', async () => {
  const { client } = await connect();
  const a = await client.callTool({ name: 'lookup_contact', arguments: { tenant_id: 'nubia-solar', phone: '+52 33 1700 0104' } });
  assert.equal(a.structuredContent.found, true); assert.equal(a.structuredContent.first_name, 'Ernesto');
  const u = await client.callTool({ name: 'update_contact', arguments: { tenant_id: 'nubia-solar', phone: '+5233170001010', first_name: 'Mariana', ready_to_apply: 'yes' } });
  assert.equal(u.structuredContent.stage, 'sql');
  const b = await client.callTool({ name: 'lookup_contact', arguments: { tenant_id: 'nubia-solar', phone: '+5233170001010' } });
  assert.equal(b.structuredContent.stage, 'sql');
});

test('bad input: a non-E.164 phone is a tool error, an unknown tenant is a validation error', async () => {
  const { client } = await connect();
  const r = await client.callTool({ name: 'lookup_contact', arguments: { tenant_id: 'nubia-solar', phone: '12' } });
  assert.equal(r.isError, true);
  const t = await client.callTool({ name: 'lookup_contact', arguments: { tenant_id: 'acme', phone: '+5233170001040' } }).catch((e) => ({ isError: true, e }));
  assert.equal(t.isError, true);
});

test('qualify_call returns the decision and the SAMPLE status, and writes nothing', async () => {
  const { client, crm } = await connect();
  const c = cases.find((x) => x.id === 'c06');
  const r = await client.callTool({ name: 'qualify_call', arguments: { tenant_id: 'nubia-solar', call: c.call, transcript: c.transcript } });
  assert.equal(r.structuredContent.command.action, 'review_queue');
  assert.equal(r.structuredContent.model_status, 'sample');
  assert.ok(r.structuredContent.flags.includes('injection'));
  assert.equal(crm._state.calls.length, 0);
});

test('stdio transport: the server starts as a process and answers', async () => {
  const transport = new StdioClientTransport({ command: process.execPath, args: ['mcp/server.js'], env: { ...process.env, SHOWCASE: 'samples' } });
  const client = new Client({ name: 'stdio-test', version: '0' });
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 8);
  const r = await client.callTool({ name: 'lookup_contact', arguments: { tenant_id: 'rota-fretes', phone: '+5519370001110' } });
  assert.equal(r.structuredContent.found, false);
  await client.close();
});

test('Streamable HTTP: bearer required, then tools work', async () => {
  const http = await startHttp({ port: 0, token: 'mcp-test' });
  const url = new URL(`http://127.0.0.1:${http.address().port}/mcp`);
  const denied = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(denied.status, 401);
  const client = new Client({ name: 'http-test', version: '0' });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: 'Bearer mcp-test' } } }));
  const r = await client.callTool({ name: 'book_callback', arguments: { tenant_id: 'andes-cowork', phone: '+576017000116' } });
  assert.equal(r.structuredContent.due_in_hours, 2);
  await client.close(); http.close();
});

test('voice tools: read_back in Portuguese and a handoff with an unconfirmed email', async () => {
  const { client } = await connect();
  const r = await client.callTool({ name: 'read_back', arguments: { tenant_id: 'rota-fretes', field: 'email', value: 'paulo.lima@uol.com.br', language: 'pt' } });
  assert.equal(r.structuredContent.spoken, 'paulo ponto lima arroba uol ponto com ponto br');
  const h = await client.callTool({ name: 'prepare_handoff', arguments: { tenant_id: 'rota-fretes', reason: 'caller_request', language: 'pt', first_name: 'Paulo', queue_open: true, unconfirmed: ['email'] } });
  assert.equal(h.structuredContent.mode, 'warm_transfer'); assert.match(h.structuredContent.whisper, /não confirmado: email/);
});

test('commercial tools: estimate refuses a missing input; maturity reads a built agent', async () => {
  const { client } = await connect();
  const e = await client.callTool({ name: 'estimate_minutes_mrr', arguments: { calls_per_month: 1800, ai_share: 1, ai_minutes_per_call: 2 } });
  assert.equal(e.structuredContent.best.plan, '3,500-minute bundle');
  const bad = await client.callTool({ name: 'estimate_minutes_mrr', arguments: { calls_per_month: 1800, ai_share: 1 } });
  assert.equal(bad.isError, true);
  const m = await client.callTool({ name: 'deal_maturity', arguments: { agent_id: 'logistica-veloz', today: '2026-12-14' } });
  assert.equal(m.structuredContent.stage, 'Explore');
});
