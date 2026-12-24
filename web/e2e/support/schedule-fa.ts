import { adminInsert, adminUpsert, seedPortfolios } from './fixtures';

/** The latest completed calendar year, which the page opens on. */
export const FA_YEAR = new Date().getFullYear() - 1;

/** Today, in the running year. */
export function faToday(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** ₹80 per dollar all through these years; every spec writes the same rows. */
function rates(year: number) {
  const days: Record<string, number> = {};
  for (let d = Date.UTC(year, 0, 1); d <= Date.UTC(year, 11, 31); d += 86_400_000) {
    days[new Date(d).toISOString().slice(0, 10)] = 80;
  }
  return { year, rates: days, source: 'sbi' };
}

/** A priced and an unpriced US stock, and an RSU vest with a sale, in the portfolio Me. */
export async function seedScheduleFa(ownerId: string): Promise<Record<string, string>> {
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  await adminUpsert('fa_rates', [rates(FA_YEAR - 1), rates(FA_YEAR), rates(FA_YEAR + 1)]);
  const price = {
    year: FA_YEAR,
    closes: { [`${FA_YEAR}-03-03`]: 150, [`${FA_YEAR}-09-01`]: 120, [`${FA_YEAR}-12-31`]: 130 },
    splits: [],
  };
  const running = { ...price, year: FA_YEAR + 1, closes: { [faToday()]: 140 } };
  await adminUpsert('fa_prices', [
    { ...running, symbol: 'E2EFAX', name: 'E2E Sample 100 ETF', instrument_type: 'ETF' },
    { ...running, symbol: 'E2EFAR', name: 'E2E Employer Inc', instrument_type: 'EQUITY' },
    { ...price, symbol: 'E2EFAX', name: 'E2E Sample 100 ETF', instrument_type: 'ETF' },
    { ...price, symbol: 'E2EFAR', name: 'E2E Employer Inc', instrument_type: 'EQUITY' },
  ]);
  const owned = { owner_id: ownerId, portfolio_id: ids['Me'] };
  const trade = { ...owned, side: 'buy', price: 100, commission: 0 };
  await adminInsert('foreign_trades', [
    {
      ...trade,
      symbol: 'E2EFAX',
      entry_date: `${FA_YEAR - 1}-02-03`,
      quantity: 10,
      amount: 1000,
      sequence_no: 1,
    },
    {
      ...trade,
      symbol: 'E2EFAX',
      entry_date: `${FA_YEAR}-06-02`,
      side: 'sell',
      price: 125,
      quantity: 4,
      amount: 500,
      sequence_no: 2,
    },
    {
      ...trade,
      symbol: 'E2EFANONE',
      entry_date: `${FA_YEAR}-06-02`,
      quantity: 1,
      amount: 100,
      sequence_no: 3,
    },
  ]);
  const [security] = await adminInsert('equity_securities', [
    { owner_id: ownerId, name: 'E2E Employer', market: 'US', currency: 'USD', symbol: 'E2EFAR' },
  ]);
  const [grant] = await adminInsert('equity_grants', [
    {
      ...owned,
      security_id: security['id'],
      kind: 'RSU',
      label: 'E2E FA grant',
      granted_on: `${FA_YEAR - 1}-01-15`,
      quantity: 100,
    },
  ]);
  await adminInsert('equity_events', [
    {
      ...owned,
      grant_id: grant['id'],
      kind: 'vest',
      occurred_on: `${FA_YEAR}-02-03`,
      allotted_on: `${FA_YEAR}-02-03`,
      quantity: 10,
      tax_units: 3,
      fmv: 110,
      currency: 'USD',
      fx: 80,
    },
  ]);
  return ids;
}
