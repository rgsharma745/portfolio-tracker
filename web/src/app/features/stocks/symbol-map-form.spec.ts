import type { StockSymbolMapping } from '../../core/data/stock-trades.service';
import { validateSymbolMapForm } from './symbol-map-form';

const saved = (id: string, trade_symbol: string, holding_symbol: string): StockSymbolMapping => ({
  id,
  owner_id: 'o1',
  trade_symbol,
  holding_symbol,
  created_at: '',
  updated_at: '',
});
const check = (
  tradeSymbol: string,
  holdingSymbol: string,
  mappings: StockSymbolMapping[] = [],
  id: string | null = null,
) => validateSymbolMapForm({ tradeSymbol, holdingSymbol }, mappings, id);

describe('validateSymbolMapForm', () => {
  it('trims and uppercases both symbols', () => {
    expect(check(' oldco', 'newco ')).toEqual({
      errors: {},
      value: { trade_symbol: 'OLDCO', holding_symbol: 'NEWCO' },
    });
  });

  it('needs two different, valid symbols', () => {
    expect(check('', '').errors).toEqual({
      tradeSymbol: 'Enter the symbol.',
      holdingSymbol: 'Enter the symbol.',
    });
    expect(check('OLD CO', 'NEWCO').errors.tradeSymbol).toContain('used by the exchange');
    expect(check('OLDCO', 'oldco').errors.holdingSymbol).toContain('different symbol');
  });

  it('refuses a second mapping of a symbol, but not editing the first', () => {
    const mappings = [saved('m1', 'OLDCO', 'NEWCO')];
    expect(check('OLDCO', 'OTHER', mappings).errors.tradeSymbol).toBe('OLDCO is already mapped.');
    expect(check('OLDCO', 'OTHER', mappings, 'm1').value).not.toBeNull();
  });

  it('refuses a mapping that leads back to itself', () => {
    const mappings = [saved('m1', 'OLDCO', 'MIDCO'), saved('m2', 'MIDCO', 'NEWCO')];
    expect(check('NEWCO', 'OLDCO', mappings).errors.holdingSymbol).toBe(
      'OLDCO is already mapped to NEWCO.',
    );
  });
});
