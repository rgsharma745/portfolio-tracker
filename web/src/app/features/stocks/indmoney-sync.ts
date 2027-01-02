import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnDestroy,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import {
  Comparison,
  ComparisonRow,
  IndmoneyHolding,
  compareHoldings,
} from '../../core/calc/indmoney';
import { ConnectionsService } from '../../core/data/connections.service';
import { HoldingsService } from '../../core/data/holdings.service';
import {
  Answer,
  IndmoneyProfile,
  IndmoneyService,
  IndmoneyWallet,
  TrackerUsAccount,
} from '../../core/data/indmoney.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatMoney } from '../../shared/format/money';
import { formatUnits } from '../../shared/format/number';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { EditDialog } from '../../shared/ui/edit-dialog';
import {
  IMPORT_CHECK_COLUMN,
  ImportCheck,
  ImportChoices,
  ImportPick,
  importPicks,
  isPicked,
  withImportChoice,
} from '../../shared/ui/import-check';
import { QuickSelect, QuickSelectOption } from '../../shared/ui/quick-select';
import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { IndmoneyImportPlan, IndmoneyImportRow, indmoneyImportPlan } from './indmoney-import';

type Step = 'token' | 'account' | 'result';

interface SyncResult {
  at: Date;
  tracker: Answer<TrackerUsAccount>;
  holdings: Answer<IndmoneyHolding[]>;
  wallets: Answer<IndmoneyWallet[]>;
}

const STATUS: Record<ComparisonRow['status'], string> = {
  matched: 'Matches',
  mismatch: 'Shares differ',
  'broker-only': 'Only in INDmoney',
  'tracker-only': 'Only in tracker',
  ambiguous: 'Check by hand',
};

const BALANCES: { key: Exclude<keyof IndmoneyWallet, 'name'>; label: string }[] = [
  { key: 'trading', label: 'Trading cash' },
  { key: 'withdrawable', label: 'Withdrawable cash' },
  { key: 'pendingWithdrawal', label: 'Withdrawal in progress' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'rewards', label: 'Rewards' },
];

/**
 * US stocks › Sync from INDmoney: a read-only comparison of one INDmoney account with one
 * portfolio. The owner signs in with an MPIN and authenticator code, or pastes an access token.
 * All three live in this component while the dialog is open, and are forgotten when it closes.
 */
