// One mock per vendor, wired to the right connector config. Used by tests, evals and the demo.
import { createHubspotMock } from './hubspot.js';
import { createSalesforceMock } from './salesforce.js';
import { createMondayMock } from './monday.js';

export function mockConfigFor(tenant) {
  if (tenant.crm === 'hubspot') { const m = createHubspotMock(); return { mock: m, cfg: { token: m.token, baseUrl: 'https://api.hubapi.com', fetchImpl: m.fetch } }; }
  if (tenant.crm === 'salesforce') { const m = createSalesforceMock(); return { mock: m, cfg: { token: m.token, instanceUrl: 'https://example.my.salesforce.com', fetchImpl: m.fetch } }; }
  if (tenant.crm === 'monday') { const m = createMondayMock(); return { mock: m, cfg: { token: m.token, boardId: m.boardId, fetchImpl: m.fetch } }; }
  throw new Error(`no mock for ${tenant.crm}`);
}
