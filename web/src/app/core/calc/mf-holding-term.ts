import { daysInMonth, isoDate, parseIsoDate } from './common';
import { MfCashFlowInput, matchReversals } from './mf-cash-flows';
import { MfOpenLot, openMfLots } from './mf-realized';

/** What decides when a fund's units become long term. See docs/DATA_MODEL.md. */
export type MfFundType = 'equity' | 'listed' | 'other' | 'debt' | 'debt-etf' | 'unclear';

/** Units of debt funds bought from this date are short term however long they are held. */
const DEBT_ALWAYS_SHORT_FROM = '2023-04-01';

/** Units are long term after more than this many months. */
const LONG_TERM_MONTHS: Readonly<Record<MfFundType, number>> = {
  equity: 12,
  listed: 12,
  other: 24,
  debt: 24,
  'debt-etf': 12,
  // Units held up to the shortest limit are short term whatever the fund turns out to be.
  unclear: 12,
};

/** AMFI category headings, first match wins. Old and new wordings are both in use. */
const CATEGORY_TYPES: readonly [RegExp, MfFundType][] = [
  [/\b(gold|silver) etf\b|etfs investing overseas/, 'listed'],
  [/\bdebt etf\b/, 'debt-etf'],
  [/\bequity etf\b/, 'equity'],
  [/^index funds - debt\b/, 'debt'],
  [/^equity schemes? -|^elss$/, 'equity'],
  [/^hybrid schemes? - (aggressive hybrid|arbitrage|equity savings)\b/, 'equity'],
  [/^hybrid schemes? - conservative hybrid\b/, 'debt'],
  [/^hybrid schemes? - balanced hybrid\b/, 'other'],
  [/fof overseas|investing overseas/, 'other'],
  [/^debt scheme -|^income\b|^gilt$/, 'debt'],
];

/** Headings that hold equity, debt, overseas and mixed index funds alike. */
export const MIXED_INDEX = /^other scheme - index funds|^index funds - equity\b/;
export const OVERSEAS_NAME =
  /\b(us|usa|international|overseas|asian?|asean|europe|japan|china|taiwan|nasdaq|nyse|hang seng)\b|s&p 500/;
export const DEBT_NAME = /\b(sdl|g-?sec|gilt|bond|debt|ibx|t-?bill)\b/;
export const EQUITY_INDEX_NAME = /nifty|sensex|\bbse\b/;
/** Funds that combine assets, so neither half of the name settles the type. */
export const COMBINED_NAME =
  /(large|mid|small|multi|flexi) ?cap.*\b(g-?sec|gilt|sdl|bond)\b|\breits?\b/;

