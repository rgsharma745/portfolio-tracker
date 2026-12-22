import { CamsPreview, CamsPreviewHolding } from '../../core/data/cams-preview';
import { MfHolding } from '../../core/data/holdings.service';

export type CamsChange = 'New' | 'Update' | 'No change';

/** A fund in the statement, as shown in the import preview. */
export interface CamsReviewRow extends CamsPreviewHolding {
  key: string;
  change: CamsChange;
  /** The new units are zero: the position is closed. */
  closed: boolean;
  /** A new row for a fund the portfolio already holds, possibly under another folio. */
  alreadyHeld: boolean;
}

export interface CamsReview {
  rows: CamsReviewRow[];
  /** Saved open funds that the statement does not mention; the import leaves them alone. */
  kept: number;
  transactions: number;
}

const ORDER: Record<CamsChange, number> = { New: 0, Update: 1, 'No change': 2 };

/** Compares a statement with the saved holdings of its portfolio: new funds first, closed last. */
export function buildCamsReview(preview: CamsPreview, saved: readonly MfHolding[]): CamsReview {
  const matched = new Set(preview.holdings.flatMap((h) => h.holdingId ?? []));
  const unmatched = saved.filter((h) => !matched.has(h.id));
  const heldCodes = new Set(unmatched.flatMap((h) => h.scheme_code ?? []));
  const rows = preview.holdings.map((holding, index): CamsReviewRow => {
    const change = changeOf(holding);
    return {
      ...holding,
      key: String(index),
      change,
      closed: holding.units === 0,
      alreadyHeld:
        change === 'New' && holding.schemeCode !== null && heldCodes.has(holding.schemeCode),
    };
  });
  rows.sort(
    (a, b) =>
      Number(a.closed) - Number(b.closed) ||
      ORDER[a.change] - ORDER[b.change] ||
      a.name.localeCompare(b.name, 'en-IN'),
  );
  return {
    rows,
    kept: unmatched.filter((h) => Number(h.units) > 0).length,
    transactions: preview.transactions,
  };
}

function changeOf(holding: CamsPreviewHolding): CamsChange {
  if (holding.holdingId === null) return 'New';
  return holding.units === holding.currentUnits && holding.invested === holding.currentInvested
    ? 'No change'
    : 'Update';
}
