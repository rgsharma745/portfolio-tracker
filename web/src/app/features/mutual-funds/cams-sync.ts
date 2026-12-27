import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  TemplateRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { CheckboxModule } from '@openng/optimus-ui/checkbox';
import { SelectModule } from '@openng/optimus-ui/select';
import { localIsoDate } from '../../core/calc/common';
import { CamsPreview } from '../../core/data/cams-preview';
import {
  CAMS_CHECK_COOLDOWN_MS,
  CamsMethod,
  CamsRunner,
  CamsService,
  CamsSync,
  camsNextAllowed,
  camsNextSync,
} from '../../core/data/cams.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { MfTransactionsService } from '../../core/data/mf-transactions.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatMoney } from '../../shared/format/money';
import { formatDate, formatUnits } from '../../shared/format/number';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { CamsReviewRow, buildCamsReview } from './cams-review';
import { CamsStatus, camsStatus } from './cams-status';

const DISMISSED_KEY = 'cams-sync-dismissed';
const CAMS_FORM_URL =
  'https://www.camsonline.com/Investors/Statements/Consolidated-Account-Statement';

/** Sync from CAMS on Mutual Funds: the status of each sync, the start dialog and the review. */
@Component({
  selector: 'app-cams-sync',
  imports: [
    ButtonModule,
    CardTemplate,
    CellTemplate,
    CheckboxModule,
    DataTable,
    DateInput,
    DatePipe,
    EditDialog,
    FormsModule,
    NgTemplateOutlet,
    SelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cams-sync.html',
  styleUrl: './cams-sync.scss',
})
export class CamsSyncPanel {
  protected readonly cams = inject(CamsService);
  private readonly holdings = inject(HoldingsService);
  private readonly portfolios = inject(PortfolioService);
  private readonly transactions = inject(MfTransactionsService);
  protected readonly bp = inject(BreakpointService);
  protected readonly today = localIsoDate();

  protected readonly startDialog = new DialogForm<{
    investor: string | null;
    portfolioId: string | null;
    method: CamsMethod;
    fromDate: string;
    /** Only for a statement the owner requests; the job always asks up to today. */
    toDate: string;
    runner: CamsRunner;
    /** Ask CAMS again although an email is still awaited. */
    replace: boolean;
  }>('CAMS sync');
  protected readonly reviewDialog = new DialogForm<{ sync: CamsSync; preview: CamsPreview }>(
    'CAMS statement',
  );
  /** The investor whose status button is working. */
  protected readonly working = signal<string | null>(null);
  /** Why a status button did not work, by investor. */
  protected readonly problem = signal<{ investor: string; text: string } | null>(null);
  /** Request ids of failures the owner has hidden in this browser. */
  private readonly dismissed = signal<readonly string[]>(readDismissed());

  /** The status cards, for the page to place below its summary. */
  readonly cards = viewChild<TemplateRef<unknown>>('cards');

  /** The portfolio whose cards show: the selected one, or the only one. None for All. */
  private readonly shownPortfolio = computed(() => {
    const active = this.portfolios.active();
    return this.portfolios.scope() ?? (active.length === 1 ? active[0].id : null);
  });
  protected readonly statuses = computed(() =>
    this.cams.syncs().flatMap((sync) => {
      if (sync.portfolio_id !== this.shownPortfolio()) return [];
      const status = camsStatus(sync, this.cams.now());
      if (!status) return [];
      return status.dismissible && this.dismissed().includes(sync.request_id) ? [] : [status];
    }),
  );
  protected readonly investorOptions = computed(() =>
    this.cams.investors().map((i) => ({ label: i.label, value: i.id })),
  );
  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );
  protected readonly formUrl = CAMS_FORM_URL;
  protected readonly methodOptions: { label: string; value: CamsMethod }[] = [
    { label: "I'll request it myself", value: 'manual' },
    { label: 'Request it for me', value: 'automatic' },
  ];
  protected readonly runnerOptions: { label: string; value: CamsRunner }[] = [
    { label: 'GitHub Actions', value: 'github' },
    { label: 'My server', value: 'server' },
  ];
  protected readonly selectedSync = computed(
    () => this.cams.syncs().find((s) => s.investor === this.startDialog.form().investor) ?? null,
  );
  protected readonly selectedLastSync = computed(
    () => this.cams.lastSyncs()[this.startDialog.form().investor ?? ''] ?? null,
  );
  /** The selected investor's statement is on its way: look for it before asking CAMS again. */
  protected readonly awaiting = computed(() => this.selectedSync()?.status === 'waiting');
  protected readonly checking = computed(() => this.awaiting() && !this.startDialog.form().replace);
  protected readonly manual = computed(() => this.startDialog.form().method === 'manual');
  protected readonly startLabel = computed(() => {
    if (this.checking()) return 'Check for the email';
    return this.manual() ? 'Look for the email' : 'Request statement';
  });
  /** When the selected investor may be checked or synced again, or null if now. */
  protected readonly blockedUntil = computed(() => {
    const sync = this.selectedSync();
    if (!sync) return null;
    const now = this.cams.now();
    if (this.checking()) return camsNextAllowed(sync, now, CAMS_CHECK_COOLDOWN_MS);
    return camsNextSync(sync, now, this.startDialog.form().method);
  });
  /** XIRR needs every purchase, so a first import should reach back to the first investment. */
  protected readonly needsFullHistory = computed(() => {
    const id = this.startDialog.form().portfolioId;
    return (
      !!id &&
      this.transactions.loaded() &&
      !this.transactions.transactions().some((t) => t.portfolio_id === id)
    );
  });
  protected readonly review = computed(() => {
    const { sync, preview } = this.reviewDialog.form();
    if (!sync || !preview) return null;
    return buildCamsReview(
      preview,
      this.holdings.mf().filter((h) => h.portfolio_id === sync.portfolio_id),
    );
  });

  protected readonly columns: Column<CamsReviewRow>[] = [
    { key: 'name', header: 'Fund', type: 'custom' },
    { key: 'units', header: 'Units', type: 'custom', alignEnd: true },
    { key: 'invested', header: 'Invested', type: 'custom', alignEnd: true },
  ];

  /** Opens the start dialog, for one investor when syncing again. */
  open(sync?: CamsSync): void {
    const investors = this.cams.investors();
    const only = investors.length === 1 ? investors[0].id : null;
    const investor = investors.find((i) => i.id === sync?.investor)?.id ?? only;
    this.startDialog.show({
      investor,
      portfolioId: this.portfolioFor(investor),
      method: 'manual',
      fromDate: sync?.from_date ?? `${Number(this.today.slice(0, 4)) - 1}-01-01`,
      toDate: this.today,
      runner: this.runnerFor(investor),
      replace: false,
    });
  }

  protected selectInvestor(investor: string): void {
    this.startDialog.form.update((f) => ({
      ...f,
      investor,
      portfolioId: this.portfolioFor(investor),
      runner: this.runnerFor(investor),
      replace: false,
    }));
    this.startDialog.error.set(null);
  }

  /** The portfolio in the page's switcher, else this investor's last one, else the only one. */
  private portfolioFor(investor: string | null): string | null {
    const scope = this.portfolios.scope();
    if (scope) return scope;
    const active = this.portfolios.active();
    const sync = this.cams.syncs().find((s) => s.investor === investor);
    const last = active.find((p) => p.id === sync?.portfolio_id)?.id;
    return last ?? (active.length === 1 ? active[0].id : null);
  }

  /** Where this investor's last sync ran; GitHub for a first one. */
  private runnerFor(investor: string | null): CamsRunner {
    const sync = this.cams.syncs().find((s) => s.investor === investor);
    return sync?.runner === 'server' ? 'server' : 'github';
  }

  protected async start(): Promise<void> {
    const { investor, portfolioId, fromDate, toDate, runner } = this.startDialog.form();
    const checking = this.checking();
    const missing = this.missing();
    if (missing || !investor) {
      this.startDialog.error.set(missing);
      return;
    }
    const blocked = this.blockedUntil();
    if (blocked) {
      this.startDialog.error.set('This investor was synced recently. Try again later.');
      return;
    }
    this.problem.set(null);
    if (checking) {
      const target = this.selectedSync()?.portfolio_id ?? null;
      await this.startDialog.run(this.startedText('Looking for the CAMS email', target), () =>
        this.cams.check(investor),
      );
    } else if (portfolioId && this.manual()) {
      await this.startDialog.run(this.startedText('Looking for the CAMS email', portfolioId), () =>
        this.cams.awaitStatement(investor, portfolioId, fromDate, toDate, runner),
      );
    } else if (portfolioId) {
      await this.startDialog.run(this.startedText('CAMS statement requested', portfolioId), () =>
        this.cams.start(investor, portfolioId, fromDate, runner),
      );
    }
  }

  /** What the start dialog still needs, or null. */
  private missing(): string | null {
    const { investor, portfolioId, fromDate, toDate } = this.startDialog.form();
    if (!investor) return 'Choose an investor.';
    if (this.checking()) return null;
    if (!portfolioId) return 'Choose a portfolio.';
    if (!fromDate) return 'Choose a start date.';
    if (!this.manual()) return null;
    if (!toDate) return 'Choose an end date.';
    return toDate < fromDate ? 'Choose an end date on or after the start date.' : null;
  }

  /** Says where the progress shows when the portfolio in view is another one, or All. */
  private startedText(text: string, portfolioId: string | null): string {
    if (portfolioId === this.shownPortfolio()) return text;
    return `${text}. Select ${this.portfolioName(portfolioId)} to see its progress.`;
  }

  protected closeStart(): void {
    if (!this.startDialog.busy()) this.startDialog.close();
  }

  protected async act(status: CamsStatus): Promise<void> {
    if (status.action === 'sync') this.open(status.sync);
    else if (status.action === 'check') await this.check(status.sync);
    else if (status.action === 'review') await this.openReview(status.sync);
  }

  private async check(sync: CamsSync): Promise<void> {
    await this.work(sync, () => this.cams.check(sync.investor));
  }

  private async openReview(sync: CamsSync): Promise<void> {
    await this.work(sync, async () => {
      const result = await this.cams.loadPreview(sync);
      if ('error' in result) return result.error;
      this.reviewDialog.show({ sync, preview: result.preview });
      return null;
    });
  }

  private async work(sync: CamsSync, action: () => Promise<string | null>): Promise<void> {
    if (this.working()) return;
    this.working.set(sync.investor);
    this.problem.set(null);
    try {
      const text = await action();
      if (text) this.problem.set({ investor: sync.investor, text });
    } finally {
      this.working.set(null);
    }
  }

  protected closeReview(): void {
    if (!this.reviewDialog.busy()) this.reviewDialog.close();
  }

  protected async importStatement(): Promise<void> {
    const { sync } = this.reviewDialog.form();
    let summary = '';
    await this.reviewDialog.run(
      () => summary,
      async () => {
        const { error, imported } = await this.cams.importSync(sync);
        summary = `Imported ${imported} ${imported === 1 ? 'fund' : 'funds'} from CAMS into ${this.portfolioName(sync.portfolio_id)}.`;
        return error;
      },
    );
  }

  protected dismiss(sync: CamsSync): void {
    const ids = [...this.dismissed(), sync.request_id].slice(-20);
    this.dismissed.set(ids);
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(ids));
    } catch {
      // Hidden for this visit only.
    }
  }

  protected actionLabel(status: CamsStatus): string {
    if (status.action === 'review') return 'Review import';
    return status.action === 'check' ? 'Check again' : 'Sync again';
  }

  protected investorLabel(id: string): string {
    return this.cams.investors().find((i) => i.id === id)?.label ?? id;
  }

  protected portfolioName(id: string | null): string {
    return this.portfolios.portfolios().find((p) => p.id === id)?.name ?? 'a deleted portfolio';
  }

  protected units(value: number | null): string {
    return formatUnits(value);
  }

  protected money(value: number | null): string {
    return formatMoney(value, 'INR', { digits: 2 });
  }

  protected date(value: string): string {
    return formatDate(value);
  }
}

function readDismissed(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
