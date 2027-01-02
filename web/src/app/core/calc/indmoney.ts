/** A current holding at INDmoney, as the Worker returns it (worker/indmoney.ts). */
export interface IndmoneyHolding {
  securityId: string;
  symbol: string;
  quantity: number;
  avgPrice: number;
  invested: number | null;
  updatedAt: string | null;
}

/** A US position in the tracker. The quantity stays text, so no decimals are lost. */
export interface TrackerPosition {
  id: string;
  symbol: string;
  quantity: string;
  avgPrice: number | null;
  invested: number;
}

export type MatchStatus = 'matched' | 'mismatch' | 'broker-only' | 'tracker-only' | 'ambiguous';

export interface ComparisonRow {
  key: string;
  symbol: string;
  broker: IndmoneyHolding | null;
  tracker: TrackerPosition | null;
  status: MatchStatus;
  /** INDmoney's shares minus the tracker's, when both sides have the position. */
  difference: number | null;
  /** What to check by hand. */
  notes: string[];
}

export interface Comparison {
  rows: ComparisonRow[];
  matched: number;
  /** Rows that differ or carry a note. */
  review: number;
  /** The tracker holds shares INDmoney does not, which another broker could explain. */
  trackerHasMore: boolean;
}

const SCALE = 9;

/**
 * A quantity in billionths of a share. Fractional shares have at most nine decimals, so rounding
 * there only removes floating-point noise. Null when the value is not a plain number.
 */
export function toNanoShares(value: number | string): bigint | null {
  const text = typeof value === 'number' ? value.toFixed(SCALE) : value.trim();
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(text);
  if (!match) return null;
  const [, sign, whole, fraction = ''] = match;
  const digits = BigInt(whole + fraction.slice(0, SCALE).padEnd(SCALE, '0'));
  const rounded = digits + (Number(fraction[SCALE] ?? 0) >= 5 ? 1n : 0n);
  return sign ? -rounded : rounded;
}

/** BRK.B, BRK-B and BRK/B are one share class written three ways. */
function symbolKey(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/[-/ ]/g, '.');
}

/** The date in India of an INDmoney timestamp, which is never behind the US trade date. */
function indiaDate(at: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(at));
}

interface Position {
  portfolio_id: string;
  symbol: string;
  quantity: number;
}

/** 0.0001 of a share, the smallest step the holdings lists show. */
const VISIBLE_STEP = 100_000n;

/** True when the holdings lists would show the same shares; a missing position counts as none. */
function looksEqual(a: Position | undefined, b: Position | undefined): boolean {
  const [x, y] = [toNanoShares(a?.quantity ?? 0), toNanoShares(b?.quantity ?? 0)];
  if (x === null || y === null) return false;
  const gap = x - y;
  return gap <= VISIBLE_STEP && gap >= -VISIBLE_STEP;
}

/**
 * Tickers whose shares differ between a saved sync and the trades, in the same portfolios. INDmoney
 * and the trades CSV can round fractional shares differently, so gaps too small to see are ignored.
 */
