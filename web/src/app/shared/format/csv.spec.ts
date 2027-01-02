import { findColumns, readCsvDate, readNumber } from './csv';

describe('readNumber', () => {
  const read = (text: string) => readNumber(text, 4, 2, 'Amount');

  it.each([
    ['1234.5', 1234.5],
    ['1,234,567.25', 1234567.25],
    ['12,34,567', 1234567],
    ['₹ 1,234.50', 1234.5],
    ['0', 0],
  ])('reads %s', (text, value) => {
    expect(read(text)).toBe(value);
  });

  it.each(['', '-1', '1,23', '1234,567', '1,,234', '1.', '1.23456', 'abc'])(
    'refuses "%s"',
    (text) => {
      expect(() => read(text)).toThrow('CSV row 2 needs a valid non-negative number for Amount');
    },
  );
});

describe('readCsvDate', () => {
  it.each([
    ['2026-02-28', '2026-02-28'],
    ['28-02-2026', '2026-02-28'],
    ['1/2/2024', '2024-02-01'],
    ['29-02-2024', '2024-02-29'],
  ])('reads %s', (text, date) => {
    expect(readCsvDate(text)).toBe(date);
  });

  it.each(['', '29-02-2026', '01-13-2026', '00-01-2026', '2026-2-1', '1-2/2026', '1 Feb 2026'])(
    'refuses "%s"',
    (text) => {
      expect(readCsvDate(text)).toBeNull();
    },
  );
});

describe('findColumns', () => {
  it('matches names in any order, and needs each exactly once', () => {
    expect(findColumns(['Ex Date', 'Extra', 'SYMBOL'], ['symbol', 'ex-date'])).toEqual([2, 0]);
    expect(findColumns(['symbol'], ['symbol', 'ex-date'])).toBeNull();
    expect(findColumns(['symbol', 'Symbol'], ['symbol'])).toBeNull();
  });
});
