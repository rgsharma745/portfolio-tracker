import {
  LedgerMatches,
  NO_MATCHES,
  ledgerImportRequest,
  planLedgerImport,
  withPreview,
} from './foreign-import-plan';

describe('US ledger import plan', () => {
  const matches: LedgerMatches = { compared: new Set([1, 2, 3]), saved: new Set([2]) };

  it('ticks every row before the first preview', () => {
    const plan = planLedgerImport(2, NO_MATCHES, new Map());
    expect(plan).toEqual([
      { line: 1, saved: null, included: true },
      { line: 2, saved: null, included: true },
    ]);
    expect(ledgerImportRequest(plan)).toEqual({ lines: [1, 2], again: [] });
  });

  it('keeps file order and unticks saved rows, which are still sent', () => {
    const plan = planLedgerImport(3, matches, new Map());
    expect(plan.map((row) => [row.line, row.included])).toEqual([
      [1, true],
      [2, false],
      [3, true],
    ]);
    expect(ledgerImportRequest(plan)).toEqual({ lines: [1, 2, 3], again: [] });
  });

  it('leaves out an unticked new row and points at a saved row by its place among those sent', () => {
    const plan = planLedgerImport(
      3,
      matches,
      new Map([
        [1, false],
        [2, true],
      ]),
    );
    const request = ledgerImportRequest(plan);
    expect(request).toEqual({ lines: [2, 3], again: [1] });
    const next = withPreview(matches, request, []);
    expect([...next.saved]).toEqual([2]);
    expect([...next.compared]).toEqual([1, 2, 3]);
  });

  it('maps skipped places back to file lines', () => {
    const next = withPreview(NO_MATCHES, { lines: [2, 4], again: [] }, [2]);
    expect([...next.saved]).toEqual([4]);
    expect(planLedgerImport(4, next, new Map())[0].saved).toBeNull();
  });
});
