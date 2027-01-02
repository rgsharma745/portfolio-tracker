/** INDmoney's US dividend report, read by Dividends and by the US stocks wallet. Name is ignored. */
export const INDMONEY_HEADERS = [
  'Symbol',
  'Date',
  'Exchange Rate',
  'USD Amount',
  'INR Amount',
  'USD Amount after Tax',
  'INR Amount after Tax',
] as const;
/** The same columns under shorter names. */
export const INDMONEY_SHORT_HEADERS = [
  'Symbol',
  'Date',
  'Exchange Rate',
  'US',
  'INR',
  'US after Tax',
  'INR after Tax',
] as const;

/**
 * INDmoney fills its "after Tax" columns with the tax itself: about a quarter of the dividend.
 * US withholding is at most 30%, so a file whose column adds up to under half of the dividends
 * holds the tax. Judged over the whole file, because a few cents round to nothing.
 */
export function afterTaxHoldsTax(
  rows: readonly { beforeTax: string; afterTax: string }[],
): boolean {
  let before = 0;
  let after = 0;
  for (const { beforeTax, afterTax } of rows) {
    if (!afterTax.trim()) continue;
    before += digitsOf(beforeTax);
    after += digitsOf(afterTax);
  }
  return after < before / 2;
}

/** A rough reading, enough to compare totals; each row is still checked when it is read. */
function digitsOf(text: string): number {
  return Number(text.replace(/[$₹,\s]/g, '')) || 0;
}
