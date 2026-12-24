import { Valuation } from './common';
import { MfAllocationItem, MfGroup, mfAllocation, mfCategory } from './mf-category';

const NAME = 'Sample Fund - Direct Plan - Growth';

describe('mfCategory', () => {
  // Every heading in AMFI's NAV file, with old and new wordings of a category on one row.
  const HEADINGS: readonly [group: MfGroup, label: string, ...headings: string[]][] = [
    ['equity', 'Large Cap', 'Equity Scheme - Large Cap Fund', 'Equity Schemes - Large Cap Fund'],
    [
      'equity',
      'Large & Mid Cap',
      'Equity Scheme - Large & Mid Cap Fund',
      'Equity Schemes - Large & Mid Cap Fund',
    ],
    ['equity', 'Mid Cap', 'Equity Scheme - Mid Cap Fund', 'Equity Schemes - Mid Cap Fund'],
    ['equity', 'Small Cap', 'Equity Scheme - Small Cap Fund', 'Equity Schemes - Small Cap Fund'],
    ['equity', 'Multi Cap', 'Equity Scheme - Multi Cap Fund', 'Equity Schemes - Multi Cap Fund'],
    ['equity', 'Flexi Cap', 'Equity Scheme - Flexi Cap Fund', 'Equity Schemes - Flexi Cap Fund'],
    ['equity', 'Focused', 'Equity Scheme - Focused Fund', 'Equity Schemes - Focused Fund'],
    ['equity', 'Value', 'Equity Scheme - Value Fund', 'Equity Schemes - Value Fund'],
    ['equity', 'Contra', 'Equity Scheme - Contra Fund', 'Equity Schemes - Contra Fund'],
    [
      'equity',
      'Dividend Yield',
      'Equity Scheme - Dividend Yield Fund',
      'Equity Schemes - Dividend Yield Fund',
    ],
    [
      'equity',
      'Sectoral & Thematic',
      'Equity Scheme - Sectoral/ Thematic',
      'Equity Schemes - Sectoral Fund',
      'Equity Schemes - Thematic Fund',
    ],
    ['equity', 'ELSS', 'ELSS', 'Equity Scheme - ELSS', 'Equity Schemes - ELSS- Tax Saver Fund'],
    ['equity', 'Other Equity', 'Growth', 'Equity Schemes - Something New'],
    ['equity', 'Index Funds', 'Index Funds - Equity Funds'],
    ['equity', 'ETFs', 'Exchange Traded Funds (ETFs) - Equity ETF'],
    [
      'hybrid',
      'Aggressive Hybrid',
      'Hybrid Scheme - Aggressive Hybrid Fund',
      'Hybrid Schemes - Aggressive Hybrid Fund',
    ],
    [
      'hybrid',
      'Balanced Hybrid',
      'Hybrid Scheme - Balanced Hybrid Fund',
      'Hybrid Schemes - Balanced Hybrid Fund',
    ],
    [
      'hybrid',
      'Conservative Hybrid',
      'Hybrid Scheme - Conservative Hybrid Fund',
      'Hybrid Schemes - Conservative Hybrid Fund',
    ],
    [
      'hybrid',
      'Balanced Advantage',
      'Hybrid Scheme - Dynamic Asset Allocation or Balanced Advantage',
      'Hybrid Schemes - Balanced Advantage Fund/ Dynamic Asset Allocation',
    ],
    [
      'hybrid',
      'Multi Asset',
      'Hybrid Scheme - Multi Asset Allocation',
      'Hybrid Schemes - Multi Asset Allocation Fund',
    ],
    ['hybrid', 'Arbitrage', 'Hybrid Scheme - Arbitrage Fund', 'Hybrid Schemes - Arbitrage Fund'],
    [
      'hybrid',
      'Equity Savings',
      'Hybrid Scheme - Equity Savings',
      'Hybrid Schemes - Equity Savings Fund',
    ],
    ['hybrid', 'Other Hybrid', 'Hybrid Schemes - Something New'],
    ['hybrid', 'Index Funds', 'Index Funds - Hybrid Fund'],
    ['hybrid', 'ETFs', 'Exchange Traded Funds (ETFs) - Hybrid ETF'],
    [
      'debt',
      'Overnight',
      'Debt Scheme - Overnight Fund',
      'Income/Debt Oriented Schemes - Overnight Fund',
    ],
    ['debt', 'Liquid', 'Debt Scheme - Liquid Fund', 'Income/Debt Oriented Schemes - Liquid Fund'],
    [
      'debt',
      'Money Market',
      'Debt Scheme - Money Market Fund',
      'Income/Debt Oriented Schemes - Money Market Fund',
    ],
    ['debt', 'Low Duration', 'Debt Scheme - Low Duration Fund'],
    [
      'debt',
      'Ultra Short to Short Term',
      'Income/Debt Oriented Schemes - Ultra Short to Short Term Fund',
    ],
    [
      'debt',
      'Ultra Short Term',
      'Debt Scheme - Ultra Short Duration Fund',
      'Income/Debt Oriented Schemes - Ultra Short Term Fund',
    ],
    [
      'debt',
      'Short Term',
      'Debt Scheme - Short Duration Fund',
      'Income/Debt Oriented Schemes - Short Term Fund',
    ],
    [
      'debt',
      'Medium Term',
      'Debt Scheme - Medium Duration Fund',
      'Income/Debt Oriented Schemes - Medium Term Fund',
    ],
    [
      'debt',
      'Medium to Long Term',
      'Debt Scheme - Medium to Long Duration Fund',
      'Income/Debt Oriented Schemes - Medium to Long Term Fund',
    ],
    [
      'debt',
      'Long Term',
      'Debt Scheme - Long Duration Fund',
      'Income/Debt Oriented Schemes - Long Term Fund',
    ],
    [
      'debt',
      'Dynamic Bond',
      'Debt Scheme - Dynamic Bond',
      'Income/Debt Oriented Schemes - Dynamic Term Fund',
    ],
    [
      'debt',
      'Corporate Bond',
      'Debt Scheme - Corporate Bond Fund',
      'Income/Debt Oriented Schemes - Corporate Bond Fund',
    ],
    [
      'debt',
      'Credit Risk',
      'Debt Scheme - Credit Risk Fund',
      'Income/Debt Oriented Schemes - Credit Risk Fund',
    ],
    [
      'debt',
      'Banking & PSU',
      'Debt Scheme - Banking and PSU Fund',
      'Income/Debt Oriented Schemes - Banking and PSU Debt Fund',
    ],
    ['debt', 'Gilt', 'Gilt', 'Debt Scheme - Gilt Fund', 'Income/Debt Oriented Schemes - Gilt Fund'],
    ['debt', '10-Year Gilt', 'Income/Debt Oriented Schemes - 10-year Constant Maturity Gilt Fund'],
    ['debt', 'Floating Rate', 'Income/Debt Oriented Schemes - Floating Interest Rates Fund'],
    ['debt', 'Fixed Term', 'Income/Debt Oriented Schemes - Fixed Term Plan'],
    ['debt', 'Sectoral Debt', 'Income/Debt Oriented Schemes - Sectoral Fund'],
    ['debt', 'Infrastructure Debt', 'IDF'],
    ['debt', 'Other Debt', 'Income', 'Income/Debt Oriented Schemes - Other Debt Scheme'],
    ['debt', 'Index Funds', 'Index Funds - Debt Funds'],
    ['debt', 'ETFs', 'Exchange Traded Funds (ETFs) - Debt ETF'],
    ['metals', 'Gold', 'Other Scheme - Gold ETF', 'Exchange Traded Funds (ETFs) - Gold ETF'],
    ['metals', 'Silver', 'Exchange Traded Funds (ETFs) - Silver ETF'],
    ['overseas', 'ETFs', 'Exchange Traded Funds (ETFs) - ETFs investing overseas'],
    [
      'overseas',
      'Fund of Funds',
      'Other Scheme - FoF Overseas',
      'Overseas Fund of Funds - Fund of Funds investing overseas',
    ],
    [
      'other',
      'Fund of Funds',
      'Other Scheme - FoF Domestic',
      'Fund of Funds Scheme (Domestic) - Fund of Funds Scheme (Domestic)',
    ],
    [
      'other',
      'Retirement',
      'Solution Oriented Scheme - Retirement Fund',
      'Solution Oriented Schemes ** - Retirement Fund',
    ],
    [
      'other',
      "Children's",
      'Solution Oriented Scheme - Children’s Fund',
      "Children’s Fund - Childrens' Fund",
    ],
    ['other', 'Life Cycle', 'Life Cycle Funds - Life Cycle Fund with Maturity of 10 Years'],
    ['other', 'Index Funds', 'Other Scheme - Index Funds'],
    ['other', 'ETFs', 'Other Scheme - Other  ETFs', 'Exchange Traded Funds (ETFs) - Other ETF'],
    ['other', 'Other Funds', 'A Heading AMFI Has Not Used'],
  ];

  for (const [group, label, ...headings] of HEADINGS) {
    it.each(headings)(`puts "%s" in ${group}, ${label}`, (heading) => {
      expect(mfCategory(heading, NAME)).toEqual({ group, label });
    });
  }

  it.each([
    ['Other Scheme - Index Funds', 'Sample Nifty 50 Index Fund', 'equity', 'Index Funds'],
    ['Other Scheme - Index Funds', 'Sample Crisil IBX SDL Apr 2030', 'debt', 'Index Funds'],
    ['Other Scheme - Index Funds', 'Sample NASDAQ 100 Index Fund', 'overseas', 'Index Funds'],
    [
      'Other Scheme - Index Funds',
      'Sample Nifty LargeMidcap250 Plus 8-13yr G-Sec 70:30 Index Fund',
      'other',
      'Index Funds',
    ],
    ['Index Funds - Equity Funds', 'Sample Nifty REITs & Realty Index', 'other', 'Index Funds'],
    ['Other Scheme - Other  ETFs', 'Sample Nifty Bank ETF', 'equity', 'ETFs'],
    ['Other Scheme - Other  ETFs', 'Sample MSCI India ETF', 'equity', 'ETFs'],
    ['Other Scheme - Other  ETFs', 'Sample Nifty 1D Rate Liquid ETF', 'debt', 'ETFs'],
    ['Other Scheme - Other  ETFs', 'Sample Hang Seng ETF', 'overseas', 'ETFs'],
    ['Other Scheme - Other  ETFs', 'Sample Silver ETF', 'metals', 'Silver'],
    ['Exchange Traded Funds (ETFs) - Equity ETF', 'Sample Gold ETF', 'metals', 'Gold'],
    ['Other Scheme - FoF Domestic', 'Sample Gold Savings Fund', 'metals', 'Gold'],
    ['Other Scheme - FoF Domestic', 'Sample Gold and Silver FOF', 'metals', 'Gold & Silver'],
    ['Other Scheme - FoF Overseas', 'Sample World Gold Fund', 'overseas', 'Fund of Funds'],
    ['Equity Scheme - Sectoral/ Thematic', 'Sample US Equity Fund', 'overseas', 'Equity Funds'],
  ])('reads the name under "%s": %s', (heading, name, group, label) => {
    expect(mfCategory(heading, name)).toEqual({ group, label });
  });

  it.each([null, '', '  '])('leaves a fund without a category unclassified (%j)', (heading) => {
    expect(mfCategory(heading, 'Sample Nifty 50 Index Fund').group).toBe('unclassified');
  });
});

