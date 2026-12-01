import { matchSuggestions } from './suggest';

describe('matchSuggestions', () => {
  const known = ['SAMPLEBANK', 'EXAMPLEBANK', 'SAMPLEIN', 'OTHERIN'];

  it('lists values starting with the query first, then those containing it', () => {
    expect(matchSuggestions(known, ' i')).toEqual(['SAMPLEIN', 'OTHERIN']);
    expect(matchSuggestions(known, 'bank')).toEqual(['SAMPLEBANK', 'EXAMPLEBANK']);
  });

  it('ignores case, and lists everything for an empty query', () => {
    expect(matchSuggestions(['Acme Ltd', 'Beta Corp'], 'CORP')).toEqual(['Beta Corp']);
    expect(matchSuggestions(known, '  ')).toEqual(known);
  });
});
