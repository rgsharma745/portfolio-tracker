import { emptyTradeForm, tradeFormFrom, validateTradeForm } from './stock-trade-form';

const form = {
  ...emptyTradeForm('p1', '2026-11-01'),
  symbol: ' samplein ',
  quantity: '1,200',
  price: '12.3456',
};

describe('validateTradeForm', () => {
  it('reads a trade', () => {
    expect(validateTradeForm(form).value).toEqual({
      portfolio_id: 'p1',
      symbol: 'SAMPLEIN',
      entry_date: '2026-11-01',
      side: 'buy',
      quantity: 1200,
      price: 12.3456,
    });
  });

  it('allows price 0 for a buy only', () => {
    expect(validateTradeForm({ ...form, price: '0' }).value?.price).toBe(0);
    expect(validateTradeForm({ ...form, price: '0', side: 'sell' }).errors).toEqual({
      price: 'Must be more than zero.',
    });
  });

  it('explains each field that needs fixing', () => {
    expect(validateTradeForm(emptyTradeForm('', '')).errors).toEqual({
      portfolioId: 'Choose a portfolio.',
      symbol: 'Enter the symbol.',
      date: 'Pick the date.',
      quantity: 'Enter the quantity.',
      price: 'Enter the price.',
    });
    const bad = { ...form, symbol: 'no spaces', quantity: '0', price: '1.23456' };
    expect(validateTradeForm(bad).errors).toEqual({
      symbol: 'Enter the stock symbol used by the exchange.',
      quantity: 'Must be more than zero.',
      price: 'Use at most 4 decimals.',
    });
    expect(validateTradeForm({ ...form, quantity: '0.00001' }).errors.quantity).toBe(
      'Use at most 4 decimals.',
    );
  });

  it('round-trips a saved trade', () => {
    const trade = {
      id: 't1',
      owner_id: 'o1',
      portfolio_id: 'p1',
      symbol: 'SAMPLEIN',
      entry_date: '2026-11-01',
      side: 'sell',
      quantity: 0.1235,
      price: 1234567.1234,
      instrument_id: 'a1b2c3d4e5',
      trade_id: '1000001',
      order_id: '1000000000000000001',
      external_trade_type: null,
      created_at: '',
      updated_at: '',
    };
    expect(validateTradeForm(tradeFormFrom(trade)).value).toEqual({
      portfolio_id: 'p1',
      symbol: 'SAMPLEIN',
      entry_date: '2026-11-01',
      side: 'sell',
      quantity: 0.1235,
      price: 1234567.1234,
    });
  });
});
