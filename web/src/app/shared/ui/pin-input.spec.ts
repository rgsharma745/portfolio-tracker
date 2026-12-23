import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PinInput } from './pin-input';

describe('PinInput', () => {
  let fixture: ComponentFixture<PinInput>;
  let field: HTMLInputElement;
  const completed = vi.fn();

  beforeEach(async () => {
    completed.mockClear();
    fixture = TestBed.createComponent(PinInput);
    fixture.componentRef.setInput('inputId', 'pin');
    fixture.componentRef.setInput('length', 6);
    fixture.componentInstance.completed.subscribe(completed);
    await fixture.whenStable();
    field = fixture.nativeElement.querySelector('input');
  });

  async function type(text: string): Promise<void> {
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }
  const count = (selector: string) => fixture.nativeElement.querySelectorAll(selector).length;

  it('shows a box per digit and fills them without showing the digits', async () => {
    expect(count('.box')).toBe(6);
    await type('123');
    expect(count('.dot')).toBe(3);
    expect(fixture.nativeElement.textContent).not.toContain('1');
    expect(completed).not.toHaveBeenCalled();
  });

  it('shows visible email digits and expands for longer codes', async () => {
    fixture.componentRef.setInput('oneTimeCode', true);
    fixture.componentRef.setInput('length', 8);
    await fixture.whenStable();
    expect(field.type).toBe('text');
    expect(field.autocomplete).toBe('one-time-code');
    expect(count('.box')).toBe(8);
    await type('012345');
    expect(count('.dot')).toBe(0);
    const boxes = (fixture.nativeElement as HTMLElement).querySelectorAll('.box');
    expect(Array.from(boxes, (box) => box.textContent.trim())).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '',
      '',
    ]);
    await type('0123456789');
    expect(count('.box')).toBe(10);
    expect(field.value).toBe('0123456789');
    await type('');
    expect(count('.box')).toBe(8);
  });

  it('keeps digits only and reports completion once', async () => {
    await type('12a');
    expect(field.value).toBe('12');
    await type('12-34 567');
    expect(fixture.componentInstance.value()).toBe('123456');
    await type('123456x');
    expect(completed).toHaveBeenCalledTimes(1);
  });

  it('continues a partial PIN on click, and selects a full one to retype', async () => {
    await type('123');
    field.setSelectionRange(0, 0);
    field.click();
    expect([field.selectionStart, field.selectionEnd]).toEqual([3, 3]);
    await type('123456');
    field.click();
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 6]);
  });

  it('empties the boxes when the value is cleared', async () => {
    await type('123456');
    fixture.componentInstance.value.set('');
    await fixture.whenStable();
    expect(field.value).toBe('');
    expect(count('.dot')).toBe(0);
  });
});
