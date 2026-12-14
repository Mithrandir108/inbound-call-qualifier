// HubSpot CRM v3 (REST). Contacts, calls and tasks, associated to the contact.
import { http } from './interface.js';

const TO_HS = { sql: 'salesqualifiedlead', mql: 'marketingqualifiedlead', customer: 'customer', none: undefined };
const FROM_HS = Object.fromEntries(Object.entries(TO_HS).filter(([, v]) => v).map(([k, v]) => [v, k]));
// HubSpot-defined association type ids: call to contact 194, task to contact 204.
const ASSOC = { call: 194, task: 204 };

export function createHubspotCrm({ baseUrl = 'https://api.hubapi.com', token, fetchImpl = fetch }) {
  const call = (path, opts = {}) => http(fetchImpl, baseUrl + path, { ...opts, vendor: 'hubspot', headers: { Authorization: `Bearer ${token}` } });
  const assoc = (contactId, typeId) => [{ to: { id: contactId }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: typeId }] }];
  const props = (contact, stage) => Object.fromEntries(Object.entries({
    firstname: contact.first_name, lastname: contact.last_name, company: contact.company, city: contact.city, lifecyclestage: TO_HS[stage],
  }).filter(([, v]) => v != null));

  return {
    vendor: 'hubspot',
    async findContactByPhone(phone) {
      const r = await call('/crm/v3/objects/contacts/search', { method: 'POST', body: {
        filterGroups: [{ filters: [{ propertyName: 'phone', operator: 'EQ', value: phone }] }],
        properties: ['firstname', 'lastname', 'company', 'city', 'lifecyclestage'], limit: 1,
      } });
      const c = r.results?.[0];
      if (!c) return null;
      const p = c.properties;
      return { id: c.id, first_name: p.firstname ?? null, last_name: p.lastname ?? null, company: p.company ?? null, city: p.city ?? null, stage: FROM_HS[p.lifecyclestage] ?? 'none' };
    },
    async upsertContact(phone, contact, stage, prev) {
      if (prev === undefined) prev = await this.findContactByPhone(phone); // null means "looked up, not found"
      if (prev) {
        await call(`/crm/v3/objects/contacts/${prev.id}`, { method: 'PATCH', body: { properties: props(contact, stage) } });
        return { id: prev.id, created: false };
      }
      const r = await call('/crm/v3/objects/contacts', { method: 'POST', body: { properties: { phone, ...props(contact, stage) } } });
      return { id: r.id, created: true };
    },
    async logCall(contactId, { call_id, note, at = Date.now() }) {
      const r = await call('/crm/v3/objects/calls', { method: 'POST', body: {
        properties: { hs_timestamp: new Date(at).toISOString(), hs_call_title: `Inbound call ${call_id}`, hs_call_body: note, hs_call_direction: 'INBOUND', hs_call_status: 'COMPLETED' },
        associations: assoc(contactId, ASSOC.call),
      } });
      return { id: r.id };
    },
    async createTask(contactId, f, now = Date.now()) {
      const r = await call('/crm/v3/objects/tasks', { method: 'POST', body: {
        properties: {
          hs_timestamp: new Date(now + f.due_in_hours * 3600e3).toISOString(),
          hs_task_subject: `Follow-up (${f.channel}) · ${f.owner_queue}`,
          hs_task_body: `Template: ${f.template_id}`,
          hs_task_status: 'NOT_STARTED', hs_task_priority: f.due_in_hours <= 4 ? 'HIGH' : 'MEDIUM',
          hs_task_type: f.channel === 'email' ? 'EMAIL' : 'CALL',
        },
        associations: assoc(contactId, ASSOC.task),
      } });
      return { id: r.id };
    },
  };
}
