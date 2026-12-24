/**
 * Schedule FA, table A3: foreign shares held at any time in a calendar year, one row per lot
 * (docs/DATA_MODEL.md, "Schedule FA"). Pure functions: ledgers, past closes and rates in, rows
 * and a list of things to check out. A figure that cannot be worked out is null, never a guess.
 * The running year is reported up to today, without a closing balance.
 *
 * Shares bought through the US broker are valued with closes as traded on the day, because the
 * ledger records splits as dated share adjustments. RSU, ESOP and ESPP lots have no such
 * adjustments and are valued as the rest of the app does: units in today's shares, so closes are
 * restated for later splits.
 */
import { daysBetween, isoDate } from './common';

export interface FaTrade {
  symbol: string;
  entry_date: string;
  sequence_no: number;
  side: 'buy' | 'sell';
  quantity: number;
  /** Quantity × price in USD, before fees. */
  amount: number;
}

export interface FaAdjustment {
  symbol: string;
  effective_on: string;
  /** `opening` applies before the day's trades, `override` after them. */
  kind: string;
  /** Shares held after the adjustment. */
  quantity: number;
}

export type FaScheme = 'RSU' | 'ESOP' | 'ESPP';

/** Shares from an employer: a vest, an exercise or an ESPP purchase. */
export interface FaAward {
  id: string;
  securityId: string;
  symbol: string;
  scheme: FaScheme;
  acquiredOn: string;
  /** Whether the shares reached the account; shares never delivered are not reported. */
  delivered: boolean;
  /** Shares received, after those kept back for tax. */
  units: number;
  /** Fair market value per share, or null when it is not known. */
  fmv: number | null;
  currency: string;
}

export interface FaAwardSale {
  awardId: string;
  soldOn: string;
  quantity: number;
  /** Quantity × price, before fees. */
  gross: number;
  currency: string;
}

export interface FaDividend {
  symbol: string;
  paidOn: string;
  /** USD before tax withheld. */
  gross: number;
}

export interface FaDetails {
  name: string | null;
  country_name: string | null;
  country_code: string | null;
  address: string | null;
  zip_code: string | null;
  entity_nature: string | null;
}

export interface FaSplit {
  date: string;
  /** New shares for each old share. */
  ratio: number;
}

/** One ticker in one calendar year (`fa_prices`): closes as traded on the day, in USD. */
export interface FaPriceYear {
  symbol: string;
  year: number;
  closes: Record<string, number>;
  splits: FaSplit[];
  name: string | null;
  instrument_type: string | null;
  /** When the closes were fetched. */
  updated_at: string;
}

/** One calendar year of INR per USD (`fa_rates`). */
export interface FaRateYear {
  year: number;
  rates: Record<string, number>;
  source: string;
}

export interface FaInput {
  year: number;
  today: string;
  trades: readonly FaTrade[];
  adjustments: readonly FaAdjustment[];
  awards: readonly FaAward[];
  awardSales: readonly FaAwardSale[];
  /** Dividends credited to the US broker wallet. */
  walletDividends: readonly FaDividend[];
  /** US entries on the Dividends page. */
  otherDividends: readonly FaDividend[];
  /** Details entered per ticker, for shares held at the US broker. */
  companies: ReadonlyMap<string, FaDetails>;
  /** Details entered per employer, by security id. */
  employers: ReadonlyMap<string, FaDetails>;
  prices: readonly FaPriceYear[];
  rates: readonly FaRateYear[];
  /** US stocks entered without trades, and employers without a ticker. */
  undated: readonly string[];
}

export type FaField = keyof FaDetails;

/** Where the entity details of a row are stored. */
export type FaCompanyRef = { kind: 'ticker'; symbol: string } | { kind: 'employer'; id: string };

export interface FaEntity {
  ref: FaCompanyRef;
  symbol: string;
  details: FaDetails;
  /** Fields filled with a default because nothing was entered. */
  defaulted: FaField[];
}

