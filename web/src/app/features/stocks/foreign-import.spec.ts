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
});
