# Inbound Call Qualifier

> **Showcase mode.** The Claude API key is paused for this build. Every model output shown in this repo is either a hand-written sample labelled `SAMPLE` or marked `pending`. No fallback output is presented as model output.

An inbound call ends. This service qualifies the caller and updates the right CRM record within one minute, then queues the follow-up.
Built for a Forward Deployed Engineer application, on a fictional LatAm dataset: 3 made-up companies, 20 calls in Spanish (MX, CO), Portuguese (BR) and English.

## Status

| Milestone | What it proves | Status |
|---|---|---|
| 1 · Contracts & fictional data | JSON Schema at every boundary, 20 labelled calls | tested |
| 2 · Webhooks & Custom Actions API | Webhook token check, idempotency, retry queue, REST endpoints for the voice agent (OpenAPI) | tested |
| 3 · CRM connector ×3 | HubSpot (REST), Salesforce (REST), monday.com (GraphQL) behind one interface | pending |
| 4 · Code-controlled Claude step | Versioned prompt, strict output, business rules in code | pending |
| 5 · Low-code orchestration | n8n workflow, Zapier app, Make app, Workato connector | pending |
| 6 · MCP server | Same tools over the Model Context Protocol | pending |
| 7 · Evals & monitoring | pass@1, pass^3, CI gate, containment, AHT, CSAT, MRR pipeline | pending |
| 8 · Demo UI | Split screen, 3 one-click scenarios | pending |

## Run it

```bash
npm install
npm test
npm start          # local server on :8787 with an in-memory CRM
```

## Repo map

```
contracts/   JSON Schemas: webhook envelope, call, transcript, qualification, CRM command, tenant
fixtures/    fictional tenants and 20 labelled calls (reference answers for the evals)
openapi/     Custom Actions spec (OpenAPI 3.1)
src/         pipeline code: ingress/ (webhooks, transcript adapter), actions, queue, crm/
tests/       node:test suites
```

## Data & credits

- All data is fictional. See `fixtures/` notices.
- The platform model (webhook envelope, `call.ended`, `transcription.created`, Custom Actions, MCP for agents, the inbound lead qualification flow) is taken from Aircall's public documentation. Sources are listed in [CREDITS.md](CREDITS.md).
- This project is independent and is not affiliated with or endorsed by Aircall.
