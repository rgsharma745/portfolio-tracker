import { ActionMenu } from '../../shared/ui/action-menu';
import { ListFilters, listFilter } from '../../shared/ui/list-filters';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { taxSummary } from '../../core/calc/espp';
import { equityTotals, unscheduledUnits } from '../../core/calc/equity';
import { localIsoDate } from '../../core/calc/common';
import { EquityService } from '../../core/data/equity.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { RefreshService } from '../../core/data/refresh.service';
import { formatDate, formatUnits } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  DetailTemplate,
} from '../../shared/ui/data-table';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { InlineFigures } from '../../shared/ui/inline-figures';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { StatCard } from '../../shared/ui/stat-card';
import { EntryDetails } from '../../shared/ui/entry-details';
import { EquityEditor } from './equity-editor';
import { editFromLink } from '../../shared/ui/edit-from-link';
import { EsppPanel, type EsppSection } from './espp-panel';
import { Draft, DraftKind, editDraft, newDraft } from './equity-form';
import {
  EquityRow,
  companyLabel,
  companyRow,
  eventRow,
  grantRow,
  saleRow,
  scheduleRow,
} from './equity-rows';

const grantViews = ['Grants', 'Vesting', 'Exercises', 'Sales', 'Companies'] as const;
const esppViews = ['Offerings', 'Wallet', 'Purchases', 'Sales'] as const;
type View = (typeof grantViews)[number] | (typeof esppViews)[number];
type PageMode = 'grants' | 'espp';