export interface FaRow {
  key: string;
  symbol: string;
  scheme: 'Stock' | FaScheme;
  entity: FaEntity;
  acquiredOn: string;
  /** Rupees, rounded; null when something needed is missing. */
  initial: number | null;
  peak: number | null;
  peakOn: string | null;
  /** Also null for shares still held in the running year: there is no 31 December value yet. */
  closing: number | null;
  credited: number | null;
  proceeds: number | null;
}

/** Where to put it right: `company` opens the entity details of `ref`. */
export type FaFix = 'fetch' | 'company' | 'stocks' | 'rsu-esop' | 'espp' | 'dividends';

export interface FaIssue {
  /** `missing` leaves a blank or an omission in the return; `check` is worth a look. */
  level: 'missing' | 'check';
  text: string;
  fix?: FaFix;
  ref?: FaCompanyRef;
}

export interface FaReport {
  rows: FaRow[];
  issues: FaIssue[];
  /** The year has not ended, so values run to today and closing balances are blank. */
  running: boolean;
  /** The latest close used, or null without prices. */
  pricesTo: string | null;
}

/** From the owner's sample row: what the return accepts when nothing better is entered. */
export const FA_DEFAULTS = {
  country_name: 'United States of America',
  country_code: '2',
  address: 'USA',
  zip_code: '99999',
} as const;

const INSTRUMENT: Record<string, string> = { ETF: 'ETF', EQUITY: 'Company' };
const FIELDS: readonly FaField[] = [
  'name',
  'country_name',
  'country_code',
  'address',
  'zip_code',
  'entity_nature',
];
/** Adding up decimals as binary floats leaves dust; the ledgers keep far fewer places. */
const DUST = 1e-9;
/** A close or a rate older than this is not the last one before the day: something is missing. */
const MAX_PRICE_AGE = 10;
const MAX_RATE_AGE = 31;
/** In the running year, prices older than this are worth fetching again. */
const NORMAL_PRICE_GAP = 7;
/** A bank and a broker can date the same dividend a few days apart. */
const SAME_DIVIDEND_DAYS = 3;
/** SBI pauses for a weekend and holidays; a longer gap is a hole in the archive. */
const NORMAL_RATE_GAP = 7;

const runningYear = (today: string) => Number(today.slice(0, 4));

/** The year a return is due for: the last completed one, or the running one if it is the first. */
export function defaultFaYear(years: readonly number[], today: string): number | null {
  return years.find((year) => year < runningYear(today)) ?? years[0] ?? null;
}

/** The running year and earlier ones with something to report, latest first. */
export function faYears(firstAcquired: string | null, today: string): number[] {
  const last = runningYear(today);
  const first = firstAcquired ? Number(firstAcquired.slice(0, 4)) : last - 1;
  const years: number[] = [];
  for (let year = last; year >= first; year--) years.push(year);
  return years;
}

// ---- Lots ----

interface Movement {
  date: string;
  /** Units held before the day's sales, in the shares of that day. */
  held: number;
  /** Units left at the end of the day. */
  end: number;
  /** Cost of the units left. */
  cost: number;
}

interface Lot {
  key: string;
  symbol: string;
  scheme: FaRow['scheme'];
  ref: FaCompanyRef;
  acquiredOn: string;
  /** Cost of the whole lot when acquired; null when the value per share is not known. */
  cost: number | null;
  currency: string;
  movements: Movement[];
  sales: { date: string; gross: number; currency: string }[];
}

const last = (lot: Lot) => lot.movements[lot.movements.length - 1];

/** The lot's movement on `date`, added when this is the first change that day. */
function movement(lot: Lot, date: string): Movement {
  const latest = last(lot);
  if (latest.date === date) return latest;
  const next = { date, held: latest.end, end: latest.end, cost: latest.cost };
  lot.movements.push(next);
  return next;
}

function take(lot: Lot, date: string, units: number, gross: number, currency: string): void {
  const day = movement(lot, date);
  const left = day.end - units < DUST ? 0 : day.end - units;
  day.cost *= day.end ? left / day.end : 0;
  day.end = left;
  lot.sales.push({ date, gross, currency });
}

