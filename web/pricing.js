// Pure pricing logic, no Node APIs: the calculator page imports this same file.

/** Billable minutes from per-call durations: decimal minutes, calls under the threshold free. */
export function billableFromDurations(seconds, book) {
  const min = book.billing.min_billable_seconds;
  return seconds.filter((s) => s >= min).reduce((a, s) => a + Math.round((s / 60) * 100) / 100, 0);
}

/**
 * @param {object} i
 * @param {number} i.calls_per_month        inbound calls
 * @param {number} i.ai_share               share of calls the AI agent answers (1 = front door for every call)
 * @param {number} i.ai_minutes_per_call    mean AI minutes per answered call
 * @param {number} [i.short_call_share=0]   share of AI calls under the billing threshold
 * @param {string} [i.currency='USD']
 */
export function estimate(i, book) {
  for (const k of ['calls_per_month', 'ai_share', 'ai_minutes_per_call']) {
    if (typeof i[k] !== 'number' || Number.isNaN(i[k]) || i[k] < 0) throw new Error(`${k} is required (a number ≥ 0): no default is assumed`);
  }
  if (i.ai_share > 1) throw new Error('ai_share is a share between 0 and 1');
  const cur = i.currency ?? 'USD'; const p = book.currencies[cur];
  if (!p) throw new Error(`no price list for ${cur}`);
  const aiCalls = i.calls_per_month * i.ai_share;
  const billable = aiCalls * (1 - (i.short_call_share ?? 0)) * i.ai_minutes_per_call;
  const afterFree = Math.max(0, billable - book.billing.free_minutes_per_month);
  const r2 = (x) => Math.round(x * 100) / 100;

  const options = [{ plan: 'Pay as you go', monthly: r2(afterFree * p.payg_per_min), detail: `${Math.round(afterFree)} min × ${p.payg_per_min} after ${book.billing.free_minutes_per_month} free` }];
  for (const b of p.bundles) {
    const over = Math.max(0, afterFree - b.minutes);
    options.push({ plan: `${b.minutes.toLocaleString('en-US')}-minute bundle`, monthly: r2(b.price + over * p.payg_per_min), detail: over ? `${b.price} + ${Math.round(over)} min overage` : `${b.price}, ${Math.round(b.minutes - afterFree)} min unused` });
  }
  const custom = p.custom_above_minutes != null && afterFree > p.custom_above_minutes;
  const best = options.reduce((a, b) => (b.monthly < a.monthly ? b : a));
  return {
    currency: cur, price_book_date: book.read_on,
    ai_calls: Math.round(aiCalls), billable_minutes: Math.round(billable), minutes_after_free: Math.round(afterFree),
    options, best, mrr: best.monthly, arr: r2(best.monthly * 12),
    custom_pricing_zone: custom,
    note: custom ? `Above ${p.custom_above_minutes.toLocaleString('en-US')} minutes the list sends to custom pricing: the figure is a ceiling.` : null,
  };
}

