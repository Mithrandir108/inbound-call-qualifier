// monday.com API v2 (GraphQL). A "Leads" board; one item per caller.
// Column ids differ per account, so they come from tenant config.
// All values travel as GraphQL variables: no string building, no injection.
import { CrmError } from './interface.js';

const STAGE_LABEL = { sql: 'SQL', mql: 'MQL', customer: 'Customer' };
const FROM_LABEL = { SQL: 'sql', MQL: 'mql', Customer: 'customer' };

export const DEFAULT_COLUMNS = { phone: 'phone', first_name: 'first_name', last_name: 'last_name', company: 'company', city: 'city', stage: 'status' };

const Q = {
  find: `query FindByPhone($board: ID!, $columns: [ItemsPageByColumnValuesQuery!]) {
  items_page_by_column_values(board_id: $board, limit: 1, columns: $columns) { items { id name column_values { id text } } }
}`,
  create: `mutation CreateLead($board: ID!, $name: String!, $values: JSON) {
  create_item(board_id: $board, item_name: $name, column_values: $values) { id }
}`,
  update: `mutation UpdateLead($board: ID!, $item: ID!, $values: JSON!) {
  change_multiple_column_values(board_id: $board, item_id: $item, column_values: $values) { id }
}`,
  note: `mutation LogCall($item: ID!, $body: String!) { create_update(item_id: $item, body: $body) { id } }`,
  task: `mutation CreateFollowUp($parent: ID!, $name: String!, $values: JSON) {
  create_subitem(parent_item_id: $parent, item_name: $name, column_values: $values) { id }
}`,
};

export function createMondayCrm({ token, boardId, columns = DEFAULT_COLUMNS, country = 'CO', apiVersion = '2025-04', url = 'https://api.monday.com/v2', fetchImpl = fetch }) {
  async function gql(query, variables) {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token, 'API-Version': apiVersion },
      body: JSON.stringify({ query, variables }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new CrmError(`monday ${res.status}: ${data.error_message ?? data.errors?.[0]?.message ?? res.statusText}`, { status: res.status, vendor: 'monday' });
    // GraphQL reports many errors with HTTP 200: treat them as failures, retry only on rate limits.
    if (data.errors?.length) {
      const code = data.errors[0].extensions?.code;
      throw new CrmError(`monday graphql: ${data.errors.map((e) => e.message).join('; ')}`, { status: 200, retryable: ['ComplexityException', 'RATE_LIMIT_EXCEEDED'].includes(code), vendor: 'monday' });
    }
    return data.data;
  }

  const values = (phone, contact, stage) => {
    const v = {};
    if (phone) v[columns.phone] = { phone, countryShortName: country };
    for (const k of ['first_name', 'last_name', 'company', 'city']) if (contact[k] != null) v[columns[k]] = contact[k];
    if (STAGE_LABEL[stage]) v[columns.stage] = { label: STAGE_LABEL[stage] };
    return JSON.stringify(v);
  };

  return {
    vendor: 'monday',
    async findContactByPhone(phone) {
      const d = await gql(Q.find, { board: String(boardId), columns: [{ column_id: columns.phone, column_values: [phone] }] });
      const it = d.items_page_by_column_values.items[0];
      if (!it) return null;
      const col = Object.fromEntries(it.column_values.map((c) => [c.id, c.text || null]));
      return { id: it.id, first_name: col[columns.first_name] ?? null, last_name: col[columns.last_name] ?? null, company: col[columns.company] ?? null, city: col[columns.city] ?? null, stage: FROM_LABEL[col[columns.stage]] ?? 'none' };
    },
    async upsertContact(phone, contact, stage, prev) {
      if (prev === undefined) prev = await this.findContactByPhone(phone); // null means "looked up, not found"
      if (prev) {
        await gql(Q.update, { board: String(boardId), item: prev.id, values: values(null, contact, stage) });
        return { id: prev.id, created: false };
      }
      const name = [contact.first_name, contact.last_name].filter(Boolean).join(' ') || phone;
      const d = await gql(Q.create, { board: String(boardId), name, values: values(phone, contact, stage) });
      return { id: d.create_item.id, created: true };
    },
    async logCall(itemId, { call_id, note }) {
      const d = await gql(Q.note, { item: itemId, body: `Inbound call ${call_id}\n${note}` });
      return { id: d.create_update.id };
    },
    async createTask(itemId, f) {
      const d = await gql(Q.task, { parent: itemId, name: `Follow-up (${f.channel}) · ${f.owner_queue} · due in ${f.due_in_hours} h`, values: JSON.stringify({}) });
      return { id: d.create_subitem.id };
    },
  };
}
