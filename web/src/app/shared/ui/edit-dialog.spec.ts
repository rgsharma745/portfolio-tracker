import { Component, signal } from '@angular/core';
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
    // jsdom has no layout for the visibility check used by Optimus.
    vi.spyOn(DomHandler, 'isVisible').mockReturnValue(true);
    fixture.detectChanges();
    await fixture.whenStable();
    const dialog: Dialog = fixture.debugElement.query(By.directive(Dialog)).componentInstance;
    const [portfolio, units] = (fixture.nativeElement as HTMLElement).querySelectorAll('input');
    expect(dialog.focusOnShow).toBe(false);
    await vi.waitFor(() => expect(document.activeElement).toBe(portfolio));

    units.focus();
    dialog.onShow.emit({});
    expect(document.activeElement).toBe(units);
  });

  it('leaves the focus on a field chosen while the dialog opens', async () => {
    const fixture = TestBed.createComponent(Host);
    vi.spyOn(DomHandler, 'isVisible').mockReturnValue(true);
    fixture.detectChanges();
    const [portfolio, units] = (fixture.nativeElement as HTMLElement).querySelectorAll('input');
    const stolen = vi.fn();
    portfolio.addEventListener('focus', stolen);
    units.focus();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(stolen).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(units);
  });
});

@Component({
  imports: [EditDialog],
  template: `
    <app-edit-dialog
      header="Add fund"
      [visible]="visible()"
      [dirty]="dirty()"
      (closed)="visible.set(false)"
    >
      <input aria-label="Units" />
    </app-edit-dialog>
  `,
})
class GuardedHost {
  readonly visible = signal(true);
  readonly dirty = signal(true);
}

describe('EditDialog with unsaved changes', () => {
  async function open(dirty: boolean) {
    const fixture = TestBed.createComponent(GuardedHost);
    fixture.componentInstance.dirty.set(dirty);
    fixture.detectChanges();
    await fixture.whenStable();
    const button = (name: string) =>
      [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
    const press = async (action: () => void) => {
      action();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    return { fixture, host: fixture.componentInstance, button, press };
  }

  const escape = () =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

  it('closes at once when nothing changed', async () => {
    const { host, button, press } = await open(false);
    await press(() => button('Cancel')?.click());
    expect(host.visible()).toBe(false);
  });

  it('asks before discarding, and keeps the form on Keep editing', async () => {
    const { host, button, press } = await open(true);
    await press(() => button('Cancel')?.click());
    expect(host.visible()).toBe(true);
    await press(() => button('Keep editing')?.click());
    expect(button('Discard')).toBeUndefined();
    expect(button('Save')).toBeDefined();

    await press(() => button('Cancel')?.click());
    await press(() => button('Discard')?.click());
    expect(host.visible()).toBe(false);
  });

  it('stays open when the dialog closes itself, and Escape then returns to the form', async () => {
    const { fixture, host, button, press } = await open(true);
    const dialog: Dialog = fixture.debugElement.query(By.directive(Dialog)).componentInstance;
    await press(() => dialog.close(new Event('click', { cancelable: true })));
    expect(dialog.visible).toBe(true);
    expect(button('Discard')).toBeDefined();
    await press(escape);
    expect(host.visible()).toBe(true);
    expect(button('Discard')).toBeUndefined();
  });
});
