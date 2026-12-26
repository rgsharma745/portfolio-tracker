import { quoteKey } from './stocks';

/**
 * Data check: holdings the daily jobs cannot value, and cards whose due dates cannot be
 * computed. Only active portfolios are checked, since only they count in totals.
 */

export type DataProblemKind =
  | 'mf_no_code'
  | 'mf_code_not_found'
  | 'mf_no_nav'
  | 'nps_no_code'
  | 'nps_code_not_found'
  | 'nps_no_nav'
  | 'stock_no_price'
  | 'equity_no_price'
  | 'card_missing_days';

export interface DataProblem {
  kind: DataProblemKind;
  id: string;
  /** Page and row whose editor fixes the problem; null when no single row does. */
  edit: { path: string; id: string } | null;
  label: string;
  portfolio: string;
  detail: string;
}

export interface DataCheckInput {
  portfolios: readonly { id: string; name: string; is_active: boolean }[];
  mfHoldings: readonly {
    id: string;
    scheme_name: string;
    scheme_code: string | null;
    portfolio_id: string;
  }[];
  /** Scheme codes that have a row in mf_nav_latest. */
  navCodes: readonly string[];
  /** Scheme codes the last NAV job could not find in the AMFI file. */
  unmatchedCodes: readonly string[];
  npsHoldings: readonly {
    id: string;
    account: string;
    scheme_name: string;
    scheme_code: string | null;
    units: number;
    portfolio_id: string;
  }[];
  /** Scheme codes that have a row in nps_nav_latest. */
  npsNavCodes: readonly string[];
  /** Scheme codes the last NPS NAV job could not find. */
  npsUnmatchedCodes: readonly string[];
  stockHoldings: readonly { id: string; symbol: string; market: string; portfolio_id: string }[];
  /** Market-qualified stock quote keys. */
  pricedSymbols: readonly string[];
  equityLots: readonly {
    id: string;
    portfolio_id: string;
    /** The company, which holds the ticker or the private valuation. */
    security_id: string | null;
    label: string;
    current_price: number | null;
  }[];
  creditCards: readonly {
    id: string;
    name: string;
    bill_day: number | null;
    due_day: number | null;
    portfolio_id: string;
    is_active: boolean;
  }[];
}

/** Limits the check to active portfolios, and names them. */
interface ActiveScope {
  rows: <T extends { portfolio_id: string }>(rows: readonly T[]) => T[];
  nameOf: (portfolioId: string) => string;
}

export function findDataProblems(input: DataCheckInput): DataProblem[] {
  const names = new Map(input.portfolios.filter((p) => p.is_active).map((p) => [p.id, p.name]));
  const scope: ActiveScope = {
    rows: (rows) => rows.filter((row) => names.has(row.portfolio_id)),
    nameOf: (portfolioId) => names.get(portfolioId) ?? '',
  };
  return [
    ...fundProblems(input, scope),
    ...npsProblems(input, scope),
    ...stockProblems(input, scope),
    ...equityProblems(input, scope),
    ...cardProblems(input, scope),
  ];
}

/** No code, a code the job could not find, or a code with no NAV yet (in that order). */
function codeProblem(
  kinds: readonly [DataProblemKind, DataProblemKind, DataProblemKind],
  base: Omit<DataProblem, 'kind' | 'detail'>,
  rawCode: string | null,
  notFound: ReadonlySet<string>,
  withNav: ReadonlySet<string>,
): DataProblem[] {
  const code = rawCode?.trim() ?? '';
  if (!code) return [{ ...base, kind: kinds[0], detail: 'No scheme code' }];
  if (notFound.has(code)) return [{ ...base, kind: kinds[1], detail: `Code ${code}` }];
  if (!withNav.has(code)) return [{ ...base, kind: kinds[2], detail: `Code ${code}` }];
  return [];
}

