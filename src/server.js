// Entry point. Wires the HTTP app to the queue. The pipeline handler arrives in milestone 4.
import { createServer } from 'node:http';
import { createApp } from './ingress/app.js';
import { createQueue } from './queue.js';
import { createLogger } from './log.js';
import { createActions } from './actions.js';
import { createMemoryCrm } from './crm/memory.js';
import { createWorker } from './worker.js';
import { createClaudeQualifier } from './qualify/claude.js';
import { createSampleQualifier } from './qualify/samples.js';
import { fetchTranscript } from './ingress/transcript.js';
import { cases } from './fixtures.js';

// Showcase mode: no key means hand-written samples (SHOWCASE=samples) or 'pending_model'.
export function pickQualifier(env = process.env) {
  if (env.ANTHROPIC_API_KEY) return createClaudeQualifier({ apiKey: env.ANTHROPIC_API_KEY, model: env.MODEL });
  if (env.SHOWCASE === 'samples') return createSampleQualifier();
  return createClaudeQualifier({ apiKey: null });
}

export function start({ port = Number(process.env.PORT ?? 8787), handler, crmFor, qualify = pickQualifier(), getTranscript } = {}) {
  const log = createLogger();
  const crms = new Map();
  crmFor ??= (tenant) => crms.get(tenant) ?? crms.set(tenant, createMemoryCrm()).get(tenant);
  // Without platform credentials, transcripts come from the fictional fixtures.
  getTranscript ??= process.env.AIRCALL_API_ID
    ? (id) => fetchTranscript(id, { baseUrl: 'https://api.aircall.io', apiId: process.env.AIRCALL_API_ID, apiToken: process.env.AIRCALL_API_TOKEN })
    : async (id) => cases.find((c) => c.call.id === id)?.transcript ?? Promise.reject(Object.assign(new Error('transcript not found'), { retryable: false }));
  const queue = createQueue({ handler: handler ?? createWorker({ crmFor: (t) => crmFor(t.id), qualify, getTranscript, log }), log });
  const app = createApp({
    webhookToken: process.env.WEBHOOK_TOKEN ?? 'dev-webhook-token',
    actionTokens: JSON.parse(process.env.ACTION_TOKENS ?? '{"nubia-solar":"dev-nubia","rota-fretes":"dev-rota","andes-cowork":"dev-andes"}'),
    enqueue: (job) => queue.push(job),
    actions: createActions({ crmFor }),
    log,
  });
  const server = createServer(app).listen(port, () => log('server.listening', { port }));
  return { server, queue, log };
}

if (import.meta.url === `file://${process.argv[1]}`) start();
