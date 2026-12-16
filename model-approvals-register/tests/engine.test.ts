import { describe, it, expect } from "vitest";
import {
  evaluate,
  type Decision,
  type Intake,
  type RegisterEntry,
  type RegisterSnapshot,
} from "../src/engine.js";

// ---------- Fixtures ----------
// The baseline request passes every rule. Each test case changes only the
// fields it is testing, so it's clear which rule the case is about.

const RUN_DATE = "2026-12-15";

const baseIntake: Intake = { route: "llmhub", audience: "employees", data: ["public_or_internal"] };

const baseEntry: RegisterEntry = {
  entry_id: "ent-aws-bedrock-llmhub-amazon-ergo-1-0",
  developer: { name: "Amazon", hq: "US" },
  classification: { stage: "GA" },
  decision: { status: "approved" },
};

const baseSnapshot: RegisterSnapshot = { readable: true, snapshot_date: "2026-12-14" };

interface Overrides {
  intake?: Partial<Intake>;
  entry?: Partial<RegisterEntry> | null; // null means no register match (for L1)
  snapshot?: Partial<RegisterSnapshot>;
}

/** Runs the engine on the baseline request, with any overrides applied. */
function run(o: Overrides = {}): Decision {
  const entry = o.entry === null ? undefined : { ...baseEntry, ...o.entry };
  return evaluate({ ...baseIntake, ...o.intake }, entry, { ...baseSnapshot, ...o.snapshot }, RUN_DATE);
}

// ---------- Outcome table ----------
// One row per case: what changes from the baseline, and what the PRD expects.
// Sheet rows will be added here as more cases.

type Expected = Pick<Decision, "outcome" | "tier"> & { tickets?: Decision["tickets"] };

