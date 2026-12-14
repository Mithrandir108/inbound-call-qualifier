// Two transports, one server definition.
//   node mcp/server.js           stdio (Claude Desktop, Claude Code)
//   node mcp/server.js --http    Streamable HTTP on :8788/mcp, bearer token MCP_TOKEN
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './tools.js';
import { createCrm } from '../src/crm/index.js';
import { mockConfigFor } from '../mocks/index.js';
import { tenantById } from '../src/fixtures.js';
import { pickQualifier } from '../src/server.js';

export function defaultDeps() {
  const crms = new Map();
  const crmFor = (t) => crms.get(t.id) ?? crms.set(t.id, createCrm(t, mockConfigFor(t).cfg)).get(t.id);
  return { crmFor: (t) => crmFor(typeof t === 'string' ? tenantById(t) : t), qualify: pickQualifier() };
}

const bearerOk = (header, token) => {
  const a = Buffer.from(String(header ?? '').replace(/^Bearer /, '')); const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Stateless Streamable HTTP: a fresh server + transport per request, no session to leak between tenants. */
export function startHttp({ port = 8788, token = process.env.MCP_TOKEN ?? 'dev-mcp-token', deps = defaultDeps() } = {}) {
  const http = createServer(async (req, res) => {
    if (new URL(req.url, 'http://x').pathname !== '/mcp') { res.writeHead(404).end(); return; }
    if (!bearerOk(req.headers.authorization, token)) { res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":"unauthorized"}'); return; }
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    const server = createMcpServer(deps);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  });
  return new Promise((r) => http.listen(port, '127.0.0.1', () => r(http)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--http')) {
    const s = await startHttp({ port: Number(process.env.MCP_PORT ?? 8788) });
    process.stderr.write(`MCP over HTTP on :${s.address().port}/mcp\n`);
  } else {
    await createMcpServer(defaultDeps()).connect(new StdioServerTransport());
  }
}
