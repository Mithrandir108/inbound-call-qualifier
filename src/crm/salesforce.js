// Salesforce REST API. Inbound callers are Leads; activities are Tasks linked with WhoId.
// The lifecycle stage lives in a custom field whose API name comes from tenant config.
import { http } from './interface.js';

const STAGE_LABEL = { sql: 'SQL', mql: 'MQL', customer: 'Customer', none: null };
const FROM_LABEL = { SQL: 'sql', MQL: 'mql', Customer: 'customer' };

// SOQL literal: escape backslash and quote. The phone is already E.164, this is defence in depth.
const soql = (v) => `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

export function createSalesforceCrm({ instanceUrl, token, apiVersion = 'v62.0', stageField = 'Lifecycle_Stage__c', fetchImpl = fetch }) {
  const base = `${instanceUrl}/services/data/${apiVersion}`;
  const call = (path, opts = {}) => http(fetchImpl, base + path, { ...opts, vendor: 'salesforce', headers: { Authorization: `Bearer ${token}` } });

  return {
    vendor: 'salesforce',
    async findContactByPhone(phone) {
      const q = `SELECT Id, FirstName, LastName, Company, City, ${stageField} FROM Lead WHERE Phone = ${soql(phone)} LIMIT 1`;
      const r = await call(`/query?q=${encodeURIComponent(q)}`);
      const l = r.records?.[0];
      if (!l) return null;
      return { id: l.Id, first_name: l.FirstName ?? null, last_name: l.LastName === '[not provided]' ? null : l.LastName, company: l.Company === '[not provided]' ? null : l.Company, city: l.City ?? null, stage: FROM_LABEL[l[stageField]] ?? 'none' };
    },
    async upsertContact(phone, contact, stage, prev) {
      if (prev === undefined) prev = await this.findContactByPhone(phone); // null means "looked up, not found"
      const fields = Object.fromEntries(Object.entries({
        FirstName: contact.first_name, LastName: contact.last_name, Company: contact.company, City: contact.city, [stageField]: STAGE_LABEL[stage],
      }).filter(([, v]) => v != null));
      if (prev) {
        await call(`/sobjects/Lead/${prev.id}`, { method: 'PATCH', body: fields });
        return { id: prev.id, created: false };
      }
      // LastName and Company are required on Lead: a placeholder beats a failed insert.
      const r = await call('/sobjects/Lead', { method: 'POST', body: {
        LastName: '[not provided]', Company: '[not provided]', ...fields, Phone: phone, LeadSource: 'Phone Inquiry',
      } });
      return { id: r.id, created: true };
    },
    async logCall(contactId, { call_id, note, at = Date.now() }) {
      const r = await call('/sobjects/Task', { method: 'POST', body: {
        WhoId: contactId, Subject: `Inbound call ${call_id}`, Description: note, TaskSubtype: 'Call', CallType: 'Inbound', Status: 'Completed', ActivityDate: day(at),
      } });
      return { id: r.id };
    },
    async createTask(contactId, f, now = Date.now()) {
      const r = await call('/sobjects/Task', { method: 'POST', body: {
        WhoId: contactId, Subject: `Follow-up (${f.channel}) · ${f.owner_queue}`, Description: `Template: ${f.template_id}`,
        Status: 'Not Started', Priority: f.due_in_hours <= 4 ? 'High' : 'Normal', ActivityDate: day(now + f.due_in_hours * 3600e3),
      } });
      return { id: r.id };
    },
  };
}
