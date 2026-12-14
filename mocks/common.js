// Shared helpers for vendor mocks. A mock is a fetch() replacement: no network, same request/response contract.
export function mockFetch(route, { expectAuth }) {
  const failures = [];
  const log = [];
  const fn = async (url, init = {}) => {
    const u = new URL(url);
    const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const body = init.body ? JSON.parse(init.body) : undefined;
    log.push({ method: init.method ?? 'GET', path: u.pathname, search: u.search, body });
    if (failures.length) { const f = failures.shift(); return json(f.status, f.body ?? { message: `simulated ${f.status}` }); }
    if (!expectAuth(headers)) return json(401, { message: 'authentication required' });
    try { return await route({ method: init.method ?? 'GET', url: u, headers, body }); }
    catch (e) { return json(e.status ?? 500, e.body ?? { message: e.message }); }
  };
  fn.failNext = (status, body) => failures.push({ status, body });
  fn.log = log;
  return fn;
}
export const json = (status, data) => new Response(data == null ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
export const httpError = (status, message) => Object.assign(new Error(message), { status, body: [{ message, errorCode: 'MOCK_ERROR' }] });
