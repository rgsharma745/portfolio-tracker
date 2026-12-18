import { ActionMenu } from '../../shared/ui/action-menu';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { TagModule } from '@openng/optimus-ui/tag';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { SavingsHistory } from './savings-history';
import { amountsHidden } from '../../shared/format/privacy';
import { Sort, sortRows } from '../../shared/format/sort';
import { ListFilters } from '../../shared/ui/list-filters';
import { savingsSummary } from '../../core/calc/savings';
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

/** Savings: total and accounts by balance, with one dialog for editing or deleting an account. */
@Component({
  selector: 'app-savings-page',
  imports: [
    ActionMenu,
    DatePipe,
    FormsModule,
    TabsModule,
    ListFilters,
    SavingsHistory,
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
  protected readonly hidden = amountsHidden;
  protected readonly tab = signal<string | number | undefined>('accounts');
  protected readonly sort = signal<Sort>({ key: 'balance', order: -1 });
  protected readonly sorts = [
    { label: 'Balance', value: 'balance' },
    { label: 'Account', value: 'bank' },
    { label: 'Last updated', value: 'updated' },
  ];
  protected readonly summary = computed(() =>
    savingsSummary(this.holdings.savings(), this.portfolios.scopeIds()),
  );
  protected readonly accounts = computed(() => {
    const names = new Map(this.portfolios.portfolios().map((p) => [p.id, p.name]));
    const shares = new Map(this.summary().accounts.map((a) => [a.id, a.share]));
    const series = [3, 1, 5, 4, 2, 9, 7, 6, 8, 10, 11];
    return this.holdings
      .savings()
      .filter((a) => shares.has(a.id))
      .map((account, index) => ({
        account,
        bank: account.bank,
        balance: account.balance,
        updated: Date.parse(account.updated_at),
        portfolio: names.get(account.portfolio_id) ?? '',
        colour: 'var(--app-series-' + series[index % series.length] + ')',
        share: shares.get(account.id) ?? 0,
      }));
  });
  protected readonly rows = computed(() => sortRows(this.accounts(), this.sort()));
  protected readonly split = computed(() => this.accounts().filter((a) => a.share > 0));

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