@Component({
  selector: 'app-indmoney-sync',
  imports: [
    DatePipe,
    FormsModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    SelectButtonModule,
    CardTemplate,
    CellTemplate,
    DataTable,
    EditDialog,
    ImportCheck,
    QuickSelect,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './indmoney-sync.html',
  styleUrl: './indmoney-sync.scss',
})
export class IndmoneySync implements OnDestroy {
  private readonly indmoney = inject(IndmoneyService);
  private readonly connections = inject(ConnectionsService);
  private readonly portfolios = inject(PortfolioService);
  private readonly holdings = inject(HoldingsService);
  private readonly notifications = inject(SuccessNotifications);
  protected readonly bp = inject(BreakpointService);

  /** The owner wants to import missing history on this US stocks tab. */
  readonly openLedger = output<'wallet' | 'trades'>();
  /** A sync was saved beside the trades, so the page can show it. */
  readonly saved = output();

  protected readonly visible = signal(false);
  protected readonly step = signal<Step>('token');
  protected readonly portfolioId = signal<string | null>(null);
  protected readonly token = signal('');
  protected readonly mpin = signal('');
  protected readonly code = signal('');
  /** The owner chose to paste a token although a Client ID is saved. */
  protected readonly pasting = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly profile = signal<IndmoneyProfile | null>(null);
  protected readonly result = signal<SyncResult | null>(null);
  private readonly injector = inject(Injector);
  private readonly tokenField = viewChild<ElementRef<HTMLInputElement>>('tokenField');
  private readonly mpinField = viewChild<ElementRef<HTMLInputElement>>('mpinField');
  private running: AbortController | null = null;

  /** Portfolios with a saved Client ID; every portfolio when none has one, to paste a token. */
  protected readonly options = computed(() => {
    const linked = this.connections.indmoneyPortfolios();
    if (linked.length) return linked;
    return this.portfolios.active().map((p) => ({ label: p.name, value: p.id }));
  });
  /** The page or the only possible choice already says which portfolio, so none is asked for. */
  protected readonly portfolioKnown = signal(false);
  /** Portfolios without a Client ID are not offered under All. */
  protected readonly othersHidden = computed(
    () =>
      this.portfolios.scope() === null && this.options().length < this.portfolios.active().length,
  );
  protected readonly portfolioName = computed(
    () => this.portfolios.active().find(({ id }) => id === this.portfolioId())?.name ?? '',
  );
  /** The portfolio's Client ID is saved, so an MPIN and code can sign in. */
  protected readonly hasClientId = computed(() =>
    this.connections
      .indmoneyAccounts()
      .some(({ portfolio_id }) => portfolio_id === this.portfolioId()),
  );
  protected readonly useCodes = computed(() => this.hasClientId() && !this.pasting());
  protected readonly action: Record<Step, string> = {
    token: 'Connect',
    account: 'Compare',
    result: 'Refresh',
  };
  protected readonly saveLabel = computed(() => {
    if (this.sync()) return 'Save sync';
    if (!this.plan()) return this.action[this.step()];
    const deletions = this.deleteIds().length;
    return deletions ? `Import and delete (${deletions})` : 'Import holdings';
  });
  protected readonly busyAction = computed(() => {
    if (this.importing()) return this.sync() ? 'Saving…' : 'Importing…';
    return this.step() === 'token' ? 'Connecting…' : 'Comparing…';
  });

  /** Why the holdings cannot be compared, or null. */
  protected readonly holdingsProblem = computed(() => {
    const result = this.result();
    return result ? (result.tracker.error ?? result.holdings.error ?? null) : null;
  });
  /** An empty list is not proof that everything was sold, so it is not compared either. */
  protected readonly noHoldings = computed(() => this.result()?.holdings.value?.length === 0);
  protected readonly comparison = computed<Comparison | null>(() => {
    const result = this.result();
    const holdings = result?.holdings.value;
    const tracker = result?.tracker.value;
    if (!holdings?.length || !tracker) return null;
    return compareHoldings(holdings, tracker.positions, tracker.latestTrades);
  });
  /** The holdings are kept beside the trades, never mixed with them. */
  protected readonly besideTrades = computed(() => {
    const tracker = this.result()?.tracker.value;
    return !!tracker && (tracker.hasTrades || tracker.hasSync);
  });
  /** What can be imported, or null when the sync only compares. */
  protected readonly plan = computed<IndmoneyImportPlan | null>(() => {
    const comparison = this.comparison();
    return comparison && !this.besideTrades() ? indmoneyImportPlan(comparison) : null;
  });
  private readonly account = computed(() => {
    const comparison = this.comparison();
    return comparison && this.besideTrades() ? indmoneyImportPlan(comparison) : null;
  });
  /** Tickers that cannot be stored. A sync is the whole account, so one of them stops the save. */
  protected readonly unsaveable = computed(() =>
    (this.account()?.rows ?? []).filter(({ value }) => !value).map(({ symbol }) => symbol),
  );
  /** Every INDmoney holding, to save beside the trades, or null when that is not possible. */
  protected readonly sync = computed(() => {
    const account = this.account();
    if (!account || this.unsaveable().length) return null;
    return account.rows.flatMap(({ value }) => (value ? [value] : []));
  });
  /** In the trades but not at INDmoney, so a saved sync leaves them out of the totals. */
  protected readonly notSynced = computed(() =>
    (this.account()?.missing ?? []).map(({ symbol }) => symbol),
  );
  /** The selected portfolio has a saved sync, which can be deleted from the first step. */
  protected readonly canRemove = computed(
    () =>
      this.step() === 'token' &&
      this.holdings.usSyncs().some(({ portfolio_id }) => portfolio_id === this.portfolioId()),
  );
  protected readonly rows = computed<readonly (ComparisonRow | IndmoneyImportRow)[]>(
    () => this.plan()?.rows ?? this.comparison()?.rows ?? [],
  );
  private readonly choices = signal<ImportChoices<string>>(new Map());
  protected readonly deleteIds = signal<string[]>([]);
  protected readonly importing = signal(false);
  private readonly included = computed(
    () =>
      this.plan()?.rows.flatMap((row) => (this.isIncluded(row) && row.value ? [row.value] : [])) ??
      [],
  );
  protected readonly picks = computed(() =>
    importPicks(this.plan()?.rows.map(({ tracker }) => tracker !== null) ?? [], 'Held'),
  );
  protected readonly missingPicks: readonly QuickSelectOption<'keep' | 'delete'>[] = [
    { value: 'keep', label: 'Keep all' },
    { value: 'delete', label: 'Delete all' },
  ];
  protected readonly missingActions = [
    { label: 'Keep', value: false },
    { label: 'Delete', value: true },
  ];
  /** INDmoney's cash to save as the wallet balance; null when unknown, which is never zero. */
  protected readonly cashToSave = computed(() => {
    const saving = this.plan() ?? this.sync();
    const wallets = saving && !this.walletProblem() ? this.result()?.wallets.value : null;
    if (!wallets?.length) return null;
    return Number(wallets.reduce((sum, { trading }) => sum + trading, 0).toFixed(4));
  });
  protected readonly summary = computed(() => {
    const plan = this.plan();
    if (plan) {
      const count = this.included().length;
      const left = plan.rows.length - count;
      const ready = `${count} ${count === 1 ? 'holding' : 'holdings'} ready to import.`;
      return left ? `${ready} ${left} not ticked.` : ready;
    }
    const comparison = this.comparison();
    if (!comparison) return '';
    const { matched, review, rows } = comparison;
    const compared = `${rows.length} ${rows.length === 1 ? 'row' : 'rows'} compared.`;
    return `${compared} ${matched} with the same shares, ${review} to review.`;
  });
  protected readonly walletProblem = computed(() => {
    const result = this.result();
    return result ? (result.tracker.error ?? result.wallets.error ?? null) : null;
  });
  protected readonly trackerCash = computed(() => {
    const cash = this.result()?.tracker.value?.cash ?? null;
    return cash === null ? 'No entries' : this.money(cash);
  });

  protected readonly balances = BALANCES;
  private readonly compareColumns: Column<ComparisonRow>[] = [
    { key: 'symbol', header: 'Symbol', type: 'custom' },
    { key: 'status', header: 'Status', type: 'custom' },
    { key: 'shares', header: 'Shares', type: 'custom', alignEnd: true },
    { key: 'avgPrice', header: 'Avg. price', type: 'custom', alignEnd: true },
    { key: 'invested', header: 'Invested', type: 'custom', alignEnd: true },
  ];
  protected readonly columns = computed<Column<ComparisonRow>[]>(() =>
    this.plan() ? [IMPORT_CHECK_COLUMN, ...this.compareColumns] : this.compareColumns,
  );

  open(): void {
    const options = this.options();
    const only = options.length === 1 ? options[0].value : null;
    this.forget();
    const known = this.portfolios.scope() ?? only;
    this.portfolioId.set(known);
    this.portfolioKnown.set(known !== null);
    this.visible.set(true);
  }

  protected close(): void {
    // A save cannot be called back, so its outcome is shown first.
    if (this.importing()) return;
    this.visible.set(false);
    this.forget();
  }

  ngOnDestroy(): void {
    this.forget();
  }

  /** Stops any request and drops the token and everything read with it. */
  private forget(): void {
    this.running?.abort();
    this.running = null;
    this.busy.set(false);
    this.clearCredentials();
    this.pasting.set(false);
    this.error.set(null);
    this.profile.set(null);
    this.clearResult();
    this.step.set('token');
  }

  private clearResult(): void {
    this.result.set(null);
    this.choices.set(new Map());
    this.deleteIds.set([]);
  }

  private clearCredentials(): void {
    this.token.set('');
    this.mpin.set('');
    this.code.set('');
  }

  /** Another portfolio can belong to another INDmoney user, so it starts without credentials. */
  protected choosePortfolio(id: string): void {
    if (this.portfolioId() && this.portfolioId() !== id) {
      this.clearCredentials();
      this.pasting.set(false);
    }
    this.portfolioId.set(id);
    this.error.set(null);
  }

  /** Switches between the MPIN and code and a pasted token. */
  protected switchMethod(): void {
    this.clearCredentials();
    this.error.set(null);
    this.pasting.update((pasting) => !pasting);
    this.focusCredential();
  }

  /** Back to the first step, for another token or portfolio. */
  protected restart(): void {
    this.forget();
    this.focusCredential();
  }

  /** The pressed button is gone, so focus moves to the field that replaces it. */
  private focusCredential(): void {
    afterNextRender(() => (this.mpinField() ?? this.tokenField())?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  protected goTo(ledger: 'wallet' | 'trades'): void {
    this.close();
    this.openLedger.emit(ledger);
  }

  protected next(): void {
    if (this.busy()) return;
    if (this.step() === 'token') void this.connect();
    else if (this.plan()) void this.import();
    else if (this.sync()) void this.save();
    else void this.compare();
  }

  protected refresh(): void {
    if (!this.busy()) void this.compare();
  }

  protected isIncluded({ key, value, byDefault }: IndmoneyImportRow): boolean {
    return value !== null && (this.choices().get(key) ?? byDefault);
  }

  protected choose({ key, byDefault }: IndmoneyImportRow, include: boolean): void {
    this.choices.update((choices) => withImportChoice(choices, key, include, byDefault));
    this.error.set(null);
  }

  protected chooseMany(pick: ImportPick): void {
    const rows = this.plan()?.rows ?? [];
    this.choices.set(new Map(rows.map((row) => [row.key, isPicked(pick, row.tracker !== null)])));
    this.error.set(null);
  }

  protected chooseMissing(action: 'keep' | 'delete'): void {
    const missing = this.plan()?.missing ?? [];
    this.deleteIds.set(action === 'delete' ? missing.map(({ id }) => id) : []);
  }

  protected markDeletion(id: string, remove: boolean): void {
    this.deleteIds.update((ids) => (remove ? [...ids, id] : ids.filter((item) => item !== id)));
  }

  private async import(): Promise<void> {
    const portfolioId = this.portfolioId();
    const rows = this.included();
    const cash = this.cashToSave();
    const left = (this.plan()?.rows.length ?? 0) - rows.length;
    if (!portfolioId) return;
    if (!rows.length) return this.error.set('Tick at least one holding to import.');
    this.error.set(null);
    this.busy.set(true);
    this.importing.set(true);
    const { error, deleted } = await this.holdings.importUsHoldings(
      portfolioId,
      rows,
      this.deleteIds(),
      cash,
    );
    this.importing.set(false);
    this.busy.set(false);
    if (error) return this.error.set(error);
    const count = (n: number) => `${n} ${n === 1 ? 'holding' : 'holdings'}`;
    let message = `Imported ${count(rows.length)} from INDmoney into ${this.portfolioName()}.`;
    if (left) message += ` Left out ${left}.`;
    if (deleted) message += ` Deleted ${count(deleted)}.`;
    if (cash !== null) message += ` Wallet balance is now ${this.money(cash)}.`;
    this.close();
    this.notifications.show(message);
  }

  private async save(): Promise<void> {
    const portfolioId = this.portfolioId();
    const rows = this.sync();
    if (!portfolioId || !rows) return;
    await this.write(
      () => this.holdings.saveUsSync(portfolioId, rows, this.cashToSave()),
      () => {
        const count = `${rows.length} ${rows.length === 1 ? 'holding' : 'holdings'}`;
        return `Saved ${count} from INDmoney for ${this.portfolioName()}. Totals now use them.`;
      },
    );
  }

  protected async remove(): Promise<void> {
    const portfolioId = this.portfolioId();
    if (!portfolioId || this.busy()) return;
    await this.write(
      () => this.holdings.removeUsSync(portfolioId),
      () => `Deleted the INDmoney sync for ${this.portfolioName()}. Totals now use your trades.`,
    );
  }

  private async write(action: () => Promise<string | null>, message: () => string): Promise<void> {
    this.error.set(null);
    this.busy.set(true);
    this.importing.set(true);
    const error = await action();
    this.importing.set(false);
    this.busy.set(false);
    if (error) return this.error.set(error);
    const text = message();
    this.close();
    this.saved.emit();
    this.notifications.show(text);
  }

  private async connect(): Promise<void> {
    const portfolio = this.portfolioId();
    if (!portfolio) return this.error.set('Choose a portfolio.');
    if (this.useCodes()) return this.signIn(portfolio);
    const token = this.token().trim();
    if (!token) return this.error.set('Paste the access token from INDmoney.');
    await this.loadProfile(token, this.begin().signal);
  }

  private async signIn(portfolio: string): Promise<void> {
    const mpin = this.mpin().trim();
    // Authenticator apps show the code as two groups of three.
    const totp = this.code().replace(/\s/g, '');
    if (!/^\d{4,8}$/.test(mpin)) return this.error.set('Enter your INDmoney MPIN.');
    if (!/^\d{6}$/.test(totp)) return this.error.set('Enter the 6-digit authenticator code.');
    const { signal } = this.begin();
    const { value, error } = await this.indmoney.signIn({ portfolio, mpin, totp }, signal);
    if (signal.aborted) return;
    // A code works once.
    this.code.set('');
    if (error !== undefined) {
      this.busy.set(false);
      return this.error.set(error);
    }
    this.mpin.set('');
    // If reading the account fails, the new token stays in the token field: INDmoney allows one
    // sign-in a minute, so Connect can try again without another.
    this.token.set(value);
    this.pasting.set(true);
    await this.loadProfile(value, signal);
  }

  private async loadProfile(token: string, signal: AbortSignal): Promise<void> {
    const { value, error } = await this.indmoney.profile(token, signal);
    if (signal.aborted) return;
    this.busy.set(false);
    if (error !== undefined) return this.error.set(error);
    this.token.set(token);
    this.profile.set(value);
    this.step.set('account');
  }

  private async compare(): Promise<void> {
    const portfolioId = this.portfolioId();
    if (!portfolioId) return;
    const { signal } = this.begin();
    // Old figures never stay on screen beside a failed refresh.
    this.clearResult();
    this.step.set('result');
    const [holdings, wallets, tracker] = await Promise.all([
      this.indmoney.holdings(this.token(), signal),
      this.indmoney.wallets(this.token(), signal),
      this.indmoney.tracker(portfolioId),
    ]);
    if (signal.aborted) return;
    this.busy.set(false);
    this.result.set({ at: new Date(), holdings, wallets, tracker });
  }

  private begin(): AbortController {
    this.running = new AbortController();
    this.error.set(null);
    this.busy.set(true);
    return this.running;
  }

  protected accountText({ status, ending }: IndmoneyProfile['accounts'][number]): string {
    const state = status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();
    return ending ? `Account ending ${ending} · ${state}` : `Status: ${state}`;
  }

  protected statusText({ status }: ComparisonRow): string {
    if (status === 'broker-only' && this.plan()) return 'New';
    return STATUS[status];
  }

  /** "INDmoney has 0.5 more shares", for a quantity that differs. */
  protected differenceText({ difference }: ComparisonRow): string {
    if (!difference) return '';
    const shares = formatUnits(Math.abs(difference), 9);
    return `INDmoney has ${shares} ${difference > 0 ? 'more' : 'fewer'}.`;
  }

  protected shares(value: number | string | undefined): string {
    return formatUnits(value === undefined ? null : Number(value), 9);
  }

  protected money(value: number | null | undefined): string {
    return formatMoney(value, 'USD');
  }
}
