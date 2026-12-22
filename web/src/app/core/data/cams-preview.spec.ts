import { parseCamsPreview } from './cams-preview';

const row = {
  portfolio_id: 'p',
  scheme_code: '100',
  scheme_name: 'Sample Fund',
  folio: '1/2',
  units: '10.1234',
  invested: '500.50',
  current_units: null,
  current_invested: null,
};

describe('parseCamsPreview', () => {
  it('reads decimal strings, new funds and the transaction count', () => {
    const preview = parseCamsPreview({
      transactions: [{}, {}],
      holdings: [row, { ...row, id: 'h1', current_units: '0', current_invested: '1.5' }],
    });
    expect(preview?.transactions).toBe(2);
    expect(preview?.holdings[0]).toEqual({
      holdingId: null,
      schemeCode: '100',
      name: 'Sample Fund',
      folio: '1/2',
      units: 10.1234,
      invested: 500.5,
      currentUnits: null,
      currentInvested: null,
    });
    expect(preview?.holdings[1]).toMatchObject({
      holdingId: 'h1',
      currentUnits: 0,
      currentInvested: 1.5,
    });
  });

  it.each([
    null,
    [],
    {},
    { holdings: [row] },
    { transactions: [], holdings: [row, null] },
    { transactions: [], holdings: [{ ...row, units: 'many' }] },
    { transactions: [], holdings: [{ ...row, invested: '' }] },
    { transactions: [], holdings: [{ ...row, scheme_name: '' }] },
  ])('refuses an unreadable preview as a whole (%#)', (value) => {
    expect(parseCamsPreview(value)).toBeNull();
  });
});
