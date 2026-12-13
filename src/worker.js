// Queue handler. call.ended stores the call; transcription.created (which comes later) triggers the pipeline.
import { processCall } from './pipeline.js';
import { tenantByNumber } from './fixtures.js';

export function createWorker({ crmFor, qualify, getTranscript, findTenant = tenantByNumber, log = () => {} }) {
  const calls = new Map();
  return async function handle(job) {
    if (job.event === 'call.ended') {
      if (job.data.direction !== 'inbound') return { skipped: 'outbound' };
      calls.set(job.data.id, job.data);
      return { stored: job.data.id };
    }
    if (job.event === 'transcription.created') {
      const call = calls.get(job.data.call_id);
      if (!call) { const e = new Error(`call ${job.data.call_id} not received yet`); e.retryable = true; throw e; }
      const tenant = findTenant(call.number.id);
      if (!tenant) { const e = new Error(`no tenant for number ${call.number.id}`); e.retryable = false; throw e; }
      const transcript = await getTranscript(call.id);
      return processCall({ call, transcript, tenant, crm: crmFor(tenant), qualify, log });
    }
    return { skipped: job.event };
  };
}
