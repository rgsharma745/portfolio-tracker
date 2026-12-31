import { SuccessNotifications } from '../../shared/ui/success-notifications';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { localIsoDate } from '../../core/calc/common';
import { HoldingsService } from '../../core/data/holdings.service';
import { MarketService } from '../../core/data/market.service';
import { Market } from '../../core/calc/stocks';
import { EquityService } from '../../core/data/equity.service';
import { formatMoney } from '../../shared/format/money';
import { formatDate } from '../../shared/format/number';
import { FormErrors } from '../../shared/format/validation';
import { OverrideForm, OverrideKind, validateOverrideForm } from './settings-calc';
import { DateInput } from '../../shared/ui/date-input';
import { ReserveHeight } from '../../shared/ui/reserve-height.directive';
import { SuggestInput } from '../../shared/ui/suggest-input';
import { retryAdvice } from '../../core/data/connection';

interface OverrideRow {
  kind: OverrideKind;
  key: string;
  label: string;
  value: string;
  date: string;
  market?: string;
  symbol?: string;
}

/**
 * Settings › Manual prices: set a stock's price or the USD/INR rate by hand (for example
 * when a source is down). The jobs never overwrite a manual value until it is removed.
 */
@Component({
  selector: 'app-prices-section',
  imports: [
    ReserveHeight,
    SuggestInput,
    FormsModule,
    ButtonModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    SelectButtonModule,
    DateInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="app-card flex flex-col gap-4" aria-labelledby="prices-title">
      <div appReserveHeight="manual-prices" [reserveWhile]="pricesLoading()">
        <h2 class="section-title" id="prices-title">Manual prices</h2>
        <p class="section-hint">
          Set a price by hand when a source is wrong or missing. The daily jobs leave it alone until
          you remove it.
          @if (autoRate(); as rate) {
            Current USD/INR: <span class="app-num">{{ rate }}</span>.
          }
        </p>

        @if (overrides().length) {
          <ul class="overrides" aria-label="Manual prices">
            @for (o of overrides(); track o.key) {
              <li>
                <span>
                  <strong>{{ o.label }}</strong>
                  <span class="app-num"> {{ o.value }}</span>
                  <span class="muted"> · {{ o.date }}</span>
                </span>
                <button
                  pButton
                  type="button"
                  text
                  severity="secondary"
                  [disabled]="busy()"
                  [attr.aria-label]="'Remove manual price for ' + o.label"
                  (click)="remove(o)"
                >
                  Remove
                </button>
              </li>
            }
          </ul>
        }
      </div>

      <form class="form-grid" (ngSubmit)="save()" novalidate>
        <span id="override-kind" class="visually-hidden">What to set</span>
        <p-selectbutton
          [options]="kinds"
          optionLabel="label"
          optionValue="value"
          [ngModel]="form().kind"
          (ngModelChange)="set('kind', $event)"
          [allowEmpty]="false"
          ariaLabelledBy="override-kind"
          name="kind"
        />
        <div class="form-row">
          @if (form().kind === 'stock') {
            <div class="field">
              <label id="override-market-label" for="override-market">Market</label>
              <p-select
                inputId="override-market"
                [required]="true"
                ariaLabelledBy="override-market-label"
                name="market"
                [options]="markets"
                optionLabel="label"
                optionValue="value"
                [ngModel]="stockMarket()"
                (ngModelChange)="stockMarket.set($event)"
              />
            </div>
            <div class="field">
              <label for="override-symbol">Symbol</label>
              <app-suggest-input
                inputId="override-symbol"
                [required]="true"
                [options]="symbols()"
                dropdownLabel="Show symbols"
                [value]="form().symbol"
                (valueChange)="set('symbol', $event)"
              />
              @if (errors().symbol; as e) {
                <p class="field-error">{{ e }}</p>
              }
            </div>
          }
          <div class="field">
            <label for="override-price">{{ priceLabel() }}</label>
            <input
              pInputText
              id="override-price"
              required
              name="price"
              inputmode="decimal"
              autocomplete="off"
              [ngModel]="form().price"
              (ngModelChange)="set('price', $event)"
            />
            @if (errors().price; as e) {
              <p class="field-error">{{ e }}</p>
            }
          </div>
          <div class="field">
            <label for="override-date">As of</label>
            <app-date-input
              inputId="override-date"
              [required]="true"
              [maxDate]="today"
              [value]="form().date"
              (valueChange)="set('date', $event)"
            />
            @if (errors().date; as e) {
              <p class="field-error">{{ e }}</p>
            }
          </div>
        </div>
        @if (error(); as message) {
          <p-message severity="error">{{ message }}</p-message>
        }
        <div>
          <button pButton type="submit" [disabled]="busy()">Set manual price</button>
        </div>
      </form>
    </section>
  `,
  styles: `
    .overrides {
      margin: 1rem 0 0;
      padding: 0;
      list-style: none;
    }
    .overrides li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.25rem 0.75rem;
      min-height: 2.75rem;
      border-bottom: 1px solid var(--app-hairline);
    }
    .overrides .p-button-text {
      color: var(--app-text-body);
    }
    .muted {
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
    }
  `,
})
export class PricesSection implements OnInit {
  private readonly notifications = inject(SuccessNotifications);
  private readonly holdings = inject(HoldingsService);
  private readonly equity = inject(EquityService);
  private readonly market = inject(MarketService);
  protected readonly today = localIsoDate();
  protected readonly stockMarket = signal<Market>('IN');
  protected readonly markets: { label: string; value: Market }[] = [
    { label: 'India', value: 'IN' },
    { label: 'US', value: 'US' },
  ];
  protected readonly kinds: { label: string; value: OverrideKind }[] = [
    { label: 'Stock price', value: 'stock' },
    { label: 'USD/INR rate', value: 'usdinr' },
  ];

  protected readonly form = signal<OverrideForm>({
    kind: 'stock',
    symbol: '',
    price: '',
    date: this.today,
  });
  protected readonly errors = signal<FormErrors<OverrideForm>>({});
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Only the first load: a refresh keeps the prices already shown. */
  protected readonly pricesLoading = computed(
    () => !this.holdings.loaded() && !this.holdings.error(),
  );
  protected readonly symbols = computed(() => {
    const market = this.stockMarket();
    const symbols = [
      ...this.holdings
        .stocks()
        .filter((s) => s.market === market)
        .map((s) => s.symbol),
      ...this.equity
        .ledger()
        .securities.filter((s) => s.market === market)
        .flatMap((s) => (s.symbol ? [s.symbol] : [])),
    ];
    return [...new Set(symbols)].sort((a, b) => a.localeCompare(b));
  });
  protected readonly priceLabel = computed(() => {
    if (this.form().kind === 'usdinr') return 'Rate (₹ per $1)';
    if (this.stockMarket() === 'US') return 'Price ($)';
    return 'Price (₹)';
  });
  protected readonly autoRate = computed(() => {
    const fx = this.holdings.fx().find((r) => r.pair === 'USDINR');
    if (!fx) return '';
    const manual = fx.is_manual ? ', manual' : '';
    return `₹${fx.rate} (${formatDate(fx.rate_date)}${manual})`;
  });
  protected readonly overrides = computed<OverrideRow[]>(() => {
    const rows: OverrideRow[] = this.holdings
      .prices()
      .filter((p) => p.is_manual)
      .map((p) => {
        const currency = p.market === 'US' ? 'USD' : 'INR';
        let value: string;
        if (p.market === 'UNASSIGNED') {
          value = String(p.close);
        } else {
          value = formatMoney(p.close, currency, { digits: 2 });
        }
        return {
          kind: 'stock',
          key: `stock:${p.market}:${p.symbol}`,
          label: `${p.symbol} (${p.market === 'UNASSIGNED' ? 'choose market' : p.market})`,
          market: p.market,
          symbol: p.symbol,
          value,
          date: formatDate(p.price_date),
        };
      });
    const fx = this.holdings.fx().find((r) => r.pair === 'USDINR' && r.is_manual);
    if (fx) {
      rows.push({
        kind: 'usdinr',
        key: 'usdinr',
        label: 'USD/INR',
        value: `₹${fx.rate}`,
        date: formatDate(fx.rate_date),
      });
    }
    return rows;
  });

  ngOnInit(): void {
    void this.equity.load();
  }

  protected set<K extends keyof OverrideForm>(key: K, value: OverrideForm[K]): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  protected async save(): Promise<void> {
    const { errors, value } = validateOverrideForm(this.form(), this.today);
    this.errors.set(errors);
    if (!value) return;
    const name = value.kind === 'usdinr' ? 'USD/INR rate' : `price for ${value.symbol}`;
    const saved = await this.run(
      () =>
        value.kind === 'usdinr'
          ? this.market.setUsdInr(value.price, value.date)
          : this.market.setStockPrice(this.stockMarket(), value.symbol, value.price, value.date),
      `Saved the manual ${name}.`,
    );
    if (saved) {
      this.form.update((f) => ({ ...f, symbol: '', price: '' }));
    }
  }

  protected remove(row: OverrideRow): void {
    void this.run(
      () =>
        row.kind === 'usdinr'
          ? this.market.removeUsdInrOverride()
          : this.market.removeStockOverride(row.market ?? '', row.symbol ?? ''),
      `Removed the manual price for ${row.label}. The next price job fills it in again.`,
    );
  }

  private async run(write: () => Promise<string | null>, success: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.error.set(null);
    try {
      const error = await write();
      this.error.set(error);
      if (error === null) this.notifications.show(success);
      return error === null;
    } catch {
      this.error.set(`Could not update the manual price. ${retryAdvice()}`);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
