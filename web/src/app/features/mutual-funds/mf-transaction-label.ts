/** Types whose stored name does not read well in sentence case. */
const LABELS: Readonly<Record<string, string>> = {
  PURCHASE_SIP: 'SIP purchase',
  SWITCH_IN_MERGER: 'Switch in (merger)',
  SWITCH_OUT_MERGER: 'Switch out (merger)',
  STT_TAX: 'Securities transaction tax',
  STAMP_DUTY_TAX: 'Stamp duty',
  TDS_TAX: 'TDS',
  MISC: 'Other',
};

/** `PURCHASE_SIP` → "SIP purchase", `SWITCH_OUT` → "Switch out". */
export function transactionLabel(type: string): string {
  const words = type.replaceAll('_', ' ').toLowerCase();
  return LABELS[type] ?? words.charAt(0).toUpperCase() + words.slice(1);
}

/** Buy or Sell, or null for rows that are neither (taxes, reversals, gifts). */
export function transactionSide(side: string | null): 'Buy' | 'Sell' | null {
  if (side === 'buy') return 'Buy';
  return side === 'sell' ? 'Sell' : null;
}
