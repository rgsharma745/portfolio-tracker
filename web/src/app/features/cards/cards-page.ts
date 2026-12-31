import { ActivatedRoute } from '@angular/router';
import { CardViews } from './card-views';
import { CardMark } from './card-mark';
import { ActionMenu } from '../../shared/ui/action-menu';
import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { SelectModule } from '@openng/optimus-ui/select';
import { TagModule } from '@openng/optimus-ui/tag';
import { TextareaModule } from '@openng/optimus-ui/textarea';
import { ToggleSwitchModule } from '@openng/optimus-ui/toggleswitch';
import { localIsoDate } from '../../core/calc/common';
import {
  addMonths,
  billBalance,
  cardsSummary,
  earlierUnsettled,
  monthStart,
  statementTotals,
} from '../../core/calc/cards';
import { CardBill, CardsService, CreditCard } from '../../core/data/cards.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatMoney } from '../../shared/format/money';
import { formatDate, formatMonth } from '../../shared/format/number';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { DialogForm } from '../../shared/ui/dialog-form';
import { DateInput } from '../../shared/ui/date-input';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { editFromLink } from '../../shared/ui/edit-from-link';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { PeriodNav } from '../../shared/ui/period-nav';
import { StatCard } from '../../shared/ui/stat-card';
import { BillList } from './bill-list';
import { dueLabel } from '../../shared/format/due-label';
import { BillRow, buildBillRows } from './bill-rows';
import {
  BillForm,
  CARD_NAME_MAX,
  CardForm,
  NOTES_MAX,
  billFormFrom,
  cardFormFrom,
  emptyCardForm,
  validateBillForm,
  validateCardForm,
} from './card-forms';

/**
 * Credit cards, managed month by month: summary, earlier unpaid bills, this month's bills
 * with Mark paid, creating a month's bills, and managing the cards themselves.
 */
