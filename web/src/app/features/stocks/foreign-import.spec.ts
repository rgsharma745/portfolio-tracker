import { describe, expect, it } from 'vitest';
import { parseForeignCsv } from './foreign-import';

describe('foreign ledger import', () => {
  it('ignores bank and broker and preserves reported amounts and missing charges', () => {
    const csv =
      'Transaction Date,Bank Used,Money Movement,INR Amount,GST Charged,TCS Charged(Indicative),Bank Fixed Fee,Exchange Rate,USD Amount,Broker\n' +
      '2026-11-30,"Sample, bank",Deposit,999,1,-,0,91.2345,11,Sample';
    expect(parseForeignCsv('wallet', csv)).toEqual([
      {
        entry_date: '2026-11-30',
        side: 'deposit',
        inr_amount: '999',
        gst: '1',
        tcs: null,
        bank_fee: '0',
        exchange_rate: '91.2345',
        amount: '11',
      },
    ]);
  });

  it('keeps full fractional precision and ignores status', () => {
    const csv =
      'Trade Date,Ticker,Side,Quantity,($) Price,($) Amount,($) Commission,Status,Broker\n' +
      '2026-12-01,sample,Buy,0.500000000000000001,10,5.00000000000000001,0.05,anything,Sample';
    expect(parseForeignCsv('trades', csv)[0]).toEqual({
      entry_date: '2026-12-01',
      symbol: 'SAMPLE',
      side: 'buy',
      quantity: '0.500000000000000001',
      price: '10',
      amount: '5.00000000000000001',
      commission: '0.05',
    });
    expect(() => parseForeignCsv('trades', csv.replace('12-01', '02-30'))).toThrow(/Row 2/);
    expect(() => parseForeignCsv('trades', csv.replace('Buy', 'Transfer'))).toThrow(/Row 2/);
  });
  it('parses dividend credits using the statement net amount and preserves zero tax', () => {
    const csv =
      'Symbol,Name,Date of Credit,($) Gross Dividend,($) Tax Withheld,($) Net Dividend\n' +
      'sample,"Sample, Inc.",2024-06-17,0.020000000000000001,0,0.020000000000000001';
    expect(parseForeignCsv('dividends', csv)).toEqual([
      {
        side: 'dividend',
        symbol: 'SAMPLE',
        name: 'Sample, Inc.',
        entry_date: '2024-06-17',
        gross_amount: '0.020000000000000001',
        tax_withheld: '0',
        amount: '0.020000000000000001',
      },
    ]);
    expect(
      parseForeignCsv('dividends', csv.replace(/,0\.020000000000000001$/, ',0'))[0]['amount'],
    ).toBe('0');
    expect(() =>
      parseForeignCsv('dividends', csv.replace(/,0\.020000000000000001$/, ',-0.02')),
    ).toThrow(/Row 2.*Net Dividend/);
  });

  describe('INDmoney dividend report', () => {
    const headers =
      'Name,Symbol,Date,Exchange Rate,USD Amount,INR Amount,USD Amount after Tax,INR Amount after Tax\n';
    const read = (row: string, head = headers) => parseForeignCsv('dividends', head + row);

    it('credits the USD after tax, works out the tax and leaves out the name', () => {
      expect(read('"Sample, Inc.",smpl,2024-06-17,83.05,1.25,103.81,0.94,78.07')).toEqual([
        {
          side: 'dividend',
          symbol: 'SMPL',
          name: null,
          entry_date: '2024-06-17',
          gross_amount: '1.25',
          tax_withheld: '0.31',
          amount: '0.94',
          exchange_rate: '83.05',
        },
      ]);
    });

    it('accepts the short headers, day-first dates and a zero amount', () => {
      const short = 'Name,Symbol,Date,Exchange Rate,US,INR,US after Tax,INR after Tax\n';
      expect(read('Sample,SMPL,17/06/2024,83.05,0.02,1.66,0,0', short)[0]).toMatchObject({
        entry_date: '2024-06-17',
        gross_amount: '0.02',
        tax_withheld: '0',
        amount: '0.02',
      });
    });

    it('reads the column as the tax when the file adds up to that, as INDmoney fills it', () => {
      const rows = read(
        'S,SMPL,2024-06-17,83,0.02,1.66,0,0\nS,SMPL,2024-09-17,83,0.03,2.49,0.01,0.83\nS,SMPL,2024-12-17,83,2.47,205.01,0.61,50.63',
      );
      expect(rows.map((row) => [row['gross_amount'], row['tax_withheld'], row['amount']])).toEqual([
        ['0.02', '0', '0.02'],
        ['0.03', '0.01', '0.02'],
        ['2.47', '0.61', '1.86'],
      ]);
    });

    it('subtracts without float noise and reads separators', () => {
      expect(read('S,SMPL,2024-06-17,,"$1,200.50",1,900.375,1')[0]).toMatchObject({
        gross_amount: '1200.50',
        tax_withheld: '300.125',
        amount: '900.375',
      });
      expect(read('S,SMPL,2024-06-17,,10,1,10,1')[0]['tax_withheld']).toBe('0');
      expect(read('S,SMPL,2024-06-17,,20.0,1,10.0,1')[0]['tax_withheld']).toBe('10');
      expect(read('S,SMPL,2024-06-17,,1.10,1,0.80,1')[0]['tax_withheld']).toBe('0.3');
      expect(read('S,SMPL,2024-06-17,,0.50,1,0.50,1')[0]['tax_withheld']).toBe('0');
      expect(read('S,SMPL,2024-06-17,,10,1,10,1')[0]).not.toHaveProperty('exchange_rate');
    });

    it('explains rows it cannot read', () => {
      expect(() => read('S,SMPL,2024-02-30,83,1,83,1,83')).toThrow(/Row 2\. Date must be/);
      expect(() => read('S,SMPL,2024-06-17,83,1,83,1.01,83')).toThrow(
        /more than the amount before/,
      );
      expect(() => read('S,SMPL,2024-06-17,83,1,83,,83')).toThrow(/USD Amount after Tax/);
      expect(() => read('S,SMPL,2024-06-17,0,1,83,1,83')).toThrow(/Exchange Rate.*positive/);
      expect(() => read('S', 'Symbol,Date\n')).toThrow(/USD Amount after Tax/);
    });
  });
});
