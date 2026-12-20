import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Dialog } from '@openng/optimus-ui/dialog';
import { DomHandler } from '@openng/optimus-ui/dom';
import { EditDialog } from './edit-dialog';

@Component({
  imports: [EditDialog],
  template: `
    <app-edit-dialog header="Add fund" [visible]="true">
      <input aria-label="Portfolio" />
      <input aria-label="Units" aria-invalid="true" />
    </app-edit-dialog>
  `,
})
class Host {}

describe('EditDialog opening focus', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sets initial focus but preserves validation focus when opening finishes late', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    const dialog: Dialog = fixture.debugElement.query(By.directive(Dialog)).componentInstance;
    const [portfolio, units] = (fixture.nativeElement as HTMLElement).querySelectorAll('input');
    // jsdom has no layout for the visibility check used by Optimus.
    vi.spyOn(DomHandler, 'getFirstFocusableElement').mockReturnValue(portfolio);
    expect(dialog.focusOnShow).toBe(false);
    dialog.onShow.emit({});
    expect(document.activeElement).toBe(portfolio);

    units.focus();
    dialog.onShow.emit({});
    expect(document.activeElement).toBe(units);
  });
});
