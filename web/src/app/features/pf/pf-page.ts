import { ActionMenu } from '../../shared/ui/action-menu';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { TagModule } from '@openng/optimus-ui/tag';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { localIsoDate } from '../../core/calc/common';
import {
  PfCompanySummary,
  PfContributionType,
  WAGE_MONTHS,
  WagePeriod,
  fyLabel,
  fyStart,
  pfByCompany,
  pfTotals,
  tenureLabel,
  tenureMonths,
  wageKey,
  wageLabel,
  wagePeriod,
} from '../../core/calc/pf';
import { PfCompany, PfEntry, PfService } from '../../core/data/pf.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatDate } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { ListFilters, ListFilter, listFilter } from '../../shared/ui/list-filters';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { StatCard } from '../../shared/ui/stat-card';
import {
  COMPANY_NAME_MAX,
  FIRST_YEAR,
  PfForm,
  interestForm,
  nextMonthForm,
  pfFormFrom,
  switchType,
  validatePfForm,
} from './pf-form';
import { SuggestInput } from '../../shared/ui/suggest-input';

export interface PfRow {
  id: string;
  entry: PfEntry;
  /** `YYYY-MM-DD`, also the default sort key. */
  date: string;
  dateLabel: string;
  /** Sortable wage period (interest rows sort by date as a stand-in). */
  wageSort: number;
  /** "Mar 2025", or null for interest. */
  wageLabel: string | null;
  company: string;
  portfolio: string;
  type: PfContributionType;
  /** Financial year of the transaction date (the passbook's year). */
  fy: number;
  employee: number;
  employer: number;
  pension: number;
}

interface CompanyRow extends PfCompanySummary {
  id: string;
  metadata: PfCompany;
  portfolio: string;
  startDate: string;
  exitDate: string | null;
  tenureMonths: number | null;
  startLabel: string;
  exitLabel: string | null;
  wageSort: number | null;
}
const ALL = '';
const companyKey = (entry: Pick<PfEntry, 'portfolio_id' | 'company'>) =>
  entry.portfolio_id + ':' + entry.company;

/** "Mar 2025" for a monthly row, "Interest" for an interest row (for labels). */
export function rowTitle(row: Pick<PfRow, 'type' | 'wageLabel'>): string {
  return row.type === 'interest' ? 'Interest' : (row.wageLabel ?? '');
}

/** Active employment first, then the most recent exit and start dates. */
export function comparePfCompanies(
  a: Pick<PfCompany, 'company' | 'start_date' | 'exit_date'>,
  b: Pick<PfCompany, 'company' | 'start_date' | 'exit_date'>,
): number {
  if (a.exit_date === null && b.exit_date !== null) return -1;
  if (a.exit_date !== null && b.exit_date === null) return 1;
  const exit = (b.exit_date ?? '').localeCompare(a.exit_date ?? '');
  return exit || b.start_date.localeCompare(a.start_date) || a.company.localeCompare(b.company);
}