interface LedgerEntry {
  date: string;
  priority: number;
  sequence: number;
  apply: (lots: Lot[]) => void;
}

/** Replays one ticker's trades first in, first out, as `reconcile_foreign_holdings` does. */
function brokerLots(
  symbol: string,
  trades: readonly FaTrade[],
  adjustments: readonly FaAdjustment[],
): Lot[] {
  const entries: LedgerEntry[] = [
    ...trades.map((trade) => ({
      date: trade.entry_date,
      priority: 1,
      sequence: trade.sequence_no,
      apply: (lots: Lot[]) =>
        trade.side === 'buy' ? buy(lots, trade) : sell(lots, trade.entry_date, trade),
    })),
    ...adjustments.map((adjustment) => ({
      date: adjustment.effective_on,
      priority: adjustment.kind === 'opening' ? 0 : 2,
      sequence: 0,
      apply: (lots: Lot[]) => rescale(lots, adjustment),
    })),
  ];
  entries.sort(
    (a, b) => a.date.localeCompare(b.date) || a.priority - b.priority || a.sequence - b.sequence,
  );
  const lots: Lot[] = [];
  for (const entry of entries) entry.apply(lots);
  return lots;

  function buy(into: Lot[], trade: FaTrade): void {
    const units = trade.quantity;
    into.push({
      key: `${symbol}-${into.length}`,
      symbol,
      scheme: 'Stock',
      ref: { kind: 'ticker', symbol },
      acquiredOn: trade.entry_date,
      cost: trade.amount,
      currency: 'USD',
      movements: [{ date: trade.entry_date, held: units, end: units, cost: trade.amount }],
      sales: [],
    });
  }
}

function sell(lots: readonly Lot[], date: string, trade: FaTrade): void {
  let selling = trade.quantity;
  for (const lot of lots) {
    if (selling < DUST) return;
    const units = Math.min(selling, last(lot).end);
    if (!units) continue;
    selling -= units;
    take(lot, date, units, (trade.amount * units) / trade.quantity, 'USD');
  }
}

function rescale(lots: readonly Lot[], adjustment: FaAdjustment): void {
  const open = lots.filter((lot) => last(lot).end > 0);
  const held = open.reduce((sum, lot) => sum + last(lot).end, 0);
  if (!held) return;
  const factor = adjustment.quantity / held;
  for (const lot of open) {
    const day = movement(lot, adjustment.effective_on);
    day.held *= factor;
    day.end *= factor;
  }
}

function awardLots(awards: readonly FaAward[], sales: readonly FaAwardSale[]): Lot[] {
  return awards
    .filter((award) => award.delivered && award.units > 0)
    .map((award) => {
      const lot: Lot = {
        key: award.id,
        symbol: award.symbol,
        scheme: award.scheme,
        ref: { kind: 'employer', id: award.securityId },
        acquiredOn: award.acquiredOn,
        cost: award.fmv === null ? null : award.units * award.fmv,
        currency: award.currency,
        movements: [
          {
            date: award.acquiredOn,
            held: award.units,
            end: award.units,
            cost: award.units * (award.fmv ?? 0),
          },
        ],
        sales: [],
      };
      sales
        .filter((sale) => sale.awardId === award.id)
        .sort((a, b) => a.soldOn.localeCompare(b.soldOn))
        .forEach((sale) => take(lot, sale.soldOn, sale.quantity, sale.gross, sale.currency));
      return lot;
    });
}

/** Units of the lot on `date`: before that day's sales, so a day it was sold still counts. */
function unitsOn(lot: Lot, date: string): number {
  let units = 0;
  for (const day of lot.movements) {
    if (day.date > date) break;
    units = day.date === date ? day.held : day.end;
  }
  return units;
}

