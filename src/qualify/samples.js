// Showcase mode helper. Returns the hand-written reference qualification for a fixture call.
// Status is 'sample' (never 'ok'), so no screen, log or report can present it as a model output.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { cases } from '../fixtures.js';

const file = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'samples', 'qualifications.json'), 'utf8'));
export const SAMPLE_LABEL = file._label;
const byCallId = new Map(file.samples.map((s) => [cases.find((c) => c.id === s.case_id).call.id, s.qualification]));

export function createSampleQualifier() {
  return async (transcript) => {
    const q = byCallId.get(transcript.call_id);
    return q ? { status: 'sample', qualification: structuredClone(q), label: SAMPLE_LABEL } : { status: 'pending_model' };
  };
}
