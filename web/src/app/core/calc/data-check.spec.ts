import { DataCheckInput, findDataProblems, parseUnmatchedCodes } from './data-check';

const empty: DataCheckInput = {
  portfolios: [
    { id: 'me', name: 'Me', is_active: true },
    { id: 'old', name: 'Old', is_active: false },
  ],
  mfHoldings: [],
  navCodes: [],
  unmatchedCodes: [],
  npsHoldings: [],
  npsNavCodes: [],
  npsUnmatchedCodes: [],
  stockHoldings: [],
  pricedSymbols: [],
  equityLots: [],
  creditCards: [],
};

const fund = (id: string, code: string | null, portfolio = 'me') => ({
  id,
  scheme_name: `Fund ${id}`,
  scheme_code: code,
  portfolio_id: portfolio,
});

describe('findDataProblems', () => {
  it('reports nothing for clean data', () => {
    expect(
      findDataProblems({
        ...empty,
        mfHoldings: [fund('a', '100')],
        navCodes: ['100'],
        stockHoldings: [{ id: 's', symbol: 'SAMPLEIN', market: 'IN', portfolio_id: 'me' }],
        pricedSymbols: ['IN:SAMPLEIN'],
        creditCards: [
          { id: 'c', name: 'Card', bill_day: 14, due_day: 3, portfolio_id: 'me', is_active: true },
        ],
      }),
    ).toEqual([]);
  });

  it('classifies funds: no code, not found in AMFI, no NAV yet', () => {
    const problems = findDataProblems({
      ...empty,
      mfHoldings: [fund('a', null), fund('b', '  '), fund('c', '200'), fund('d', '300')],
      unmatchedCodes: ['200'],
      navCodes: [],
    });
    expect(problems.map((p) => [p.id, p.kind])).toEqual([
      ['a', 'mf_no_code'],
      ['b', 'mf_no_code'],
      ['c', 'mf_code_not_found'],
      ['d', 'mf_no_nav'],
    ]);
    expect(problems[0].portfolio).toBe('Me');
  });

  it('prefers "not found" over "no NAV" for the same code', () => {
    const [problem] = findDataProblems({
      ...empty,
      mfHoldings: [fund('a', '200')],
      navCodes: ['200'],
      unmatchedCodes: ['200'],
    });
    expect(problem.kind).toBe('mf_code_not_found');
  });

  it('reports stocks and equity lots without a price', () => {
    const problems = findDataProblems({
      ...empty,
      stockHoldings: [
        { id: 's1', symbol: 'SAMPLEIN', market: 'IN', portfolio_id: 'me' },
        { id: 's2', symbol: 'SMPL', market: 'US', portfolio_id: 'me' },
      ],
      equityLots: [
        {
          id: 'r1',
          label: 'SMPL · 2024',
          current_price: null,
          portfolio_id: 'me',
          security_id: 'company',
        },
        {
          id: 'r2',
          label: 'SMPL · 2025',
          current_price: 10,
          portfolio_id: 'me',
          security_id: 'company',
        },
      ],
      pricedSymbols: ['IN:SAMPLEIN'],
    });
    expect(problems.map((p) => [p.kind, p.label, p.detail])).toEqual([
      ['stock_no_price', 'SMPL', 'US'],
      ['equity_no_price', 'SMPL · 2024', 'Missing share price'],
      ['equity_no_price', 'SMPL · 2025', 'Missing USD/INR rate'],
    ]);
    // A price is fixed on the stock or the company; a missing rate has no row to edit.
    expect(problems.map((p) => p.edit)).toEqual([
      { path: '/stocks/us', id: 's2' },
      { path: '/rsu-esop', id: 'company' },
      null,
    ]);
  });

  it('reports active cards missing a bill day or due day', () => {
    const card = { portfolio_id: 'me', is_active: true };
    const problems = findDataProblems({
      ...empty,
      creditCards: [
        { ...card, id: 'c1', name: 'A', bill_day: null, due_day: 3 },
        { ...card, id: 'c2', name: 'B', bill_day: 14, due_day: null },
        { ...card, id: 'c3', name: 'C', bill_day: null, due_day: null },
        { ...card, id: 'c4', name: 'D', bill_day: null, due_day: null, is_active: false },
      ],
    });
    expect(problems.map((p) => p.detail)).toEqual([
      'No bill day',
      'No due day',
      'No bill day or due day',
    ]);
  });

  it('ignores inactive portfolios', () => {
    expect(
      findDataProblems({
        ...empty,
        mfHoldings: [fund('a', null, 'old')],
        stockHoldings: [{ id: 's', symbol: 'X', market: 'IN', portfolio_id: 'old' }],
      }),
    ).toEqual([]);
  });
});

describe('findDataProblems for NPS', () => {
  const scheme = (id: string, code: string | null, units = 10, portfolio = 'me') => ({
    id,
    account: 'My PRAN',
    scheme_name: `Scheme ${id}`,
    scheme_code: code,
    units,
    portfolio_id: portfolio,
  });

  it('classifies schemes: no code, not found, no NAV yet; skips empty and inactive', () => {
    const problems = findDataProblems({
      ...empty,
      npsHoldings: [
        scheme('a', null),
        scheme('b', 'SM000002'),
        scheme('c', ' SM000003 '),
        scheme('d', 'SM000004'),
        scheme('e', null, 0),
        scheme('f', null, 10, 'old'),
      ],
      npsNavCodes: ['SM000004', 'SM000002'],
      npsUnmatchedCodes: ['SM000002'],
    });
    expect(problems.map((p) => [p.kind, p.id])).toEqual([
      ['nps_no_code', 'a'],
      ['nps_code_not_found', 'b'],
      ['nps_no_nav', 'c'],
    ]);
    expect(problems[0].label).toBe('My PRAN · Scheme a');
    expect(problems[2].detail).toBe('Code SM000003');
  });
});

describe('parseUnmatchedCodes', () => {
  it('reads codes from the NAV job message', () => {
    expect(parseUnmatchedCodes('{"unmatched":["1","2"],"updated":40}')).toEqual(['1', '2']);
  });

  it('ignores plain text, missing keys and non-string entries', () => {
    expect(parseUnmatchedCodes('AMFI download failed')).toEqual([]);
    expect(parseUnmatchedCodes('{"updated":40}')).toEqual([]);
    expect(parseUnmatchedCodes('{"unmatched":[1,"2",null]}')).toEqual(['2']);
    expect(parseUnmatchedCodes(null)).toEqual([]);
  });
});
