// transcription.created carries no transcript (Aircall public docs): we fetch it by REST, then map it.
// ASSUMPTION, not verified on a live account: the REST path and the payload shape below.
// Only this file changes if the real shape differs.
import { assertValid } from '../contracts.js';

export const transcriptPath = (callId) => `/v1/calls/${callId}/transcription`;

const SPEAKER = { agent: 'ai_agent', ai_agent: 'ai_agent', external: 'caller', contact: 'caller', internal: 'human_agent', user: 'human_agent' };

/** Maps the assumed platform payload to the normalized transcript contract. */
export function mapTranscript(callId, payload) {
  const t = payload.transcription ?? payload;
  const utterances = t.content?.utterances ?? t.utterances ?? [];
  return assertValid('transcript', {
    call_id: callId,
    language: t.language ?? t.content?.language,
    segments: utterances.map((u) => ({
      speaker: SPEAKER[u.participant_type] ?? 'caller',
      start_s: Number(u.start_time ?? 0),
      text: String(u.text ?? '').trim(),
    })).filter((s) => s.text),
  });
}

/** Fetches with Basic auth (api_id:api_token). fetchImpl is injected so tests and the demo use a mock. */
export async function fetchTranscript(callId, { baseUrl, apiId, apiToken, fetchImpl = fetch }) {
  const res = await fetchImpl(baseUrl + transcriptPath(callId), {
    headers: { Authorization: 'Basic ' + Buffer.from(`${apiId}:${apiToken}`).toString('base64'), Accept: 'application/json' },
  });
  if (res.status === 404) { const e = new Error('transcript not ready'); e.retryable = true; throw e; }
  if (!res.ok) { const e = new Error(`transcript fetch ${res.status}`); e.retryable = res.status >= 500 || res.status === 429; throw e; }
  return mapTranscript(callId, await res.json());
}
