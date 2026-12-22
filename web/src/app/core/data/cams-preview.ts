/** One fund in a statement waiting for review (`cams_syncs.preview.holdings`). */
export interface CamsPreviewHolding {
  /** The saved holding this updates, or null for a new one. */
  holdingId: string | null;
  schemeCode: string | null;
  name: string;
  folio: string | null;
  units: number;
  invested: number;
  /** What is saved now; null for a new fund. */
  currentUnits: number | null;
  currentInvested: number | null;
}

export interface CamsPreview {
  holdings: CamsPreviewHolding[];
  transactions: number;
}

/**
 * The stored preview, for display only: `import_cams_sync` reads the exact decimals from the
 * database. Null if any row is unreadable, so a partial statement is never offered for import.
 */
export function parseCamsPreview(value: unknown): CamsPreview | null {
  if (!isObject(value)) return null;
  const { holdings, transactions } = value;
  if (!Array.isArray(holdings) || !Array.isArray(transactions)) return null;
  const rows = holdings.map(parseHolding);
  return rows.every((row) => row !== null)
    ? { holdings: rows, transactions: transactions.length }
    : null;
}

function parseHolding(value: unknown): CamsPreviewHolding | null {
  if (!isObject(value)) return null;
  const units = decimal(value['units']);
  const invested = decimal(value['invested']);
  const name = text(value['scheme_name']);
  if (units === null || invested === null || !name) return null;
  return {
    holdingId: text(value['id']),
    schemeCode: text(value['scheme_code']),
    name,
    folio: text(value['folio']),
    units,
    invested,
    currentUnits: decimal(value['current_units']),
    currentInvested: decimal(value['current_invested']),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function decimal(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const number = value === '' ? Number.NaN : Number(value);
  return Number.isFinite(number) ? number : null;
}
