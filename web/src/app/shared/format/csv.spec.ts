import { readNumber } from './csv';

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
