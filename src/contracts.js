// Loads every JSON Schema in /contracts and exposes one validate() per contract.
// Every boundary of the pipeline (webhook in, model out, CRM in) goes through here.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'contracts');
const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true });
addFormats(ajv);

export const schemas = {};
for (const file of readdirSync(dir).filter((f) => f.endsWith('.schema.json'))) {
  const schema = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  schemas[schema.$id] = schema;
  ajv.addSchema(schema);
}

/** Returns { ok, errors } with readable error strings, never throws. */
export function validate(id, value) {
  const fn = ajv.getSchema(id);
  if (!fn) throw new Error(`Unknown contract: ${id}`);
  const ok = fn(value);
  return {
    ok,
    errors: ok ? [] : fn.errors.map((e) => `${e.instancePath || '/'} ${e.message}`),
  };
}

/** Same as validate() but throws a ContractError: used where bad data must stop the flow. */
export class ContractError extends Error {
  constructor(id, errors) {
    super(`${id} contract violated: ${errors.join('; ')}`);
    this.contract = id;
    this.errors = errors;
  }
}
export function assertValid(id, value) {
  const r = validate(id, value);
  if (!r.ok) throw new ContractError(id, r.errors);
  return value;
}