/** AMFI's category heading in lower case with single spaces. */
export function mfHeading(category: string | null): string {
  return (category ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function mfFundType(category: string | null, schemeName: string): MfFundType {
  const heading = mfHeading(category);
  const name = schemeName.toLowerCase();
  if (MIXED_INDEX.test(heading)) return indexFundType(name);
  const type = CATEGORY_TYPES.find(([pattern]) => pattern.test(heading))?.[1] ?? 'unclear';
  // Some overseas funds are listed as equity schemes but do not hold Indian shares.
  if (heading.startsWith('equity scheme') && OVERSEAS_NAME.test(name)) return 'other';
  return type;
}

function indexFundType(name: string): MfFundType {
  if (COMBINED_NAME.test(name)) return 'unclear';
  if (OVERSEAS_NAME.test(name)) return 'other';
  if (DEBT_NAME.test(name)) return 'debt';
  return EQUITY_INDEX_NAME.test(name) ? 'equity' : 'unclear';
}

/** Whether units bought on a date are long term today; null when the fund type leaves it open. */
export function isLongTerm(type: MfFundType, boughtOn: string, today: string): boolean | null {
  if ((type === 'debt' || type === 'debt-etf') && boughtOn >= DEBT_ALWAYS_SHORT_FROM) return false;
  const past = today > monthsAfter(boughtOn, LONG_TERM_MONTHS[type]);
  if (type !== 'unclear' || !past) return past;
  // Older units are certain only once they are long term even as debt, the strictest type.
  return isLongTerm('debt', boughtOn, today) ? true : null;
}

/** The same day some months later, or that month's last day (29 Feb becomes 28 Feb). */
function monthsAfter(date: string, months: number): string {
  const { year, month, day } = parseIsoDate(date);
  const index = month - 1 + months;
  const toYear = year + Math.floor(index / 12);
  const toMonth = (index % 12) + 1;
  return isoDate(toYear, toMonth, Math.min(day, daysInMonth(toYear, toMonth)));
}

export interface MfTerm {
  units: number;
  /** Null when some of these units have no recorded cost. */
  cost: number | null;
  /** Null without a cost or a NAV. */
  pl: number | null;
}

export interface MfTermSplit {
  type: MfFundType;
  long: MfTerm;
  short: MfTerm;
  /** Held units in neither term, by reason. */
  unsplit: {
    /** The fund's category does not settle its limit. */
    type: number;
    /** The history does not show when they were bought. */
    history: number;
    /** The history leaves more units than the holding, so nothing can be split. */
    mismatch: number;
  };
  /** Every unit is split, but the purchases cost a different amount from the holding. */
  costDiffers: boolean;
  /** Some equity units date from before 1 February 2018, when a higher cost may be allowed. */
  oldEquity: boolean;
}

export interface MfTermHolding {
  scheme_name: string;
  units: number;
  invested: number;
}

/** CAS statements round units to three or four decimals. */
const UNIT_TOLERANCE = 0.001;
const COST_TOLERANCE = 1;
const OLD_EQUITY_BEFORE = '2018-02-01';

/** Adds one purchase's units to their term, or to the reason they have none. */
function placeLot(split: MfTermSplit, { units, cost, acquiredOn }: MfOpenLot, today: string): void {
  if (acquiredOn === null) {
    split.unsplit.history += units;
    return;
  }
  const long = isLongTerm(split.type, acquiredOn, today);
  if (long === null) {
    split.unsplit.type += units;
    return;
  }
  const term = long ? split.long : split.short;
  term.units += units;
  term.cost = term.cost === null || cost === null ? null : term.cost + cost;
  if (split.type === 'equity' && acquiredOn < OLD_EQUITY_BEFORE) split.oldEquity = true;
}

/**
 * Splits the units held now into long and short term, matching sales to the oldest purchases.
 * `rows` is the full history of this one fund and folio. Units that cannot be placed are
 * reported in `unsplit`, never guessed.
 */
export function mfTermSplit(
  holding: MfTermHolding,
  rows: readonly MfCashFlowInput[],
  category: string | null,
  nav: number | null,
  today: string,
): MfTermSplit {
  const past = rows.filter((row) => row.transaction_date <= today);
  const { cancelledPurchases, explainedReversals } = matchReversals(past);
  const lots = openMfLots(
    past.filter((row) => !cancelledPurchases.has(row) && !explainedReversals.has(row)),
  );
  const type = mfFundType(category, holding.scheme_name);
  const split: MfTermSplit = {
    type,
    long: { units: 0, cost: 0, pl: null },
    short: { units: 0, cost: 0, pl: null },
    unsplit: { type: 0, history: 0, mismatch: 0 },
    costDiffers: false,
    oldEquity: false,
  };
  const missing = holding.units - lots.reduce((sum, lot) => sum + lot.units, 0);
  if (missing < -UNIT_TOLERANCE) {
    split.unsplit.mismatch = holding.units;
    return split;
  }
  if (missing > UNIT_TOLERANCE) split.unsplit.history = missing;

  for (const lot of lots) placeLot(split, lot, today);

  const { long, short, unsplit } = split;
  for (const term of [long, short]) {
    term.pl = nav === null || term.cost === null ? null : term.units * nav - term.cost;
  }
  split.costDiffers =
    unsplit.type + unsplit.history === 0 &&
    long.cost !== null &&
    short.cost !== null &&
    Math.abs(long.cost + short.cost - holding.invested) > COST_TOLERANCE;
  return split;
}

/** Rates for 2026-27, before cess and surcharge. See docs/DATA_MODEL.md. */
const LONG_TERM_TAX = 0.125;
const EQUITY_SHORT_TERM_TAX = 0.2;

export interface MfTermTax {
  long: number | null;
  /** `slab` when the gain is taxed at the income slab rate and none is set for the portfolio. */
  short: number | 'slab' | null;
}

/**
 * Estimated tax on each term's gain if its units were sold today. A loss has no tax and is not
 * set off. The yearly exemption is not deducted, because it covers all equity sales together.
 */
export function mfTermTax(
  { type, long, short }: MfTermSplit,
  slabPercent: number | null,
): MfTermTax {
  return {
    long: long.pl === null ? null : Math.max(0, long.pl) * LONG_TERM_TAX,
    short: shortTermTax(type, short.pl, slabPercent),
  };
}

function shortTermTax(
  type: MfFundType,
  pl: number | null,
  slabPercent: number | null,
): MfTermTax['short'] {
  if (pl === null) return null;
  if (pl <= 0) return 0;
  if (type === 'equity') return pl * EQUITY_SHORT_TERM_TAX;
  if (type === 'unclear') return null;
  return slabPercent === null ? 'slab' : (pl * slabPercent) / 100;
}