/** The lot at the end of the day before `date`, or null if it was not bought yet. */
function before(lot: Lot, date: string): Movement | null {
  return lot.movements.filter((day) => day.date < date).at(-1) ?? null;
}

// ---- Prices and rates ----

function addDays(date: string, days: number): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** The value on `date`, or the latest one at most `maxAge` days earlier. */
function latestOn(
  date: string,
  maxAge: number,
  valueOn: (day: string) => number | undefined,
): { value: number; age: number } | null {
  for (let age = 0; age <= maxAge; age++) {
    const value = valueOn(addDays(date, -age));
    if (value !== undefined) return { value, age };
  }
  return null;
}

class Rates {
  private readonly years: ReadonlyMap<number, FaRateYear>;
  readonly estimated = new Set<string>();
  readonly missing = new Set<string>();

  constructor(rates: readonly FaRateYear[]) {
    this.years = new Map(rates.map((year) => [year.year, year]));
  }

  /** INR per USD for `date`: that day's rate, or the last one published before it. */
  on(date: string, currency = 'USD'): number | null {
    if (currency === 'INR') return 1;
    let source = 'sbi';
    const found = latestOn(date, MAX_RATE_AGE, (day) => {
      const year = this.years.get(Number(day.slice(0, 4)));
      const rate = year?.rates[day];
      if (rate !== undefined) source = year!.source;
      return rate;
    });
    if (!found) {
      this.missing.add(date);
      return null;
    }
    if (source !== 'sbi' || found.age > NORMAL_RATE_GAP) this.estimated.add(date);
    return found.value;
  }
}

class Prices {
  private readonly byTicker = new Map<string, Map<number, FaPriceYear>>();

  constructor(prices: readonly FaPriceYear[]) {
    for (const row of prices) {
      const years = this.byTicker.get(row.symbol) ?? new Map<number, FaPriceYear>();
      this.byTicker.set(row.symbol, years.set(row.year, row));
    }
  }

  year(symbol: string, year: number): FaPriceYear | undefined {
    return this.byTicker.get(symbol)?.get(year);
  }

  /** Any year of the ticker: the name, type and splits are the same in each. */
  any(symbol: string): FaPriceYear | undefined {
    return this.byTicker.get(symbol)?.values().next().value;
  }

  /** The close to value `lot` with, restated for later splits unless the ledger follows them. */
  close(lot: Lot, date: string): number | undefined {
    const row = this.year(lot.symbol, Number(date.slice(0, 4)));
    const close = row?.closes[date];
    if (close === undefined || lot.scheme === 'Stock') return close;
    return row!.splits
      .filter((split) => split.date > date)
      .reduce((price, split) => price / split.ratio, close);
  }
}

// ---- Report ----

export function scheduleFa(input: FaInput): FaReport {
  const start = isoDate(input.year, 1, 1);
  const running = input.year === runningYear(input.today);
  const end = lastDay(input);
  const rates = new Rates(input.rates);
  const prices = new Prices(input.prices);
  const issues: FaIssue[] = [];

  const tickers = [...new Set(input.trades.map((trade) => trade.symbol))];
  const all = [
    ...tickers.flatMap((symbol) =>
      brokerLots(
        symbol,
        input.trades.filter((trade) => trade.symbol === symbol),
        input.adjustments.filter((adjustment) => adjustment.symbol === symbol),
      ),
    ),
    ...awardLots(input.awards, input.awardSales),
  ];
  const lots = all.filter(
    (lot) => lot.acquiredOn <= end && (lot.acquiredOn >= start || before(lot, start)!.end > 0),
  );

  const dividends = dividendSources(input, lots);
  const credited = allocateDividends(input, dividends, lots, rates, issues);
  const entities = new Map<string, FaEntity>();
  const rows = lots.map((lot): FaRow => {
    const entity = entities.get(refKey(lot.ref)) ?? entityOf(lot, input, prices);
    entities.set(refKey(lot.ref), entity);
    return {
      key: lot.key,
      symbol: lot.symbol,
      scheme: lot.scheme,
      entity,
      acquiredOn: lot.acquiredOn,
      initial: initialValue(lot, start, rates),
      ...peakValue(lot, input.year, prices, rates),
      closing: closingValue(lot, end, running, prices, rates),
      credited: credited.has(lot) ? credited.get(lot)! : 0,
      proceeds: proceeds(lot, start, end, rates),
    };
  });
  rows.sort((a, b) => a.symbol.localeCompare(b.symbol) || a.acquiredOn.localeCompare(b.acquiredOn));

  issues.unshift(...findIssues(input, lots, [...entities.values()], dividends, prices, rates));
  const closes = lots.flatMap((lot) => lastClose(prices.year(lot.symbol, input.year)) ?? []);
  return {
    rows,
    issues: issues.sort((a, b) => rank(a) - rank(b)),
    running,
    pricesTo: closes.sort((a, b) => a.localeCompare(b)).at(-1) ?? null,
  };
}

