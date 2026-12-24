import type { FaRow } from '../../core/calc/schedule-fa';
import type { Dividend } from '../../core/data/dividends.service';
import type { EquityService } from '../../core/data/equity.service';
import { faCsv, faFilename, faInput } from './schedule-fa-input';

type Equity = ReturnType<EquityService['ledger']>;

const HEADER =
  'Country/Region name,Country Name and Code,Name of entity,Address of entity,ZIP Code,' +
  'Nature of entity,Date of acquiring the interest,Initial value of the investment,' +
  'Peak value of investment during the Period,Closing balance,' +
  'Total gross amount paid/credited with respect to the holding during the period,' +
  'Total gross proceeds from sale or redemption of investment during the period';

const row: FaRow = {
  key: 'k',
  symbol: 'SMPL',
  scheme: 'Stock',
  entity: {
    ref: { kind: 'ticker', symbol: 'SMPL' },
    symbol: 'SMPL',
    details: {
      name: 'Trust II Sample 100 ETF',
      country_name: 'United States of America',
      country_code: '2',
      address: 'USA',
      zip_code: '99999',
      entity_nature: 'ETF',
    },
    defaulted: [],
  },
  acquiredOn: '2025-01-10',
  initial: 4838,
  peak: 6305,
  peakOn: '2025-10-29',
  closing: 6171,
  credited: 29,
  proceeds: 0,
};

describe('faCsv', () => {
  it('writes the headers and a row in the format of the return', () => {
    expect(faCsv([row])).toBe(
      `${HEADER}\r\nUnited States of America,2,Trust II Sample 100 ETF,USA,99999,ETF,` +
        '2025-01-10,4838,6305,6171,29,0\r\n',
    );
  });

  it('leaves missing values empty and quotes commas', () => {
    const details = { ...row.entity.details, address: '1 Sample Street, Sampleton' };
    const csv = faCsv([{ ...row, entity: { ...row.entity, details }, initial: null }]);
    expect(csv).toContain('"1 Sample Street, Sampleton"');
    expect(csv).toContain('2025-01-10,,6305');
  });

  it('names the file after the year and portfolio', () => {
    expect(faFilename(2025, 'My / Family')).toBe('schedule-fa-2025-my-family.csv');
    expect(faFilename(2025, '***')).toBe('schedule-fa-2025.csv');
  });
});

describe('faInput', () => {
  const security = {
    id: 's1',
    name: 'Sample Networks',
    market: 'US',
    symbol: 'SMPL',
    currency: 'USD',
  };
  const event = {
    id: 'v1',
    grant_id: 'g1',
    portfolio_id: 'me',
    kind: 'vest',
    occurred_on: '2025-02-03',
    allotted_on: '2025-02-05',
    quantity: 10,
    tax_units: 3,
    fmv: 50,
    currency: 'USD',
  };
  const purchase = {
    id: 'e1',
    wallet_id: 'w1',
    portfolio_id: 'me',
    purchased_on: '2025-05-15',
    delivered_on: '2025-05-20',
    quantity: 10,
    tax_units: null,
    price: 40,
    currency: 'USD',
    payroll_fmv: null,
    payroll_fx: 80,
    payroll_cost_inr: 32000,
    reported_gain_inr: 8000,
    wallet_amount: null,
    fees: 0,
  };
  const equity = {
    securities: [
      security,
      { ...security, id: 's2', market: 'IN', symbol: 'SMPLIN', currency: 'INR' },
      { ...security, id: 's3', market: 'PRIVATE', symbol: null, name: 'Sample Private' },
      { ...security, id: 's4', market: 'PRIVATE', symbol: null, name: 'Never granted' },
    ],
    grants: [
      { id: 'g1', security_id: 's1', portfolio_id: 'me' },
      { id: 'g2', security_id: 's2', portfolio_id: 'me' },
      { id: 'g3', security_id: 's3', portfolio_id: 'me' },
    ],
    events: [
      event,
      { ...event, id: 'x1', kind: 'exercise', allotted_on: '2025-03-01' },
      { ...event, id: 'x2', kind: 'exercise', allotted_on: null },
      { ...event, id: 'indian', grant_id: 'g2' },
      { ...event, id: 'theirs', portfolio_id: 'wife' },
    ],
    wallets: [{ id: 'w1', security_id: 's1', portfolio_id: 'me', currency: 'USD' }],
    purchases: [purchase, { ...purchase, id: 'e2', payroll_fmv: 55, delivered_on: null }],
    saleDetails: [
      {
        portfolio_id: 'me',
        event_id: 'v1',
        espp_purchase_id: null,
        sold_on: '2025-06-01',
        quantity: 2,
        gross: 120,
        currency: 'USD',
      },
      {
        portfolio_id: 'wife',
        event_id: 'theirs',
        espp_purchase_id: null,
        sold_on: '2025-06-01',
        quantity: 2,
        gross: 120,
        currency: 'USD',
      },
    ],
  } as unknown as Equity;
  const dividend = { portfolio_id: 'me', market: 'US', symbol: 'SMPL', paid_on: '2025-07-01' };
  const input = faInput({
    portfolio: 'me',
    ledger: { trades: [], adjustments: [], walletDividends: [], companies: new Map(), rates: [] },
    equity,
    dividends: [
      { ...dividend, amount_usd: 4 },
      { ...dividend, market: 'IN', amount_usd: null },
      { ...dividend, portfolio_id: 'wife', amount_usd: 9 },
    ] as unknown as Dividend[],
    legacy: [
      { portfolio_id: 'me', symbol: 'OLDX' },
      { portfolio_id: 'wife', symbol: 'OLDY' },
    ],
  });

  it('maps vests, exercises and ESPP purchases of US companies in the portfolio', () => {
    expect(
      input.awards.map((a) => [a.id, a.scheme, a.acquiredOn, a.delivered, a.units, a.fmv]),
    ).toEqual([
      ['v1', 'RSU', '2025-02-03', true, 7, 50],
      ['x1', 'ESOP', '2025-03-01', true, 7, 50],
      ['x2', 'ESOP', '2025-02-03', false, 7, 50],
      // (8,000 gain + 32,000 cost) / (80 × 10 shares)
      ['e1', 'ESPP', '2025-05-15', true, 10, 50],
      ['e2', 'ESPP', '2025-05-15', false, 10, 55],
    ]);
  });

  it('keeps the other portfolio out and names what cannot be valued', () => {
    expect(input.awardSales).toEqual([
      { awardId: 'v1', soldOn: '2025-06-01', quantity: 2, gross: 120, currency: 'USD' },
    ]);
    expect(input.otherDividends).toEqual([{ symbol: 'SMPL', paidOn: '2025-07-01', gross: 4 }]);
    expect(input.undated).toEqual(['OLDX', 'Sample Private']);
    expect([...input.employers.keys()]).toEqual(['s1']);
  });
});
