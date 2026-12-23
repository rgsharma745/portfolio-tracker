import { TestBed } from '@angular/core/testing';
import { ImportCheck, withImportChoice } from './import-check';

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
