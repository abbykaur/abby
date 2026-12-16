// Rules engine starter. Source of truth: the Model Approval System PRD (Dec 2026).
//   §8    Rules catalogue: rule IDs, what each checks, and the result on failure
//   §15.2 Tier mapping. The engine is pure: the run date is passed in, and it does no I/O.
//   §10   Intake questions
//   §17   Register entry schema
//
// This first step implements nine rules from §8: R0.3, R1, R4.1, R5, G1, G2, G4, PS1 and L1.
// Later (build guide WP2), the rules move into a YAML decision table backed by named
// predicate functions. The tests stay the same.

// ---------- Types ----------

/** §8: each rule returns one of these. R0.1 and R2.0 can also return "return". */
export type RuleResult = "pass" | "conditional" | "escalate" | "block" | "halt" | "return";

/** §7: the outcome names. */
export type Outcome =
  | "Auto-approved"
  | "Awaiting analyst"
  | "Awaiting AISec lead"
  | "Blocked (rejected)"
  | "Halted"
  | "Returned to requester";

/** §10, question 3. */
export type Audience = "employees" | "customers" | "regulated";

/** §10, question 4: select all that apply. */
export type DataClass = "public_or_internal" | "customer_data" | "employee_sensitive_pii";

/** §1 and §13: the five routes. */
export type Route = "llmhub" | "client" | "ds-hosted" | "vendor-api" | "local";

/** The intake answers this starter uses (§10). */
export interface Intake {
  route: Route;
  audience: Audience;
  data: DataClass[];
}

/** §17: the register entry status values. */
export type EntryStatus =
  | "candidate"
  | "approved"
  | "approved-with-conditions"
  | "review"
  | "blocked"
  | "legacy"
  | "retired";

/** §17: the subset of the register entry fields this starter uses. */
export interface RegisterEntry {
  entry_id: string;
  developer: { name: string; hq?: string }; // hq as a country code, e.g. "US" (§17 example)
  classification: { stage?: string };       // e.g. "GA" (§17 example)
  decision: { status: EntryStatus };
  reviewer_to_confirm?: boolean;            // the R4.1 flag (§22: "REVIEWER TO CONFIRM notes")
}

/** The register at one point in time, used for the R0.3 freshness check. */
export interface RegisterSnapshot {
  readable: boolean;
  snapshot_date: string; // YYYY-MM-DD
}

export interface RuleOutcome {
  id: string;
  result: RuleResult;
  reason: string;
  tickets?: ("PLT" | "PUBSEC")[];
  legalTrigger?: string; // e.g. "LR7"
}

export interface Decision {
  outcome: Outcome;
  tier: 0 | 1 | 2 | null;
  ruleResults: RuleOutcome[];
  tickets: ("PLT" | "PUBSEC")[];
}

// ---------- Rules (§8) ----------

const DAY_MS = 24 * 60 * 60 * 1000;

/** R0.3: the register is readable, and the snapshot is no older than 7 days. Otherwise: Halt. */
export function r0_3(snapshot: RegisterSnapshot, runDate: string): RuleOutcome {
  if (!snapshot.readable) return { id: "R0.3", result: "halt", reason: "Register unreadable" };
  const ageDays = (Date.parse(runDate) - Date.parse(snapshot.snapshot_date)) / DAY_MS;
  if (Number.isNaN(ageDays)) return { id: "R0.3", result: "halt", reason: "Snapshot age cannot be verified" };
  if (ageDays > 7) return { id: "R0.3", result: "halt", reason: `Snapshot ${ageDays} days old` };
  return { id: "R0.3", result: "pass", reason: `Snapshot ${ageDays} days old` };
}

/** R1: the developer is not headquartered in the PRC. Otherwise: Block. */
export function r1(entry: RegisterEntry): RuleOutcome {
  // §19 T11 (fail closed): a missing fact never counts as a pass.
  if (!entry.developer.hq) return { id: "R1", result: "halt", reason: "Developer HQ unknown" };
  if (entry.developer.hq === "CN") return { id: "R1", result: "block", reason: `${entry.developer.name} is headquartered in the PRC` };
  return { id: "R1", result: "pass", reason: `HQ ${entry.developer.hq}` };
}

/** R4.1: the matched entry has no reviewer-to-confirm flag. Otherwise: Tier 1. */
export function r4_1(entry: RegisterEntry): RuleOutcome {
  return entry.reviewer_to_confirm
    ? { id: "R4.1", result: "conditional", reason: "Entry flagged REVIEWER TO CONFIRM" }
    : { id: "R4.1", result: "pass", reason: "No reviewer flag" };
}

/** R5: the release stage is GA on the platform. Otherwise: Tier 2 + Legal (LR7). */
export function r5(entry: RegisterEntry): RuleOutcome {
  const stage = entry.classification.stage;
  if (!stage) return { id: "R5", result: "halt", reason: "Release stage unknown" };
  if (stage === "GA") return { id: "R5", result: "pass", reason: "GA" };
  return { id: "R5", result: "escalate", reason: `Stage ${stage}`, tickets: ["PLT"], legalTrigger: "LR7" };
}

