import { CamsPreviewHolding } from '../../core/data/cams-preview';
import { MfHolding } from '../../core/data/holdings.service';
import { buildCamsReview } from './cams-review';

const fund = (name: string, values: Partial<CamsPreviewHolding> = {}): CamsPreviewHolding => ({
  holdingId: name,
  schemeCode: `code-${name}`,
  name,
  folio: null,
  units: 10,
  invested: 100,
  currentUnits: 10,
  currentInvested: 100,
  ...values,
});
const added = { holdingId: null, currentUnits: null, currentInvested: null };
const saved = (id: string, units = 10, code = `code-${id}`) =>
  ({ id, units, scheme_code: code }) as MfHolding;

describe('buildCamsReview', () => {
  it('orders new funds first, then updates, unchanged and closed ones', () => {
    const { rows } = buildCamsReview(
      {
        transactions: 7,
        holdings: [
          fund('closed', { units: 0, invested: 0 }),
          fund('same'),
          fund('changed', { units: 12 }),
          fund('new', added),
        ],
      },
      [saved('closed'), saved('same'), saved('changed')],
    );
    expect(rows.map((r) => [r.name, r.change, r.closed])).toEqual([
      ['new', 'New', false],
      ['changed', 'Update', false],
      ['same', 'No change', false],
      ['closed', 'Update', true],
    ]);
  });

  it('counts open funds the statement leaves out', () => {
    const review = buildCamsReview({ transactions: 0, holdings: [fund('a')] }, [
      saved('a'),
      saved('b'),
      saved('sold', 0),
    ]);
    expect(review.kept).toBe(1);
  });

  it('flags a new row for a fund already held, unless that entry has its own match', () => {
    const preview = {
      transactions: 0,
      holdings: [fund('a'), fund('second folio', { ...added, schemeCode: 'code-a' })],
    };
    const flags = (rows: MfHolding[]) =>
      buildCamsReview(preview, rows).rows.filter((r) => r.alreadyHeld).length;
    expect(flags([saved('a')])).toBe(0);
    expect(flags([saved('a'), saved('typed', 10, 'code-a')])).toBe(1);
  });
});