export function syncDifferences(
  synced: readonly Position[],
  trades: readonly Position[],
): string[] {
  const key = (p: Position) => `${p.portfolio_id}:${symbolKey(p.symbol)}`;
  const ours = new Map(trades.map((p) => [key(p), p]));
  const theirs = new Map(synced.map((p) => [key(p), p]));
  const symbols = [...new Set([...theirs.keys(), ...ours.keys()])].flatMap((id) => {
    const [a, b] = [theirs.get(id), ours.get(id)];
    return looksEqual(a, b) ? [] : [(a ?? b)?.symbol ?? ''];
  });
  return [...new Set(symbols)].sort((a, b) => a.localeCompare(b));
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

/**
 * Compares every INDmoney holding with the tracker's US positions in one portfolio. Call it only
 * with a complete list of holdings: a missing page would show as "only in the tracker".
 * `latestTrades` holds the last trade date per tracker symbol.
 */
export function compareHoldings(
  holdings: readonly IndmoneyHolding[],
  positions: readonly TrackerPosition[],
  latestTrades: ReadonlyMap<string, string>,
): Comparison {
  const broker = groupBy(holdings, (h) => symbolKey(h.symbol));
  const tracker = groupBy(positions, (p) => symbolKey(p.symbol));
  const rows: ComparisonRow[] = [];
  const brokerOnly: IndmoneyHolding[] = [];
  const trackerOnly: TrackerPosition[] = [];

  for (const key of new Set([...broker.keys(), ...tracker.keys()])) {
    const ours = tracker.get(key) ?? [];
    const theirs = broker.get(key) ?? [];
    if (theirs.length > 1 || ours.length > 1) {
      const note = 'This ticker appears more than once, so the shares cannot be paired.';
      rows.push(
        ...theirs.map((h) => row(h, null, 'ambiguous', [note])),
        ...ours.map((p) => row(null, p, 'ambiguous', [note])),
      );
    } else if (theirs.length && ours.length) {
      rows.push(pair(theirs[0], ours[0], latestTrades));
    } else {
      brokerOnly.push(...theirs);
      trackerOnly.push(...ours);
    }
  }
  rows.push(...unpaired(brokerOnly, trackerOnly));
  rows.sort(
    (a, b) =>
      Number(needsReview(b)) - Number(needsReview(a)) ||
      a.symbol.localeCompare(b.symbol) ||
      a.key.localeCompare(b.key),
  );
  return {
    rows,
    matched: rows.filter(({ status }) => status === 'matched').length,
    review: rows.filter(needsReview).length,
    trackerHasMore: rows.some(
      ({ status, difference }) =>
        status === 'tracker-only' || (status === 'mismatch' && (difference ?? 0) < 0),
    ),
  };
}

export function needsReview({ status, notes }: ComparisonRow): boolean {
  return status !== 'matched' || notes.length > 0;
}

function pair(
  holding: IndmoneyHolding,
  position: TrackerPosition,
  latestTrades: ReadonlyMap<string, string>,
): ComparisonRow {
  const theirs = toNanoShares(holding.quantity);
  const ours = toNanoShares(position.quantity);
  const notes: string[] = [];
  if (holding.symbol.toUpperCase() !== position.symbol.toUpperCase()) {
    notes.push(`The tracker lists it as ${position.symbol}.`);
  }
  const traded = latestTrades.get(position.symbol);
  if (!holding.updatedAt) {
    notes.push('INDmoney gave no update time, so these shares may be out of date.');
  } else if (traded && traded > indiaDate(holding.updatedAt)) {
    notes.push('INDmoney has not updated this holding since your latest trade.');
  }
  if (theirs === null || ours === null) return row(holding, position, 'ambiguous', notes);
  const status = theirs === ours ? 'matched' : 'mismatch';
  return { ...row(holding, position, status, notes), difference: Number(theirs - ours) / 1e9 };
}

/** Positions on one side only. The same share count under another ticker may be a rename. */
function unpaired(
  holdings: readonly IndmoneyHolding[],
  positions: readonly TrackerPosition[],
): ComparisonRow[] {
  const sameShares = groupBy(positions, (p) => String(toNanoShares(p.quantity)));
  const taken = new Set<TrackerPosition>();
  const rows = holdings.map((holding) => {
    const matches = sameShares.get(String(toNanoShares(holding.quantity))) ?? [];
    for (const match of matches) taken.add(match);
    if (!matches.length) return row(holding, null, 'broker-only', []);
    const names = matches.map(({ symbol }) => symbol).join(', ');
    return row(holding, null, 'ambiguous', [
      `Same share count as ${names} in the tracker. Check for a ticker change.`,
    ]);
  });
  return [
    ...rows,
    ...positions.map((position) =>
      taken.has(position)
        ? row(null, position, 'ambiguous', [
            'Same share count as another ticker at INDmoney. Check for a ticker change.',
          ])
        : row(null, position, 'tracker-only', []),
    ),
  ];
}

function row(
  broker: IndmoneyHolding | null,
  tracker: TrackerPosition | null,
  status: MatchStatus,
  notes: string[],
): ComparisonRow {
  const symbol = broker?.symbol ?? tracker?.symbol ?? '';
  const key = broker ? `indmoney-${broker.securityId}` : `tracker-${symbol}`;
  return { key, symbol, broker, tracker, status, difference: null, notes };
}
