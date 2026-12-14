// The one CRM interface. HubSpot, Salesforce and monday.com each implement it (milestone 3).
// Everything above this line speaks canonical objects; everything below speaks the vendor's API.
//
// findContactByPhone(phone)            -> { id, first_name, last_name, company, city, stage } | null
// upsertContact(phone, contact, stage) -> { id, created: boolean }
// logCall(contactId, { call_id, note }) -> { id }
// createTask(contactId, follow_up)     -> { id }
//
// Errors: throw CrmError with .retryable (true for 429 and 5xx, false for 4xx).
export class CrmError extends Error {
  constructor(message, { status, retryable, vendor } = {}) {
    super(message);
    this.status = status; this.retryable = retryable ?? (status >= 500 || status === 429); this.vendor = vendor;
  }
}
export const STAGES = ['sql', 'mql', 'customer', 'none'];

// A CRM stage never moves backwards from a phone call (HubSpot also refuses lifecycle downgrades).
const RANK = { none: 0, mql: 1, sql: 2, customer: 3 };
export const mergeStage = (prev, next) => (RANK[prev ?? 'none'] >= RANK[next] ? (prev ?? next) : next);

/** Wraps any vendor connector: reads the current stage first and keeps the higher one. */
export function withStageGuard(crm) {
  return {
    ...crm,
    async upsertContact(phone, contact, stage) {
      const prev = await crm.findContactByPhone(phone);
      const finalStage = mergeStage(prev?.stage, stage);
      const r = await crm.upsertContact(phone, contact, finalStage, prev);
      return { ...r, stage: finalStage };
    },
  };
}

/** Shared HTTP helper: JSON in and out, vendor errors mapped to CrmError. */
export async function http(fetchImpl, url, { method = 'GET', headers = {}, body, vendor }) {
  const res = await fetchImpl(url, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = Array.isArray(data) ? data.map((e) => e.message).join('; ') : data?.message ?? data?.error ?? res.statusText;
    throw new CrmError(`${vendor} ${res.status}: ${msg}`, { status: res.status, vendor });
  }
  return data;
}
