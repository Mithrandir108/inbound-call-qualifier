// HTTP layer: two doors into the system.
// 1. POST /webhooks/aircall    post-call events (call.ended, transcription.created), token in the body.
// 2. /actions/:tenant/:action  Custom Actions the voice agent calls during the call, bearer token per tenant.
import { timingSafeEqual } from 'node:crypto';
import { validate } from '../contracts.js';
import { toE164 } from '../phone.js';

const MAX_BODY = 256 * 1024;
const HANDLED = new Set(['call.ended', 'transcription.created']);

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a ?? '')); const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let size = 0; const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) { const e = new Error('payload too large'); e.status = 413; throw e; }
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { const e = new Error('invalid JSON'); e.status = 400; throw e; }
}

/** Fixed-window limiter per key. Enough to stop a looping agent from hammering a CRM. */
function rateLimiter({ limit, windowMs, clock }) {
  const hits = new Map();
  return (key) => {
    const now = clock(); const w = hits.get(key);
    if (!w || now - w.start > windowMs) { hits.set(key, { start: now, n: 1 }); return true; }
    w.n += 1; return w.n <= limit;
  };
}

export function createApp({ webhookToken, actionTokens, enqueue, actions, orchestration = null, mockTranscripts = null, log = () => {}, clock = Date.now, seenTtlMs = 24 * 3600e3, actionLimit = 60 }) {
  const seen = new Map(); // idempotency: event + resource id
  const allow = rateLimiter({ limit: actionLimit, windowMs: 60e3, clock });

  async function webhook(req, res) {
    const body = await readJson(req);
    const v = validate('webhook-envelope', body);
    if (!v.ok) { log('webhook.rejected', { reason: 'contract', errors: v.errors }); return send(res, 400, { error: 'invalid envelope' }); }
    if (!safeEqual(body.token, webhookToken)) { log('webhook.rejected', { reason: 'token', event: body.event }); return send(res, 401, { error: 'invalid token' }); }
    if (!HANDLED.has(body.event)) { log('webhook.ignored', { event: body.event }); return send(res, 200, { status: 'ignored' }); }

    const id = body.event === 'transcription.created' ? body.data.call_id : body.data.id;
    const key = `${body.event}:${id}`;
    const now = clock();
    for (const [k, t] of seen) if (now - t > seenTtlMs) seen.delete(k);
    if (seen.has(key)) { log('webhook.duplicate', { key }); return send(res, 200, { status: 'duplicate' }); }
    seen.set(key, now);

    log('webhook.accepted', { key, event: body.event });
    // Answer fast, work later: the platform retries and may disable slow or failing webhooks.
    enqueue({ key, event: body.event, data: body.data, received_at: now });
    return send(res, 200, { status: 'accepted' });
  }

  async function action(req, res, tenant, name) {
    const expected = actionTokens[tenant];
    const auth = req.headers.authorization ?? '';
    if (!expected || !safeEqual(auth.replace(/^Bearer /, ''), expected)) return send(res, 401, { error: 'unauthorized' });
    if (!allow(tenant)) return send(res, 429, { error: 'rate limited' });
    const fn = actions[name];
    if (!fn) return send(res, 404, { error: 'unknown action' });

    const params = req.method === 'GET'
      ? Object.fromEntries(new URL(req.url, 'http://x').searchParams)
      : await readJson(req);
    const phone = toE164(params.phone);
    const phoneOptional = ['prepare_handoff', 'read_back'].includes(name) && !(name === 'read_back' && (params.field ?? 'phone') === 'phone');
    if (!phone && !phoneOptional) return send(res, 422, { error: 'phone must be E.164, e.g. +5255...' });

    const started = clock();
    const result = await fn({ ...params, phone, tenant });
    if (result?.error) return send(res, 422, result);
    log('action.called', { tenant, action: name, ms: clock() - started, ok: true });
    // Flat JSON on purpose: the voice agent maps fields with JSONPath (e.g. $.first_name).
    return send(res, 200, result);
  }

  // 3. Orchestration API: what n8n, Zapier, Make and Workato call. One bearer token.
  //    POST /v1/qualify     { tenant_id, call, transcript } -> decision (guards + Claude + rules), no CRM write
  //    POST /v1/crm/apply   { command }                     -> written through the tenant's CRM connector
  //    GET  /v1/results     ?since=ISO                      -> processed calls, for polling triggers
  async function orch(req, res, pathname) {
    if (!orchestration) return send(res, 404, { error: 'not found' });
    if (!safeEqual((req.headers.authorization ?? '').replace(/^Bearer /, ''), orchestration.token)) return send(res, 401, { error: 'unauthorized' });
    if (req.method === 'GET' && pathname === '/v1/results') {
      const since = new URL(req.url, 'http://x').searchParams.get('since');
      return send(res, 200, orchestration.results(since));
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
    const body = await readJson(req);
    if (pathname === '/v1/qualify') {
      const r = await orchestration.qualify(body);
      return send(res, r.error ? 422 : 200, r);
    }
    if (pathname === '/v1/crm/apply') {
      const r = await orchestration.apply(body.command);
      return send(res, r.error ? 422 : 200, r);
    }
    return send(res, 404, { error: 'not found' });
  }

  return async function handle(req, res) {
    try {
      const { pathname } = new URL(req.url, 'http://x');
      if (req.method === 'GET' && pathname === '/healthz') return send(res, 200, { ok: true });
      if (pathname.startsWith('/v1/')) return await orch(req, res, pathname);
      // Demo only: serves fixture transcripts in the assumed platform shape, so a workflow can run offline.
      const mt = pathname.match(/^\/mock\/aircall\/v1\/calls\/(\d+)(\/transcription)?$/);
      if (mockTranscripts && req.method === 'GET' && mt) {
        const r = mockTranscripts(Number(mt[1]), Boolean(mt[2]));
        return r ? send(res, 200, r) : send(res, 404, { error: 'not found' });
      }
      if (req.method === 'POST' && pathname === '/webhooks/aircall') return await webhook(req, res);
      const m = pathname.match(/^\/actions\/([a-z0-9-]+)\/([a-z_]+)$/);
      if (m && (req.method === 'GET' || req.method === 'POST')) return await action(req, res, m[1], m[2]);
      return send(res, 404, { error: 'not found' });
    } catch (err) {
      log('http.error', { error: err.message, status: err.status ?? 500 });
      return send(res, err.status ?? 500, { error: err.status ? err.message : 'internal error' });
    }
  };
}
