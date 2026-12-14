# Live n8n run

> n8n 1.123.108 on the build machine, workflow imported from `inbound-call-qualifier.workflow.json`. Model answers: SAMPLE (hand-written, not Claude). CRMs: vendor mocks behind the service.

2026-12-14T08:41:42.859Z · 41 webhooks posted · all answered 200 · **20/20 calls routed as labelled**

| Case | CRM | Expected | Written by n8n | Stage |
|---|---|---|---|---|
| c01 | hubspot | upsert_lead | upsert_lead | sql |
| c02 | hubspot | upsert_lead | upsert_lead | mql |
| c03 | hubspot | upsert_lead | upsert_lead | mql |
| c04 | hubspot | log_support_call | log_support_call | customer |
| c05 | hubspot | review_queue | review_queue | customer |
| c06 | hubspot | review_queue | review_queue | none |
| c07 | hubspot | upsert_lead | upsert_lead | sql |
| c08 | - | discard (no write) | discard (no write) | - |
| c09 | hubspot | upsert_lead | upsert_lead | sql |
| c10 | hubspot | review_queue | review_queue | sql |
| c11 | salesforce | upsert_lead | upsert_lead | sql |
| c12 | salesforce | upsert_lead | upsert_lead | mql |
| c13 | salesforce | log_support_call | log_support_call | customer |
| c14 | salesforce | review_queue | review_queue | none |
| c15 | salesforce | review_queue | review_queue | none |
| c16 | monday | upsert_lead | upsert_lead | sql |
| c17 | monday | upsert_lead | upsert_lead | mql |
| c18 | monday | review_queue | review_queue | customer |
| c19 | monday | review_queue | review_queue | none |
| c20 | monday | upsert_lead | upsert_lead | sql |
