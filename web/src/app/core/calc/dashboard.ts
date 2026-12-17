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
    const dates = [...g.dates].sort();
    return {
      ...g,
      first: dates[0],
      last: dates.at(-1),
      width: (50 * Math.abs(g.value)) / max,
    };
  });
}