@Component({
  selector: 'app-cards-page',
  imports: [
    CardViews,
    CardMark,
    ActionMenu,
    DateInput,
    FormsModule,
    ButtonModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TagModule,
    TextareaModule,
    ToggleSwitchModule,
    BillList,
    EditDialog,
    EmptyState,
    ErrorState,
    ListSkeleton,
    PeriodNav,
    StatCard,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cards-page.html',
  styleUrl: './cards-page.scss',
})
export class CardsPage {
  private readonly notifications = inject(SuccessNotifications);
  protected readonly service = inject(CardsService);
  protected readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);
  protected readonly today = localIsoDate();
  protected readonly cardNameMax = CARD_NAME_MAX;
  protected readonly notesMax = NOTES_MAX;

  private readonly requestedMonth = inject(ActivatedRoute).snapshot.queryParamMap.get('month');
  protected readonly month = signal(
    this.requestedMonth && /^[1-9]\d{3}-(0[1-9]|1[0-2])-01$/.test(this.requestedMonth)
      ? this.requestedMonth
      : monthStart(this.today),
  );
  protected readonly isCurrentMonth = computed(() => this.month() === monthStart(this.today));
  protected readonly monthLabel = computed(() => formatMonth(this.month()));

  protected readonly cardDialog = new DialogForm<CardForm>('Credit card');
  protected readonly billDialog = new DialogForm<BillForm>('Card bill');
  protected readonly billInEdit = signal<CardBill | null>(null);
  /** Id of the bill being marked paid, for its button's busy state. */
  protected readonly paying = signal<string | null>(null);
  protected readonly creating = signal(false);
  protected readonly message = signal<{
    severity: 'warn' | 'error';
    text: string;
  } | null>(null);

  private readonly portfolioNames = computed(
    () => new Map(this.portfolios.portfolios().map((p) => [p.id, p.name])),
  );
  protected readonly showPortfolio = computed(() => this.portfolios.scopeIds().length > 1);
  private readonly scopeSet = computed(() => new Set(this.portfolios.scopeIds()));

  protected readonly cards = computed(() =>
    this.service.cards().filter((c) => this.scopeSet().has(c.portfolio_id)),
  );
  private readonly bills = computed(() =>
    this.service.bills().filter((b) => this.scopeSet().has(b.portfolio_id)),
  );
  protected readonly summary = computed(() =>
    cardsSummary(this.bills(), this.portfolios.scopeIds(), this.today),
  );
  private readonly monthBills = computed(() =>
    this.bills().filter((bill) => bill.statement_month === this.month()),
  );
  protected readonly monthRows = computed(() =>
    buildBillRows(this.monthBills(), this.portfolioNames(), this.today),
  );
  protected readonly monthTotals = computed(() => statementTotals(this.monthBills()));
  protected readonly earlierRows = computed(() =>
    buildBillRows(
      earlierUnsettled(this.bills(), this.month(), this.today),
      this.portfolioNames(),
      this.today,
    ),
  );
  /**
   * Active cards in scope that could get a bill for the selected month but have none yet.
   * Cards without a bill or due day are left out (the card list flags them).
   */
  protected readonly missingBills = computed(() => {
    const billed = new Set(this.monthRows().map((r) => r.bill.card_id));
    return this.cards().filter((c) => c.is_active && c.bill_day && c.due_day && !billed.has(c.id));
  });

  protected readonly nextDueText = computed(() => {
    const next = this.summary().nextDue;
    return next ? next.bill.card_name : 'All clear';
  });
  protected readonly nextDueLabel = computed(() =>
    (this.summary().nextDue?.daysLeft ?? 0) < 0 ? 'Overdue' : 'Next due',
  );
  protected readonly nextDueNote = computed(() => {
    const next = this.summary().nextDue;
    if (!next) return 'Nothing to pay';
    const { due_date } = next.bill;
    const due = `${dueLabel(due_date, this.today)} · ${formatDate(due_date)}`;
    return `${formatMoney(billBalance(next.bill))} · ${due}`;
  });

  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );

  protected date(value: string | null): string {
    return formatDate(value);
  }

  protected portfolioName(id: string): string {
    return this.portfolioNames().get(id) ?? '';
  }

  protected cardDays(card: CreditCard): string {
    if (!card.bill_day || !card.due_day) return 'Bill day or due day missing';
    return `Statement ${ordinal(card.bill_day)} · Due ${ordinal(card.due_day)}`;
  }

  protected shiftMonth(n: number): void {
    this.month.update((m) => addMonths(m, n));
    this.message.set(null);
  }

  protected goToThisMonth(): void {
    this.month.set(monthStart(this.today));
    this.message.set(null);
  }

  protected async createBills(): Promise<void> {
    if (this.creating()) return;
    this.creating.set(true);
    this.message.set(null);
    const month = this.month();
    const monthLabel = this.monthLabel();
    try {
      const { error, created, skipped } = await this.service.createBills(this.cards(), month);
      if (error) {
        this.message.set({ severity: 'error', text: error });
        return;
      }
      if (created) {
        this.notifications.show(
          `Created ${created} ${created === 1 ? 'bill' : 'bills'} for ${monthLabel}.`,
        );
      }
      if (skipped.length) {
        this.message.set({
          severity: 'warn',
          text: `Skipped ${skipped.join(', ')}: add the bill day and due day first.`,
        });
      }
    } catch {
      this.message.set({ severity: 'error', text: 'Could not create the bills. Try again.' });
    } finally {
      this.creating.set(false);
    }
  }

  protected async markPaid(row: BillRow): Promise<void> {
    if (this.paying()) return;
    this.paying.set(row.id);
    this.message.set(null);
    try {
      const { id, paid_amount, paid_on } = row.bill;
      const error = await this.service.markPaid(row.bill, this.today);
      if (error) this.message.set({ severity: 'error', text: error });
      else {
        this.notifications.show('Bill marked as paid', () =>
          this.service.updateBill(id, { paid_amount, paid_on }),
        );
      }
    } catch {
      this.message.set({ severity: 'error', text: 'Could not mark the bill as paid. Try again.' });
    } finally {
      this.paying.set(null);
    }
  }

  constructor() {
    editFromLink((id) => {
      const card = this.service.cards().find((c) => c.id === id);
      return card ? () => this.editCard(card) : null;
    });
  }

  protected editBill(row: BillRow): void {
    this.billInEdit.set(row.bill);
    this.billDialog.show(billFormFrom(row.bill), row.id);
  }

  protected billHeader(): string {
    const bill = this.billInEdit();
    return bill ? `${bill.card_name} · ${formatMonth(bill.statement_month)}` : 'Bill';
  }

  protected saveBill(): void {
    void this.billDialog.submit(validateBillForm, (value, id) =>
      this.service.updateBill(id as string, value),
    );
  }

  protected removeBill(): void {
    const id = this.billDialog.editingId();
    if (id) void this.billDialog.remove(() => this.service.removeBill(id));
  }

  protected addCard(): void {
    this.cardDialog.show(
      emptyCardForm(this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? ''),
    );
  }

  protected editCard(card: CreditCard): void {
    this.cardDialog.show(cardFormFrom(card), card.id);
  }

  protected saveCard(): void {
    void this.cardDialog.submit(validateCardForm, (value, id) =>
      this.service.saveCard(value, id ?? undefined),
    );
  }

  protected removeCard(): void {
    const id = this.cardDialog.editingId();
    if (id) void this.cardDialog.remove(() => this.service.removeCard(id));
  }
}

function ordinal(n: number): string {
  let suffix = 'th';
  if (n % 10 === 1 && n !== 11) {
    suffix = 'st';
  } else if (n % 10 === 2 && n !== 12) {
    suffix = 'nd';
  } else if (n % 10 === 3 && n !== 13) {
    suffix = 'rd';
  }
  return `${n}${suffix}`;
}
