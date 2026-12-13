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