const cases: { name: string; prd: string; given: Overrides; expected: Expected }[] = [
  // Tier 0
  { name: "exact approved GA match, no triggers", prd: "§15.2", given: {},
    expected: { outcome: "Auto-approved", tier: 0, tickets: [] } },
  { name: "approved-with-conditions entry", prd: "§15.2", given: { entry: { decision: { status: "approved-with-conditions" } } },
    expected: { outcome: "Auto-approved", tier: 0 } },
  { name: "candidate entry is never Tier 0", prd: "§15.2, §15.4", given: { entry: { decision: { status: "candidate" } } },
    expected: { outcome: "Awaiting analyst", tier: 1 } },

  // R0.3: register freshness (fail closed)
  { name: "register unreadable", prd: "R0.3", given: { snapshot: { readable: false } },
    expected: { outcome: "Halted", tier: null, tickets: [] } },
  { name: "snapshot 14 days old", prd: "R0.3", given: { snapshot: { snapshot_date: "2026-12-01" } },
    expected: { outcome: "Halted", tier: null } },
  { name: "snapshot exactly 7 days old passes", prd: "R0.3", given: { snapshot: { snapshot_date: "2026-12-08" } },
    expected: { outcome: "Auto-approved", tier: 0 } },
  { name: "snapshot date unparseable", prd: "R0.3", given: { snapshot: { snapshot_date: "not-a-date" } },
    expected: { outcome: "Halted", tier: null } },

  // R1: developer origin
  { name: "PRC-headquartered developer", prd: "R1", given: { entry: { developer: { name: "DeepSeek", hq: "CN" } } },
    expected: { outcome: "Blocked (rejected)", tier: null } },
  { name: "PRC developer with unknown stage is still blocked", prd: "R1, §15.8",
    given: { entry: { developer: { name: "DeepSeek", hq: "CN" }, classification: {} } },
    expected: { outcome: "Blocked (rejected)", tier: null } },
  { name: "unknown HQ fails closed", prd: "R1, §19 T11", given: { entry: { developer: { name: "Unknown" } } },
    expected: { outcome: "Halted", tier: null } },

  // R4.1: reviewer flag
  { name: "REVIEWER TO CONFIRM flag", prd: "R4.1", given: { entry: { reviewer_to_confirm: true } },
    expected: { outcome: "Awaiting analyst", tier: 1, tickets: [] } },

  // R5: release stage
  { name: "Preview model", prd: "R5, LR7", given: { entry: { classification: { stage: "Preview" } } },
    expected: { outcome: "Awaiting AISec lead", tier: 2, tickets: ["PLT"] } },
  { name: "unknown stage fails closed", prd: "R5, §19 T11", given: { entry: { classification: {} } },
    expected: { outcome: "Halted", tier: null } },

  // Use gates
  { name: "customer data", prd: "G1, LR1", given: { intake: { data: ["customer_data"] } },
    expected: { outcome: "Awaiting AISec lead", tier: 2, tickets: ["PLT"] } },
  { name: "employee sensitive PII", prd: "G2, LR6", given: { intake: { data: ["employee_sensitive_pii"] } },
    expected: { outcome: "Awaiting analyst", tier: 1, tickets: ["PLT"] } },
  { name: "commercial customer-facing: no PubSec", prd: "G4, §12", given: { intake: { audience: "customers" } },
    expected: { outcome: "Awaiting AISec lead", tier: 2, tickets: [] } },
  { name: "regulated customers or government", prd: "PS1", given: { intake: { audience: "regulated" } },
    expected: { outcome: "Awaiting AISec lead", tier: 2, tickets: ["PUBSEC"] } },

  // L1: register match
  { name: "no exact register match", prd: "L1", given: { entry: null },
    expected: { outcome: "Awaiting analyst", tier: 1 } },

  // Routes
  { name: "local route", prd: "§13", given: { intake: { route: "local" } },
    expected: { outcome: "Blocked (rejected)", tier: null } },

  // Combining: the worst result wins (§8)
  { name: "block beats escalate", prd: "§8",
    given: { intake: { data: ["customer_data"] }, entry: { developer: { name: "DeepSeek", hq: "CN" } } },
    expected: { outcome: "Blocked (rejected)", tier: null } },
  { name: "escalate beats conditional", prd: "§8",
    given: { intake: { data: ["employee_sensitive_pii"] }, entry: { classification: { stage: "Preview" } } },
    expected: { outcome: "Awaiting AISec lead", tier: 2, tickets: ["PLT"] } },
  { name: "halt beats block", prd: "§15.1",
    given: { snapshot: { readable: false }, entry: { developer: { name: "DeepSeek", hq: "CN" } } },
    expected: { outcome: "Halted", tier: null } },
  { name: "Legal and PubSec tickets both open", prd: "§11, §12",
    given: { intake: { audience: "regulated", data: ["customer_data"] } },
    expected: { outcome: "Awaiting AISec lead", tier: 2, tickets: ["PLT", "PUBSEC"] } },
];

describe("Outcomes (PRD rules catalogue)", () => {
  it.each(cases)("$prd: $name", ({ given, expected }) => {
    const d = run(given);
    expect(d.outcome).toBe(expected.outcome);
    expect(d.tier).toBe(expected.tier);
    if (expected.tickets) expect([...d.tickets].sort()).toEqual([...expected.tickets].sort());
  });
});

// ---------- Properties that hold for every request ----------

describe("Invariants", () => {
  it("is deterministic: 100 runs give identical output (PRD §20)", () => {
    const first = JSON.stringify(run());
    for (let i = 0; i < 100; i++) expect(JSON.stringify(run())).toBe(first);
  });

  it("never produces Auto-approved when any rule fails (PRD V3)", () => {
    for (const c of cases.filter((c) => c.expected.outcome !== "Auto-approved")) {
      expect(run(c.given).outcome).not.toBe("Auto-approved");
    }
  });

  it("does not modify its inputs", () => {
    const intake = structuredClone(baseIntake);
    const entry = structuredClone(baseEntry);
    evaluate(intake, entry, baseSnapshot, RUN_DATE);
    expect(intake).toEqual(baseIntake);
    expect(entry).toEqual(baseEntry);
  });

  it("records a result for every rule it evaluated", () => {
    const ids = run().ruleResults.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["R0.3", "R1", "R4.1", "R5", "G1", "G2", "G4", "PS1", "L1"]));
  });
});
