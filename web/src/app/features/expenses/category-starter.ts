import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CheckboxModule } from '@openng/optimus-ui/checkbox';
import { EntryKind } from '../../core/calc/expenses';
import { ExpensesService } from '../../core/data/expenses.service';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { STARTER_CATEGORIES } from './expense-forms';

interface StarterForm {
  picked: readonly string[];
}

/** First visit: a ticked list of common categories to create in one go. */
@Component({
  selector: 'app-category-starter',
  imports: [CheckboxModule, EditDialog, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-edit-dialog
      [visible]="dialog.open()"
      header="Choose categories"
      [busy]="dialog.busy()"
      [dirty]="dialog.dirty()"
      [error]="dialog.error()"
      [saveLabel]="saveLabel()"
      (save)="save()"
      (closed)="dialog.close()"
    >
      <p class="field-help">
        Untick what you do not need. You can rename, add and remove categories later.
      </p>
      @for (group of groups; track group.kind) {
        <fieldset>
          <legend class="field-label">{{ group.label }}</legend>
          @for (name of group.names; track name) {
            <div class="choice">
              <p-checkbox
                [binary]="true"
                [inputId]="'starter-' + name"
                [ngModel]="isPicked(name)"
                (ngModelChange)="toggle(name, $event)"
                [ngModelOptions]="{ standalone: true }"
              />
              <label [for]="'starter-' + name">{{ name }}</label>
            </div>
          }
        </fieldset>
      }
      @if (dialog.errors().picked; as e) {
        <p class="field-error">{{ e }}</p>
      }
    </app-edit-dialog>
  `,
  styles: `
    fieldset {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 11rem), 1fr));
      column-gap: 1rem;
      margin: 0;
      padding: 0;
      border: 0;
      min-inline-size: 0;
    }
    legend {
      padding: 0;
    }
    .choice {
      display: flex;
      align-items: center;
      gap: 0.625rem;
      min-block-size: 2.75rem;
    }
    label {
      flex: 1;
      align-content: center;
      min-block-size: 2.75rem;
    }
  `,
})
export class CategoryStarter {
  private readonly expenses = inject(ExpensesService);

  protected readonly dialog = new DialogForm<StarterForm>('Categories');
  protected readonly groups = [
    { kind: 'expense' as const, label: 'Expenses', names: namesOf('expense') },
    { kind: 'income' as const, label: 'Income', names: namesOf('income') },
  ];
  protected readonly saveLabel = computed(() => {
    const count = this.dialog.form().picked?.length ?? 0;
    return count === 1 ? 'Add 1 category' : `Add ${count} categories`;
  });

  show(): void {
    this.dialog.show({ picked: STARTER_CATEGORIES.map((c) => c.name) });
  }

  protected isPicked(name: string): boolean {
    return this.dialog.form().picked?.includes(name) ?? false;
  }

  protected toggle(name: string, on: boolean): void {
    const others = this.dialog.form().picked.filter((picked) => picked !== name);
    this.dialog.set('picked', on ? [...others, name] : others);
  }

  protected save(): void {
    void this.dialog.submit(
      ({ picked }) => {
        const value = STARTER_CATEGORIES.filter((c) => picked.includes(c.name));
        return value.length
          ? { errors: {}, value }
          : { errors: { picked: 'Tick at least one category.' }, value: null };
      },
      (value) => this.expenses.createCategories(value.map((c) => ({ ...c, is_active: true }))),
    );
  }
}

function namesOf(kind: EntryKind): string[] {
  return STARTER_CATEGORIES.filter((c) => c.kind === kind).map((c) => c.name);
}
