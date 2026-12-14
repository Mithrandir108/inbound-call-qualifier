// Discovery notes -> agent config. 1 Claude call with a strict form; code checks everything after (lint.js).
// Showcase mode: no key gives pending_model; createSampleGenerator() returns hand-written configs labelled SAMPLE.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, basename } from 'node:path';
import { schemas, validate } from '../contracts.js';
import { toStrictSchema, DEFAULT_MODEL } from '../qualify/claude.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PROMPT_VERSION = 'discovery-to-config.v1';
const PROMPT = readFileSync(join(root, 'prompts', `${PROMPT_VERSION}.md`), 'utf8');
const TOOL = 'submit_agent_config';

/** Strict schemas are sent without $ref: definitions are inlined. */
export function inlineRefs(schema) {
  const defs = schema.$defs ?? {};
  const walk = (n) => {
    if (Array.isArray(n)) return n.map(walk);
    if (!n || typeof n !== 'object') return n;
    if (n.$ref) return walk(defs[n.$ref.split('/').pop()]);
    return Object.fromEntries(Object.entries(n).filter(([k]) => k !== '$defs').map(([k, v]) => [k, walk(v)]));
  };
  return walk(schema);
}

export const tool = { name: TOOL, description: 'Submit the agent configuration. Call it exactly once.', strict: true, input_schema: toStrictSchema(inlineRefs(schemas['agent-config'])) };

export function buildRequest(notes, { model = process.env.MODEL ?? DEFAULT_MODEL } = {}) {
  return { model, max_tokens: 2500, temperature: 0, system: PROMPT, tools: [tool], tool_choice: { type: 'tool', name: TOOL }, messages: [{ role: 'user', content: `<notes>\n${notes}\n</notes>` }] };
}

export function createGenerator({ client, apiKey = process.env.ANTHROPIC_API_KEY, model } = {}) {
  return async (notes) => {
    if (!client && !apiKey) return { status: 'pending_model' };
    if (!client) { const { default: Anthropic } = await import('@anthropic-ai/sdk'); client = new Anthropic({ apiKey, timeout: 30000, maxRetries: 1 }); }
    let res;
    try { res = await client.messages.create(buildRequest(notes, { model })); }
    catch (e) { return { status: 'model_error', error: e.message }; }
    const block = res.content?.find((b) => b.type === 'tool_use' && b.name === TOOL);
    if (!block) return { status: 'model_error', error: 'no form returned' };
    const v = validate('agent-config', block.input);
    return v.ok ? { status: 'ok', config: block.input, usage: res.usage } : { status: 'invalid_output', errors: v.errors };
  };
}

const sampleDir = join(root, 'samples', 'agent-configs');
const SAMPLES = Object.fromEntries(readdirSync(sampleDir).filter((f) => f.endsWith('.json')).map((f) => [basename(f, '.json'), JSON.parse(readFileSync(join(sampleDir, f), 'utf8'))]));
export const SAMPLE_LABEL = 'SAMPLE · config written by the builder from the notes. Not Claude output.';

/** Showcase: matches notes to a hand-written config by the file name the CLI passes. */
export function createSampleGenerator() {
  return async (notes, { sampleId } = {}) => {
    const s = SAMPLES[sampleId];
    return s ? { status: 'sample', config: structuredClone(s.config), label: SAMPLE_LABEL } : { status: 'pending_model' };
  };
}
