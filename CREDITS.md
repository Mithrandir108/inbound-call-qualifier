# Credits

Public Aircall content used as the platform model. Read on 13 Dec 2026.
This project is independent and is not affiliated with or endorsed by Aircall.

| What this repo models | Public source |
|---|---|
| Webhook envelope (`resource`, `event`, `timestamp`, `token`, `data`), token check in the body | https://developer.aircall.io/docs/webhooks · https://developer.aircall.io/docs/setup-webhooks |
| `call.ended` fires about 30 s after hang-up; talk time = `ended_at - answered_at` | https://developer.aircall.io/docs/calls · https://developer.aircall.io/docs/work-with-call-data |
| `transcription.created` carries no transcript: fetch it by REST | https://developer.aircall.io/docs/ai-assist |
| Custom Actions: HTTPS endpoint, bearer or API key auth, snake_case parameters, JSONPath output mapping | https://developer.aircall.io/docs/custom-actions |
| Inbound lead qualification with HubSpot: 5 intake details max, `lifecyclestage` SQL if ready else MQL, one clarifying question then "not ready" | https://support.aircall.io/en-gb/articles/38025610070557 |
| MCP as the way to expose a system's actions to Aircall agents | https://aircall.io/en-au/blog/tech/build-ai-agents-on-aircall/ |
| HubSpot, Salesforce and monday.com as featured CRM integrations | Aircall integrations marketplace page |

Webhook guides by Hookdeck were used to cross-check the envelope: https://hookdeck.com/webhooks/platforms/guide-to-aircall-webhooks-features-and-best-practices

Not verified against a live Aircall account: the exact transcription REST payload. It is mapped in one adapter so a change stays in one file.
