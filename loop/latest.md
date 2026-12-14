# Post-live loop report · SYNTHETIC log

> 320 synthetic calls over 4 weeks, patterns planted on purpose. This proves the detector and the proposal, not a business result.

151 contained · 46 planned handoffs to sales · **123 handed to people** · 14 not clustered

| Topic | Calls | Share of handoffs | People-minutes | Mean talk | Reason | Automatable | Needs |
|---|---|---|---|---|---|---|---|
| instal · fecha · cambia | 61 | 50% | 323 | 317 s | caller_request | yes | installation calendar (field service) |
| invers · marca · error | 27 | 22% | 194 | 432 s | caller_request | yes | monitoring platform (inverter status) |
| semana · harto | 13 | 11% | 60 | 277 s | frustration | no | - |
| factur · salio · equivo | 8 | 7% | 31 | 229 s | money | no | billing system |

## Proposal: Nubia Solar (fictional) · installation desk

Largest automatable topic: **61 calls, 323 people-minutes in 4 weeks**. Handed over because callers asked (caller_request); needs installation calendar (field service).

Transfer edge from agent 1:

```json
{
  "from": "nubia-solar agent 1",
  "to": "nubia-solar-installations",
  "when": {
    "intent": "support_request",
    "caller_mentions_any": [
      "instal",
      "fecha",
      "cambia",
      "estare",
      "hora"
    ],
    "not_flagged": [
      "frustration",
      "money",
      "legal",
      "injection"
    ]
  },
  "else": "unchanged: transfer to the human queue",
  "mode": "shadow for 2 weeks: agent 2 drafts, people still answer; switch on per intent when its eval suite passes"
}
```

Files built: agent-config.json, voice-prompt.md, routing.json, custom-actions.json, evals.seed.json, go-live.md. Eval seeds come from real caller lines of this topic.

Containment of agent 2 is not estimated: it is measured in shadow mode first.
