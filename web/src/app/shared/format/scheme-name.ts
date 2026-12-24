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
const LETTER = /[a-z]/i;
const SEPARATOR = /[\s\-–—,/(]/;

export interface SchemeName {
  title: string;
  /** For example "Direct · Growth"; null when the name does not say. */
  plan: string | null;
}

/**
 * The last word, which may close a bracket, and the text before its separators. Null when no
 * separator comes before it. Reads backwards, so the time grows only with the name's length.
 */
function lastWord(text: string): { word: string; before: string } | null {
  const end = text.endsWith(')') ? text.length - 1 : text.length;
  let start = end;
  while (LETTER.test(text.charAt(start - 1))) start--;
  let cut = start;
  while (SEPARATOR.test(text.charAt(cut - 1))) cut--;
  if (start === end || cut === start) return null;
  return { word: text.slice(start, end), before: text.slice(0, cut) };
}

/**
 * Splits "Sample Flexi Cap Fund - Direct Plan - Growth" into the fund and "Direct · Growth", so
 * lists can show the plan on a small second line. Only a name that says Direct or Regular is
 * split: "Sample Equity Growth" could be the fund's own name.
 */
export function splitSchemeName(name: string): SchemeName {
  let title = name.trim();
  const words: string[] = [];
  for (let last = lastWord(title); last; last = lastWord(title)) {
    const label = PLAN_WORDS.get(last.word.toLowerCase());
    if (label === undefined) break;
    if (label) words.unshift(label);
    title = last.before;
  }
  const route = words.find((word) => word === 'Direct' || word === 'Regular');
  if (!route) return { title: name, plan: null };
  return { title, plan: [route, ...words.filter((word) => word !== route)].join(' · ') };
}
