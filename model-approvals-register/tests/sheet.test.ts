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
 * Rows known not to match, with the reason. Matched by tab plus (where given)
 * a case-insensitive substring of the developer name — never by row number,
 * since a re-exported Sheet renumbers rows and a number-based match would
 * silently stop covering the row it was meant for.
 * Last reviewed 2026-12-16.
 */
const KNOWN_MISMATCHES: { tab: string; developer?: string; reason: string }[] = [
  // Data gap: the Auto-Approved tab has no developer HQ column, so R1 cannot
  // run and the engine fails closed (Halted) for every row on it. Fix: add
  // HQ to the tab, or to each entry at migration (PRD §17 developer.hq).
  { tab: "auto-approved.csv", reason: "No HQ column; R1 fails closed" },

  // Sheet contradicts itself: China-HQ developers sit in review queues, but the
  // Blocked tab and PRD R1 say block. Fix: move these rows to Blocked.
  { tab: "legal-security-review.csv", developer: "deepseek", reason: "China-origin in review queue; R1 blocks" },
  { tab: "legal-security-review.csv", developer: "alibaba", reason: "China-origin in review queue; R1 blocks" },
  { tab: "legal-security-review.csv", developer: "minimax", reason: "China-origin in review queue; R1 blocks" },
  { tab: "legal-security-review.csv", developer: "moonshot", reason: "China-origin in review queue; R1 blocks" },
  { tab: "legal-security-review.csv", developer: "z.ai", reason: "China-origin in review queue; R1 blocks" },
  { tab: "pre-ga-review.csv", developer: "deepseek", reason: "China-origin in Pre-GA queue; R1 blocks" },
  { tab: "pre-ga-review.csv", developer: "z.ai", reason: "China-origin in Pre-GA queue; R1 blocks" },
];

const knownReason = (tabFile: string, developerName: string) =>
  KNOWN_MISMATCHES.find(
    (m) =>
      m.tab === tabFile &&
      (!m.developer || developerName.toLowerCase().includes(m.developer)),
  )?.reason;

const present = fixturesPresent();

describe.skipIf(!present)("Register Sheet replay (PRD rules vs current tabs)", () => {
  if (!present) return; // the describe body still runs at collection time
  for (const tab of TABS) {
    const rows = loadTab(tab);

    it(`${tab.file} has rows`, () => expect(rows.length).toBeGreaterThan(0));

    it.each(rows)("$id", ({ entry }) => {
      const d = evaluate(BASELINE_INTAKE, entry, SNAPSHOT, RUN_DATE);
      const matches = tab.expected.includes(d.outcome);
      const reason = knownReason(tab.file, entry.developer.name);
      const fired = d.ruleResults.filter((r) => r.result !== "pass").map((r) => `${r.id}:${r.result}`).join(", ");

      if (reason) {
        expect(matches, `Listed as a known mismatch ("${reason}") but now matches: remove it from KNOWN_MISMATCHES`).toBe(false);
      } else {
        expect(matches, `Got "${d.outcome}" (${fired || "all pass"}); expected one of ${tab.expected.join(" / ")}`).toBe(true);
      }
    });
  }
});
