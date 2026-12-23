import { TestBed } from '@angular/core/testing';
import { DialogForm } from './dialog-form';
import { SuccessNotifications } from './success-notifications';

function setup() {
  const show = vi.fn();
  TestBed.configureTestingModule({
    providers: [{ provide: SuccessNotifications, useValue: { show } }],
  });
  const form = TestBed.runInInjectionContext(() => new DialogForm<{ name: string }>('Thing'));
  form.show({ name: 'x' });
  return { form, show };
}

describe('DialogForm.run', () => {
  it('closes and shows the success toast after a write', async () => {
    const { form, show } = setup();
    await form.run('Saved', () => Promise.resolve(null));
    expect(form.open()).toBe(false);
    expect(show).toHaveBeenCalledWith('Saved');
  });

  it('reads a toast message that depends on the write after it succeeds', async () => {
    const { form, show } = setup();
    let summary = 'Imported';
    await form.run(
      () => summary,
      () => {
        summary = 'Imported 3 holdings into Me.';
        return Promise.resolve(null);
      },
    );
    expect(show).toHaveBeenCalledWith('Imported 3 holdings into Me.');
  });

  it('stays open with the error and no toast when the write fails', async () => {
    const { form, show } = setup();
    const summary = vi.fn(() => 'never');
    await form.run(summary, () => Promise.resolve('Duplicate'));
    expect(form.open()).toBe(true);
    expect(form.error()).toBe('Duplicate');
    expect(summary).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });
});

describe('DialogForm.dirty', () => {
  it('is true only while a field differs from when the dialog opened', () => {
    const { form } = setup();
    expect(form.dirty()).toBe(false);
    form.set('name', 'y');
    expect(form.dirty()).toBe(true);
    form.set('name', 'x');
    expect(form.dirty()).toBe(false);
  });

  it('starts clean again when the dialog reopens', () => {
    const { form } = setup();
    form.set('name', 'y');
    form.show({ name: 'z' }, 'id');
    expect(form.dirty()).toBe(false);
  });
});
