// Salesforce REST mock: SOQL query on Lead by Phone, Lead insert/update, Task insert.
import { mockFetch, json, httpError } from './common.js';

export function createSalesforceMock(token = 'sf-test-token', stageField = 'Lifecycle_Stage__c') {
  const leads = new Map(); const tasks = []; let seq = 0;
  const id = (p) => `${p}${String(++seq).padStart(15, '0')}`;
  const base = '/services/data/v62.0';
  const fetch = mockFetch(async ({ method, url, body }) => {
    const p = url.pathname;
    if (method === 'GET' && p === `${base}/query`) {
      const q = url.searchParams.get('q');
      const m = q.match(/^SELECT (.+) FROM Lead WHERE Phone = '((?:[^'\\]|\\.)*)' LIMIT 1$/);
      if (!m) throw httpError(400, 'MALFORMED_QUERY');
      const phone = m[2].replace(/\\(.)/g, '$1');
      const fields = m[1].split(',').map((s) => s.trim());
      const records = [...leads.values()].filter((l) => l.Phone === phone).map((l) => Object.fromEntries([['attributes', { type: 'Lead' }], ...fields.map((f) => [f, l[f] ?? null])]));
      return json(200, { totalSize: records.length, done: true, records });
    }
    if (method === 'POST' && p === `${base}/sobjects/Lead`) {
      if (!body.LastName || !body.Company) throw httpError(400, 'REQUIRED_FIELD_MISSING: LastName, Company');
      const l = { Id: id('00Q'), ...body }; leads.set(l.Id, l);
      return json(201, { id: l.Id, success: true, errors: [] });
    }
    const m = p.match(new RegExp(`^${base}/sobjects/Lead/(\\w+)$`));
    if (method === 'PATCH' && m) {
      const l = leads.get(m[1]); if (!l) throw httpError(404, 'NOT_FOUND');
      if ('LastName' in body && !body.LastName) throw httpError(400, 'REQUIRED_FIELD_MISSING: LastName');
      Object.assign(l, body); return json(204, null);
    }
    if (method === 'POST' && p === `${base}/sobjects/Task`) {
      if (!leads.has(body.WhoId)) throw httpError(400, 'INVALID_CROSS_REFERENCE_KEY: WhoId');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(body.ActivityDate ?? '')) throw httpError(400, 'ActivityDate must be YYYY-MM-DD');
      const t = { Id: id('00T'), ...body }; tasks.push(t);
      return json(201, { id: t.Id, success: true, errors: [] });
    }
    return json(404, [{ message: `no route ${method} ${p}`, errorCode: 'NOT_FOUND' }]);
  }, { expectAuth: (h) => h.authorization === `Bearer ${token}` });
  return { fetch, state: { leads, tasks }, token, stageField };
}
