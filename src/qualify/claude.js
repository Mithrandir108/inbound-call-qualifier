// The one model step. Code builds the input, forces one strict tool call, and re-validates the output.
// Showcase mode: without ANTHROPIC_API_KEY nothing is sent and the result is { status: 'pending_model' }.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { schemas, validate } from '../contracts.js';
import { maskPII } from './guards.js';

export const PROMPT_VERSION = 'qualify.v1';
const PROMPT = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'prompts', `${PROMPT_VERSION}.md`), 'utf8');
export const DEFAULT_MODEL = 'claude-haiku-5-5';
const TOOL = 'submit_qualification';

// Strict tool use supports a JSON Schema subset: numeric and length bounds are removed for the model.
// The full schema (with bounds) is re-applied by the code after parsing.
const UNSUPPORTED = new Set(['minimum', 'maximum', 'minLength', 'maxLength', 'maxItems', 'minItems', '$id', 'title', 'pattern']);
export function toStrictSchema(node) {
  if (Array.isArray(node)) return node.map(toStrictSchema);
  if (!node || typeof node !== 'object') return node;
  return Object.fromEntries(Object.entries(node).filter(([k]) => !UNSUPPORTED.has(k)).map(([k, v]) => [k, toStrictSchema(v)]));
}

export const tool = {
  name: TOOL,
  description: 'Submit the qualification of one inbound call. Call it exactly once.',
  strict: true,
  input_schema: toStrictSchema(schemas.qualification),
};

/** Transcript to model input: masked, indexed, wrapped as data. */
export function renderTranscript(transcript) {
  const lines = transcript.segments.map((s, i) => `[${i}] ${s.speaker}: ${maskPII(s.text).text}`);
  return `Language: ${transcript.language}\n<transcript>\n${lines.join('\n')}\n</transcript>`;
}

// No temperature, top_p or top_k: Claude Haiku 5.5 rejects them.
// https://platform.claude.com/docs/en/models/haiku-4-5/migration-guide
export function buildRequest(transcript, { model = process.env.MODEL ?? DEFAULT_MODEL } = {}) {
  return {
    model,
    max_tokens: 600,
    system: PROMPT,
    tools: [tool],
    tool_choice: { type: 'tool', name: TOOL },
    messages: [{ role: 'user', content: renderTranscript(transcript) }],
  };
}

/**
 * Returns one of:
 *  { status: 'ok', qualification, usage, ms, model }
 *  { status: 'pending_model' }                      no key: showcase mode
 *  { status: 'invalid_output', errors }             schema failed after parsing
 *  { status: 'model_error', error, retryable }      API down, timeout, refusal
 */
export function createClaudeQualifier({ client, apiKey = process.env.ANTHROPIC_API_KEY, model, timeoutMs = Number(process.env.MODEL_TIMEOUT_MS) || 8000, clock = Date.now } = {}) {
  return async function qualify(transcript) {
    if (!client && !apiKey) return { status: 'pending_model' };
    if (!client) {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 1 });
    }
    const req = buildRequest(transcript, { model });
    const t0 = clock();
    let res;
    try { res = await client.messages.create(req); }
    catch (err) {
      const status = err.status ?? 0;
      return { status: 'model_error', error: err.message, retryable: status === 0 || status === 429 || status >= 500 };
    }
    const meta = { usage: res.usage, ms: clock() - t0, model: req.model };
    const block = res.content?.find((b) => b.type === 'tool_use' && b.name === TOOL);
    if (!block) return { status: 'model_error', error: `no ${TOOL} call (stop_reason ${res.stop_reason})`, retryable: false, ...meta };
    const v = validate('qualification', block.input);
    if (!v.ok) return { status: 'invalid_output', errors: v.errors, ...meta };
    return { status: 'ok', qualification: block.input, ...meta };
  };
}
