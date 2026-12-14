# Monitoring snapshot · FICTIONAL dataset

> Computed from 20 made-up calls replayed with SAMPLE answers. These numbers prove the formulas and the wiring. They are no measurement of any product.

| KPI | Value | Formula |
|---|---|---|
| Containment | 60% | calls with no transfer to a person / calls handled by the AI agent |
| AHT (talk time) | 40 s · AI-only 38 s · transferred 43 s | mean(ended_at − answered_at) |
| CSAT | 4.07 / 5 · 80% at 4-5 · 15 responses | post-call survey |
| Automation rate | 60% | written to CRM without review / processed |
| Human review rate | 35% | review_queue / processed |
| SQL created | 6 | upsert_lead with stage SQL |
| Pipeline MRR | 7,880 MXN · 3,200 BRL · 2,350,000 COP | Σ monthly plan price of each SQL (fictional price list) |
| Calls per CRM | HubSpot 10 · Salesforce 5 · monday.com 5 | |
| Model status | sample 20 | |

Alerts: human review rate 35% > 30%

Note on containment: in this flow a ready-to-buy caller is handed to a sales advisor on purpose (public inbound-qualification pattern). A real dashboard splits planned handoffs from failed containment.
