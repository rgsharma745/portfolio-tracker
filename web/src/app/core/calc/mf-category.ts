import { Totals, Valuation, sumValuations } from './common';
import {
  COMBINED_NAME,
  DEBT_NAME,
  EQUITY_INDEX_NAME,
  MIXED_INDEX,
  OVERSEAS_NAME,
  mfHeading,
} from './mf-holding-term';

/**
 * Where a fund sits in the category allocation. This follows AMFI's category, not the tax type
 * (`mfFundType`): arbitrage funds are hybrid here but taxed as equity. See docs/DATA_MODEL.md.
 */
export type MfGroup =
  'equity' | 'debt' | 'hybrid' | 'metals' | 'overseas' | 'other' | 'unclassified';

/** Every group in its fixed display order, which also sets its color. */
export const MF_GROUPS: readonly { key: MfGroup; label: string }[] = [
  { key: 'equity', label: 'Equity' },
  { key: 'debt', label: 'Debt' },
  { key: 'hybrid', label: 'Hybrid' },
  { key: 'metals', label: 'Gold & silver' },
  { key: 'overseas', label: 'Overseas' },
  { key: 'other', label: 'Other' },
  { key: 'unclassified', label: 'Not classified' },
];

export interface MfCategory {
  group: MfGroup;
  label: string;
}

const DOMESTIC_FOF = /fof domestic|^fund of funds scheme \(domestic\)/;

type CategoryRule = readonly [heading: RegExp, group: MfGroup, label: string];

/** AMFI's old and new wordings of one category share a label. First match wins. */
const CATEGORY_RULES: readonly CategoryRule[] = [
  [/^index funds - hybrid\b/, 'hybrid', 'Index Funds'],
  [/\bhybrid etf\b/, 'hybrid', 'ETFs'],
  [/^index funds - debt\b/, 'debt', 'Index Funds'],
  [/\bdebt etf\b/, 'debt', 'ETFs'],
  [/etfs investing overseas/, 'overseas', 'ETFs'],
  [/fof overseas|funds? investing overseas/, 'overseas', 'Fund of Funds'],
  [DOMESTIC_FOF, 'other', 'Fund of Funds'],
  [/retirement/, 'other', 'Retirement'],
  [/^children|children.s fund$/, 'other', "Children's"],
  [/^life cycle funds\b/, 'other', 'Life Cycle'],

  [/^equity.*\blarge & mid cap\b/, 'equity', 'Large & Mid Cap'],
  [/^equity.*\blarge cap\b/, 'equity', 'Large Cap'],
  [/^equity.*\bmid cap\b/, 'equity', 'Mid Cap'],
  [/^equity.*\bsmall cap\b/, 'equity', 'Small Cap'],
  [/^equity.*\bmulti cap\b/, 'equity', 'Multi Cap'],
  [/^equity.*\bflexi cap\b/, 'equity', 'Flexi Cap'],
  [/^equity.*\bfocused\b/, 'equity', 'Focused'],
  [/^equity.*\bvalue\b/, 'equity', 'Value'],
  [/^equity.*\bcontra\b/, 'equity', 'Contra'],
  [/^equity.*\bdividend yield\b/, 'equity', 'Dividend Yield'],
  [/^equity.*\b(sectoral|thematic)\b/, 'equity', 'Sectoral & Thematic'],
  [/^elss\b|^equity.*\belss\b/, 'equity', 'ELSS'],
  [/^growth$|^equity schemes?\b/, 'equity', 'Other Equity'],

  [/^hybrid.*\baggressive hybrid\b/, 'hybrid', 'Aggressive Hybrid'],
  [/^hybrid.*\bbalanced hybrid\b/, 'hybrid', 'Balanced Hybrid'],
  [/^hybrid.*\bconservative hybrid\b/, 'hybrid', 'Conservative Hybrid'],
  [/^hybrid.*\b(balanced advantage|dynamic asset allocation)\b/, 'hybrid', 'Balanced Advantage'],
  [/^hybrid.*\bmulti asset\b/, 'hybrid', 'Multi Asset'],
  [/^hybrid.*\barbitrage\b/, 'hybrid', 'Arbitrage'],
  [/^hybrid.*\bequity savings\b/, 'hybrid', 'Equity Savings'],
  [/^hybrid schemes?\b/, 'hybrid', 'Other Hybrid'],

  [/^(debt|income).*\bovernight\b/, 'debt', 'Overnight'],
  [/^(debt|income).*\bliquid\b/, 'debt', 'Liquid'],
  [/^(debt|income).*\bmoney market\b/, 'debt', 'Money Market'],
  [/^(debt|income).*\bultra short to short\b/, 'debt', 'Ultra Short to Short Term'],
  [/^(debt|income).*\blow duration\b/, 'debt', 'Low Duration'],
  [/^(debt|income).*\bultra short\b/, 'debt', 'Ultra Short Term'],
  [/^(debt|income).*\bshort (duration|term)\b/, 'debt', 'Short Term'],
  [/^(debt|income).*\bmedium to long\b/, 'debt', 'Medium to Long Term'],
  [/^(debt|income).*\bmedium (duration|term)\b/, 'debt', 'Medium Term'],
  [/^(debt|income).*\blong (duration|term)\b/, 'debt', 'Long Term'],
  [/^(debt|income).*\bdynamic (bond|term)\b/, 'debt', 'Dynamic Bond'],
  [/^(debt|income).*\bcorporate bond\b/, 'debt', 'Corporate Bond'],
  [/^(debt|income).*\bcredit risk\b/, 'debt', 'Credit Risk'],
  [/^(debt|income).*\bbanking and psu\b/, 'debt', 'Banking & PSU'],
  [/^(debt|income).*\bfloat(er|ing)\b/, 'debt', 'Floating Rate'],
  [/^(debt|income).*\b10.year\b/, 'debt', '10-Year Gilt'],
  [/^gilt$|^(debt|income).*\bgilt\b/, 'debt', 'Gilt'],
  [/^(debt|income).*\bfixed term\b/, 'debt', 'Fixed Term'],
  [/^(debt|income).*\bsectoral\b/, 'debt', 'Sectoral Debt'],
  [/^idf$/, 'debt', 'Infrastructure Debt'],
  [/^income\b|^debt scheme\b/, 'debt', 'Other Debt'],
];

