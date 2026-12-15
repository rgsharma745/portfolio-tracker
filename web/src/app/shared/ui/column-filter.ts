import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { PopoverModule } from '@openng/optimus-ui/popover';

/** Single-choice column filter. The first option clears the filter. */
@Component({
  selector: 'app-column-filter',
  imports: [PopoverModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #trigger
      type="button"
      class="trigger"
      [class.active]="active()"
      aria-haspopup="dialog"
      [attr.aria-label]="'Filter by ' + label() + ', ' + selected()?.label"
      [attr.aria-expanded]="panel.overlayVisible"
      (click)="panel.toggle($event)"
    >
      <i [class]="active() ? 'pi pi-filter-fill' : 'pi pi-filter'" aria-hidden="true"></i>
      <span [class.visually-hidden]="!active() && !showLabel()">{{ selected()?.label }}</span>
    </button>
    <p-popover
      #panel
      [ariaLabel]="label()"
      appendTo="body"
      (onShow)="focusSelection(list)"
      (onHide)="trigger.focus({ preventScroll: true })"
    >
      <strong>{{ label() }}</strong>
      <div #list class="choices">
        @for (option of options(); track option.value) {
          <button
            type="button"
            [attr.aria-pressed]="option.value === value()"
            (click)="valueChange.emit(option.value); panel.hide()"
          >
            {{ option.label }}
            @if (option.value === value()) {
              <i class="pi pi-check" aria-hidden="true"></i>
            }
          </button>
        }
      </div>
    </p-popover>
  `,
  styles: `
    button {
      display: flex;
      align-items: center;
      gap: 6px;
      border: 0;
      background: transparent;
      border-radius: var(--app-radius-control);
      color: inherit;
      font: inherit;
      cursor: pointer;
      padding: 0 8px;
      min-block-size: 44px;
    }
    button:hover,
    button[aria-pressed='true'],
    .active {
      background: var(--app-bg-soft);
      color: inherit;
    }
    button:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: -2px;
    }
    .choices {
      max-block-size: min(45dvh, 20rem);
      overflow: auto;
      margin-block-start: 6px;
    }
    .choices button {
      inline-size: 100%;
      justify-content: space-between;
    }
    .trigger {
      display: inline-flex;
      vertical-align: middle;
      min-inline-size: 44px;
      justify-content: center;
      font-size: 0.8125rem;
      max-inline-size: 100%;
    }
    .trigger span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    @media (min-width: 1024px) {
      .trigger {
        min-block-size: 32px;
        min-inline-size: 32px;
        margin-inline-start: 4px;
      }
    }
  `,
})
export class ColumnFilter<T extends string | number> {
  protected focusSelection(list: HTMLElement): void {
    list.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus();
  }
  readonly label = input.required<string>();
  readonly options = input.required<readonly { label: string; value: T }[]>();
  readonly value = input.required<T>();
  readonly showLabel = input(false);
  readonly valueChange = output<T>();
  protected readonly selected = computed(() =>
    this.options().find((option) => option.value === this.value()),
  );
  protected readonly active = computed(() => this.options()[0]?.value !== this.value());
}
