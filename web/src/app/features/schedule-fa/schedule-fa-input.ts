import { purchaseReconciliation } from '../../core/calc/espp';
import { FaAward, FaAwardSale, FaDetails, FaInput, FaRow } from '../../core/calc/schedule-fa';
import type { Dividend } from '../../core/data/dividends.service';
import type { EquityService, EquitySecurity } from '../../core/data/equity.service';
import type { FaLedger } from '../../core/data/schedule-fa.service';
import { CsvColumn, toCsv } from '../../shared/format/csv';

type EquityLedger = ReturnType<EquityService['ledger']>;

interface Sources {
  portfolio: string;
  ledger: FaLedger;
  equity: EquityLedger;
  dividends: readonly Dividend[];
  /** US stocks entered without trades. */
  legacy: readonly { portfolio_id: string; symbol: string }[];
}

/** One portfolio's ledgers in the shape the calculation reads, without the dates and prices. */
export function faInput(sources: Sources): Omit<FaInput, 'year' | 'today' | 'prices'> {
  const { ledger, equity, portfolio } = sources;
  const mine = <T extends { portfolio_id: string | null }>(rows: readonly T[]) =>
    rows.filter((row) => row.portfolio_id === portfolio);
  const listed = new Map(
    equity.securities.filter((s) => s.market === 'US' && s.symbol).map((s) => [s.id, s]),
  );
  return {
    trades: mine(ledger.trades),
    adjustments: mine(ledger.adjustments),
    walletDividends: mine(ledger.walletDividends),
    companies: ledger.companies,
    rates: ledger.rates,
    otherDividends: mine(sources.dividends)
      .filter((d) => d.market === 'US')
      .map((d) => ({ symbol: d.symbol, paidOn: d.paid_on, gross: d.amount_usd ?? 0 })),
    awards: awards(equity, portfolio, listed),
    awardSales: mine(equity.saleDetails).flatMap(awardSale),
    employers: new Map([...listed].map(([id, s]): [string, FaDetails] => [id, s])),
    undated: [
      ...mine(sources.legacy).map((holding) => holding.symbol),
      ...privateCompanies(equity, portfolio),
    ],
  };
}

function awards(
  equity: EquityLedger,
  portfolio: string,
  listed: ReadonlyMap<string, EquitySecurity>,
): FaAward[] {
  const grants = new Map(equity.grants.map((grant) => [grant.id, grant]));
  const wallets = new Map(equity.wallets.map((wallet) => [wallet.id, wallet]));
  const events = equity.events.flatMap((event): FaAward[] => {
    const security = listed.get(grants.get(event.grant_id)?.security_id ?? '');
    if (event.portfolio_id !== portfolio || !security?.symbol) return [];
    const exercise = event.kind === 'exercise';
    return [
      {
        id: event.id,
        securityId: security.id,
        symbol: security.symbol,
        scheme: exercise ? 'ESOP' : 'RSU',
        acquiredOn: (exercise ? event.allotted_on : null) ?? event.occurred_on,
        delivered: event.allotted_on !== null,
        units: event.quantity - event.tax_units,
        fmv: event.fmv,
        currency: event.currency ?? security.currency,
      },
    ];
  });
  const purchases = equity.purchases.flatMap((purchase): FaAward[] => {
    const wallet = wallets.get(purchase.wallet_id);
    const security = listed.get(wallet?.security_id ?? '');
    if (wallet?.portfolio_id !== portfolio || !security?.symbol) return [];
    return [
      {
        id: purchase.id,
        securityId: security.id,
        symbol: security.symbol,
        scheme: 'ESPP',
        acquiredOn: purchase.purchased_on,
        delivered: purchase.delivered_on !== null,
        units: purchase.quantity - (purchase.tax_units ?? 0),
        fmv: purchase.payroll_fmv ?? purchaseReconciliation(purchase, wallet.currency).estimatedFmv,
        currency: purchase.currency,
      },
    ];
  });
  return [...events, ...purchases];
}

function awardSale(sale: EquityLedger['saleDetails'][number]): FaAwardSale[] {
  const awardId = sale.espp_purchase_id ?? sale.event_id;
  if (!awardId) return [];
  return [
    {
      awardId,
      soldOn: sale.sold_on,
      quantity: sale.quantity,
      gross: sale.gross ?? 0,
      currency: sale.currency,
    },
  ];
}

/** Unlisted companies valued in dollars: foreign shares, but without a price history. */
function privateCompanies(equity: EquityLedger, portfolio: string): string[] {
  const granted = new Set(
    [...equity.grants, ...equity.wallets]
      .filter((row) => row.portfolio_id === portfolio)
      .map((row) => row.security_id),
  );
  return equity.securities
    .filter((s) => s.market === 'PRIVATE' && s.currency === 'USD' && granted.has(s.id))
    .map((s) => s.name);
}

/** The columns and headers the income tax utility's table A3 import expects, in its order. */
const CSV_COLUMNS: readonly CsvColumn<FaRow>[] = [
  { header: 'Country/Region name', value: (row) => row.entity.details.country_name },
  { header: 'Country Name and Code', value: (row) => row.entity.details.country_code },
  { header: 'Name of entity', value: (row) => row.entity.details.name },
  { header: 'Address of entity', value: (row) => row.entity.details.address },
  { header: 'ZIP Code', value: (row) => row.entity.details.zip_code },
  { header: 'Nature of entity', value: (row) => row.entity.details.entity_nature },
  { header: 'Date of acquiring the interest', value: (row) => row.acquiredOn },
  { header: 'Initial value of the investment', value: (row) => row.initial },
  { header: 'Peak value of investment during the Period', value: (row) => row.peak },
  { header: 'Closing balance', value: (row) => row.closing },
  {
    header: 'Total gross amount paid/credited with respect to the holding during the period',
    value: (row) => row.credited,
  },
  {
    header: 'Total gross proceeds from sale or redemption of investment during the period',
    value: (row) => row.proceeds,
  },
];

export const faCsv = (rows: readonly FaRow[]) => toCsv(CSV_COLUMNS, rows);

/** `schedule-fa-2025-me.csv`; other characters could be refused by some file systems. */
export function faFilename(year: number, portfolio: string): string {
  const slug = portfolio
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
  return `schedule-fa-${year}${slug ? `-${slug}` : ''}.csv`;
}
