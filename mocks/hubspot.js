// HubSpot CRM v3 mock: contacts search/create/patch, calls, tasks. Validates shapes the real API rejects.
import { mockFetch, json, httpError } from './common.js';

const LIFECYCLE = ['subscriber', 'lead', 'marketingqualifiedlead', 'salesqualifiedlead', 'opportunity', 'customer', 'evangelist', 'other'];

export function createHubspotMock(token = 'hs-test-token') {
  const contacts = new Map(); const calls = []; const tasks = []; let seq = 100;
  const checkProps = (p) => {
    if (!p || typeof p !== 'object') throw httpError(400, 'properties is required');
    if (p.lifecyclestage && !LIFECYCLE.includes(p.lifecyclestage)) throw httpError(400, `invalid lifecyclestage ${p.lifecyclestage}`);
  };
  const checkAssoc = (a, typeId) => {
    if (!a?.[0]?.to?.id || a[0].types?.[0]?.associationTypeId !== typeId) throw httpError(400, `association type ${typeId} required`);
    if (!contacts.has(a[0].to.id)) throw httpError(404, 'contact not found');
  };
  const fetch = mockFetch(async ({ method, url, body }) => {
    const p = url.pathname;
    if (method === 'POST' && p === '/crm/v3/objects/contacts/search') {
      const f = body?.filterGroups?.[0]?.filters?.[0];
      if (f?.propertyName !== 'phone' || f?.operator !== 'EQ') throw httpError(400, 'unsupported filter');
      const results = [...contacts.values()].filter((c) => c.properties.phone === f.value).slice(0, body.limit ?? 10);
      return json(200, { total: results.length, results });
    }
    if (method === 'POST' && p === '/crm/v3/objects/contacts') {
      checkProps(body.properties);
      if ([...contacts.values()].some((c) => c.properties.phone === body.properties.phone)) throw httpError(409, 'contact already exists');
      const c = { id: String(++seq), properties: { ...body.properties } }; contacts.set(c.id, c);
      return json(201, c);
    }
    const m = p.match(/^\/crm\/v3\/objects\/contacts\/(\w+)$/);
    if (method === 'PATCH' && m) {
      const c = contacts.get(m[1]); if (!c) throw httpError(404, 'contact not found');
      checkProps(body.properties); Object.assign(c.properties, body.properties);
      return json(200, c);
    }
    if (method === 'POST' && p === '/crm/v3/objects/calls') {
      checkAssoc(body.associations, 194);
      if (!body.properties?.hs_timestamp) throw httpError(400, 'hs_timestamp is required');
      const c = { id: String(++seq), ...body }; calls.push(c); return json(201, c);
    }
    if (method === 'POST' && p === '/crm/v3/objects/tasks') {
      checkAssoc(body.associations, 204);
      if (!body.properties?.hs_timestamp) throw httpError(400, 'hs_timestamp is required');
      const t = { id: String(++seq), ...body }; tasks.push(t); return json(201, t);
    }
    return json(404, { message: `no route ${method} ${p}` });
  }, { expectAuth: (h) => h.authorization === `Bearer ${token}` });
  return { fetch, state: { contacts, calls, tasks }, token };
}
