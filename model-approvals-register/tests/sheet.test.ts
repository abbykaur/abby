// Held-out check: does the engine put each register Sheet row on the tab it
// sits on today?
//
// The rules were written from the PRD only, never tuned to these rows. A
// mismatch means the rule, the Sheet, or the data is wrong, and must be
// explained in KNOWN_MISMATCHES with its reason. Fix a mismatch by fixing the
// cause (data, Sheet or policy), never by bending a rule to pass a row.
//
// The test is strict both ways:
//   - a row that mismatches without being listed fails (new regression)
//   - a listed row that now matches fails too (so the list never goes stale)
//
// The fixtures are internal register data. Keep them out of Git
// (see .gitignore); this test is skipped when they are missing.

import { describe, it, expect } from "vitest";
import { evaluate } from "../src/engine.js";
import { TABS, loadTab, BASELINE_INTAKE, fixturesPresent } from "./sheet.js";

const SNAPSHOT = { readable: true, snapshot_date: "2026-12-14" };
const RUN_DATE = "2026-12-15";

/**
 * Rows known not to match, with the reason. Keys are row-id prefixes.
 * Last reviewed 2026-12-15.
 */
const KNOWN_MISMATCHES: Record<string, string> = {
  // Data gap: the Auto-Approved tab has no developer HQ column, so R1 cannot
  // run and the engine fails closed (Halted). Fix: add HQ to the tab, or to
  // each entry at migration (PRD §17 developer.hq).
  "auto-approved #": "No HQ column; R1 fails closed",

  // Sheet contradicts itself: China-HQ developers sit in review queues, but the
  // Blocked tab and PRD R1 say block. Fix: move these rows to Blocked.
  "legal-security-review #51 ": "China-origin in review queue; R1 blocks",
  "legal-security-review #50 ": "China-origin in review queue; R1 blocks",
  "legal-security-review #59 ": "China-origin in review queue; R1 blocks",
  "legal-security-review #52 ": "China-origin in review queue; R1 blocks",
  "legal-security-review #53 ": "China-origin in review queue; R1 blocks",
  "legal-security-review #64 ": "China-origin in review queue; R1 blocks",
  "pre-ga-review #10 ": "China-origin in Pre-GA queue; R1 blocks",
  "pre-ga-review #14 ": "China-origin in Pre-GA queue; R1 blocks",
};

const knownReason = (id: string) =>
  Object.entries(KNOWN_MISMATCHES).find(([prefix]) => id.startsWith(prefix))?.[1];

const present = fixturesPresent();

describe.skipIf(!present)("Register Sheet replay (PRD rules vs current tabs)", () => {
  if (!present) return; // the describe body still runs at collection time
  for (const tab of TABS) {
    const rows = loadTab(tab);

    it(`${tab.file} has rows`, () => expect(rows.length).toBeGreaterThan(0));

    it.each(rows)("$id", ({ id, entry }) => {
      const d = evaluate(BASELINE_INTAKE, entry, SNAPSHOT, RUN_DATE);
      const matches = tab.expected.includes(d.outcome);
      const reason = knownReason(id);
      const fired = d.ruleResults.filter((r) => r.result !== "pass").map((r) => `${r.id}:${r.result}`).join(", ");

      if (reason) {
        expect(matches, `Listed as a known mismatch ("${reason}") but now matches: remove it from KNOWN_MISMATCHES`).toBe(false);
      } else {
        expect(matches, `Got "${d.outcome}" (${fired || "all pass"}); expected one of ${tab.expected.join(" / ")}`).toBe(true);
      }
    });
  }
});
