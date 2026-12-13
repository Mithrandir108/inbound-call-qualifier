// Picks the connector from tenant config. The pipeline never knows which CRM it talks to.
import { withStageGuard } from './interface.js';
import { createHubspotCrm } from './hubspot.js';
import { createSalesforceCrm } from './salesforce.js';
import { createMondayCrm } from './monday.js';
import { createMemoryCrm } from './memory.js';

export function createCrm(tenant, cfg = {}) {
  const make = {
    hubspot: () => createHubspotCrm({ token: cfg.token, baseUrl: cfg.baseUrl, fetchImpl: cfg.fetchImpl }),
    salesforce: () => createSalesforceCrm({ instanceUrl: cfg.instanceUrl, token: cfg.token, stageField: cfg.stageField, fetchImpl: cfg.fetchImpl }),
    monday: () => createMondayCrm({ token: cfg.token, boardId: cfg.boardId, columns: cfg.columns, country: tenant.country, fetchImpl: cfg.fetchImpl }),
    memory: () => createMemoryCrm(),
  }[tenant.crm];
  if (!make) throw new Error(`No connector for CRM "${tenant.crm}"`);
  return withStageGuard(make());
}