/** Provident fund: balance, pension apart, by company, and the passbook. */
@Component({
  selector: 'app-pf-page',
  imports: [
    ActionMenu,
    SuggestInput,
    FormsModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    SelectButtonModule,
    TagModule,
    TabsModule,
    NgTemplateOutlet,
    ListFilters,
    CardTemplate,
    CellTemplate,
    DataTable,
    FooterTemplate,
    DateInput,
    EditDialog,
    EmptyState,
    ErrorState,
    ListSkeleton,
    MoneyPipe,
    StatCard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pf-page.html',
  styleUrl: './pf-page.scss',
})
export class PfPage {
  protected readonly listFilters = computed(() => {
    const filters: ListFilter[] = [
      listFilter('Company', this.companyOptions(), this.selectedCompany(), (v) =>
        this.companyFilter.set(v),
      ),
    ];
    if (this.tab() !== 'companies')
      filters.push(
        listFilter('Financial year', this.fyOptions(), this.fyFilter(), (v) =>
          this.fyFilter.set(v),
        ),
      );
    return filters;
  });

  protected readonly pf = inject(PfService);
  protected readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);
  protected readonly companyMax = COMPANY_NAME_MAX;
  private readonly today = localIsoDate();

  protected readonly dialog = new DialogForm<PfForm>('PF entry');
  protected readonly companyDialog = new DialogForm<CompanyForm>('PF employer');
  protected readonly tab = signal<'companies' | 'passbook'>('companies');
  protected readonly companyFilter = signal(ALL);
  protected readonly fyFilter = signal<number | null>(null);
  protected readonly sort = signal<Sort>({ key: 'date', order: -1 });

  protected readonly showPortfolio = computed(() => this.portfolios.scopeIds().length > 1);
  private readonly names = computed(
    () => new Map(this.portfolios.portfolios().map((p) => [p.id, p.name])),
  );
  private readonly scoped = computed(() => {
    const ids = new Set(this.portfolios.scopeIds());
    return this.pf.entries().filter((e) => ids.has(e.portfolio_id));
  });

  protected readonly totals = computed(() =>
    pfTotals(this.pf.entries(), this.portfolios.scopeIds()),
  );
  protected readonly companies = computed<CompanyRow[]>(() => {
    const ids = new Set(this.portfolios.scopeIds());
    const totals = new Map(
      pfByCompany(this.pf.entries(), this.portfolios.scopeIds()).map((c) => [
        `${c.portfolioId}:${c.company}`,
        c,
      ]),
    );
    return this.pf
      .companies()
      .filter((metadata) => ids.has(metadata.portfolio_id))
      .map((metadata) => {
        const summary = totals.get(companyKey(metadata));
        const c = summary ?? {
          portfolioId: metadata.portfolio_id,
          company: metadata.company,
          employee: 0,
          employer: 0,
          interest: 0,
          pension: 0,
          balance: 0,
          lastWage: null,
        };
        return {
          ...c,
          id: companyKey(metadata),
          startDate: metadata.start_date,
          exitDate: metadata.exit_date,
          tenureMonths: tenureMonths(metadata.start_date, metadata.exit_date, this.today),
          wageSort: c.lastWage ? wageKey(c.lastWage) : null,
          metadata,
          portfolio: this.names().get(c.portfolioId) ?? '',
          startLabel: formatDate(metadata.start_date),
          exitLabel: metadata.exit_date ? formatDate(metadata.exit_date) : null,
        };
      })
      .sort(
        (a, b) =>
          comparePfCompanies(a.metadata, b.metadata) || a.portfolioId.localeCompare(b.portfolioId),
      );
  });

  protected readonly rows = computed<PfRow[]>(() =>
    this.scoped().map((entry) => {
      const wage = wagePeriod(entry);
      const type: PfContributionType =
        entry.contribution_type === 'interest' ? 'interest' : 'monthly';
      return {
        id: entry.id,
        entry,
        date: entry.transaction_date,
        dateLabel: formatDate(entry.transaction_date),
        wageSort: wage ? wageKey(wage) : 0,
        wageLabel: wage ? wageLabel(wage) : null,
        company: entry.company,
        portfolio: this.names().get(entry.portfolio_id) ?? '',
        type,
        fy: fyStart(entry.transaction_date),
        employee: entry.employee_amount,
        employer: entry.employer_amount,
        pension: entry.pension_amount,
      };
    }),
  );
  protected readonly visible = computed(() =>
    sortRows(
      this.rows().filter(
        (r) =>
          (this.selectedCompany() === ALL || companyKey(r.entry) === this.selectedCompany()) &&
          (this.fyFilter() === null || r.fy === this.fyFilter()),
      ),
      this.sort(),
    ),
  );
  protected readonly footer = computed(() =>
    this.visible().reduce(
      (t, r) => ({
        employee: t.employee + r.employee,
        employer: t.employer + r.employer,
        pension: t.pension + r.pension,
      }),
      { employee: 0, employer: 0, pension: 0 },
    ),
  );

  protected readonly companyOptions = computed(() => [
    { label: 'All companies', value: ALL },
    ...this.companies()
      .map((c) => ({
        label: this.showPortfolio() ? c.company + ' (' + c.portfolio + ')' : c.company,
        value: c.id,
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ]);
  protected readonly selectedCompany = computed(() =>
    this.companies().some((c) => c.id === this.companyFilter()) ? this.companyFilter() : ALL,
  );
  protected readonly companySort = signal<Sort>({ key: '', order: 1 });
  protected readonly filteredCompanies = computed(() =>
    this.companies().filter((c) => !this.selectedCompany() || c.id === this.selectedCompany()),
  );
  protected readonly companyRows = computed(() =>
    this.companySort().key
      ? sortRows(this.filteredCompanies(), this.companySort())
      : this.filteredCompanies(),
  );
  protected readonly companyTotals = computed(() =>
    this.filteredCompanies().reduce(
      (sum, c) => ({ balance: sum.balance + c.balance, pension: sum.pension + c.pension }),
      { balance: 0, pension: 0 },
    ),
  );
  protected readonly companyColumns: Column<CompanyRow>[] = [
    { key: 'company', header: 'Company', type: 'custom', sortable: true },
    { key: 'balance', header: 'Balance', type: 'money' },
    { key: 'pension', header: 'Pension (EPS)', type: 'money' },
    { key: 'wageSort', header: 'Last wage', type: 'custom', sortable: true },
    { key: 'startDate', header: 'Started', type: 'date', cellClass: 'w-px' },
    { key: 'exitDate', header: 'Exited', type: 'date', cellClass: 'w-px' },
    { key: 'tenureMonths', header: 'Tenure', type: 'custom', sortable: true, cellClass: 'w-px' },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true, cellClass: 'w-px' },
  ];
  protected showCompany(row: CompanyRow): void {
    this.companyFilter.set(row.id);
    this.fyFilter.set(null);
    this.tab.set('passbook');
  }

  protected readonly fyOptions = computed(() => [
    { label: 'All years', value: null },
    ...[...new Set(this.rows().map((r) => r.fy))]
      .sort((a, b) => b - a)
      .map((fy) => ({ label: fyLabel(fy), value: fy })),
  ]);
  /** Company names already used, offered as suggestions in the dialog. */
  protected readonly knownCompanies = computed(() =>
    [...new Set(this.pf.companies().map((e) => e.company))].sort((a, b) => a.localeCompare(b)),
  );

  protected readonly columns: Column<PfRow>[] = [
    { key: 'company', header: 'Company', type: 'custom', sortable: true },
    { key: 'date', header: 'Credited', type: 'custom', sortable: true, cellClass: 'w-px' },
    { key: 'wageSort', header: 'Wage month', type: 'custom', sortable: true },
    { key: 'employee', header: 'Employee', type: 'money' },
    { key: 'employer', header: 'Employer', type: 'money' },
    { key: 'pension', header: 'Pension (EPS)', type: 'money' },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true, cellClass: 'w-px' },
  ];

  protected readonly typeOptions = [
    { label: 'Monthly', value: 'monthly' },
    { label: 'Interest', value: 'interest' },
  ];
  protected readonly monthOptions = WAGE_MONTHS.map((label, i) => ({ label, value: i + 1 }));
  protected readonly yearOptions = this.years().map((y) => ({ label: String(y), value: y }));
  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );

  protected readonly dialogTitle = computed(() => {
    if (this.dialog.isEdit()) return 'Edit PF entry';
    return this.dialog.form().type === 'interest' ? 'Add interest' : 'Add PF month';
  });
  /** "Counts for FY 2025–26" under the transaction date of an interest row. */
  protected readonly interestHint = computed(() => {
    const date = this.dialog.form().transactionDate;
    return /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? `Counts for ${fyLabel(fyStart(date))}, the year of this date.`
      : '';
  });

  private years(): number[] {
    const last = Number(this.today.slice(0, 4)) + 1;
    return Array.from({ length: last - FIRST_YEAR + 1 }, (_, i) => last - i);
  }

  private defaultPortfolio(): string {
    return this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? '';
  }

  protected fyText(fy: number): string {
    return fyLabel(fy);
  }

  protected readonly tenureLabel = tenureLabel;

  protected wageText(wage: WagePeriod | null): string {
    return wage ? wageLabel(wage) : '—';
  }

  protected title(row: PfRow): string {
    return rowTitle(row);
  }

  protected addNextFor(company: string, portfolioId: string): void {
    this.dialog.show(nextMonthForm(this.pf.entries(), company, portfolioId, this.today));
  }

  protected addCompany(): void {
    this.companyDialog.show({
      portfolioId: this.defaultPortfolio(),
      company: '',
      startDate: this.today,
      exitDate: '',
    });
  }

  protected addInterestFor(company: string, portfolioId: string): void {
    this.dialog.show(interestForm(portfolioId, company, this.today));
  }

  /** Switching between Monthly and Interest keeps the company; amounts start fresh. */
  protected setType(type: PfContributionType): void {
    this.dialog.form.set(switchType(this.dialog.form(), type, this.pf.entries(), this.today));
  }

  /** Picking a known company while adding a month refills its next wage month and amounts. */
  protected setCompany(company: string): void {
    this.dialog.set('company', company);
    const form = this.dialog.form();
    const known = this.pf
      .entries()
      .some(
        (e) =>
          e.company === company &&
          e.portfolio_id === form.portfolioId &&
          e.contribution_type === 'monthly',
      );
    if (!this.dialog.isEdit() && form.type === 'monthly' && known) {
      this.dialog.form.set(nextMonthForm(this.pf.entries(), company, form.portfolioId, this.today));
    }
  }

  protected edit(row: PfRow): void {
    this.dialog.show(pfFormFrom(row.entry), row.id);
  }

  protected clearFilters(): void {
    this.companyFilter.set(ALL);
    this.fyFilter.set(null);
  }

  protected save(): void {
    void this.dialog.submit(validatePfForm, (value, id) => this.pf.save(value, id ?? undefined));
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.pf.remove(id));
  }

  protected editCompany(company: PfCompany): void {
    this.companyDialog.show(
      {
        portfolioId: company.portfolio_id,
        company: company.company,
        startDate: company.start_date,
        exitDate: company.exit_date ?? '',
      },
      company.id,
    );
  }

  protected saveCompany(): void {
    void this.companyDialog.submit(validateCompanyForm, (value, id) =>
      this.pf.saveCompany(
        {
          portfolio_id: value.portfolioId,
          company: value.company,
          start_date: value.startDate,
          exit_date: value.exitDate || null,
        },
        id ?? undefined,
      ),
    );
  }

  protected selectTab(value: string | number | undefined): void {
    if (value === 'companies') this.clearFilters();
    if (value === 'companies' || value === 'passbook') this.tab.set(value);
  }
}

export interface CompanyForm {
  portfolioId: string;
  company: string;
  startDate: string;
  exitDate: string;
}

export function validateCompanyForm(form: CompanyForm) {
  const errors: Partial<Record<keyof CompanyForm, string>> = {};
  const company = form.company.trim();
  if (!form.portfolioId) errors.portfolioId = 'Choose a portfolio.';
  if (!company) errors.company = 'Enter the company name.';
  else if (company.length > COMPANY_NAME_MAX) errors.company = 'Use at most 100 characters.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.startDate)) errors.startDate = 'Pick the start date.';
  if (form.exitDate && !/^\d{4}-\d{2}-\d{2}$/.test(form.exitDate)) {
    errors.exitDate = 'Pick a valid exit date.';
  } else if (form.exitDate && form.exitDate < form.startDate) {
    errors.exitDate = 'Exit date must be on or after the start date.';
  }
  return {
    errors,
    value: Object.keys(errors).length === 0 ? { ...form, company } : null,
  };
}
