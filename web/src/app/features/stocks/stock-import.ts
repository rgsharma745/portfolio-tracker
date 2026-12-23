import type { IndianStockImportRow } from '../../core/data/holdings.service';
import { csvRecords, readNumber } from '../../shared/format/csv';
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