/** The last day reported on: 31 December, or today in the running year. */
function lastDay(input: FaInput): string {
  const end = isoDate(input.year, 12, 31);
  return input.year === runningYear(input.today) ? input.today : end;
}

const lastClose = (row: FaPriceYear | undefined) =>
  Object.keys(row?.closes ?? {})
    .sort((a, b) => a.localeCompare(b))
    .at(-1);

/** Fetched before the year ended in New York, so its last closes are not there. */
const partial = (row: FaPriceYear) =>
  Date.parse(row.updated_at) < Date.parse(`${row.year + 1}-01-01T05:00:00Z`);

const awardPage = (scheme: FaRow['scheme']) => (scheme === 'ESPP' ? 'espp' : 'rsu-esop');
const rank = (issue: FaIssue) => (issue.level === 'missing' ? 0 : 1);
const refKey = (ref: FaCompanyRef) =>
  ref.kind === 'ticker' ? `ticker:${ref.symbol}` : `employer:${ref.id}`;

/** Cost of the units held when the year began, or when bought if later, at the rate that day. */
function initialValue(lot: Lot, start: string, rates: Rates): number | null {
  if (lot.cost === null) return null;
  const rate = rates.on(lot.acquiredOn, lot.currency);
  return rate === null ? null : Math.round((before(lot, start)?.cost ?? lot.cost) * rate);
}

/** The day the lot was worth most in dollars, converted at that day's rate. */
function peakValue(
  lot: Lot,
  year: number,
  prices: Prices,
  rates: Rates,
): Pick<FaRow, 'peak' | 'peakOn'> {
  const none = { peak: null, peakOn: null };
  const row = prices.year(lot.symbol, year);
  if (!row) return none;
  let best: { value: number; date: string } | null = null;
  for (const date of Object.keys(row.closes).sort()) {
    const value = unitsOn(lot, date) * (prices.close(lot, date) ?? 0);
    if (value > (best?.value ?? 0)) best = { value, date };
  }
  if (!best) {
    // Held only on days without trading, such as shares credited on 31 December, a Sunday.
    const first = lot.acquiredOn < isoDate(year, 1, 1) ? isoDate(year, 1, 1) : lot.acquiredOn;
    const close = latestOn(first, MAX_PRICE_AGE, (day) => prices.close(lot, day));
    if (!close) return none;
    best = { value: unitsOn(lot, first) * close.value, date: first };
  }
  const rate = rates.on(best.date);
  return rate === null ? none : { peak: Math.round(best.value * rate), peakOn: best.date };
}

function closingValue(
  lot: Lot,
  end: string,
  running: boolean,
  prices: Prices,
  rates: Rates,
): number | null {
  const units = before(lot, addDays(end, 1))!.end;
  if (!units) return 0;
  const row = prices.year(lot.symbol, Number(end.slice(0, 4)));
  if (running || !row || partial(row)) return null;
  const close = latestOn(end, MAX_PRICE_AGE, (day) => prices.close(lot, day));
  const rate = rates.on(end);
  return close && rate !== null ? Math.round(units * close.value * rate) : null;
}

