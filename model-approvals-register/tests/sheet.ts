// Loads the register Sheet's tab exports (tests/fixtures/*.csv) and turns each
// row into engine inputs. Shared by sheet.test.ts.
//
// The mapping uses only what the Sheet records. Where the Sheet has no column
// for something, the engine gets nothing, and fails closed. That is
// deliberate: a gap in the data should show up as a gap, not be filled in.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";
import type { EntryStatus, Intake, Outcome, RegisterEntry } from "../src/engine.js";

export const FIXTURES = fileURLToPath(new URL("./fixtures/", import.meta.url));

export interface Tab {
  file: string;
  /** Register status the migrated entries would carry (PRD §22 migration table). */
  status: EntryStatus;
  /** Outcomes that agree with the tab the row sits on. */
  expected: Outcome[];
}

export const TABS: Tab[] = [
  { file: "auto-approved.csv", status: "approved", expected: ["Auto-approved"] },
  { file: "blocked.csv", status: "blocked", expected: ["Blocked (rejected)"] },
  // PRD §22: Legal & Security and Pre-GA rows become entries with status "review".
  // Either review tier agrees with the tab; auto-approval or a block does not.
  { file: "legal-security-review.csv", status: "review", expected: ["Awaiting analyst", "Awaiting AISec lead"] },
  { file: "pre-ga-review.csv", status: "review", expected: ["Awaiting analyst", "Awaiting AISec lead"] },
];

// Baseline use for every row. The Sheet records models, not requests, so the
// intake is assumed: internal LLM Hub use with no sensitive data.
export const BASELINE_INTAKE: Intake = { route: "llmhub", audience: "employees", data: ["public_or_internal"] };

export interface SheetRow {
  id: string; // "<tab> #<n> <model family>": unique even where the Sheet repeats a number
  entry: RegisterEntry;
}

/** Finds a column by any of its names (tabs label the same thing differently). */
function col(row: Record<string, string>, ...names: string[]): string | undefined {
  for (const n of names) {
    const v = row[n]?.trim();
    if (v) return v;
  }
  return undefined;
}

/**
 * Sheet HQ text to a country code. Only the PRC matters to R1 today.
 * Notes in brackets are ignored: "USA (base: DeepSeek, China)" is a US
 * developer with a China-origin base model, which is R1.1, not R1.
 */
function hqCode(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const hq = raw.split("(")[0]!.trim();
  if (!hq) return undefined;
  return /china/i.test(hq) ? "CN" : hq;
}

export function loadTab(tab: Tab): SheetRow[] {
  const text = readFileSync(FIXTURES + tab.file, "utf8");
  // Google Sheets exports CSV; a pasted copy may be tab-separated.
  const delimiter = text.split("\n").find((l) => l.startsWith("#"))?.includes("\t") ? "\t" : ",";
  const records: string[][] = parse(text, { delimiter, relax_column_count: true, relax_quotes: true });

  // The tabs have a title block above the header; the header row starts with "#".
  const headerAt = records.findIndex((r) => r[0]?.trim() === "#");
  if (headerAt < 0) throw new Error(`${tab.file}: no header row starting with "#"`);
  const header = records[headerAt]!.map((h) => h.trim());

  return records
    .slice(headerAt + 1)
    .filter((r) => r[0]?.trim() && r.some((c, i) => i > 0 && c.trim())) // skip blank and number-only rows
    .map((r) => {
      const row = Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""]));
      const family = col(row, "Model family", "Developer") ?? "";
      const hq = hqCode(col(row, "Dev HQ", "HQ"));
      const stage = col(row, "Release stage on this platform (GA vs Pre-GA) + auto-approval eligibility", "Stage");
      return {
        id: `${tab.file.replace(".csv", "")} #${row["#"]} ${family.split("\n")[0]!.slice(0, 50)}`,
        entry: {
          entry_id: `${tab.file}#${row["#"]}`,
          // Optional fields are left out, not set to undefined (exactOptionalPropertyTypes).
          developer: { name: col(row, "Developer") ?? "", ...(hq ? { hq } : {}) },
          classification: stage ? { stage } : {},
          decision: { status: tab.status },
          reviewer_to_confirm: r.some((c) => c.includes("REVIEWER TO CONFIRM")),
        },
      };
    });
}

export const fixturesPresent = () => TABS.every((t) => existsSync(FIXTURES + t.file));
