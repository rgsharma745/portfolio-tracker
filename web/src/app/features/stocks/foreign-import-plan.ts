import type { ImportChoices } from '../../shared/ui/import-check';

/** One row of a US ledger CSV under review. */
export interface LedgerImportRow {
  /** Place in the file, from 1. */
  line: number;
  /** Already in the ledger; null until Preview has compared the row. */
  saved: boolean | null;
  included: boolean;
}

/** What Preview has learned about the file: the lines compared, and those already saved. */
export interface LedgerMatches {
  compared: ReadonlySet<number>;
  saved: ReadonlySet<number>;
}

export const NO_MATCHES: LedgerMatches = { compared: new Set(), saved: new Set() };

/** Rows in file order. Everything is ticked except rows already saved, unless chosen. */
export function planLedgerImport(
  count: number,
  matches: LedgerMatches,
  choices: ImportChoices<number>,
): LedgerImportRow[] {
  return Array.from({ length: count }, (_, index) => {
    const line = index + 1;
    const saved = matches.saved.has(line);
    return {
      line,
      saved: matches.compared.has(line) ? saved : null,
      included: choices.get(line) ?? !saved,
    };
  });
}

/**
 * The lines to send, and the places among them (from 1) of saved rows to import again.
 * Saved rows that are not ticked are still sent: the server skips them, and it counts equal
 * rows, so leaving one out would make it skip the next equal row instead.
 */
export function ledgerImportRequest(plan: readonly LedgerImportRow[]): {
  lines: number[];
  again: number[];
} {
  const sent = plan.filter((row) => row.included || row.saved);
  return {
    lines: sent.map((row) => row.line),
    again: sent.flatMap((row, index) => (row.saved && row.included ? [index + 1] : [])),
  };
}

/** Adds a preview's answer. `skipped` holds places among the lines sent, from 1. */
export function withPreview(
  matches: LedgerMatches,
  request: { lines: number[]; again: number[] },
  skipped: readonly number[],
): LedgerMatches {
  const { lines, again } = request;
  return {
    compared: new Set([...matches.compared, ...lines]),
    saved: new Set([...again, ...skipped].map((place) => lines[place - 1])),
  };
}
