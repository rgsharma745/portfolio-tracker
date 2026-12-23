import { TestBed } from '@angular/core/testing';
import { ImportChoice } from './import-choice';

describe('ImportChoice', () => {
  async function setup(matched: boolean) {
    const fixture = TestBed.createComponent(ImportChoice);
    fixture.componentRef.setInput('name', 'SMPL');
    fixture.componentRef.setInput('matched', matched);
    fixture.componentRef.setInput('included', false);
    await fixture.whenStable();
    const chosen: boolean[] = [];
    fixture.componentInstance.includedChange.subscribe((value) => chosen.push(value));
    return { element: fixture.nativeElement as HTMLElement, chosen };
  }

  it('offers no choice for a new row', async () => {
    const { element } = await setup(false);
    expect(element.textContent?.trim()).toBe('New');
    expect(element.querySelector('[aria-pressed]')).toBeNull();
  });

  it('lets a matching row be imported again', async () => {
    const { element, chosen } = await setup(true);
    expect(element.textContent).toContain('Already saved');
    const buttons = [...element.querySelectorAll<HTMLElement>('[aria-pressed]')];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Skip', 'Import again']);
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    buttons[1].click();
    expect(chosen).toEqual([true]);
  });
});
