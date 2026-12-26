import { PIN_LENGTH } from '../../core/auth/app-lock.service';
import type { JobName, JobRun } from '../../core/data/market.service';
import { parseDecimal } from '../../shared/format/number';
import { FormErrors, onlyErrors } from '../../shared/format/validation';

export const JOB_LABEL: Record<JobName, string> = {
  fetch_nav: 'Mutual fund NAVs',
  fetch_nps_nav: 'NPS NAVs',
  compute_xirr: 'XIRR calculation',
  fetch_prices: 'Stock prices and USD/INR',
  fetch_fa_data: 'Schedule FA prices and rates',
  snapshot: 'Daily snapshot',
  backup: 'Weekly backup',
};

/**
 * A line about a job run for Settings. Successful runs store a JSON summary, shown in words
 * ("42 updated, 2 not found in the AMFI file" or "the NPS NAV file"); failures store plain text, shown as it is.
 */
export function describeRun(run: Pick<JobRun, 'job' | 'status' | 'message'>): string {
  if (run.status !== 'success' || !run.message) return run.message ?? '';
  let parsed: RunSummary;
  try {
    parsed = JSON.parse(run.message) as RunSummary;
  } catch {
    return run.message;
  }
  const parts = [
    ...tickerParts(parsed),
    ...quoteParts(parsed, run.job === 'fetch_nps_nav' ? 'NPS NAV file' : 'AMFI file'),
    ...rowParts(parsed),
  ];
  return parts.length ? parts.join(', ') : run.message;
}

type RunSummary = Record<string, unknown>;

const counted = (count: number, one: string) => `${count} ${count === 1 ? one : one + 's'}`;

/** Schedule FA: tickers fetched, and those without past prices. */
function tickerParts({ tickers, missing }: RunSummary): string[] {
  if (typeof tickers !== 'number') return [];
  const parts = [counted(tickers, 'ticker')];
  if (typeof missing === 'number' && missing) parts.push(`${missing} without past prices`);
  return parts;
}

/** NAV and price jobs: what was updated, what was not found, and where USD/INR came from. */
function quoteParts({ updated, unmatched, missing, fx }: RunSummary, navFile: string): string[] {
  const parts: string[] = [];
  if (typeof updated === 'number') parts.push(`${updated} updated`);
  if (Array.isArray(unmatched) && unmatched.length) {
    parts.push(`${unmatched.length} not found in the ${navFile}`);
  }
  if (Array.isArray(missing) && missing.length) parts.push(`no price for ${shortList(missing)}`);
  if (typeof fx === 'string' && fx !== 'not needed') {
    parts.push(`USD/INR ${fx === 'manual' ? 'set by hand' : 'from ' + fx}`);
  }
  return parts;
}

/** Snapshot, XIRR and backup: rows written, or the file saved. */
function rowParts({ rows, mf_rows, nps_rows, file }: RunSummary): string[] {
  const parts: string[] = [];
  if (typeof rows === 'number') parts.push(counted(rows, 'portfolio'));
  if (typeof mf_rows === 'number' && typeof nps_rows === 'number') {
    parts.push(`${mf_rows} MF, ${nps_rows} NPS`);
  }
  if (typeof file === 'string') parts.push(file);
  return parts;
}

/** The first three names, then how many more. Data check lists every holding without a price. */
function shortList(names: readonly string[]): string {
  const shown = names.slice(0, 3).join(', ');
  return names.length > 3 ? `${shown} and ${names.length - 3} more` : shown;
}

export type OverrideKind = 'stock' | 'usdinr';

export interface OverrideForm {
  kind: OverrideKind;
  symbol: string;
  price: string;
  date: string;
}

export function validateOverrideForm(
  form: OverrideForm,
  today: string,
): {
  errors: FormErrors<OverrideForm>;
  value: { kind: OverrideKind; symbol: string; price: number; date: string } | null;
} {
  const symbol = form.symbol.trim().toUpperCase();
  const price = parseDecimal(form.price);
  let symbolError: string | undefined;
  if (form.kind === 'usdinr' || symbol) {
    if (form.kind === 'stock' && !/^[A-Z0-9][A-Z0-9.&_-]{0,24}$/.test(symbol)) {
      symbolError = 'Enter the stock symbol or ticker used by the exchange.';
    }
  } else {
    symbolError = 'Choose or type a symbol.';
  }
  let priceError: string | undefined;
  if (price === null) {
    priceError = form.kind === 'usdinr' ? 'Enter the rate.' : 'Enter the price.';
  } else if (Number.isNaN(price) || price <= 0) {
    priceError = 'Must be more than zero.';
  }
  let dateError: string | undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) {
    dateError = 'Pick a date.';
  } else if (form.date > today) {
    dateError = 'Cannot be in the future.';
  }
  const errors = onlyErrors<OverrideForm>({
    symbol: symbolError,
    price: priceError,
    date: dateError,
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return {
    errors: {},
    value: { kind: form.kind, symbol, price: price as number, date: form.date },
  };
}

export type LockAction = 'on' | 'change' | 'off';

export interface PinForm {
  current: string;
  next: string;
  confirm: string;
}

/** Field errors for the app lock dialog; only the fields the action shows are checked. */
export function validatePinForm(form: PinForm, action: LockAction): FormErrors<PinForm> {
  const digits = (pin: string) =>
    /^\d+$/.test(pin) && pin.length === PIN_LENGTH ? undefined : `Enter ${PIN_LENGTH} digits.`;
  const errors: Partial<Record<keyof PinForm, string | undefined>> = {};
  if (action !== 'on') errors.current = digits(form.current);
  if (action !== 'off') {
    errors.next = digits(form.next);
    errors.confirm = form.confirm === form.next ? undefined : 'The PINs do not match.';
  }
  return onlyErrors<PinForm>(errors);
}