function proceeds(lot: Lot, start: string, end: string, rates: Rates): number | null {
  let total = 0;
  for (const sale of lot.sales) {
    if (sale.date < start || sale.date > end) continue;
    const rate = rates.on(sale.date, sale.currency);
    if (rate === null) return null;
    total += sale.gross * rate;
  }
  return Math.round(total);
}

interface DividendSources {
  broker: FaDividend[];
  employer: FaDividend[];
  /** Entries on the Dividends page that the US wallet has too, so they are left out. */
  repeated: FaDividend[];
}

/**
 * Decides whose dividend each credit is. The wallet's belong to broker shares. An entry on the
 * Dividends page belongs to employer shares if any were held that day, or else to broker shares,
 * unless the wallet has the same payment. Each wallet credit answers for one entry only.
 */
function dividendSources(input: FaInput, lots: readonly Lot[]): DividendSources {
  const sources: DividendSources = {
    broker: [...input.walletDividends],
    employer: [],
    repeated: [],
  };
  const unmatched = new Set(input.walletDividends);
  const held = (dividend: FaDividend, broker: boolean) =>
    lots.some(
      (lot) =>
        lot.symbol === dividend.symbol &&
        (lot.scheme === 'Stock') === broker &&
        unitsOn(lot, dividend.paidOn) > 0,
    );
  for (const dividend of input.otherDividends) {
    if (held(dividend, false) || !held(dividend, true)) {
      sources.employer.push(dividend);
      continue;
    }
    const same = [...unmatched].find(
      (credit) =>
        credit.symbol === dividend.symbol &&
        Math.abs(daysBetween(credit.paidOn, dividend.paidOn)) <= SAME_DIVIDEND_DAYS,
    );
    if (same) {
      unmatched.delete(same);
      sources.repeated.push(dividend);
    } else {
      sources.broker.push(dividend);
    }
  }
  return sources;
}

/** Shares each dividend between the lots held that day, by units. */
function allocateDividends(
  input: FaInput,
  { broker: brokerDividends, employer }: DividendSources,
  lots: readonly Lot[],
  rates: Rates,
  issues: FaIssue[],
): Map<Lot, number | null> {
  const result = new Map<Lot, number | null>();
  const year = String(input.year);
  const sources = [
    { dividends: brokerDividends, broker: true, fix: 'stocks' as const },
    { dividends: employer, broker: false, fix: 'dividends' as const },
  ];
  for (const { dividends, broker, fix } of sources) {
    const paid = dividends.filter((dividend) => dividend.paidOn.startsWith(year));
    for (const symbol of new Set(paid.map((dividend) => dividend.symbol))) {
      const owners = lots.filter(
        (lot) => lot.symbol === symbol && (lot.scheme === 'Stock') === broker,
      );
      const shares = owners.map(() => 0);
      let unknown = false;
      for (const dividend of paid.filter((d) => d.symbol === symbol)) {
        const units = owners.map((lot) => unitsOn(lot, dividend.paidOn));
        const total = units.reduce((sum, n) => sum + n, 0);
        if (!total) {
          issues.push({
            level: 'missing',
            text: `${symbol}: the dividend of ${dividend.paidOn} is not included, because no ${broker ? 'broker ' : ''}shares were held that day.`,
            fix,
          });
          continue;
        }
        const rate = rates.on(dividend.paidOn);
        if (rate === null) unknown = true;
        else units.forEach((n, i) => (shares[i] += (dividend.gross * rate * n) / total));
      }
      const rounded = roundToTotal(shares);
      owners.forEach((lot, i) => result.set(lot, unknown ? null : rounded[i]));
    }
  }
  return result;
}

