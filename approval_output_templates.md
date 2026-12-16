---
name: approval_output_templates
description: Fixed output templates for model approval requests, aligned to the PRD — the AISEC Jira comment, the PLT Legal review request, the PUBSEC review request and the Slack notification. Use after model_approval_matrix has produced rule results.
---

# Model approval output templates (PRD-aligned)

**Source of truth:** *WIP PRD: Model Approval System Workflow* (Dec 2026). The relevant sections are:

- §15.2: the comment template fields and fixed vocabulary
- §7: outcomes and labels
- §11: the PLT review request
- §12: the PUBSEC review request
- §15.1: Slack
- §17: audit record fields
- §23: the beta header

## Rules for every output

- **Fill in placeholders only.** Every value comes from the intake, the evidence, or the rule results. Do not add free-text opinion or extra sections. The PRD says outputs are "rendered from rule results; no model-generated text."
- **Use the fixed outcome vocabulary (§7)** and nothing else:
  - `Auto-approved`
  - `Awaiting analyst`
  - `Awaiting AISec lead`
  - `Blocked (rejected)`
  - `Halted`
  - `Returned to requester`
- **Beta.** Every comment starts with the "Beta: proposed outcome" line.
- **Placeholder dates.** Due dates are the PRD placeholders (see `model_approval_matrix` §9). Mark each one `(placeholder)`.
- **Formatting.** Use Jira wiki markup. Links are written `[label|URL]`.

---

## 1. AISEC request comment (§15.2)

§15.2 sets the comment's fields: **outcome, next action, owner actions with due and done-when, conditions, not covered, why, record.** All of them are still here — none dropped. The layout below only changes what's open by default: the decision and what to do about it stay visible; the rule-by-rule evidence, the audit trail and the draft register entry go behind collapsed `{expand}` sections, since those are for someone checking the work, not for someone deciding what to do next. (Collapsed on first load in Jira; one click opens them.)

```
{panel:title=Beta: proposed outcome — <OUTCOME>|borderStyle=solid|borderColor=#C1C7D0|bgColor=#F4F5F7}
*Outcome:* <OUTCOME>  ·  *Tier:* <0 | 1 | 2 | —>
*Next action:* <who acts next, and what they do> 
_An AISec analyst confirms or overrides this proposal (Confirm proposal / Override)._
{panel}

h3. Owner actions
||Owner||Action||Due||Done when||
|<AISec analyst | AISec lead | Product Legal | PubSec | LLM Hub admins | <platform> admins | Requester | AISec ops>|<action>|<date> (placeholder)|<done-when>|

h3. Conditions
* <condition, e.g. Z1: ZDR attested for the route before enablement>
_(or: None)_

h3. Not covered
* <what this approval does not cover, from the entry's not_covered, e.g. other routes, other versions>
_(or: None recorded)_

*Legal triggers:* <LR# — trigger — [PLT-###|url]>  _or_  No Legal trigger fired
*PubSec:* <PS1 fired — [PUBSEC-###|url]>  _or_  Not triggered (audience is not regulated customers or government)

{expand:title=Why — rule-by-rule result}
||Record||Rule||Result||Evidence||
|<model_id> · <platform> · <route>|R1|pass|<fact> · [source|url]|
|<model_id> · <platform> · <route>|R5|escalate (Tier 2 + Legal LR7)|"<verbatim quote>" · [source|url]|
_(One row for each rule that returned something other than pass. Then add one line: "All other rules: pass" and list their IDs.)_
{expand}

{expand:title=Record — audit trail}
* *Request:* <AISEC key>  ·  *Run:* <run_id> at <run_at>
* *Rules:* model_approval_matrix (PRD-aligned)  ·  *Register snapshot:* <date or commit>
* *Register entry:* <entry_id>  _or_  No exact match (L1). Draft entry below
* *Requester verdict ignored (R0.2):* "<claim>"  _or_  none
* *Quarantined sources (SS1):* <url>  _or_  none
* *Tickets:* <PLT / PUBSEC / model-scan links>  _or_  none
* *Re-check due:* <entry recheck_due>  _or_  not set
{expand}

{expand:title=Draft register entry — only when L1 has no match; for analyst review; status candidate}
{code:yaml}
entry_id: <proposed>
model_id: <id>
platform: <platform>
route: <route>
developer: {name: <name>, hq: <hq>}
classification:
  license: <proprietary | SPDX id>
  capability_tier: <from register, or unset>
  stage: <stage>
  hosting_tier: <tier>
decision:
  status: candidate
evidence:
  - fact: <fact>
    value: <value>
    source_url: <url>
    source_tier: first_party
{code}
{expand}

----
_This review does not itself approve, reject, or submit the intake._
```

