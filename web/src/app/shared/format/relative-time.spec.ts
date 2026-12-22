import { formatFullTime, formatRecentTime } from './relative-time';

describe('formatRecentTime', () => {
  const now = new Date(2026, 11, 22, 15, 30);
  const at = (y: number, m: number, d: number, h: number, min: number) =>
    new Date(y, m, d, h, min).toISOString();

  it('says Today for the same local day', () => {
    expect(formatRecentTime(at(2026, 11, 22, 11, 4), now)).toBe('Today, 11:04 AM');
  });

  it('says Yesterday for the day before, also across a month', () => {
    expect(formatRecentTime(at(2026, 11, 21, 21, 12), now)).toBe('Yesterday, 9:12 PM');
    expect(formatRecentTime(at(2026, 10, 30, 9, 0), new Date(2026, 11, 1, 8))).toBe(
      'Yesterday, 9:00 AM',
    );
  });

  it('shows the day and month this year, and the year otherwise', () => {
    expect(formatRecentTime(at(2026, 11, 2, 11, 4), now)).toBe('2 Dec, 11:04 AM');
    expect(formatRecentTime(at(2025, 11, 2, 11, 4), now)).toBe('2 Dec 2025, 11:04 AM');
  });

  it('is empty for text that is not a time', () => {
    expect(formatRecentTime('not a date', now)).toBe('');
    expect(formatFullTime('not a date')).toBe('');
  });

  it('gives the full date for a tooltip', () => {
    expect(formatFullTime(at(2026, 11, 22, 11, 4))).toBe('Tuesday, 22 Dec 2026, 11:04 AM');
  });
});
