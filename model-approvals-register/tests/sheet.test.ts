// Held-out check: does the engine put each register Sheet row on the tab it
// sits on today?
//
// The rules were written from the PRD only, never tuned to these rows. A
// mismatch means the rule, the Sheet, or the data is wrong. Fix a mismatch by
// fixing the cause (data, Sheet or policy), never by bending a rule to pass a
// row.
//
// A row listed in EXCLUDED_DEVELOPERS below is left out of this test
// entirely — it is not checked at all, so it can't fail or flag anything.
// That is a deliberate choice to not track the China-rule rows here; it
// means this test can no longer catch one of those rows moving further out
// of line with R1 (for example, a China-HQ developer moving onto the
// Auto-Approved tab would go unnoticed).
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
];

// China-HQ developers sitting in review queues when R1 says block. Excluded
// from this test at the user's request rather than tracked as known
// mismatches — the test no longer sees these rows at all.
const EXCLUDED_DEVELOPERS = ["deepseek", "alibaba", "minimax", "moonshot", "z.ai"];

const knownReason = (tabFile: string, developerName: string) =>
  KNOWN_MISMATCHES.find(
    (m) =>
      m.tab === tabFile &&
      (!m.developer || developerName.toLowerCase().includes(m.developer)),
  )?.reason;

const isExcluded = (developerName: string) =>
  EXCLUDED_DEVELOPERS.some((d) => developerName.toLowerCase().includes(d));

const present = fixturesPresent();

describe.skipIf(!present)("Register Sheet replay (PRD rules vs current tabs)", () => {
  if (!present) return; // the describe body still runs at collection time
  for (const tab of TABS) {
    const rows = loadTab(tab).filter((r) => !isExcluded(r.entry.developer.name));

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