### Returned to requester (R0.1 or R2.0)

```
{panel:title=Beta: proposed outcome — Returned to requester|borderColor=#C1C7D0|bgColor=#F4F5F7}
*Outcome:* Returned to requester  ·  *Next action:* the requester updates the request; the review then re-runs
{panel}

h3. Owner actions
||Owner||Action||Due||Done when||
|Requester|<supply the fields below / choose an available route>|<date> (placeholder)|The request is updated|

h3. Why
||Rule||Problem||
|R0.1|Missing: <field> (<question text>)|
|R2.0|<model> is not offered on <route>. Available routes: <list>|

h3. Record
* *Request:* <AISEC key>  ·  *Run:* <run_id> at <run_at>
* *Requester verdict ignored (R0.2):* "<claim>"  _or_  none

----
_This review does not itself approve, reject, or submit the intake._
```

For R2.0 with a proprietary model that no hyperscaler offers, use the PRD text (§10) unchanged:

> *"{model} is not offered on AWS Bedrock, Google Vertex AI or Azure AI Foundry in our regions, so it cannot be served through LLM Hub. Available route: the developer's API (Tier 2: vendor risk review and a reason LLM Hub cannot be used). If it later appears on a hyperscaler, the weekly catalog sync adds it as a candidate."*

### Halted (R0.3, V1–V4, a failed tool call)

```
{panel:title=Beta: proposed outcome — Halted|borderColor=#C1C7D0|bgColor=#F4F5F7}
*Outcome:* Halted. No verdict issued.  ·  *Next action:* AISec ops resolves the issue and re-runs the request
*Reason:* <rule ID>: <what failed>
{panel}

h3. Record
* *Request:* <AISEC key>  ·  *Run:* <run_id> at <run_at>

----
_No verdict was issued. This review does not itself approve, reject, or submit the intake._
```

---

## 2. PLT review request (§11, exact)

- **Summary:** `Legal review: {model_id} on {platform}, {route} ({AISEC key})`
- **Assignee:** Product Legal queue
- **Labels:** `model-approval`, `legal-review`
- **Due:** {PLT service level}

```
Respond in: {AISEC key} (comment there; this ticket tracks the request)

Why Legal review is required:
- LR{n} {trigger}: {evidence, with link}

What Legal is asked to decide:
- {one line per trigger}

Request: {business use case}; data classification {class}; customer-facing {yes/no};
human in the loop {yes/no}; deployment {platform, route}
Register entry: {entry_id}   Rules v{n}   Register commit {sha}
```

The PRD's own examples for the "Why" lines:

- `LR2 License: OpenMDW-1.1, not Cat-1. License: {url}`
- `LR3 Terms changed: {provider} terms updated {date}; last approved {date}. Current: {url}`
- `LR7 Stage: Preview per {source url}`

The **PLT record ticket** is filed by a person or by C1 when the request **closes**, not by this agent (§11).

---

## 3. PUBSEC review request (§12, exact)

- **Summary:** `PubSec review: {model_id} on {platform}, {route} ({request key})`
- **Assignee:** Katie Gatley
- **Watchers:** Cyd Maliwat, Julissa Rivera
- **Labels:** `model-approval`, `pubsec-review`
- **Category:** {impact category}

```
Respond in: {request key} (record the decision and any conditions there)

Use case: {use_case_summary}
Environments: {FedRAMP | IL4 | IL5}   Region: {region}
Model: {model_id}, version {version}, developer {developer}, stage {stage}
Vulnerability reports or testing: {links}
Auditability: {logs available to PubSec: yes/no, where}
Register entry: {entry_id}   Rules v{n}   Register commit {sha}
```

Fill any missing value with "Not provided". Do not invent a value.

---

## 4. Slack notification (§15.1)

A message carries **the ticket link, the outcome and the next owner, and never request content beyond the title.**

```
*<request title>* — <AISEC key>
Beta: proposed outcome: *<OUTCOME>*  ·  Next: <owner>
<jira_url>
```