@Component({
  selector: 'app-equity-page',
  imports: [
    InlineFigures,
    ActionMenu,
    ListFilters,
    ButtonModule,
    TabsModule,
    CardTemplate,
    CellTemplate,
    DataTable,
    DetailTemplate,
    EntryDetails,
    EmptyState,
    ErrorState,
    ListSkeleton,
    MoneyPipe,
    StatCard,
    EquityEditor,
    EsppPanel,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './equity-page.html',
  styleUrl: './equity-page.scss',
})
export class EquityPage {
  protected readonly bp = inject(BreakpointService);
  protected readonly companyFilter = computed(() =>
    listFilter('Company', this.companyChoices(), this.company(), (v) => this.company.set(v)),
  );
  protected readonly listFilters = computed(() => [
    this.companyFilter(),
    ...(this.mode === 'grants'
      ? [
          listFilter('Grant type', this.grantTypes, this.grantType(), (v) => this.grantType.set(v)),
          listFilter(
            'Grant',
            (draft) => [
              { value: '', label: 'All grants' },
              ...this.matchingGrants(String(draft['Company']), String(draft['Grant type'])).map(
                (g) => ({ value: g.id, label: g.label }),
              ),
            ],
            this.grantId(),
            (v) => this.grantId.set(v),
          ),
        ]
      : []),
  ]);

  protected readonly equity = inject(EquityService);
  private readonly portfolios = inject(PortfolioService);
  /** Already loads every latest market close; listed companies read theirs from it. */
  private readonly holdings = inject(HoldingsService);
  private readonly refresh = inject(RefreshService);
  protected readonly mode = inject(ActivatedRoute).snapshot.data['equityPage'] as PageMode;
  private readonly today = localIsoDate();
  protected readonly views = this.mode === 'espp' ? esppViews : grantViews;
  protected readonly view = signal<View>(this.mode === 'espp' ? 'Offerings' : 'Grants');
  protected readonly esppSection = computed<EsppSection | null>(() => {
    if (this.mode !== 'espp') return null;
    const section = this.view();
    if (section === 'Offerings' || section === 'Wallet' || section === 'Purchases') {
      return section;
    }
    return null;
  });
  protected readonly company = signal('');
  protected readonly grantType = signal('');
  protected readonly sort = signal<Sort>({ key: 'date', order: -1 });
  protected readonly draft = signal<Draft | null>(null);

  private readonly ledger = this.equity.ledger;
  protected readonly companies = computed(() =>
    [...this.ledger().securities].sort((a, b) => a.name.localeCompare(b.name)),
  );
  private readonly companyNames = computed(
    () => new Map(this.companies().map((security) => [security.id, security.name])),
  );
  private readonly portfolioNames = computed(
    () => new Map(this.portfolios.active().map((p) => [p.id, p.name])),
  );
  protected readonly companyChoices = computed(() => [
    { value: '', label: 'All companies' },
    ...this.companies().map((company) => ({ value: company.id, label: companyLabel(company) })),
  ]);
  protected readonly grantTypes = [
    { value: '', label: 'All types' },
    { value: 'RSU', label: 'RSU' },
    { value: 'ESOP', label: 'ESOP' },
  ];
  protected readonly grantOptions = computed(() =>
    this.matchingGrants(this.company(), this.grantType()),
  );
  private matchingGrants(company: string, grantType: string) {
    const scope = new Set(this.portfolios.scopeIds());
    return this.ledger().grants.filter(
      (g) =>
        scope.has(g.portfolio_id) &&
        (!company || g.security_id === company) &&
        (!grantType || g.kind === grantType),
    );
  }
  protected readonly grantId = linkedSignal({
    source: this.grantOptions,
    computation: (grants, previous): string => {
      const id = previous?.value ?? '';
      return grants.some((grant) => grant.id === id) ? id : '';
    },
  });
  private readonly grants = computed(() =>
    this.mode === 'grants'
      ? this.grantOptions().filter((g) => !this.grantId() || g.id === this.grantId())
      : [],
  );
  private readonly grantNames = computed(() => new Map(this.grants().map((g) => [g.id, g.label])));
  protected readonly canRecordSale = computed(
    () =>
      (this.mode === 'grants' && this.grantOptions().length > 0) ||
      (this.mode === 'espp' &&
        this.equity
          .esppLots()
          .some(
            (lot) =>
              lot.portfolio_id &&
              this.portfolios.scopeIds().includes(lot.portfolio_id) &&
              (lot.held_units ?? 0) > 0 &&
              (!this.company() || lot.security_id === this.company()),
          )),
  );
  private readonly scope = computed(() => {
    const ledger = this.ledger();
    const ids = this.grantNames();
    const company = this.company();
    const portfolioIds = new Set(this.portfolios.scopeIds());
    const includeEspp = this.mode === 'espp';
    const matchesScope = (row: { portfolio_id: string | null; security_id: string }) =>
      row.portfolio_id !== null &&
      portfolioIds.has(row.portfolio_id) &&
      (!company || row.security_id === company);
    return {
      schedule: this.mode === 'grants' ? ledger.schedule.filter((a) => ids.has(a.grant_id)) : [],
      events: this.mode === 'grants' ? ledger.events.filter((a) => ids.has(a.grant_id)) : [],
      lots: this.mode === 'grants' ? ledger.lots.filter((a) => ids.has(a.grant_id)) : [],
      esppLots: includeEspp ? this.equity.esppLots().filter(matchesScope) : [],
      sales: ledger.saleDetails.filter((a) =>
        a.grant_id ? ids.has(a.grant_id) : includeEspp && a.espp_purchase_id && matchesScope(a),
      ),
    };
  });
  protected readonly totals = computed(() => {
    const s = this.scope();
    return equityTotals(this.grants(), s.events, s.lots, s.sales, s.esppLots);
  });
  private readonly scopedWalletIds = computed(
    () =>
      new Set(
        this.ledger()
          .wallets.filter(
            (wallet) =>
              this.portfolios.scopeIds().includes(wallet.portfolio_id) &&
              (!this.company() || wallet.security_id === this.company()),
          )
          .map((wallet) => wallet.id),
      ),
  );
  protected readonly esppTax = computed(() => {
    const ids = this.scopedWalletIds();
    const rows = this.ledger().purchases.filter((p) => ids.has(p.wallet_id));
    const total = taxSummary(rows);
    const pending = rows.filter((p) => p.tax_paid_inr === null).length;
    return {
      value: total.confirmed,
      note: pending ? 'Confirmed only · ' + pending + ' unconfirmed' : '',
    };
  });
  protected readonly walletTotal = computed(() => {
    const walletIds = this.scopedWalletIds();
    const rows = this.equity.walletValues().filter((wallet) => walletIds.has(wallet.id));
    return rows.some((wallet) => wallet.value_inr === null)
      ? null
      : rows.reduce((sum, wallet) => sum + (wallet.value_inr ?? 0), 0);
  });
  private readonly schedule = computed(() => {
    const s = this.scope();
    const grants = new Map(this.grants().map((g) => [g.id, g]));
    return s.schedule.map((tranche) =>
      scheduleRow(
        tranche,
        this.grantNames().get(tranche.grant_id) ?? '',
        this.grantTags(grants.get(tranche.grant_id)),
        s.events,
        this.today,
      ),
    );
  });
  protected readonly upcoming = computed(() =>
    sortRows(
      this.schedule().filter((s) => s.status !== 'Completed'),
      { key: 'date', order: 1 },
    ),
  );
  protected readonly unscheduled = computed(() => {
    const s = this.scope();
    return unscheduledUnits(this.grants(), s.schedule, s.events, this.today);
  });
  /** Option-only figures stay hidden while the selection holds RSUs alone. */
  protected readonly hasOptions = computed(() => this.grants().some((g) => g.kind === 'ESOP'));
  protected readonly showPurchaseCost = computed(
    () => this.hasOptions() || this.totals().purchase > 0,
  );
  protected readonly tax = computed(() => {
    const { taxes, missingTax, zeroTax } = this.totals();
    const count = missingTax || zeroTax;
    const entries = count === 1 ? '1 entry' : count + ' entries';
    if (!missingTax) {
      return { value: taxes, note: zeroTax ? 'Entered as ₹0 on ' + entries : '' };
    }
    return {
      value: taxes || null,
      note: taxes ? 'Excludes ' + entries + ' with no amount' : 'No amount on ' + entries,
    };
  });
  protected readonly rows = computed(() => sortRows(this.buildRows(this.view()), this.sort()));
  protected readonly columns = computed<Column<EquityRow>[]>(() => [
    {
      key: 'name',
      header: this.view() === 'Companies' || this.view() === 'Sales' ? 'Company' : 'Grant',
      type: 'custom',
      sortable: true,
    },
    { key: 'date', header: this.view() === 'Companies' ? 'Price as of' : 'Date', type: 'date' },
    ...(this.view() === 'Companies'
      ? [{ key: 'quote', header: 'Price', sortable: false } as const]
      : [
          ...(this.view() === 'Grants'
            ? ([
                { key: 'quantity', header: 'Granted', type: 'units' },
                { key: 'vested', header: 'Vested', type: 'units' },
                { key: 'pending', header: 'Pending', type: 'units' },
                { key: 'held', header: 'Held', type: 'units' },
              ] as const)
            : [{ key: 'quantity', header: 'Quantity', type: 'units' } as const]),
          {
            key: 'value',
            header: this.view() === 'Sales' ? 'Realized P&L' : 'Current value',
            type: 'money',
          } as const,
        ]),
    // Grants show their status under the date, leaving room for the four quantities.
    ...(this.view() === 'Grants' ? [] : [{ key: 'status', header: 'Status' }]),
  ]);

  protected readonly footer = computed(() => {
    if (this.view() !== 'Sales') return null;
    return { name: 'Total', quantity: this.totals().sold, value: this.realizedTotal() };
  });
  protected readonly realizedEstimated = computed(() =>
    this.scope().sales.some((sale) => !sale.bank_on),
  );
  protected readonly realizedTotal = computed(() =>
    this.scope().sales.some((sale) => sale.realized_inr === null) ? null : this.totals().realized,
  );
  protected readonly realizedNote = computed(() => {
    if (this.realizedTotal() === null) return 'Some sales need their INR cash cost';
    if (this.realizedEstimated()) return 'Includes sales at trade FX';
    return '';
  });

  constructor() {
    editFromLink((id) => {
      const company = this.companies().find((security) => security.id === id);
      if (!company) return null;
      return () => {
        this.changeView('Companies');
        this.draft.set(editDraft(company));
      };
    });
    effect(() => {
      this.refresh.tick();
      void this.refresh.track(this.equity.load());
    });
  }

  protected changeView(value: string | number | undefined): void {
    const view = this.views.find((candidate) => candidate === value);
    if (!view) throw new Error(`Unsupported equity tab value: ${String(value)}`);
    this.view.set(view);
    this.sort.set({ key: 'date', order: view === 'Vesting' ? 1 : -1 });
  }

  protected add(kind: DraftKind): void {
    const grant = this.grantOptions().find((g) => g.id === this.grantId());
    const portfolio =
      this.portfolios.scope() ?? grant?.portfolio_id ?? this.portfolios.active()[0]?.id ?? '';
    const security = this.companies().find((s) => s.id === (grant?.security_id ?? this.company()));
    this.draft.set(
      newDraft(kind, {
        date: kind === 'company' ? '' : this.today,
        market: 'US',
        currency: security?.currency ?? 'USD',
        portfolio,
        grant: grant && (kind !== 'exercise' || grant.kind === 'ESOP') ? grant.id : '',
        security: security?.id ?? '',
        award: this.grantType() || 'RSU',
        price: kind === 'exercise' ? String(grant?.grant_price ?? '') : '',
      }),
    );
  }

  protected edit(row: EquityRow): void {
    const details = this.ledger().saleDetails.filter((a) => a.sale_id === row.id);
    this.draft.set(editDraft(row.entity, details));
  }

  /** The table shows some of these figures as columns; phone cards list them all. */
  protected readonly panelDetails = (row: EquityRow) => row.details.filter((d) => !d.column);
  protected readonly hasDetails = (row: EquityRow) => this.panelDetails(row).length > 0;
  protected readonly detailName = (row: EquityRow) =>
    row.date ? row.name + ', ' + formatDate(row.date) : row.name;

  /** Says what a card's date is: a grant's date is not when it vested. */
  protected dateLabel(row: EquityRow): string {
    switch (this.view()) {
      case 'Grants':
        return 'Granted';
      case 'Exercises':
        return 'Exercised';
      case 'Sales':
        return 'Sold';
      case 'Companies':
        return 'Price as of';
      default:
        return row.status === 'Vested' ? 'Vested' : 'Due';
    }
  }

  /**
   * A grant's vesting progress is already in its Vested and Pending figures, so only a status
   * those figures cannot show (Expired, Closed, Awaiting allotment) is written out.
   */
  protected shownStatus(row: EquityRow): string {
    const progress = ['Partially vested', 'Fully vested', 'Unvested'];
    return this.view() === 'Grants' && progress.includes(row.status) ? '' : row.status;
  }

  /** Problems read in the loss colour, finished states in the gain colour, the rest plainly. */
  protected statusTone(status: string): 'down' | 'up' | 'plain' {
    const problems = ['Overdue', 'Awaiting allotment', 'Cash cost unavailable', 'Expired'];
    if ([...problems, 'Stale quote'].includes(status)) {
      return 'down';
    }
    if (['Vested', 'Fully vested', 'Completed', 'Allotted', 'Reconciled'].includes(status)) {
      return 'up';
    }
    return 'plain';
  }

  private quoteFor(security: { market: string; symbol: string | null }) {
    if (security.market === 'PRIVATE' || !security.symbol) return null;
    return (
      this.holdings
        .prices()
        .find((p) => p.market === security.market && p.symbol === security.symbol) ?? null
    );
  }

  protected date = formatDate;
  protected units = (n: number | null) => formatUnits(n, 6);

  private buildRows(view: View): EquityRow[] {
    if (view === 'Offerings' || view === 'Wallet' || view === 'Purchases') return [];
    const s = this.scope();
    const grants = this.grants();
    if (view === 'Companies') {
      return this.companies()
        .filter((s) => !this.company() || s.id === this.company())
        .map((security) => companyRow(security, this.quoteFor(security), this.today));
    }
    if (view === 'Sales') {
      const sales = this.ledger().sales.filter((sale) =>
        s.sales.some((a) => a.sale_id === sale.id),
      );
      const portfolioVaries = new Set(sales.map((sale) => sale.portfolio_id)).size > 1;
      return sales.flatMap((sale) => {
        const details = s.sales.filter((a) => a.sale_id === sale.id);
        return details.length
          ? [
              saleRow(
                sale,
                this.companyNames().get(sale.security_id) ?? '',
                portfolioVaries ? (this.portfolioNames().get(sale.portfolio_id) ?? '') : '',
                details,
                this.grantNames(),
                new Map(this.ledger().offerings.map((offering) => [offering.id, offering.label])),
                new Map(
                  this.ledger().purchases.map((purchase) => [purchase.id, purchase.offering_id]),
                ),
              ),
            ]
          : [];
      });
    }
    if (view === 'Grants') {
      return grants.map((g) =>
        grantRow(
          g,
          this.grantTags(g),
          s.events.filter((a) => a.grant_id === g.id),
          s.lots.filter((a) => a.grant_id === g.id),
          s.sales.filter((a) => a.grant_id === g.id),
          this.today,
        ),
      );
    }
    const byGrant = new Map(grants.map((g) => [g.id, g]));
    const events = s.events
      .filter((e) => e.kind === (view === 'Exercises' ? 'exercise' : 'vest'))
      .map((e) =>
        eventRow(
          e,
          this.grantNames().get(e.grant_id) ?? '',
          this.grantTags(byGrant.get(e.grant_id)),
          s.lots.find((lot) => lot.id === e.id),
          s.sales.filter((sale) => sale.event_id === e.id),
          this.today,
          this.companies().some(
            (security) =>
              security.id === byGrant.get(e.grant_id)?.security_id && security.market === 'PRIVATE',
          ),
        ),
      );
    return view === 'Vesting' ? [...this.schedule(), ...events] : events;
  }

  /**
   * Company, portfolio and grant type tell rows apart only when the grants on screen differ in
   * them; a fact every row shares would only repeat on each one.
   */
  private readonly varies = computed(() => {
    const grants = this.grants();
    const differ = (key: (g: (typeof grants)[number]) => string) =>
      new Set(grants.map(key)).size > 1;
    return {
      company: differ((g) => g.security_id),
      portfolio: differ((g) => g.portfolio_id),
      kind: differ((g) => g.kind),
    };
  });

  private grantTags(grant?: { security_id: string; portfolio_id: string; kind: string }) {
    if (!grant) return [];
    const varies = this.varies();
    return [
      varies.company ? this.companyNames().get(grant.security_id) : '',
      varies.portfolio ? this.portfolioNames().get(grant.portfolio_id) : '',
      varies.kind ? grant.kind : '',
    ].filter((tag): tag is string => !!tag);
  }
}