/** G1: no Docusign customer data in the product. Otherwise: Tier 2 + Legal (LR1). */
export function g1(intake: Intake): RuleOutcome {
  return intake.data.includes("customer_data")
    ? { id: "G1", result: "escalate", reason: "Customer data in scope", tickets: ["PLT"], legalTrigger: "LR1" }
    : { id: "G1", result: "pass", reason: "No customer data" };
}

/** G2: no employee or candidate sensitive PII. Otherwise: Tier 1 + Legal (LR6). */
export function g2(intake: Intake): RuleOutcome {
  return intake.data.includes("employee_sensitive_pii")
    ? { id: "G2", result: "conditional", reason: "Employee or candidate sensitive PII", tickets: ["PLT"], legalTrigger: "LR6" }
    : { id: "G2", result: "pass", reason: "No sensitive PII" };
}

/** G4: internal use only. Otherwise: Tier 2. */
export function g4(intake: Intake): RuleOutcome {
  return intake.audience === "employees"
    ? { id: "G4", result: "pass", reason: "Employees only" }
    : { id: "G4", result: "escalate", reason: "Customer-facing" };
}

/** PS1: not serving regulated customers or government in a Docusign product. Otherwise: Tier 2 + PubSec review. */
export function ps1(intake: Intake): RuleOutcome {
  return intake.audience === "regulated"
    ? { id: "PS1", result: "escalate", reason: "Regulated customers or government", tickets: ["PUBSEC"] }
    : { id: "PS1", result: "pass", reason: "Not regulated" };
}

/** L1: an exact register match on model x platform x route. Otherwise: Tier 1 (C3 drafts the entry). */
export function l1(entry: RegisterEntry | undefined): RuleOutcome {
  return entry
    ? { id: "L1", result: "pass", reason: `Exact match ${entry.entry_id}` }
    : { id: "L1", result: "conditional", reason: "No exact register match" };
}

// ---------- Combining results (§8, §15.2) ----------

// §8: "the worst result sets the outcome."
// §15.1: any dependency error ends in Halted, so halt is the worst result.
//
// Decided 2026-12-16 (Abby, not sourced from the PRD, which doesn't rank these):
// block outranks return. A request that's missing a required field AND fails on
// something severe (e.g. a China-origin developer) should come back Blocked, not
// Returned to requester -- returning it just sends the requester to fix a field
// on a request that can never be approved anyway.
//
// One carve-out: if the missing field is model_link itself, the developer and
// origin can't be determined at all, so that case must stay "return" no matter
// what else would otherwise fire. R0.1 (the rule that checks model_link) isn't
// implemented yet -- when it is, it needs to short-circuit to "return" the way
// r0_3 short-circuits to "halt", rather than going through this ranking.
const SEVERITY: RuleResult[] = ["pass", "conditional", "escalate", "return", "block", "halt"];

function worst(results: RuleOutcome[]): RuleResult {
  return results.reduce<RuleResult>(
    (w, r) => (SEVERITY.indexOf(r.result) > SEVERITY.indexOf(w) ? r.result : w),
    "pass",
  );
}

/** Pure function: the same inputs always give the same output (§15.2). */
export function evaluate(
  intake: Intake,
  entry: RegisterEntry | undefined,
  snapshot: RegisterSnapshot,
  runDate: string,
): Decision {
  const results: RuleOutcome[] = [r0_3(snapshot, runDate)];

  // §15.1 fail closed: if the register can't be trusted, stop with no partial verdict.
  if (results[0]!.result === "halt") {
    return { outcome: "Halted", tier: null, ruleResults: results, tickets: [] };
  }

  // §13: the local route is not permitted (lowest tier: Blocked).
  if (intake.route === "local") {
    results.push({ id: "R2", result: "block", reason: "Local route not permitted" });
  }

  results.push(g1(intake), g2(intake), g4(intake), ps1(intake), l1(entry));
  if (entry) {
    const origin = r1(entry);
    results.push(origin);
    // PRD §15.8: PRC-origin models are recorded as blocked without gathering
    // further evidence. Once R1 blocks, no other model facts are needed, so a
    // missing stage can't turn a block into a halt.
    if (origin.result !== "block") results.push(r4_1(entry), r5(entry));
  }

  const tickets = [...new Set(results.flatMap((r) => r.tickets ?? []))];
  const w = worst(results);

  switch (w) {
    case "halt":
      return { outcome: "Halted", tier: null, ruleResults: results, tickets: [] };
    case "return":
      return { outcome: "Returned to requester", tier: null, ruleResults: results, tickets: [] };
    case "block":
      return { outcome: "Blocked (rejected)", tier: null, ruleResults: results, tickets };
    case "escalate":
      return { outcome: "Awaiting AISec lead", tier: 2, ruleResults: results, tickets };
    case "conditional":
      return { outcome: "Awaiting analyst", tier: 1, ruleResults: results, tickets };
    case "pass": {
      // §15.2: Tier 0 only on an exact match to an approved entry.
      const approved =
        entry?.decision.status === "approved" || entry?.decision.status === "approved-with-conditions";
      return approved
        ? { outcome: "Auto-approved", tier: 0, ruleResults: results, tickets }
        : { outcome: "Awaiting analyst", tier: 1, ruleResults: results, tickets };
    }
  }
}
