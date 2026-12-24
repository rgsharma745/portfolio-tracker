import { splitSchemeName } from './scheme-name';

describe('splitSchemeName', () => {
  it.each([
    ['Sample Flexi Cap Fund - Direct Plan - Growth', 'Sample Flexi Cap Fund', 'Direct · Growth'],
    ['Sample Mid-Cap Fund Growth Direct Plan', 'Sample Mid-Cap Fund', 'Direct · Growth'],
    ['Sample Fund (Direct Growth)', 'Sample Fund', 'Direct · Growth'],
    ['SAMPLE FUND-REGULAR PLAN-GROWTH OPTION', 'SAMPLE FUND', 'Regular · Growth'],
    ['Sample Fund – Direct Plan / Growth', 'Sample Fund', 'Direct · Growth'],
    ['Sample Fund - Direct Plan - IDCW Payout', 'Sample Fund', 'Direct · IDCW · Payout'],
  ])('splits %s', (name, title, plan) => {
    expect(splitSchemeName(name)).toEqual({ title, plan });
  });

  it.each([
    'Sample Growth Fund',
    'Sample Equity Growth',
    'Sample Savings Plan',
    'Direct',
    'Sample Fund (Direct) 2',
    '',
  ])('keeps "%s" whole', (name) => {
    expect(splitSchemeName(name)).toEqual({ title: name, plan: null });
  });
});
