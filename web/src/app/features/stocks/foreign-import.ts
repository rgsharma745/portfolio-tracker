import { csvRecords } from '../../shared/format/csv';
import {
  INDMONEY_HEADERS,
  INDMONEY_SHORT_HEADERS,
  afterTaxHoldsTax,
  findColumns,
  readCsvDate,
} from '../../shared/format/indmoney-dividends';
import { dateToIso, isoToDate } from '../../shared/ui/date-input';

export type ForeignLedger = 'wallet' | 'trades' | 'dividends';
export type ForeignFields = Record<string, string | null>;

export const FOREIGN_FIELDS = {
  wallet: [
    ['entry_date', 'Transaction Date'],
    ['side', 'Money Movement'],
    ['inr_amount', 'INR Amount'],
    ['gst', 'GST Charged'],
    ['tcs', 'TCS Charged(Indicative)'],
    ['bank_fee', 'Bank Fixed Fee'],
    ['exchange_rate', 'Exchange Rate'],
    ['amount', 'USD Amount'],
  ],
  dividends: [
    ['symbol', 'Symbol'],
    ['name', 'Name'],
    ['entry_date', 'Date of Credit'],
    ['gross_amount', '($) Gross Dividend'],
    ['tax_withheld', '($) Tax Withheld'],
    ['amount', '($) Net Dividend'],
    ['exchange_rate', 'Exchange Rate (INR per USD)'],
  ],
  trades: [
    ['entry_date', 'Trade Date'],
    ['symbol', 'Ticker'],
    ['side', 'Side'],
    ['quantity', 'Quantity'],
    ['price', '($) Price'],
    ['amount', '($) Amount'],
    ['commission', '($) Commission'],
  ],
} as const;

export const FOREIGN_SIDES = {
  wallet: ['deposit', 'withdrawal'],
  trades: ['buy', 'sell'],
  dividends: ['dividend'],
};

export function validateForeignFields(ledger: ForeignLedger, fields: ForeignFields): ForeignFields {
  const normalized: ForeignFields = ledger === 'dividends' ? { side: 'dividend' } : {};
  for (const [key, label] of FOREIGN_FIELDS[ledger]) {
    const value = fields[key]?.trim() ?? '';
    // INDmoney's rate is optional and is left out when the file has none.
    if (ledger === 'dividends' && key === 'exchange_rate' && value === '') continue;
    normalized[key] = normalizeField(ledger, key, label, value);
  }
  return normalized;
}

function normalizeField(
  ledger: ForeignLedger,
  key: string,
  label: string,
  value: string,
): string | null {
  switch (key) {
    case 'entry_date':
      if (!value || dateToIso(isoToDate(value)) !== value) {
        throw new Error(`${label} must be a valid YYYY-MM-DD date.`);
      }
      return value;
    case 'side': {
      const side = value.toLowerCase();
      if (!FOREIGN_SIDES[ledger].includes(side)) throw new Error(`${label} is unsupported.`);
      return side;
    }
    case 'symbol':
      if (!/^[A-Z0-9][A-Z0-9.-]{0,19}$/i.test(value)) throw new Error('Enter a valid ticker.');
      return value.toUpperCase();
    case 'name':
      return value || null;
    default:
      return normalizeNumber(ledger, key, label, value);
  }
}

const WALLET_CHARGES: ReadonlySet<string> = new Set(['gst', 'tcs', 'bank_fee']);
const MAY_BE_ZERO: ReadonlySet<string> = new Set(['inr_amount', ...WALLET_CHARGES, 'commission']);

function normalizeNumber(
  ledger: ForeignLedger,
  key: string,
  label: string,
  value: string,
): string | null {
  if (WALLET_CHARGES.has(key) && ['', '-'].includes(value)) return null;
  const nonnegative = (ledger === 'dividends' && key !== 'exchange_rate') || MAY_BE_ZERO.has(key);
  if (!/^\d{1,18}(?:\.\d+)?$/.test(value) || (!nonnegative && !/[1-9]/.test(value))) {
    throw new Error(`${label} must be a ${nonnegative ? 'non-negative' : 'positive'} number.`);
  }
  return value;
}

