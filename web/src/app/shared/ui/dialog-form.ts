import { computed, inject, signal } from '@angular/core';
import { FormErrors } from '../format/validation';
import { SuccessNotifications } from './success-notifications';
import { retryAdvice } from '../../core/data/connection';

/**
 * State for an add/edit dialog: the form as typed text, field errors and the save state.
 * Pages own one per dialog and bind it to `app-edit-dialog`.
 */
export class DialogForm<F extends object> {
  private readonly notifications = inject(SuccessNotifications);

  constructor(private readonly entity: string) {}

  readonly open = signal(false);
  /** Id of the row being edited, or null when adding. */
  readonly editingId = signal<string | null>(null);
  readonly form = signal<F>({} as F);
  readonly errors = signal<FormErrors<F>>({});
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  private readonly opened = signal<F>({} as F);
  /** True when a field differs from when the dialog opened; bind it to `[dirty]`. */
  readonly dirty = computed(() => {
    const before = this.opened();
    const now = this.form();
    const keys = new Set([...Object.keys(before), ...Object.keys(now)]) as Set<keyof F>;
    return [...keys].some((key) => !Object.is(before[key], now[key]));
  });
  readonly isEdit = computed(() => this.editingId() !== null);

  show(form: F, editingId: string | null = null): void {
    this.form.set(form);
    this.opened.set(form);
    this.editingId.set(editingId);
    this.errors.set({});
    this.error.set(null);
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
  }

  set<K extends keyof F>(key: K, value: F[K]): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  /**
   * Validates, then runs the write. Closes the dialog on success; otherwise shows field
   * errors or the write's message.
   */
  async submit<V>(
    validate: (form: F) => { errors: FormErrors<F>; value: V | null },
    write: (value: V, id: string | null) => Promise<string | null>,
  ): Promise<void> {
    const { errors, value } = validate(this.form());
    this.errors.set(errors);
    if (value === null) return;
    const id = this.editingId();
    await this.run(`${this.entity} saved`, () => write(value, id));
  }

  async remove(write: () => Promise<string | null>): Promise<void> {
    await this.run(`${this.entity} deleted`, write);
  }

  /**
   * Runs a write with busy/error state and closes on success. `success` may be a function when
   * the toast depends on what the write did (it is read after the write succeeds). With `undo`,
   * the toast offers Undo.
   */
  async run(
    success: string | (() => string),
    write: () => Promise<string | null>,
    undo?: () => Promise<string | null>,
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const error = await write();
      if (error) {
        this.error.set(error);
      } else {
        this.close();
        const text = typeof success === 'function' ? success() : success;
        if (undo) this.notifications.show(text, undo);
        else this.notifications.show(text);
      }
    } catch {
      this.error.set(`Could not complete the change. ${retryAdvice()}`);
    } finally {
      this.busy.set(false);
    }
  }
}
