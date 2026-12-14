import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { TagModule } from '@openng/optimus-ui/tag';
import { savingsTotal } from '../../core/calc/savings';
import { HoldingsService, SavingsAccount } from '../../core/data/holdings.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { StatCard } from '../../shared/ui/stat-card';
import {
  BANK_NAME_MAX,
  SavingsForm,
  emptySavingsForm,
  savingsFormFrom,
  validateSavingsForm,
} from './savings-form';

interface SavingsRow {
  account: SavingsAccount;
  portfolio: string;
}

/** Savings: total and accounts by balance, with one dialog for editing or deleting an account. */
@Component({
  selector: 'app-savings-page',
  imports: [
    DatePipe,
    FormsModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    TagModule,
    EditDialog,
    EmptyState,
    ErrorState,
    ListSkeleton,
    MoneyPipe,
    StatCard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './savings-page.html',
  styleUrl: './savings-page.scss',
})
export class SavingsPage {
  protected readonly holdings = inject(HoldingsService);
  protected readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);
  protected readonly bankMax = BANK_NAME_MAX;

  protected readonly dialog = new DialogForm<SavingsForm>('Savings account');
  protected readonly showPortfolio = computed(() => this.portfolios.scopeIds().length > 1);
  protected readonly total = computed(() =>
    savingsTotal(this.holdings.savings(), this.portfolios.scopeIds()),
  );
  protected readonly rows = computed<SavingsRow[]>(() => {
    const names = new Map(this.portfolios.portfolios().map((p) => [p.id, p.name]));
    const ids = new Set(this.portfolios.scopeIds());
    return this.holdings
      .savings()
      .filter((a) => ids.has(a.portfolio_id))
      .sort((a, b) => b.balance - a.balance)
      .map((account) => ({
        account,
        portfolio: names.get(account.portfolio_id) ?? '',
      }));
  });

  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );

  protected add(): void {
    this.dialog.show(
      emptySavingsForm(this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? ''),
    );
  }

  protected edit(account: SavingsAccount): void {
    this.dialog.show(savingsFormFrom(account), account.id);
  }

  protected save(): void {
    void this.dialog.submit(validateSavingsForm, (value, id) =>
      this.holdings.saveSavings(value, id ?? undefined),
    );
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.holdings.remove('savings_accounts', id));
  }
}
