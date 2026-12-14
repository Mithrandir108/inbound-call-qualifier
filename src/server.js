// Entry point. Wires the HTTP app to the queue. The pipeline handler arrives in milestone 4.
import { createServer } from 'node:http';
import { createApp } from './ingress/app.js';
import { createQueue } from './queue.js';
import { createLogger } from './log.js';
import { createActions } from './actions.js';
import { createMemoryCrm } from './crm/memory.js';

export function start({ port = Number(process.env.PORT ?? 8787), handler, crmFor } = {}) {
  const log = createLogger();
  const crms = new Map();
  crmFor ??= (tenant) => crms.get(tenant) ?? crms.set(tenant, createMemoryCrm()).get(tenant);
  const queue = createQueue({ handler: handler ?? (async (job) => log('job.received', { job: job.key })), log });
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
