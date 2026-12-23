/** Words that describe the plan of a mutual fund scheme rather than the fund itself. */
const PLAN_WORDS = new Map([
  ['direct', 'Direct'],
  ['regular', 'Regular'],
  ['growth', 'Growth'],
  ['idcw', 'IDCW'],
  ['dividend', 'Dividend'],
  ['payout', 'Payout'],
  ['reinvestment', 'Reinvestment'],
  ['plan', ''],
  ['option', ''],
]);
const LAST_WORD = /[\s\-–—,/(]+([a-z]+)\)?$/i;

export interface SchemeName {
  title: string;
  /** For example "Direct · Growth"; null when the name does not say. */
  plan: string | null;
}

/**
 * Splits "Sample Flexi Cap Fund - Direct Plan - Growth" into the fund and "Direct · Growth", so
 * lists can show the plan on a small second line. Only a name that says Direct or Regular is
 * split: "Sample Equity Growth" could be the fund's own name.
 */
export function splitSchemeName(name: string): SchemeName {
  let title = name.trim();
  const words: string[] = [];
  for (let match = LAST_WORD.exec(title); match; match = LAST_WORD.exec(title)) {
    const label = PLAN_WORDS.get(match[1].toLowerCase());
    if (label === undefined) break;
    if (label) words.unshift(label);
    title = title.slice(0, match.index);
  }
  const route = words.find((word) => word === 'Direct' || word === 'Regular');
  if (!route) return { title: name, plan: null };
  return { title, plan: [route, ...words.filter((word) => word !== route)].join(' · ') };
}
