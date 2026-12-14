// Zapier Platform CLI app. Same API as n8n: the Zap owns the sequence, the service owns the judgement.
// Typical Zap: Aircall "Call ended" (native trigger) -> Qualify call -> Filter -> Apply CRM command.
const { version: platformVersion } = require('zapier-platform-core');
const { version } = require('./package.json');

const authentication = {
  type: 'custom',
  fields: [
    { key: 'base_url', label: 'Service URL', required: true, helpText: 'e.g. https://qualifier.example.com' },
    { key: 'api_token', label: 'API token', required: true, type: 'password' },
  ],
  test: { url: '{{bundle.authData.base_url}}/v1/results', method: 'GET' },
  connectionLabel: '{{bundle.authData.base_url}}',
};

const addBearer = (request, z, bundle) => {
  if (bundle.authData.api_token) request.headers.Authorization = `Bearer ${bundle.authData.api_token}`;
  return request;
};

// Turn API errors into messages a Zap owner can act on.
const handleErrors = (response, z) => {
  if (response.status === 401) throw new z.errors.RefreshAuthError('The API token was refused.');
  if (response.status === 422) throw new z.errors.Error(`Rejected by the contract: ${response.json?.error}`, 'ContractError', 422);
  if (response.status >= 500 || response.status === 429) throw new z.errors.ThrottledError('Service busy, Zapier will retry.', 30);
  return response;
};

const parseJsonField = (z, label, value) => {
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { throw new z.errors.Error(`${label} must be valid JSON`, 'InvalidInput', 400); }
};

const newProcessedCall = {
  key: 'new_processed_call',
  noun: 'Call',
  display: { label: 'New Processed Call', description: 'Triggers when a call has been qualified and written to the CRM.' },
  operation: {
    perform: async (z, bundle) => {
      const r = await z.request({ url: `${bundle.authData.base_url}/v1/results` });
      // Zapier dedupes on `id`: one item per call.
      return r.data.map((x) => ({ id: String(x.call_id), ...x })).reverse();
    },
    sample: { id: '880001', call_id: 880001, applied: true, crm: 'hubspot', record_id: '101', created: true, stage: 'sql', task_id: '103', action: 'upsert_lead', at: '2026-12-13T00:00:00.000Z' },
  },
};

const qualifyCall = {
  key: 'qualify_call',
  noun: 'Qualification',
  display: { label: 'Qualify Call', description: 'Runs guards, the Claude step and the business rules. Returns a CRM command; writes nothing.' },
  operation: {
    inputFields: [
      { key: 'tenant_id', label: 'Tenant', required: true, choices: { 'nubia-solar': 'Nubia Solar (HubSpot)', 'rota-fretes': 'Rota Fretes (Salesforce)', 'andes-cowork': 'Andes Cowork (monday.com)' } },
      { key: 'call', label: 'Call (JSON)', required: true, type: 'text' },
      { key: 'transcript', label: 'Transcript (JSON)', required: true, type: 'text' },
    ],
    perform: async (z, bundle) => {
      const r = await z.request({ method: 'POST', url: `${bundle.authData.base_url}/v1/qualify`, body: {
        tenant_id: bundle.inputData.tenant_id,
        call: parseJsonField(z, 'Call', bundle.inputData.call),
        transcript: parseJsonField(z, 'Transcript', bundle.inputData.transcript),
      } });
      // Flatten the key fields so a Zapier Filter step can branch on them.
      return { ...r.data, action: r.data.command.action, stage: r.data.command.stage };
    },
    sample: { model_status: 'sample', action: 'upsert_lead', stage: 'sql', needs_human: false, fired: ['rule: ready to buy = SQL'], command: {} },
  },
};

const applyCrmCommand = {
  key: 'apply_crm_command',
  noun: 'CRM record',
  display: { label: 'Apply CRM Command', description: 'Writes the command to HubSpot, Salesforce or monday.com: record, call log, follow-up task.' },
  operation: {
    inputFields: [{ key: 'command', label: 'Command (JSON)', required: true, type: 'text', helpText: 'Map the "command" output of Qualify Call.' }],
    perform: async (z, bundle) => {
      const r = await z.request({ method: 'POST', url: `${bundle.authData.base_url}/v1/crm/apply`, body: { command: parseJsonField(z, 'Command', bundle.inputData.command) } });
      return r.data;
    },
    sample: { applied: true, crm: 'hubspot', record_id: '101', created: true, stage: 'sql', task_id: '103' },
  },
};

module.exports = {
  version,
  platformVersion,
  authentication,
  beforeRequest: [addBearer],
  afterResponse: [handleErrors],
  triggers: { [newProcessedCall.key]: newProcessedCall },
  creates: { [qualifyCall.key]: qualifyCall, [applyCrmCommand.key]: applyCrmCommand },
};
