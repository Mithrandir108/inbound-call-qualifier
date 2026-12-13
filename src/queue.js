// In-memory job queue with retries and a dead-letter list.
// The webhook answers 200 at once; the slow work (transcript fetch, model, CRM) runs here.
// In production this is a durable queue (SQS, Pub/Sub, n8n queue mode). Same contract.
export function createQueue({ handler, maxAttempts = 3, backoffMs = (n) => 200 * 2 ** n, log = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const dead = [];
  const pending = new Set();

  async function run(job) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const result = await handler(job);
        log('job.done', { job: job.key, attempt });
        return result;
      } catch (err) {
        log('job.failed', { job: job.key, attempt, error: err.message, retryable: err.retryable !== false });
        if (err.retryable === false || attempt === maxAttempts) break;
        await sleep(backoffMs(attempt));
      }
    }
    dead.push(job);
    log('job.dead_letter', { job: job.key });
    return null;
  }

  return {
    push(job) {
      const p = run(job).finally(() => pending.delete(p));
      pending.add(p);
      return p;
    },
    drain: () => Promise.all([...pending]),
    dead,
  };
}