function fundProblems(input: DataCheckInput, scope: ActiveScope): DataProblem[] {
  const unmatched = new Set(input.unmatchedCodes);
  const navCodes = new Set(input.navCodes);
  return scope.rows(input.mfHoldings).flatMap((fund) =>
    codeProblem(
      ['mf_no_code', 'mf_code_not_found', 'mf_no_nav'],
      {
        id: fund.id,
        edit: { path: '/mutual-funds', id: fund.id },
        label: fund.scheme_name,
        portfolio: scope.nameOf(fund.portfolio_id),
      },
      fund.scheme_code,
      unmatched,
      navCodes,
    ),
  );
}

function npsProblems(input: DataCheckInput, scope: ActiveScope): DataProblem[] {
  const unmatched = new Set(input.npsUnmatchedCodes);
  const navCodes = new Set(input.npsNavCodes);
  // A scheme with no units left needs no NAV.
  const held = scope.rows(input.npsHoldings).filter((h) => h.units > 0);
  return held.flatMap((h) =>
    codeProblem(
      ['nps_no_code', 'nps_code_not_found', 'nps_no_nav'],
      {
        id: h.id,
        edit: { path: '/nps', id: h.id },
        label: `${h.account} · ${h.scheme_name}`,
        portfolio: scope.nameOf(h.portfolio_id),
      },
      h.scheme_code,
      unmatched,
      navCodes,
    ),
  );
}

function stockProblems(input: DataCheckInput, scope: ActiveScope): DataProblem[] {
  const priced = new Set(input.pricedSymbols);
  return scope
    .rows(input.stockHoldings)
    .filter((stock) => !priced.has(quoteKey(stock.market, stock.symbol)))
    .map((stock) => ({
      kind: 'stock_no_price',
      id: stock.id,
      edit: { path: stock.market === 'US' ? '/stocks/us' : '/stocks/india', id: stock.id },
      label: stock.symbol,
      portfolio: scope.nameOf(stock.portfolio_id),
      detail: stock.market === 'US' ? 'US' : 'India',
    }));
}

function equityProblems(input: DataCheckInput, scope: ActiveScope): DataProblem[] {
  return scope.rows(input.equityLots).map((lot) => {
    // A missing price is fixed on the company; a missing USD/INR rate is not.
    const company = lot.current_price === null ? lot.security_id : null;
    return {
      kind: 'equity_no_price',
      id: lot.id,
      edit: company ? { path: '/rsu-esop', id: company } : null,
      label: lot.label,
      portfolio: scope.nameOf(lot.portfolio_id),
      detail: lot.current_price === null ? 'Missing share price' : 'Missing USD/INR rate',
    };
  });
}

function cardProblems(input: DataCheckInput, scope: ActiveScope): DataProblem[] {
  return scope
    .rows(input.creditCards)
    .filter((card) => card.is_active && !(card.bill_day && card.due_day))
    .map((card) => {
      const missing = [card.bill_day ? '' : 'bill day', card.due_day ? '' : 'due day'];
      return {
        kind: 'card_missing_days',
        id: card.id,
        edit: { path: '/cards', id: card.id },
        label: card.name,
        portfolio: scope.nameOf(card.portfolio_id),
        detail: `No ${missing.filter(Boolean).join(' or ')}`,
      };
    });
}

/**
 * Reads unmatched scheme codes from the NAV job's `job_runs.message`, which is JSON:
 * `{"unmatched": ["123456", ...], ...}`. Anything else yields no codes.
 */
export function parseUnmatchedCodes(message: string | null | undefined): string[] {
  if (!message) return [];
  try {
    const parsed: unknown = JSON.parse(message);
    if (parsed && typeof parsed === 'object' && 'unmatched' in parsed) {
      const codes = (parsed as { unmatched: unknown }).unmatched;
      return Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string') : [];
    }
  } catch {
    // Plain-text message (e.g. an error): no unmatched codes to report.
  }
  return [];
}
