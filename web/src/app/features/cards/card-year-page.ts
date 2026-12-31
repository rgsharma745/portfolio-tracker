import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { statementYear } from '../../core/calc/cards';
import { localIsoDate } from '../../core/calc/common';
import { CardsService } from '../../core/data/cards.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatMonth } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { ErrorState } from '../../shared/ui/error-state';
import { listFilter, ListFilters } from '../../shared/ui/list-filters';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { PeriodNav } from '../../shared/ui/period-nav';
import { StatCard } from '../../shared/ui/stat-card';
import { CardViews } from './card-views';

type MonthRow = ReturnType<typeof statementYear>['months'][number];

@Component({
  selector: 'app-card-year-page',
  imports: [
    CardViews,
    CardTemplate,
    CellTemplate,
    DataTable,
    ErrorState,
    ListFilters,
    ListSkeleton,
    MoneyPipe,
    PeriodNav,
    StatCard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './card-year-page.html',
  styleUrl: './cards-page.scss',
})
export class CardYearPage {
  protected readonly service = inject(CardsService);
  protected readonly bp = inject(BreakpointService);
  private readonly portfolios = inject(PortfolioService);
  private readonly router = inject(Router);
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap, { requireSync: true });
  private readonly today = localIsoDate();
  protected readonly year = computed(() => {
    const year = this.query().get('year');
    return year && /^[1-9]\d{3}$/.test(year) ? Number(year) : Number(this.today.slice(0, 4));
  });
  protected readonly returnMonth = computed(() => {
    const from = this.query().get('from');
    const month = from && /^(0[1-9]|1[0-2])$/.test(from) ? from : this.today.slice(5, 7);
    return `${this.year()}-${month}-01`;
  });
  private readonly cards = computed(() =>
    this.service.cards().filter((c) => this.portfolios.scopeIds().includes(c.portfolio_id)),
  );
  private readonly cardId = signal('');
  protected readonly selected = computed(() => this.cards().find((c) => c.id === this.cardId()));
  protected readonly filters = computed(() => {
    const names = new Map(this.portfolios.portfolios().map((p) => [p.id, p.name]));
    const options = this.cards().map((c) => ({
      label:
        this.portfolios.scopeIds().length > 1 ? c.name + ' · ' + names.get(c.portfolio_id) : c.name,
      value: c.id,
    }));
    return [
      listFilter(
        'Card',
        [{ label: 'All cards', value: '' }, ...options],
        this.selected()?.id ?? '',
        (id) => this.cardId.set(id),
      ),
    ];
  });
  protected readonly report = computed(() => {
    const card = this.selected();
    const bills = this.service
      .bills()
      .filter((b) =>
        card ? b.card_id === card.id : this.portfolios.scopeIds().includes(b.portfolio_id),
      );
    return statementYear(bills, this.year());
  });
  protected readonly sort = signal<Sort>({ key: 'month', order: 1 });
  protected readonly rows = computed(() =>
    sortRows(this.report().months, this.sort()).map((row) => ({
      ...row,
      label: formatMonth(row.month).split(' ')[0],
    })),
  );
  protected readonly columns: Column<MonthRow>[] = [
    { key: 'month', header: 'Month' },
    { key: 'count', header: 'Bills', alignEnd: true },
    { key: 'awaiting', header: 'Awaiting statement', alignEnd: true },
    { key: 'billed', header: 'Billed', type: 'money' },
    { key: 'paid', header: 'Paid', type: 'money' },
    { key: 'pending', header: 'Pending', type: 'money' },
  ];
  protected showYear(year: number): void {
    void this.router.navigate([], { queryParams: { year }, queryParamsHandling: 'merge' });
  }
  protected openMonth(month: string): void {
    void this.router.navigate(['/cards'], { queryParams: { month } });
  }
}