/** Rounds to whole numbers that still add up to the rounded total (largest remainder first). */
export function roundToTotal(values: readonly number[]): number[] {
  const floors = values.map(Math.floor);
  const total = Math.round(values.reduce((sum, value) => sum + value, 0));
  const spare = total - floors.reduce((sum, value) => sum + value, 0);
  const order = values
    .map((value, index) => ({ index, rest: value - floors[index] }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order.slice(0, Math.max(0, spare))) floors[index]++;
  return floors;
}

/** What was entered for the company, with defaults for the rest. */
function entityOf(lot: Lot, input: FaInput, prices: Prices): FaEntity {
  const ref = lot.ref;
  const entered =
    ref.kind === 'ticker' ? input.companies.get(ref.symbol) : input.employers.get(ref.id);
  const market = prices.any(lot.symbol);
  const type = market?.instrument_type ?? '';
  const defaults: FaDetails = {
    ...FA_DEFAULTS,
    name: market?.name ?? null,
    entity_nature: INSTRUMENT[type] ?? (ref.kind === 'employer' ? 'Company' : null),
  };
  const details = { ...defaults };
  const defaulted: FaField[] = [];
  for (const field of FIELDS) {
    const value = entered?.[field]?.trim();
    if (value) details[field] = value;
    else defaulted.push(field);
  }
  return { ref, symbol: lot.symbol, details, defaulted };
}

function findIssues(
  input: FaInput,
  lots: readonly Lot[],
  entities: readonly FaEntity[],
  dividends: DividendSources,
  prices: Prices,
  rates: Rates,
): FaIssue[] {
  const issues: FaIssue[] = [];
  const end = lastDay(input);
  const running = input.year === runningYear(input.today);
  const symbols = [...new Set(lots.map((lot) => lot.symbol))].sort((a, b) => a.localeCompare(b));

  const unpriced = symbols.filter((symbol) => !prices.year(symbol, input.year));
  if (unpriced.length) {
    issues.push({
      level: 'missing',
      text: `No ${input.year} prices for ${unpriced.join(', ')}.`,
      fix: 'fetch',
    });
  }
  for (const symbol of symbols.filter((s) => !unpriced.includes(s))) {
    const held = lots.filter((lot) => lot.symbol === symbol && unitsOn(lot, addDays(end, 1)) > 0);
    const row = prices.year(symbol, input.year)!;
    if (running) {
      const last = lastClose(row);
      if (held.length && last && daysBetween(last, end) > NORMAL_PRICE_GAP) {
        issues.push({
          level: 'check',
          text: `${symbol}: prices stop on ${last}. Fetch them again for a peak value up to today.`,
          fix: 'fetch',
        });
      }
    } else if (partial(row)) {
      issues.push({
        level: 'missing',
        text: `${symbol}: prices were fetched before ${input.year} ended, so the peak may be too low and the closing balance is blank. Fetch them again.`,
        fix: 'fetch',
      });
    } else if (held.length && !latestOn(end, MAX_PRICE_AGE, (day) => prices.close(held[0], day))) {
      issues.push({
        level: 'missing',
        text: `${symbol}: no price near ${end}, so the closing balance is blank.`,
      });
    }
  }
  if (rates.missing.size) {
    issues.push({
      level: 'missing',
      text: `No USD/INR rate for ${listDates(rates.missing)}.`,
      fix: 'fetch',
    });
  }
  for (const entity of entities) {
    const blank = [
      ...(entity.details.name ? [] : ['name']),
      ...(entity.details.entity_nature ? [] : ['nature']),
    ];
    if (blank.length) {
      issues.push({
        level: 'missing',
        text: `${entity.symbol}: add the ${blank.join(' and ')} of the entity.`,
        fix: 'company',
        ref: entity.ref,
      });
    }
  }
  for (const lot of lots.filter((l) => l.cost === null)) {
    issues.push({
      level: 'missing',
      text: `${lot.symbol}: the ${lot.scheme} shares of ${lot.acquiredOn} have no payroll or estimated FMV, so the initial value is blank.`,
      fix: awardPage(lot.scheme),
    });
  }
  for (const award of input.awards) {
    if (award.delivered || award.acquiredOn > end) continue;
    issues.push({
      level: 'missing',
      text: `${award.symbol}: the ${award.scheme} shares of ${award.acquiredOn} are not included, because they have no delivery date.`,
      fix: awardPage(award.scheme),
    });
  }
  for (const name of input.undated) {
    issues.push({
      level: 'missing',
      text: `${name} is not included: it has no trade dates or no US ticker.`,
    });
  }

  issues.push(...splitIssues(input, lots, symbols, prices, end));

  const inYear = (d: FaDividend) => d.paidOn.startsWith(String(input.year));
  for (const symbol of symbols) {
    const wallet = input.walletDividends.some((d) => d.symbol === symbol && inYear(d));
    const repeated = dividends.repeated.filter((d) => d.symbol === symbol && inYear(d)).length;
    const other =
      input.otherDividends.filter((d) => d.symbol === symbol && inYear(d)).length > repeated;
    if (repeated) {
      issues.push({
        level: 'check',
        text: `${symbol}: the US wallet and the Dividends page both have ${repeated === 1 ? 'a dividend' : `${repeated} dividends`} of about the same date. Only the wallet's amount is counted.`,
        fix: 'dividends',
      });
    }
    if (wallet && other) {
      issues.push({
        level: 'check',
        text: `${symbol}: dividends are recorded both in the US wallet and on the Dividends page. Check that none is entered twice.`,
        fix: 'dividends',
      });
    } else if (other) {
      issues.push({
        level: 'check',
        text: `${symbol}: check that the dividends are the amounts before US tax.`,
        fix: 'dividends',
      });
    }
  }
  const review = entities.filter((entity) => entity.defaulted.some((f) => f in FA_DEFAULTS));
  if (review.length) {
    issues.push({
      level: 'check',
      text: `Country, address or ZIP code is a default for ${[...new Set(review.map((e) => e.symbol))].join(', ')}. Open a holding to change it.`,
    });
  }
  if (rates.estimated.size) {
    issues.push({
      level: 'check',
      text: `The USD/INR rate is an estimate for ${listDates(rates.estimated)}: no SBI rate is on record within a week.`,
    });
  }
  return issues;
}

/** Splits the ledger may not reflect: a wrong share count would double or halve the values. */
function splitIssues(
  input: FaInput,
  lots: readonly Lot[],
  symbols: readonly string[],
  prices: Prices,
  end: string,
): FaIssue[] {
  const issues: FaIssue[] = [];
  for (const symbol of symbols) {
    for (const split of prices.any(symbol)?.splits ?? []) {
      const held = lots.filter(
        (lot) =>
          lot.symbol === symbol && lot.acquiredOn < split.date && unitsOn(lot, split.date) > 0,
      );
      const adjusted = input.adjustments.some((adjustment) => {
        if (adjustment.symbol !== symbol) return false;
        // Before this year only the resulting share count matters, not the exact day.
        const slack = split.date < isoDate(input.year, 1, 1) ? 30 : 0;
        return Math.abs(daysBetween(split.date, adjustment.effective_on)) <= slack;
      });
      if (split.date <= end && !adjusted && held.some((lot) => lot.scheme === 'Stock')) {
        issues.push({
          level: 'check',
          text: `${symbol} split on ${split.date} (${split.ratio} new for each old share). Check that a share adjustment has that date.`,
          fix: 'stocks',
        });
      }
      const awarded = held.find((lot) => lot.scheme !== 'Stock');
      if (awarded) {
        issues.push({
          level: 'check',
          text: `${symbol} split on ${split.date}. Check that RSU, ESOP and ESPP shares received earlier are entered as shares after the split.`,
          fix: awardPage(awarded.scheme),
        });
      }
    }
  }
  return issues;
}

function listDates(dates: ReadonlySet<string>): string {
  const sorted = [...dates].sort((a, b) => a.localeCompare(b));
  const shown = sorted.slice(0, 3).join(', ');
  return sorted.length > 3 ? `${shown} and ${sorted.length - 3} more dates` : shown;
}
