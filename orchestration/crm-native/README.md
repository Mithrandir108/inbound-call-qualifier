# CRM-native automation

Use one owner per follow-up: the service's task, or the CRM's own automation. Never both.
Status of every item below: written, not deployed (pending).

| CRM | Automation | Trigger | Actions |
|---|---|---|---|
| Salesforce | Flow `Inbound_SQL_Callback` (this folder, metadata XML) | Lead saved, `Lifecycle_Stage__c` becomes `SQL`, `LeadSource = Phone Inquiry` | Task for the lead owner, High priority, due today |
| HubSpot | Contact-based workflow, build sheet below | `lifecyclestage` is Sales Qualified Lead and `hs_lead_status` is empty | Rotate owner in the inbound team, task "Call back" due in 2 h, internal notification |
| monday.com | Board automation recipe, build sheet below | When Status changes to SQL | Notify the item owner, create an item on the Follow-ups board |

## HubSpot workflow build sheet

1. Automation › Workflows › Contact-based, blank.
2. Enrollment: `Lifecycle stage` is any of `Sales Qualified Lead`; re-enrollment off.
3. Action: Rotate record to owner, team "Inbound sales".
4. Action: Create task, title "Call back: inbound SQL", due 2 hours after enrollment, assigned to contact owner.
5. Action: Send internal email notification to contact owner with the last call note.
6. Turn on after a test contact passes.

## monday.com recipe build sheet

1. Leads board › Automate › Custom.
2. "When Status changes to SQL, notify Person and create an item in Follow-ups".
3. Map Name and Phone columns to the Follow-ups board.
