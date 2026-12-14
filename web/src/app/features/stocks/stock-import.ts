import type { IndianStockImportRow } from '../../core/data/holdings.service';
import { parseDecimal } from '../../shared/format/number';
import { isStockSymbol } from './stock-form';

const REQUIRED = ['instrument', 'qty', 'avg cost', 'invested'];

export function parseIndianStockCsv(text: string): IndianStockImportRow[] {
  const [header, ...records] = csvRecords(text.replace(/^\uFEFF/, ''));
  const headers =
    header?.cells.map((cell) =>
      cell.trim().toLowerCase().replaceAll('.', '').replace(/\s+/g, ' '),
    ) ?? [];
  const columns = REQUIRED.map((name) => headers.indexOf(name));
  if (
    columns.includes(-1) ||
    REQUIRED.some((name) => headers.indexOf(name) !== headers.lastIndexOf(name))
  ) {
    throw new Error('Use one column each for Instrument, Qty., Avg. cost and Invested.');
  }

  const seen = new Set<string>();
  const rows = records.map(({ cells, number }) => {
    if (cells.length !== headers.length) {
      throw new Error(`CSV row ${number} has the wrong number of columns.`);
    }
    const [instrument, qty, avg, amount] = columns.map((index) => cells[index].trim());
    const symbol = instrument.toUpperCase();
    if (!isStockSymbol(symbol))
      throw new Error(`CSV row ${number} needs an NSE symbol in Instrument.`);
    if (seen.has(symbol))
      throw new Error(`CSV row ${number} repeats ${symbol}. Use one row per symbol.`);
    seen.add(symbol);

    const quantity = readNumber(qty, 4, number, 'Qty.');
    const avg_price = readNumber(avg, 4, number, 'Avg. cost');
    const invested = readNumber(amount, 2, number, 'Invested');
    return { symbol, quantity, avg_price, invested };
  });
  if (!rows.length) throw new Error('The CSV contains no holdings.');
  return rows;
}

function readNumber(text: string, scale: number, row: number, field: string): number {
  const value = text.replace(/^₹\s*/, '');
  const groupedDecimal = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?$/;
  const number = parseDecimal(value);
  const [integer, decimals = ''] = value.replaceAll(',', '').split('.');
  const whole = integer.replace(/^0+(?=\d)/, '');
  let fractionEnd = decimals.length;
  while (fractionEnd > 0 && decimals[fractionEnd - 1] === '0') fractionEnd--;
  const fraction = decimals.slice(0, fractionEnd);
  const normalized = fraction ? whole + '.' + fraction : whole;
  if (
    !groupedDecimal.test(value) ||
    number === null ||
    !Number.isFinite(number) ||
    whole.length > 18 - scale ||
    fraction.length > scale ||
    String(number) !== normalized
  ) {
    throw new Error(`CSV row ${row} needs a valid non-negative number for ${field}`);
  }
  return number;
}

export function csvRecords(text: string): { cells: string[]; number: number }[] {
  const records: { cells: string[]; number: number }[] = [];
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\r|\n|$)/y;
  let cells: string[] = [];
  let number = 1;
  while (field.lastIndex < text.length || cells.length) {
    const match = field.exec(text);
    if (!match) throw new Error(`CSV row ${number} has invalid quoting.`);
    const [, quoted, plain, delimiter] = match;
    cells.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (delimiter === ',') continue;
    if (cells.some((cell) => cell.trim())) records.push({ cells, number });
    cells = [];
    number++;
  }
  return records;
}
