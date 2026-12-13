// Custom Actions the voice agent calls during a live call. Deterministic: no model in this path.
// Mirrors the public inbound qualification flow: Get Contact at the start, Update Contact after qualification.

const READY = new Set(['yes', 'si', 'sí', 'sim', 'true']);

export function createActions({ crmFor }) {
  return {
    async get_contact({ tenant, phone }) {
      const c = await crmFor(tenant).findContactByPhone(phone);
      return c ? { found: true, contact_id: c.id, first_name: c.first_name, last_name: c.last_name, company: c.company, stage: c.stage }
               : { found: false, contact_id: null };
    },
    async update_contact({ tenant, phone, first_name = null, last_name = null, company = null, city = null, ready_to_apply }) {
      const stage = READY.has(String(ready_to_apply ?? '').toLowerCase()) ? 'sql' : 'mql';
      const r = await crmFor(tenant).upsertContact(phone, { first_name, last_name, company, city }, stage);
      return { ok: true, contact_id: r.id, created: r.created, stage };
    },
    async book_callback({ tenant, phone, reason = 'callback requested' }) {
      const crm = crmFor(tenant);
      const c = (await crm.findContactByPhone(phone)) ?? { id: (await crm.upsertContact(phone, {}, 'mql')).id };
      const t = await crm.createTask(c.id, { channel: 'callback', due_in_hours: 2, owner_queue: 'sales', template_id: 'callback', reason: String(reason).slice(0, 200) });
      return { ok: true, task_id: t.id, due_in_hours: 2 };
    },
  };
}
