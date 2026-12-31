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
import { ConnectionsService } from '../../core/data/connections.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { lastSync } from '../../core/data/last-sync';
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
  private readonly connections = inject(ConnectionsService);
  private readonly holdings = inject(HoldingsService);
  private readonly portfolios = inject(PortfolioService);
  private readonly transactions = inject(MfTransactionsService);
  protected readonly bp = inject(BreakpointService);
  protected readonly today = localIsoDate();

  protected readonly startDialog = new DialogForm<{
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
  /** The portfolio whose status button is working. */
  protected readonly working = signal<string | null>(null);
  /** Why a status button did not work, by portfolio. */
  protected readonly problem = signal<{ portfolioId: string; text: string } | null>(null);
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
  /** Portfolios with a CAMS connection in Settings › Connections. */
  protected readonly portfolioOptions = this.connections.camsPortfolios;
  protected readonly formUrl = CAMS_FORM_URL;
  protected readonly methodOptions: { label: string; value: CamsMethod }[] = [
    { label: "I'll request it myself", value: 'manual' },
    { label: 'Request it for me', value: 'automatic' },
  ];
  protected readonly runnerOptions: { label: string; value: CamsRunner }[] = [
    { label: 'GitHub Actions', value: 'github' },
    { label: 'My server', value: 'server' },
  ];
  protected readonly selectedSync = computed(() =>
    this.syncFor(this.startDialog.form().portfolioId ?? null),
  );
  protected readonly selectedLastSync = computed(() =>
    lastSync(this.cams.lastSyncs(), this.startDialog.form().portfolioId ?? null),
  );
  /** The selected portfolio's statement is on its way: look for it before asking CAMS again. */
  protected readonly awaiting = computed(() => this.selectedSync()?.status === 'waiting');
  protected readonly checking = computed(() => this.awaiting() && !this.startDialog.form().replace);
  protected readonly manual = computed(() => this.startDialog.form().method === 'manual');
  protected readonly startLabel = computed(() => {
    if (this.checking()) return 'Check for the email';
    return this.manual() ? 'Look for the email' : 'Request statement';
  });
  /** When the selected portfolio may be checked or synced again, or null if now. */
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

  /** Opens the start dialog, for the same portfolio when syncing again. */
  open(sync?: CamsSync): void {
    const options = this.portfolioOptions();
    const only = options.length === 1 ? options[0].value : null;
    const portfolioId = options.find(({ value }) => value === sync?.portfolio_id)?.value ?? only;
    this.startDialog.show({
      portfolioId,
      method: 'manual',
      fromDate: sync?.from_date ?? `${Number(this.today.slice(0, 4)) - 1}-01-01`,
      toDate: this.today,
      runner: this.runnerFor(portfolioId),
      replace: false,
    });
  }

  protected selectPortfolio(portfolioId: string): void {
    this.startDialog.form.update((f) => ({
      ...f,
      portfolioId,
      runner: this.runnerFor(portfolioId),
      replace: false,
    }));
    this.startDialog.error.set(null);
  }

  private syncFor(portfolioId: string | null): CamsSync | null {
    return this.cams.syncs().find((s) => s.portfolio_id === portfolioId) ?? null;
  }

  /** Where this portfolio's last sync ran; GitHub for a first one. */
  private runnerFor(portfolioId: string | null): CamsRunner {
    return this.syncFor(portfolioId)?.runner === 'server' ? 'server' : 'github';
  }

  protected async start(): Promise<void> {
    const { portfolioId, fromDate, toDate, runner } = this.startDialog.form();
    const missing = this.missing();
    if (missing || !portfolioId) {
      this.startDialog.error.set(missing);
      return;
    }
    const blocked = this.blockedUntil();
    if (blocked) {
      this.startDialog.error.set('This portfolio was synced recently. Try again later.');
      return;
    }
    this.problem.set(null);
    if (this.checking()) {
      await this.startDialog.run(this.startedText('Looking for the CAMS email', portfolioId), () =>
        this.cams.check(portfolioId),
      );
    } else if (this.manual()) {
      await this.startDialog.run(this.startedText('Looking for the CAMS email', portfolioId), () =>
        this.cams.awaitStatement(portfolioId, fromDate, toDate, runner),
      );
    } else {
      await this.startDialog.run(this.startedText('CAMS statement requested', portfolioId), () =>
        this.cams.start(portfolioId, fromDate, runner),
      );
    }
  }

  /** What the start dialog still needs, or null. */
  private missing(): string | null {
    const { portfolioId, fromDate, toDate } = this.startDialog.form();
    if (!portfolioId) return 'Choose a portfolio.';
    if (this.checking()) return null;
    if (!fromDate) return 'Choose a start date.';
    if (!this.manual()) return null;
    if (!toDate) return 'Choose an end date.';
    return toDate < fromDate ? 'Choose an end date on or after the start date.' : null;
  }

  /** Says where the progress shows when the portfolio in view is another one, or All. */
  private startedText(text: string, portfolioId: string): string {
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
    await this.work(sync, () => this.cams.check(sync.portfolio_id));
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
    this.working.set(sync.portfolio_id);
    this.problem.set(null);
    try {
      const text = await action();
      if (text) this.problem.set({ portfolioId: sync.portfolio_id, text });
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

  /** Syncing again needs the portfolio's CAMS connection; the other actions do not. */
  protected canAct(status: CamsStatus): boolean {
    if (status.action !== 'sync') return status.action !== null;
    return this.portfolioOptions().some(({ value }) => value === status.sync.portfolio_id);
  }

  protected actionLabel(status: CamsStatus): string {
    if (status.action === 'review') return 'Review import';
    return status.action === 'check' ? 'Check again' : 'Sync again';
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
