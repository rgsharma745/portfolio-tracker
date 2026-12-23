import { TestBed } from '@angular/core/testing';
import { ImportCheck, choicesForPick, importPicks, withImportChoice } from './import-check';

describe('ImportCheck', () => {
  it('names the row and reports a changed tick', async () => {
    const fixture = TestBed.createComponent(ImportCheck);
    fixture.componentRef.setInput('name', 'SMPL');
    fixture.componentRef.setInput('included', true);
    await fixture.whenStable();
    const chosen: boolean[] = [];
    fixture.componentInstance.includedChange.subscribe((value) => chosen.push(value));
    const input = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    expect(input.labels?.[0].textContent?.trim()).toBe('Import SMPL');
    expect(input.checked).toBe(true);
    input.click();
    expect(chosen).toEqual([false]);
  });
});

describe('withImportChoice', () => {
  it('keeps only choices that differ from the default', () => {
    const left = withImportChoice(new Map<number, boolean>(), 1, false, true);
    expect([...left]).toEqual([[1, false]]);
    expect(withImportChoice(left, 1, true, true).size).toBe(0);
    expect([...left]).toEqual([[1, false]]);
  });
});

describe('importPicks', () => {
  const labels = (matched: (boolean | null)[]) => importPicks(matched).map((o) => o.label);

  it('offers a group only when it is part of the file', () => {
    expect(labels([false, true, false])).toEqual([
      'Select all',
      'New (2)',
      'Saved (1)',
      'Clear all',
    ]);
    expect(labels([false, false])).toEqual(['Select all', 'Clear all']);
    expect(labels([null, null])).toEqual(['Select all', 'Clear all']);
  });
});

describe('choicesForPick', () => {
  const rows = [
    { key: 0, saved: false },
    { key: 1, saved: true },
    { key: 2, saved: null },
  ];

  it.each([
    ['all', [[1, true]]],
    ['new', [[2, false]]],
    [
      'matched',
      [
        [0, false],
        [1, true],
        [2, false],
      ],
    ],
    [
      'none',
      [
        [0, false],
        [2, false],
      ],
    ],
  ] as const)('%s keeps only what differs from the default ticks', (pick, expected) => {
    expect([...choicesForPick(pick, rows)]).toEqual(expected);
  });
});
