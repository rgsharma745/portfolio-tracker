import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from '@openng/optimus-ui/select';

export interface AccountOption {
  label: string;
  value: string;
}

/** Shared account filter bar with projected action buttons for account-scoped ledgers. */
@Component({
  selector: 'app-account-scope-bar',
  imports: [FormsModule, SelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="app-card account-scope">
      <search class="field" [attr.aria-label]="ariaLabel()">
        <span [id]="labelId()" class="field-label">Account</span>
        <p-select
          [ariaLabelledBy]="labelId()"
          [options]="options()"
          [filter]="searchable()"
          ariaFilterLabel="Search Account options"
          filterPlaceholder="Search options"
          emptyFilterMessage="No matching options"
          [resetFilterOnHide]="true"
          optionLabel="label"
          optionValue="value"
          [ngModel]="value()"
          (ngModelChange)="valueChange.emit($event)"
          appendTo="body"
        />
      </search>
      <div class="head-actions">
        <ng-content />
      </div>
    </div>
  `,
})
export class AccountScopeBar {
  readonly searchable = input(false);
  readonly ariaLabel = input.required<string>();
  readonly labelId = input.required<string>();
  readonly options = input.required<AccountOption[]>();
  readonly value = input.required<string>();
  readonly valueChange = output<string>();
}
