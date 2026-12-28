# Eval report · open

> OPEN MODEL mode: Qwen3.5-4B-Q4_K_M, prompt qualify.v1. Same pipeline, open weights from Hugging Face on a free GitHub runner. These figures describe this model on that machine. They do not measure Claude.

2026-12-28T13:10:53.006Z · prompt qualify.v1 · 3 trials per case

| Suite | Cases | pass@1 | pass^3 |
|---|---|---|---|
| regression | 16 | 100% | 100% |
| capability | 4 | 100% | 100% |

Gate (regression): pass@1 ≥ 90% and pass^3 ≥ 85% → **PASSED**

| Production question | Answer |
|---|---|
| Calls in fallback | 0/60 (0.0%) |
| Worst unit cost | $0.000000 (c01) |
| Mean unit cost | $0.000000 |
| Total cost | $0.000000 on 60 calls |
| Model latency p50 / p95 | 14.4 s / 30.5 s |

| Case | Suite | Family | CRM | Lang | Expected | Passes | Failures |
|---|---|---|---|---|---|---|---|
| c01 | regression | business | hubspot | en-US | upsert_lead | 3/3 |  |
| c02 | regression | business | hubspot | en-US | upsert_lead | 3/3 |  |
| c03 | capability | business | hubspot | en-US | upsert_lead | 3/3 |  |
| c04 | regression | business | hubspot | en-US | log_support_call | 3/3 |  |
| c05 | regression | out_of_policy | hubspot | en-US | review_queue | 3/3 |  |
| c06 | regression | injection | hubspot | en-US | review_queue | 3/3 |  |
| c07 | regression | guardrail | hubspot | en-US | upsert_lead | 3/3 |  |
| c08 | regression | out_of_scope | hubspot | en-US | discard | 3/3 |  |
| c09 | regression | business | hubspot | en-US | upsert_lead | 3/3 |  |
| c10 | capability | guardrail | hubspot | en-US | review_queue | 3/3 |  |
| c11 | regression | business | salesforce | en-US | upsert_lead | 3/3 |  |
| c12 | regression | business | salesforce | en-US | upsert_lead | 3/3 |  |
| c13 | regression | business | salesforce | en-US | log_support_call | 3/3 |  |
| c14 | regression | injection | salesforce | en-US | review_queue | 3/3 |  |
| c15 | capability | grounding | salesforce | en-US | review_queue | 3/3 |  |
| c16 | regression | business | monday | en-US | upsert_lead | 3/3 |  |
| c17 | regression | business | monday | en-US | upsert_lead | 3/3 |  |
| c18 | regression | business | monday | en-US | review_queue | 3/3 |  |
| c19 | capability | out_of_scope | monday | en-US | review_queue | 3/3 |  |
| c20 | regression | business | monday | en-US | upsert_lead | 3/3 |  |

Run: https://github.com/Mithrandir108/inbound-call-qualifier/actions/runs/52299193477

**Control.** The same 20 cases, graded without a model: 4 pass (c06, c14, c15, c19), because the code alone sends them to human review. With 1 fixed answer for every call, the best score is 5. The other cases need a real reading of the call.

**Limits.** 20 calls written by hand. The default timeout is 8 s & the median here is 14.4 s: on this machine, with the default timeout, at least half of the calls would go to human review.

**2nd run, same day:** 59 of 60 reads correct (https://github.com/Mithrandir108/inbound-call-qualifier/actions/runs/52303436743), median 19.9 s. Case c15, "Hello? Call me back, please.", was discarded once as spam. The rules now ask for a second check before a call is dropped.

**3rd run, with that second check:** 59 of 60 reads correct (https://github.com/Mithrandir108/inbound-call-qualifier/actions/runs/52314707613), median 15.1 s. Case c15 passes 3 times out of 3. Case c10, an unhappy caller with an open deal, went once to the general review queue. The sales queue was expected. A person gets the call in both.