/** ETFs that may hold anything: AMFI lists gold, silver and liquid ETFs under both. */
const MIXED_ETF = /\bequity etf\b|\bother etfs?\b/;
const LIQUID_NAME = /\bliquid\b|\bovernight\b|\b1d rate\b/;
/** Not index funds that also follow a world index. */
const MSCI_INDIA_NAME = /\bmsci india\b(?!.*\bworld\b)/;

export function mfCategory(category: string | null, schemeName: string): MfCategory {
  const heading = mfHeading(category);
  if (!heading) return { group: 'unclassified', label: 'No AMFI category' };
  const name = schemeName.toLowerCase();
  if (MIXED_INDEX.test(heading)) return { group: indexGroup(heading, name), label: 'Index Funds' };

  if (/\b(gold|silver) etf\b/.test(heading)) return metals(name + ' ' + heading);
  if ((DOMESTIC_FOF.test(heading) || MIXED_ETF.test(heading)) && /\b(gold|silver)\b/.test(name)) {
    return metals(name);
  }
  if (MIXED_ETF.test(heading)) return { group: indexGroup(heading, name), label: 'ETFs' };
  // Some overseas funds are listed as equity schemes but do not hold Indian shares.
  if (heading.startsWith('equity scheme') && OVERSEAS_NAME.test(name)) {
    return { group: 'overseas', label: 'Equity Funds' };
  }
  const rule = CATEGORY_RULES.find(([pattern]) => pattern.test(heading));
  return rule ? { group: rule[1], label: rule[2] } : { group: 'other', label: 'Other Funds' };
}

