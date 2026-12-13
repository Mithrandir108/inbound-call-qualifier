// Fictional dataset loader. Nothing here describes a real company or person.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const read = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'));

export const tenants = read('tenants.json').tenants;
export const cases = read('calls.json').cases;
export const tenantById = (id) => tenants.find((t) => t.id === id);
export const tenantByNumber = (numberId) => tenants.find((t) => t.aircall_number_id === numberId);

/** Wraps a fixture call in the webhook envelope, exactly as the platform would POST it. */
export function envelopeFor(c, token = 'test-webhook-token', event = 'call.ended') {
  return { resource: 'call', event, timestamp: c.call.ended_at + 30, token, data: c.call };
}
