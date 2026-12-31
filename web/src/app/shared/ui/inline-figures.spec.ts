import { splitFigures } from './inline-figures';

describe('splitFigures', () => {
  it.each([
    ['Bought 12 units at ₹1,234.50', ['Bought ', '12', ' units at ', '₹1,234.50', '']],
    ['-₹5.2L (-3.4%) today', ['', '-₹5.2L', ' (', '-3.4%', ') today']],
    ['$20 · 1 share held', ['', '$20', ' · ', '1', ' share held']],
    ['1,500', ['', '1,500', '']],
    ['Hidden ••••', ['Hidden ', '••••', '']],
    ['Due 5 Jan 2027, 3 days left', ['Due 5 Jan 2027, 3 days left']],
    ['', ['']],
  ])('splits %j', (text, parts) => {
    expect(splitFigures(text)).toEqual(parts);
  });
});