function metals(text: string): MfCategory {
  const gold = /\bgold\b/.test(text);
  const silver = /\bsilver\b/.test(text);
  if (gold && silver) return { group: 'metals', label: 'Gold & Silver' };
  return { group: 'metals', label: silver ? 'Silver' : 'Gold' };
}

/** Index funds and ETFs by scheme name; a name that settles nothing keeps AMFI's own group. */
function indexGroup(heading: string, name: string): MfGroup {
  if (COMBINED_NAME.test(name)) return 'other';
  if (OVERSEAS_NAME.test(name)) return 'overseas';
  if (DEBT_NAME.test(name) || LIQUID_NAME.test(name)) return 'debt';
  if (EQUITY_INDEX_NAME.test(name) || MSCI_INDIA_NAME.test(name)) return 'equity';
  return /\bequity (funds?|etf)\b/.test(heading) ? 'equity' : 'other';
}

export interface MfAllocationItem {
  schemeCode: string | null;
  schemeName: string;
  /** AMFI's category heading; null when it is not known. */
  category: string | null;
  units: number;
  valuation: Valuation;
}

export interface MfAllocationFigures {
  /** Different funds: one held in several folios or portfolios counts once. */
  funds: number;
  value: number;
  /** 0 to 100, of the value of every fund counted. */
  share: number;
  invested: number;
  pl: number;
  plPercent: number;
}

export interface MfAllocationFund extends MfAllocationFigures {
  name: string;
}

export interface MfAllocationCategory extends MfAllocationFigures {
  label: string;
  /** The funds counted here, largest first. */
  items: MfAllocationFund[];
}

export interface MfAllocationGroup extends MfAllocationFigures {
  key: MfGroup;
  label: string;
  categories: MfAllocationCategory[];
}

export interface MfAllocation {
  total: MfAllocationFigures;
  /** Groups and their categories, largest first. */
  groups: MfAllocationGroup[];
}

/** Open funds with a NAV by group and category, so the groups add up to the current value. */
export function mfAllocation(items: readonly MfAllocationItem[]): MfAllocation {
  const counted = items
    .filter((item) => item.units > 0 && item.valuation.value !== null)
    .map((item) => ({ ...item, ...mfCategory(item.category, item.schemeName) }));
  const total = sumValuations(counted.map((item) => item.valuation));
  const figures = (part: readonly MfAllocationItem[]) => figuresOf(part, total);

  const groups = MF_GROUPS.flatMap(({ key, label }) => {
    const inGroup = counted.filter((item) => item.group === key);
    if (!inGroup.length) return [];
    const categories = partition(inGroup, (item) => item.label).map(([name, part]) => ({
      label: name,
      ...figures(part),
      items: partition(part, fundKey)
        .map(([, holdings]) => ({ name: holdings[0].schemeName, ...figures(holdings) }))
        .sort(byValue),
    }));
    categories.sort(byValue);
    return [{ key, label, ...figures(inGroup), categories }];
  });
  groups.sort(byValue);
  return { total: figures(counted), groups };
}

const byValue = (a: { value: number }, b: { value: number }) => b.value - a.value;

const fundKey = (item: MfAllocationItem) => item.schemeCode ?? item.schemeName;

function figuresOf(items: readonly MfAllocationItem[], total: Totals): MfAllocationFigures {
  const { value, invested, pl, plPercent } = sumValuations(items.map((item) => item.valuation));
  return {
    funds: new Set(items.map(fundKey)).size,
    value,
    share: total.value ? (value / total.value) * 100 : 0,
    invested,
    pl,
    plPercent,
  };
}

function partition<T>(items: readonly T[], keyOf: (item: T) => string): [string, T[]][] {
  const parts = new Map<string, T[]>();
  for (const item of items) {
    const part = parts.get(keyOf(item));
    if (part) part.push(item);
    else parts.set(keyOf(item), [item]);
  }
  return [...parts];
}
