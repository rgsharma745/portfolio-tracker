import { describe, expect, it } from 'vitest';
import { parseIndianStockCsv } from './stock-import';

const header = 'Instrument,Qty.,Avg. cost,LTP,Invested,Cur. val,P&L,Net chg.,Day chg.';

describe('Indian stock CSV', () => {
  it('imports the four holding fields and handles quoted, grouped and multiline cells', () => {
    const csv =
      '\uFEFF' +
      header +
      '\r\n"smpl-a",12,100.1234,175,"₹1,201.49","1,550",5,3%,"a ""note""\r\nline"\r\n';
    expect(parseIndianStockCsv(csv)).toEqual([
      { symbol: 'SMPL-A', quantity: 12, avg_price: 100.1234, invested: 1201.49 },
    ]);
  });

  it('matches columns by name and accepts Indian digit grouping and zero values', () => {
    expect(
      parseIndianStockCsv(' INVESTED, Avg. Cost , qty,Instrument\n"1,23,456.78",0,0,SMPL'),
    ).toEqual([{ symbol: 'SMPL', quantity: 0, avg_price: 0, invested: 123456.78 }]);
  });

  it.each([
    ['Instrument,Qty.,Avg. cost', 'Use one column each'],
    [header + '\n', 'no holdings'],
    [header + '\nSMPL,2,50,60,100', 'CSV row 2 has the wrong number of columns'],
    [header + '\n"SMPL,2,50,60,100,,,,', 'CSV row 2 has invalid quoting'],
    [header + '\nSample Company,2,50,60,100,,,,', 'needs an NSE symbol'],
    [header + '\nSMPL,-2,50,60,100,,,,', 'for Qty.'],
    [header + '\nSMPL,2,,60,100,,,,', 'for Avg. cost'],
    [header + '\nSMPL,2,50,60,100.001,,,,', 'for Invested'],
    [header + '\nSMPL,2,50,60,"1,00",,,,', 'for Invested'],
    [header + '\nSMPL,2,50,60,100,,,,\nsmpl,1,50,60,50,,,,', 'CSV row 3 repeats SMPL'],
  ])('rejects invalid holdings CSV %#', (csv, message) => {
    expect(() => parseIndianStockCsv(csv)).toThrow(message);
  });
});
