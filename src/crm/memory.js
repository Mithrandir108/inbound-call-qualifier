// Reference implementation of the CRM interface, in memory. Used by tests and as the spec the vendors follow.
export function createMemoryCrm(seed = []) {
  const contacts = new Map(seed.map((c, i) => [c.phone, { id: `mem-${i + 1}`, ...c }]));
  const calls = []; const tasks = [];
  let n = contacts.size;
  return {
    vendor: 'memory',
    async findContactByPhone(phone) {
      const c = contacts.get(phone);
      return c ? { id: c.id, first_name: c.first_name ?? null, last_name: c.last_name ?? null, company: c.company ?? null, city: c.city ?? null, stage: c.stage ?? 'none' } : null;
    },
    async upsertContact(phone, contact, stage) {
      const prev = contacts.get(phone);
      const clean = Object.fromEntries(Object.entries(contact).filter(([, v]) => v != null));
      if (prev) { Object.assign(prev, clean, { stage }); return { id: prev.id, created: false }; }
      const c = { id: `mem-${++n}`, phone, ...clean, stage }; contacts.set(phone, c);
      return { id: c.id, created: true };
    },
    async logCall(contactId, entry) { calls.push({ contactId, ...entry }); return { id: `call-${calls.length}` }; },
    async createTask(contactId, follow_up) { tasks.push({ contactId, ...follow_up }); return { id: `task-${tasks.length}` }; },
    _state: { contacts, calls, tasks },
  };
}
