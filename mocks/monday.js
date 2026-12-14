// monday.com GraphQL mock. Requests are parsed and validated by graphql-js against a schema subset
// written from the public API reference, then executed. A typo in a field or a wrong variable type fails here.
import { buildSchema, graphql } from 'graphql';
import { mockFetch, json } from './common.js';

const SDL = `
scalar JSON
input ItemsPageByColumnValuesQuery { column_id: String!, column_values: [String] }
type ColumnValue { id: ID!, text: String, value: JSON }
type Item { id: ID!, name: String!, column_values(ids: [String!]): [ColumnValue!]! }
type ItemsResponse { cursor: String, items: [Item!]! }
type Update { id: ID!, body: String! }
type Query { items_page_by_column_values(board_id: ID!, limit: Int, cursor: String, columns: [ItemsPageByColumnValuesQuery!]): ItemsResponse! }
type Mutation {
  create_item(board_id: ID!, item_name: String!, column_values: JSON, group_id: String): Item
  change_multiple_column_values(board_id: ID!, item_id: ID!, column_values: JSON!): Item
  create_update(item_id: ID!, body: String!): Update
  create_subitem(parent_item_id: ID!, item_name: String!, column_values: JSON): Item
}`;

export function createMondayMock(token = 'monday-test-token', boardId = '4242') {
  const schema = buildSchema(SDL);
  schema.getType('JSON').parseValue = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
  const items = new Map(); const updates = []; const subitems = []; let seq = 9000;
  const text = (v) => (v == null ? '' : typeof v === 'object' ? v.label ?? v.phone ?? JSON.stringify(v) : String(v));
  const view = (it) => ({ id: it.id, name: it.name, column_values: ({ ids }) => Object.entries(it.cols).filter(([k]) => !ids || ids.includes(k)).map(([id, v]) => ({ id, text: text(v), value: v })) });
  const board = (b) => { if (String(b) !== boardId) throw new Error(`Board ${b} not found`); };
  const root = {
    items_page_by_column_values: ({ board_id, columns }) => {
      board(board_id);
      const [{ column_id, column_values }] = columns;
      return { cursor: null, items: [...items.values()].filter((it) => column_values.includes(text(it.cols[column_id]))).slice(0, 1).map(view) };
    },
    create_item: ({ board_id, item_name, column_values }) => {
      board(board_id); const it = { id: String(++seq), name: item_name, cols: { ...(column_values ?? {}) } }; items.set(it.id, it); return view(it);
    },
    change_multiple_column_values: ({ board_id, item_id, column_values }) => {
      board(board_id); const it = items.get(item_id); if (!it) throw new Error(`Item ${item_id} not found`);
      Object.assign(it.cols, column_values); return view(it);
    },
    create_update: ({ item_id, body }) => { if (!items.has(item_id)) throw new Error('Item not found'); const u = { id: String(++seq), item_id, body }; updates.push(u); return u; },
    create_subitem: ({ parent_item_id, item_name }) => { if (!items.has(parent_item_id)) throw new Error('Parent not found'); const s = { id: String(++seq), name: item_name, cols: {}, parent: parent_item_id }; subitems.push(s); return view(s); },
  };
  const fetch = mockFetch(async ({ url, headers, body }) => {
    if (url.pathname !== '/v2') return json(404, { error_message: 'not found' });
    if (!headers['api-version']) return json(400, { error_message: 'API-Version header missing' });
    const r = await graphql({ schema, source: body.query, variableValues: body.variables, rootValue: root });
    // Like the real API, GraphQL errors come back with HTTP 200.
    return json(200, r.errors ? { errors: r.errors.map((e) => ({ message: e.message, extensions: { code: 'GRAPHQL_ERROR' } })) } : { data: r.data });
  }, { expectAuth: (h) => h.authorization === token });
  return { fetch, state: { items, updates, subitems }, token, boardId };
}
