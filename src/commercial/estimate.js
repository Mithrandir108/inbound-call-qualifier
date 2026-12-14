// Minutes and MRR for AI Voice Agent usage. Every input is explicit: nothing defaults to a guess.
// Price book: commercial/price-book.json, public list prices with their date and sources.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const PRICE_BOOK = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'commercial', 'price-book.json'), 'utf8'));

import * as P from './pricing.js';
export const billableFromDurations = (seconds, book = PRICE_BOOK) => P.billableFromDurations(seconds, book);
export const estimate = (i, book = PRICE_BOOK) => P.estimate(i, book);

/** People-minutes freed: only computed when a containment figure is given by the user or measured. */
export function peopleMinutes({ calls_per_month, ai_share, containment, human_aht_s }) {
  if ([containment, human_aht_s].some((x) => typeof x !== 'number')) return null;
  return Math.round((calls_per_month * ai_share * containment * human_aht_s) / 60);
}

/** Inputs measured on a call log: mean AI minutes and the share of calls under the threshold. */
export function inputsFromLog(rows, book = PRICE_BOOK) {
  const ai = rows.filter((r) => r.ai_talk_s > 0);
  const billable = ai.filter((r) => r.ai_talk_s >= book.billing.min_billable_seconds); // mean over billable calls, short ones counted apart
  return {
    ai_minutes_per_call: Math.round((billable.reduce((a, r) => a + r.ai_talk_s, 0) / billable.length / 60) * 100) / 100,
    short_call_share: Math.round((ai.filter((r) => r.ai_talk_s < book.billing.min_billable_seconds).length / ai.length) * 1000) / 1000,
    calls_in_log: rows.length,
  };
}
