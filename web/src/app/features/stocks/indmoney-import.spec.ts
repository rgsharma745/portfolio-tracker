import { IndmoneyHolding, TrackerPosition, compareHoldings } from '../../core/calc/indmoney';
import { indmoneyImportPlan } from './indmoney-import';

const held = (change: Partial<IndmoneyHolding> = {}): IndmoneyHolding => ({
  securityId: '1',
  symbol: 'SMPL',
  quantity: 1.5,
  avgPrice: 20,
  invested: 30,
  updatedAt: '2026-12-20T14:00:00Z',
  ...change,
});
const saved = (symbol: string, quantity = '1.5'): TrackerPosition => ({
  id: `id-${symbol}`,
  symbol,
  quantity,
  avgPrice: 20,
  invested: 30,
});
const plan = (holdings: IndmoneyHolding[], positions: TrackerPosition[] = []) =>
  indmoneyImportPlan(compareHoldings(holdings, positions, new Map()));

describe('indmoneyImportPlan', () => {
  it('keeps nine decimals of a share and works out a missing cost', () => {
    const { rows } = plan([held({ quantity: 1.123456789, avgPrice: 20.12346, invested: null })]);
    expect(rows[0].byDefault).toBe(true);
    expect(rows[0].value).toEqual({
      symbol: 'SMPL',
      quantity: 1.123456789,
      avg_price: 20.1235,
      invested: 22.61,
    });
  });

  it('updates a saved holding under its own spelling', () => {
    const { rows, missing } = plan([held({ symbol: 'SMPL.B' })], [saved('SMPL-B')]);
    expect(rows[0].value?.symbol).toBe('SMPL-B');
    expect(missing).toEqual([]);
  });

  it('lists saved holdings INDmoney did not return', () => {
    const { rows, missing } = plan([held()], [saved('SMPL', '1'), saved('ZOLD', '4')]);
    expect(rows.map(({ symbol }) => symbol)).toEqual(['SMPL']);
    expect(missing).toEqual([{ id: 'id-ZOLD', symbol: 'ZOLD', quantity: '4' }]);
  });

  it('leaves a possible ticker change unticked, with the old ticker under missing', () => {
    const { rows, missing } = plan([held({ symbol: 'SMPLN' })], [saved('SMPLO')]);
    expect(rows[0].byDefault).toBe(false);
    expect(rows[0].value).not.toBeNull();
    expect(missing.map(({ symbol }) => symbol)).toEqual(['SMPLO']);
  });

  it('cannot import a repeated ticker or one the app cannot store', () => {
    const { rows } = plan([
      held(),
      held({ securityId: '2' }),
      held({ securityId: '3', symbol: 'SMPL/C', quantity: 9 }),
    ]);
    expect(rows.map(({ value }) => value)).toEqual([null, null, null]);
    expect(rows.every(({ byDefault }) => !byDefault)).toBe(true);
    expect(rows.find(({ symbol }) => symbol === 'SMPL/C')?.notes).toContain(
      'The app cannot store this ticker.',
    );
  });

  it('does not offer to delete a holding the import can update', () => {
    const { missing } = plan([held()], [saved('SMPL'), saved('SMPL', '2')]);
    expect(missing).toEqual([]);
  });
});
