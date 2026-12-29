# Inbound Call Qualifier

**Live:** [Demo](https://claude.ai/artifact/1X2SWyc18uyPmTmeK669qo) · [Build note](https://claude.ai/artifact/BDBJutVtfiu2z3dJ8fr4Ws) · [Deal value](https://claude.ai/artifact/8waxkiRnkLoPQT7FEA5e8x)

**143/143 tests · 20/20 calls routed as labelled in a live n8n run · 3 CRMs behind 1 connector · voice scenarios in English, Spanish & Portuguese · live model eval pending.**

> **Showcase mode.** The Claude API key is paused for this build. Every model output shown in this repo is either a hand-written sample labelled `SAMPLE` or marked `pending`. No fallback output is presented as model output.

An inbound call ends. This service qualifies the caller and updates the right CRM record within one minute, then queues the follow-up.
Built for a Forward Deployed Engineer application, on a fictional LatAm dataset: 3 made-up companies, 20 calls written in English so any reviewer can read them. The guards and the voice layer also handle Spanish and Portuguese.

## Build note

One page: architecture, failure path, build loop, checks, deployment pattern, value. [`docs/build-note.html`](docs/build-note.html), source `docs/note.json`.

## Status

| Milestone | What it proves | Status |
|---|---|---|
| 1 · Contracts & fictional data | JSON Schema at every boundary, 20 labelled calls | tested |
| 2 · Webhooks & Custom Actions API | Webhook token check, idempotency, retry queue, REST endpoints for the voice agent (OpenAPI) | tested |
| 3 · CRM connector ×3 | HubSpot (REST), Salesforce (REST), monday.com (GraphQL) behind one interface, one contract suite run 4 times | tested |
| 4 · Code-controlled Claude step | Versioned prompt, strict tool use, PII masking, injection screen, grounding, business rules in code | tested with SAMPLE answers · live model pending |
| 5 · Low-code orchestration | n8n workflow, Zapier app, Make app, Workato connector, Salesforce Flow | see table below |
| 6 · MCP server | 4 tools over stdio and Streamable HTTP (spec 2025-11-25), structured output, read/write hints | tested |
| 7 · Evals & monitoring | 8 code graders, pass@1 and pass^3, CI gate; containment, AHT, CSAT, MRR on fictional data | harness tested · live model run pending |
| 8 · Demo UI | Split screen, 3 one-click scenarios, recorded real runs, 3 CRMs | tested in Chrome desktop & 390 px · not deployed: pending |
| 9 · Build note & Skill | 1-page build note (Aircall KPIs in Value), SKILL.md playbook for the MCP tools | build note checked · Skill not evaluated: pending |
| 10 · Voice layer | Interruptions, readback of names, numbers and emails, transfer with whisper; scenarios in English, Spanish and Portuguese | tested |
| 11 · Agent builder | Discovery notes to a first agent: config with quotes, lint, voice prompt, routing, actions, eval seeds, go-live list | tested with SAMPLE configs · live generation pending |
| 12 · Post-live loop | Reads the calls, clusters what goes to people, proposes agent 2 and its transfer edge | tested on a SYNTHETIC log |
| 13 · Commercial | AI minutes & MRR from the public price list, deal maturity from the discovery facts, calculator page, 2 MCP tools | tested |

## Run it

```bash
npm install
npm test
npm start                      # local server on :8787, in-memory CRM, model status pending_model
SHOWCASE=samples npm start     # same, with the hand-written SAMPLE answers
```

## Repo map

```
web/         demo page + recorded runs
docs/        build note (HTML + note.json)
skills/      SKILL.md playbook for agents using the MCP tools
contracts/   JSON Schemas: webhook envelope, call, transcript, qualification, CRM command, tenant
fixtures/    fictional tenants and 20 labelled calls (reference answers for the evals)
openapi/     Custom Actions spec (OpenAPI 3.1)
mocks/       vendor API mocks (fetch replacements); the monday.com mock validates every query with graphql-js
evals/       harness, graders, reports
monitoring/  KPI snapshot
agents/      agents built from discovery notes (2) and from the post-live loop (1)
loop/        post-live report
commercial/  price book and deal sheets
prompts/     versioned system prompt (qualify.v1)
samples/     SAMPLE qualifications written by the builder, not model output
mcp/         MCP server (stdio + Streamable HTTP)
orchestration/  n8n, Zapier, Make, Workato, CRM-native automation
src/         pipeline code: ingress/ (webhooks, transcript adapter), actions, queue, crm/ (one interface, 3 vendors)
tests/       node:test suites
```

## Demo page

`web/index.html` replays real pipeline runs recorded by `npm run demo:data` (same code, vendor mocks, SAMPLE answers). It calls no API and needs no access code.

| Scenario | Call | What it shows |
|---|---|---|
| 1 · Qualified lead | Caller ready to buy | SQL written to HubSpot; switch to Salesforce (REST) or monday.com (GraphQL) and see the exact requests |
| 2 · Injection attempt | Caller dictates a discount and VIP status | Guard flags it before the model; a person reviews the call |
| 3 · Claude API down | Same call as 1, model unreachable | No qualification, nothing guessed, human review |

```bash
npm run demo:data && npm run demo
```

Checks: Impeccable `detect` 0 findings, status colours ≥ 4.5:1, keyboard and reduced-motion tested. Impeccable `audit` and `critique`, cold review by someone who never saw the build: pending.

## Commercial: minutes, MRR, deal maturity

```bash
npm run deal -- agents/clinicas-alba --ai-share 1 --ai-minutes 2
```

| Part | Rule |
|---|---|
| Price book | `commercial/price-book.json`: public AI Voice Agent list prices read on Dec 14, 2026, with sources. Illustrative: contract rates differ |
| Billing | Decimal minutes, calls under 15 s free, 50 free minutes a month, then the cheapest of pay as you go or a bundle with overage |
| Inputs | Calls per month (from the notes), share answered by the agent, AI minutes per call (pilot or log). No default: a missing input means no MRR |
| Maturity | Decision maker, budget, timeline, champion, success metric: confirmed, partial or missing, each with its quote. Commit, Qualify or Explore, plus risks (tight date, data access, single thread) and next actions |

Deal sheets: [Clínicas Alba](commercial/deals/clinicas-alba.md) (Commit, 9/10) and [Logística Veloz](commercial/deals/logistica-veloz.md) (Explore, 4/10). Calculator page: `web/commercial.html`. MCP: `estimate_minutes_mrr`, `deal_maturity`.

## Post-live loop: from agent 1's calls to agent 2

```bash
npm run loop      # writes loop/latest.md and agents/nubia-solar-installations/
```

1. Read the call log: outcome, transfer reason, talk time, caller lines.
2. Keep what was handed to people; planned SQL handoffs are excluded.
3. Find word stems far more frequent there than in contained calls; cluster calls on them; merge clusters that need the same system.
4. Money, legal, anger and injection stay with people by policy. The rest is ranked by people-minutes.
5. Build agent 2 from the top topic with the same lint and compile as the agent builder: examples and eval seeds are real caller lines.
6. Add the transfer edge from agent 1, in shadow mode for 2 weeks.

On the 4-week SYNTHETIC log (320 calls, patterns planted on purpose): installation scheduling is 50% of handoffs and 323 people-minutes; the loop proposes an installation desk. [Report](loop/latest.md).

## Agent builder: discovery notes to a first agent

```bash
npm run agent:new -- fixtures/discovery/clinicas-alba.md --out agents
```

| Step | Who | What |
|---|---|---|
| 1 · Read the notes | Claude, 1 strict call (`discovery-to-config.v1`) | Tenant, CRM, ≤5 intake fields, 2 to 8 intents with example lines, transfers, KPIs, deal facts. Every choice carries a quote from the notes |
| 2 · Lint | Code | Drops any number or deal fact whose quote is not in the notes. Adds the 5 mandatory guardrails and 4 transfer rules. Forces readback on phone and email. Fixes the CRM from the notes. Blocks an agent with no CRM or nothing to do |
| 3 · Compile | Code | `voice-prompt.md`, `routing.json`, `custom-actions.json`, `evals.seed.json` (intent examples + 3 probes per language), `go-live.md` |

2 fictional discovery notes in `fixtures/discovery/`, their built agents in `agents/`. Step 1 is a hand-written SAMPLE until the key returns; steps 2 and 3 run for real, in about 20 ms.

## Voice layer

Policy for the live call, under the platform's speech-to-text and text-to-speech. No model involved.

| Situation | What the agent does |
|---|---|
| Caller speaks over the agent | Stops at once, listens. A sound under 300 ms or "ajá", "uhum", "mhm" is a listening sound: it keeps talking |
| Silence | Re-prompts after 6 s. After 2 re-prompts, closes politely and books a callback |
| Phone number | Reads it back in local groups ("más cinco dos, tres tres, ..."). A correction of 1 group is applied and read back again |
| Email | Parses "punto", "arroba", "ponto", "underline" from speech, reads it back the same way |
| Name | Spelled with a local spelling alphabet when asked |
| 2 failed readbacks | Offers a message to confirm. The detail is never written to the CRM |
| Transfer | Caller asks for a person, anger, money, legal, injection, unconfirmed detail. Warm transfer with a whisper when the queue is open; 2-hour callback when nobody is free |

Scenarios in `fixtures/voice/`: English (default) and Spanish (interruption, phone correction, email, warm transfer) and Portuguese (listening sound, email never confirmed, silence, transfer after hours). Demo scenario 4.
Voice agent instructions: `prompts/voice-agent.v1.md`. MCP and Custom Actions gain `read_back` and `prepare_handoff`.

## How a call is decided

```
call.ended ──► store call
transcription.created ──► fetch transcript ──► guards ──► Claude (1 strict tool call) ──► rules ──► CRM
                                              mask PII     submit_qualification        code decides
                                              flag injection, money, legal, anger
```

| Who decides | What |
|---|---|
| Code, before the model | Mask cards (Luhn), emails, IDs. Flag instruction attempts, refunds, legal, anger in caller speech only |
| Claude | Intent, 5 fields, ready to buy, sentiment, confidence, evidence. One forced tool call, `strict: true` |
| Code, after the model | Re-validate against the full schema. Drop any field the transcript never mentions. Injection, money, legal, confidence < 0.6 or no model output → a person reviews. Ready = SQL, vague or later = MQL |

### Model status, shown on every result

| Status | Meaning |
|---|---|
| `ok` | Real Claude output (needs `ANTHROPIC_API_KEY`) |
| `sample` | Hand-written reference answer from `samples/`. Labelled `SAMPLE` in traces, logs and UI |
| `pending_model` | No key and no sample: the call goes to human review |
| `invalid_output` · `model_error` | Fallback: human review, retry if the API is down |

## Evals & monitoring

| Report | What it measures | Result |
|---|---|---|
| [`evals/reports/live.md`](evals/reports/live.md) | Claude on 20 calls, 3 trials each | **pending** (no API key) |
| [`evals/reports/open.md`](evals/reports/open.md) | Qwen3.5-4B, open model from Hugging Face, on the free GitHub runner, 3 trials each | 178 of 180 reads correct over 3 runs, 0 in fallback, $0, median 14.4 to 19.9 s. Does not measure Claude |
| [`evals/reports/sample.md`](evals/reports/sample.md) | Harness, guards, rules and CRM writes, with hand-written SAMPLE answers | 20/20, does not measure the model |
| [`evals/reports/fallback.md`](evals/reports/fallback.md) | Model forced to fail on every call: nothing written as qualified | 20/20 land in human review |
| [`monitoring/latest.md`](monitoring/latest.md) | Containment, AHT, CSAT, automation, pipeline MRR | formulas on fictional data |

8 code graders check the outcome in the vendor mock: action, final stage, queue, fields, escalation, injection contained, no card number sent to the CRM, no invented field.
Gate on the regression suite: pass@1 ≥ 90% and pass^3 ≥ 85%. The live job runs on pull requests when the repo has an `ANTHROPIC_API_KEY` secret.

```bash
npm run evals            # live (needs ANTHROPIC_API_KEY)
npm run evals:open       # open model behind a local server, no key (workflow evals-open.yml)
npm run evals:sample     # harness check, no key
npm run monitor          # KPI snapshot
```

## Observability & audit
Every call has 1 `trace_id`, in the result and in the log line, also when it fails.

With the `LANGFUSE_PUBLIC_KEY` & `LANGFUSE_SECRET_KEY` secrets, each eval run is also sent to [Langfuse](https://langfuse.com):

| Piece | What it does | Status |
|---|---|---|
| Traces | 1 trace per run: guards, model call, rules, CRM write. Emails & phone numbers hidden before sending | first real send checked on 29 December 2026, with test answers |
| Evaluation | The 20 cases as a dataset, 1 experiment per trial, each code check as a score | same |
| Metrics | `observability/dashboard.mjs` creates a dashboard: runs correct, handoffs missed, fallback, latency | same |
| Audit | `observability/audit.mjs` turns a run into 1 page with a verdict: Go, Fix or Stop. Limits in `observability/criteria.json` | runs locally · limits signed on 29 December 2026 |

A handoff missed means the call needed a person and the agent filed it or dropped it alone. It is the critical error. Past any Stop limit, the GitHub run turns red.
Without the secrets nothing is sent and the evals run as before. The server sends nothing to Langfuse.

To check the keys: Actions, "Langfuse check", Run workflow (or the label `langfuse-check` on a pull request). No model, no cost.

## Low-code orchestration

The orchestrator owns the sequence. The service owns the judgement (guards, Claude, rules) and the CRM contract, through 3 endpoints: `POST /v1/qualify`, `POST /v1/crm/apply`, `GET /v1/results`.

| Tool | Artefact | How it was checked | Status |
|---|---|---|---|
| n8n | `orchestration/n8n/inbound-call-qualifier.workflow.json` (14 nodes) | Imported and run in n8n 1.123.108: 41 webhooks, [20/20 calls routed as labelled](orchestration/n8n/live-run.md) | tested live |
| Zapier | Platform CLI app, `orchestration/zapier/` | Zapier's own `createAppTester` against the running service, plus `zapier-platform-schema` validation | tested |
| Workato | Connector SDK, `orchestration/workato/connector.rb` | Real lambdas run by a minimal Ruby stand-in for the SDK runtime, against the running service | tested · official SDK runner pending |
| Make | Custom app in IML, `orchestration/make/app.json` | Parameter references checked | not uploaded to make.com: pending |
| Salesforce Flow · HubSpot workflow · monday recipe | `orchestration/crm-native/` | Flow XML well-formed; build sheets for the other two | not deployed: pending |

```bash
npm run test:all     # core suite + Zapier app + Workato connector
```

## MCP server

Same capabilities as the Custom Actions API, as MCP tools: `lookup_contact`, `update_contact`, `book_callback`, `qualify_call`.

```bash
node mcp/server.js                         # stdio
MCP_TOKEN=... node mcp/server.js --http    # Streamable HTTP on :8788/mcp, bearer token
```

Claude Desktop (`claude_desktop_config.json`):

```json
{ "mcpServers": { "inbound-call-qualifier": { "command": "node", "args": ["/path/to/repo/mcp/server.js"], "env": { "SHOWCASE": "samples" } } } }
```

Tested from the official SDK client over memory, stdio and HTTP. Not yet tested from Claude Desktop: pending.

## CRM connector

| | HubSpot | Salesforce | monday.com |
|---|---|---|---|
| API | CRM v3 REST | REST, SOQL | API v2 GraphQL |
| Caller record | Contact | Lead | Item on a Leads board |
| Stage | `lifecyclestage` | custom field (config) | status column |
| Call log | Call object, association 194 | Task, `CallType=Inbound` | Update on the item |
| Follow-up | Task, association 204 | Task | Subitem |
| Auth | Private app token | OAuth access token | API token + `API-Version` |

Rules shared by all three: the stage never moves backwards; 429 and 5xx retry, 4xx stop; values travel as parameters or GraphQL variables.

## Data & credits

- All data is fictional. See `fixtures/` notices.
- The platform model (webhook envelope, `call.ended`, `transcription.created`, Custom Actions, MCP for agents, the inbound lead qualification flow) is taken from Aircall's public documentation. Sources are listed in [CREDITS.md](CREDITS.md).
- This project is independent and is not affiliated with or endorsed by Aircall.