describe('mfAllocation', () => {
  const item = (
    schemeCode: string | null,
    category: string | null,
    value: number | null,
    invested: number,
    units = 1,
  ): MfAllocationItem => ({
    schemeCode,
    schemeName: `Sample ${schemeCode ?? 'Uncoded'} Fund`,
    category,
    units,
    valuation: { value, invested } as Valuation,
  });
  const FLEXI = 'Equity Scheme - Flexi Cap Fund';

  it('splits the value into groups and categories, largest first', () => {
    const { total, groups } = mfAllocation([
      item('1', 'Debt Scheme - Liquid Fund', 200, 190),
      item('2', FLEXI, 100, 80),
      item('3', 'Equity Schemes - Small Cap Fund', 400, 300),
      item('4', 'Equity Schemes - Flexi Cap Fund', 200, 220),
      item(null, null, 100, 100),
    ]);
    expect(total).toEqual({
      funds: 5,
      value: 1000,
      share: 100,
      invested: 890,
      pl: 110,
      plPercent: (110 / 890) * 100,
    });
    expect(groups.map((g) => [g.key, g.value, g.share, g.funds])).toEqual([
      ['equity', 700, 70, 3],
      ['debt', 200, 20, 1],
      ['unclassified', 100, 10, 1],
    ]);
    const [equity] = groups;
    expect(equity.categories.map((c) => [c.label, c.value, c.share, c.pl])).toEqual([
      ['Small Cap', 400, 40, 100],
      ['Flexi Cap', 300, 30, 0],
    ]);
    expect(equity.categories[1].items.map((fund) => fund.name)).toEqual([
      'Sample 4 Fund',
      'Sample 2 Fund',
    ]);
  });

  it('counts a fund held in two folios once, with both values', () => {
    const { total, groups } = mfAllocation([item('1', FLEXI, 100, 50), item('1', FLEXI, 300, 250)]);
    expect(total.funds).toBe(1);
    expect(groups[0].categories[0].items).toEqual([
      {
        name: 'Sample 1 Fund',
        funds: 1,
        value: 400,
        share: 100,
        invested: 300,
        pl: 100,
        plPercent: (100 / 300) * 100,
      },
    ]);
  });

  it('leaves out closed funds and funds without a NAV', () => {
    const { total, groups } = mfAllocation([
      item('1', FLEXI, 100, 50),
      item('2', FLEXI, 0, 0, 0),
      item('3', FLEXI, null, 500),
    ]);
    expect(total).toMatchObject({ funds: 1, value: 100, invested: 50 });
    expect(groups).toHaveLength(1);
  });

  it('is empty without funds, and has no share when the value is zero', () => {
    expect(mfAllocation([]).groups).toEqual([]);
    expect(mfAllocation([item('1', FLEXI, 0, 10)]).groups[0].share).toBe(0);
  });
});
