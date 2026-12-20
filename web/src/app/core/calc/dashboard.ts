import { isStale } from './common';
import { quoteKey, PriceQuotes } from './stocks';
import type { EquityLot, EquitySecurity } from '../data/equity.service';
export const groupNames = ['Funds & stocks', 'Employee equity', 'Retirement', 'Cash & deposits'];
export function groupFor(label: string) {
  if (['Mutual Funds', 'Indian Stocks', 'US Stocks'].includes(label)) return groupNames[0];
  if (['RSU/ESOP', 'ESPP'].includes(label)) return groupNames[1];
  if (['PF', 'PPF', 'NPS'].includes(label)) return groupNames[2];
  return groupNames[3];
}
interface Move {
  label: string;
  type: string;
  key: string | null;
  dayChange: number | null;
  priceDate: string | null;
  stale: boolean;
}
export function rankMoves(rows: Move[], individual: boolean) {
  const groups = new Map<
    string,
    { label: string; value: number; dates: Set<string>; stale: boolean }
  >();
  function get(key: string, label: string) {
    const group = groups.get(key) ?? { label, value: 0, dates: new Set<string>(), stale: false };
    groups.set(key, group);
    return group;
  }
  if (!individual)
    for (const type of ['Mutual Funds', 'Indian Stocks', 'US Stocks', 'NPS']) get(type, type);
  for (const row of rows) {
    if (row.dayChange === null) continue;
    const group = individual ? get(row.type + ':' + row.key, row.label) : get(row.type, row.type);
    group.value += row.dayChange;
    group.stale ||= row.stale;
    if (row.priceDate) group.dates.add(row.priceDate);
  }
  const sorted = [...groups.values()].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const max = Math.abs(sorted[0]?.value ?? 0) || 1;
  return sorted.map((g) => {
    const dates = [...g.dates].sort((a, b) => a.localeCompare(b));
    return {
      ...g,
      first: dates[0],
      last: dates.at(-1),
      width: (50 * Math.abs(g.value)) / max,
    };
  });
}

type HeldLot = Pick<
  EquityLot,
  'security_id' | 'portfolio_id' | 'held_units' | 'current_fx' | 'current_price'
>;
type Issuer = Pick<EquitySecurity, 'id' | 'market' | 'symbol'>;
export function employeeMoves(
  grants: readonly HeldLot[],
  purchases: readonly HeldLot[],
  securities: readonly Issuer[],
  prices: PriceQuotes,
  today: string,
) {
  const issuers = new Map(securities.map((s) => [s.id, s]));
  function moves(lots: readonly HeldLot[], type: 'RSU/ESOP' | 'ESPP') {
    return lots
      .filter((l) => (l.held_units ?? 0) > 0)
      .map((l) => {
        const issuer = issuers.get(l.security_id);
        const key = issuer?.symbol ? quoteKey(issuer.market, issuer.symbol) : null;
        const quote = key ? prices.get(key) : undefined;
        // Only compare prices from the same refresh. Pending purchases have no held units.
        const dayChange =
          quote &&
          quote.prevPrice !== null &&
          l.current_price === quote.price &&
          l.current_fx !== null
            ? (l.held_units ?? 0) * (quote.price - quote.prevPrice) * l.current_fx
            : null;
        return {
          portfolio: l.portfolio_id,
          type,
          key,
          label: issuer?.symbol + ' · ' + type,
          dayChange,
          priceDate: quote?.date ?? null,
          stale: quote ? isStale(quote.date, today) : false,
        };
      });
  }
  return [...moves(grants, 'RSU/ESOP'), ...moves(purchases, 'ESPP')];
}
export function employeeChange(
  rows: ReturnType<typeof employeeMoves>,
  ids: readonly string[],
  type?: 'RSU/ESOP' | 'ESPP',
) {
  const values = rows.filter(
    (r) => ids.includes(r.portfolio) && (!type || r.type === type) && r.dayChange !== null,
  );
  return values.length ? values.reduce((sum, r) => sum + (r.dayChange ?? 0), 0) : undefined;
}