export function parseForeignCsv(ledger: ForeignLedger, text: string): ForeignFields[] {
  const [header, ...records] = csvRecords(text.replace(/^\uFEFF/, ''));
  const headers = header?.cells ?? [];
  const readRow =
    (ledger === 'dividends'
      ? indmoneyReader(
          headers,
          records.map(({ cells }) => cells),
        )
      : null) ?? ledgerReader(ledger, headers);
  if (!records.length) throw new Error('The CSV contains no entries.');
  const errors: string[] = [];
  const rows: ForeignFields[] = [];
  for (const { cells, number } of records) {
    try {
      if (cells.length !== headers.length) throw new Error('Wrong number of columns.');
      rows.push(validateForeignFields(ledger, readRow(cells)));
    } catch (error) {
      if (errors.length < 5) errors.push(`Row ${number}. ${(error as Error).message}`);
    }
  }
  if (errors.length) throw new Error(errors.join(' '));
  return rows;
}

type RowReader = (cells: string[]) => ForeignFields;

/** The broker's own statement, with one column per field. */
function ledgerReader(ledger: ForeignLedger, cells: string[]): RowReader {
  const headers = cells.map((label) => label.trim().toLowerCase());
  const fields = FOREIGN_FIELDS[ledger]
    .filter(([key]) => ledger !== 'dividends' || key !== 'exchange_rate')
    .map(([key, label]) => {
      const name = label.toLowerCase();
      const index = headers.indexOf(name);
      if (index < 0 || index !== headers.lastIndexOf(name)) {
        throw new Error(
          ledger === 'dividends'
            ? `CSV must include one column each for ${INDMONEY_HEADERS.join(', ')}.`
            : `CSV must include one ${label} column.`,
        );
      }
      return { key, index };
    });
  return (row) => Object.fromEntries(fields.map(({ key, index }) => [key, row[index]]));
}

/**
 * INDmoney's dividend report, the file the Dividends page imports. The wallet receives the USD
 * amount after tax; the report gives either that or the tax, and the other is the difference.
 * The company name and rupee amounts are not kept.
 */
function indmoneyReader(headers: string[], records: string[][]): RowReader | null {
  const columns =
    findColumns(headers, INDMONEY_HEADERS) ?? findColumns(headers, INDMONEY_SHORT_HEADERS);
  if (!columns) return null;
  const holdsTax = afterTaxHoldsTax(
    records.map((cells) => ({
      beforeTax: cells[columns[3]] ?? '',
      afterTax: cells[columns[5]] ?? '',
    })),
  );
  return (cells) => {
    const [symbol, date, rate, usd, , usdAfterTax] = columns.map((index) => cells[index].trim());
    const entryDate = readCsvDate(date);
    if (!entryDate) throw new Error('Date must be YYYY-MM-DD or DD-MM-YYYY.');
    const gross = plainNumber(usd, 'USD Amount');
    const reported = plainNumber(usdAfterTax, 'USD Amount after Tax');
    const rest = difference(gross, reported);
    return {
      symbol,
      name: null,
      entry_date: entryDate,
      gross_amount: gross,
      tax_withheld: holdsTax ? reported : rest,
      amount: holdsTax ? rest : reported,
      exchange_rate: rate && plainNumber(rate, 'Exchange Rate'),
    };
  };
}

/** The digits as reported, without a currency sign or thousands separators. */
function plainNumber(text: string, label: string): string {
  const match = /^[$₹]?\s*(\d{1,18}|\d{1,3}(?:,\d{2,3})+)(\.\d+)?$/.exec(text);
  if (!match) throw new Error(`${label} must be a non-negative number.`);
  return match[1].replaceAll(',', '') + (match[2] ?? '');
}

/** Subtracts the digits as integers, so the result has no float noise. */
function difference(gross: string, part: string): string {
  const scale = Math.max(...[gross, part].map((value) => (value.split('.')[1] ?? '').length));
  const units = (value: string) => {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole + fraction.padEnd(scale, '0'));
  };
  const rest = units(gross) - units(part);
  if (rest < 0n) throw new Error('The amount after tax is more than the amount before tax.');
  if (!scale) return rest.toString();
  const digits = rest.toString().padStart(scale + 1, '0');
  const fraction = withoutTrailingZeros(digits.slice(-scale));
  const whole = digits.slice(0, -scale);
  return fraction ? `${whole}.${fraction}` : whole;
}

function withoutTrailingZeros(digits: string): string {
  let end = digits.length;
  while (digits[end - 1] === '0') end--;
  return digits.slice(0, end);
}
