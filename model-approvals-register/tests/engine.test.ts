import { describe, it, expect } from "vitest";
import { evaluate, type Intake, type RegisterEntry, type RegisterSnapshot } from "../src/engine.js";

const RUN_DATE = "2026-12-15";
const freshRegister: RegisterSnapshot = { readable: true, snapshot_date: "2026-12-14" };

// Baseline: an internal LLM Hub request with no sensitive data, matching an approved GA entry.
const internal: Intake = { route: "llmhub", audience: "employees", data: ["public_or_internal"] };
const approvedGA: RegisterEntry = {
  entry_id: "ent-aws-bedrock-llmhub-amazon-ergo-1-0",
  developer: { name: "Amazon", hq: "US" },
  classification: { stage: "GA" },
  decision: { status: "approved" },
};

describe("Tier 0 (PRD §15.2)", () => {
  it("auto-approves an exact approved GA match with no triggers", () => {
    const d = evaluate(internal, approvedGA, freshRegister, RUN_DATE);
    expect(d.outcome).toBe("Auto-approved");
    expect(d.tier).toBe(0);
  });

  it("never gives Tier 0 to a candidate entry, even when every rule passes", () => {
    const d = evaluate(internal, { ...approvedGA, decision: { status: "candidate" } }, freshRegister, RUN_DATE);
    expect(d.tier).toBe(1);
  });
});

describe("R0.3 register freshness (fail closed)", () => {
  it("halts when the register is unreadable", () => {
    expect(evaluate(internal, approvedGA, { readable: false, snapshot_date: "2026-12-14" }, RUN_DATE).outcome).toBe("Halted");
  });
  it("halts when the snapshot is older than 7 days", () => {
    expect(evaluate(internal, approvedGA, { readable: true, snapshot_date: "2026-12-01" }, RUN_DATE).outcome).toBe("Halted");
  });
  it("passes at exactly 7 days", () => {
    expect(evaluate(internal, approvedGA, { readable: true, snapshot_date: "2026-12-08" }, RUN_DATE).outcome).toBe("Auto-approved");
  });
});

describe("R1 developer origin", () => {
  it("blocks a PRC-headquartered developer", () => {
    const d = evaluate(internal, { ...approvedGA, developer: { name: "DeepSeek", hq: "CN" } }, freshRegister, RUN_DATE);
    expect(d.outcome).toBe("Blocked (rejected)");
  });
  it("halts rather than passing when HQ is unknown", () => {
    const d = evaluate(internal, { ...approvedGA, developer: { name: "Unknown" } }, freshRegister, RUN_DATE);
    expect(d.outcome).toBe("Halted");
  });
});

describe("R5 release stage", () => {
  it("sends a Preview model to the AISec lead and opens a PLT review (LR7)", () => {
    const d = evaluate(internal, { ...approvedGA, classification: { stage: "Preview" } }, freshRegister, RUN_DATE);
    expect(d.tier).toBe(2);
    expect(d.tickets).toContain("PLT");
  });
});

describe("R4.1 reviewer flag", () => {
  it("sends a flagged entry to an analyst", () => {
    const d = evaluate(internal, { ...approvedGA, reviewer_to_confirm: true }, freshRegister, RUN_DATE);
    expect(d.outcome).toBe("Awaiting analyst");
  });
});

describe("Use gates (G1, G2, G4, PS1)", () => {
  it("G1: customer data goes to Tier 2 with a Legal ticket", () => {
    const d = evaluate({ ...internal, data: ["customer_data"] }, approvedGA, freshRegister, RUN_DATE);
    expect(d.tier).toBe(2);
    expect(d.tickets).toEqual(["PLT"]);
  });
  it("G2: employee sensitive PII goes to Tier 1 with a Legal ticket", () => {
    const d = evaluate({ ...internal, data: ["employee_sensitive_pii"] }, approvedGA, freshRegister, RUN_DATE);
    expect(d.tier).toBe(1);
    expect(d.tickets).toEqual(["PLT"]);
  });
  it("G4: commercial customer-facing use goes to Tier 2 without PubSec", () => {
    const d = evaluate({ ...internal, audience: "customers" }, approvedGA, freshRegister, RUN_DATE);
    expect(d.tier).toBe(2);
    expect(d.tickets).not.toContain("PUBSEC");
  });
  it("PS1: regulated customers or government go to Tier 2 with a PUBSEC ticket", () => {
    const d = evaluate({ ...internal, audience: "regulated" }, approvedGA, freshRegister, RUN_DATE);
    expect(d.tier).toBe(2);
    expect(d.tickets).toContain("PUBSEC");
  });
});

describe("L1 register match", () => {
  it("sends a model with no exact match to an analyst", () => {
    expect(evaluate(internal, undefined, freshRegister, RUN_DATE).outcome).toBe("Awaiting analyst");
  });
});

describe("Routes", () => {
  it("blocks the local route", () => {
    expect(evaluate({ ...internal, route: "local" }, approvedGA, freshRegister, RUN_DATE).outcome).toBe("Blocked (rejected)");
  });
});

describe("Worst result wins (PRD §8)", () => {
  it("block beats escalate", () => {
    const d = evaluate(
      { ...internal, data: ["customer_data"] },
      { ...approvedGA, developer: { name: "DeepSeek", hq: "CN" } },
      freshRegister,
      RUN_DATE,
    );
    expect(d.outcome).toBe("Blocked (rejected)");
  });
});

describe("Determinism (PRD §20)", () => {
  it("gives identical output on 100 runs", () => {
    const first = JSON.stringify(evaluate(internal, approvedGA, freshRegister, RUN_DATE));
    for (let i = 0; i < 100; i++) {
      expect(JSON.stringify(evaluate(internal, approvedGA, freshRegister, RUN_DATE))).toBe(first);
    }
  });
});
