import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { TagModule } from '@openng/optimus-ui/tag';
import { TextareaModule } from '@openng/optimus-ui/textarea';
import {
  CamsInvestor,
  ConnectionsService,
  IndmoneyAccount,
  KiteAccount,
} from '../../core/data/connections.service';
import { Portfolio, PortfolioService } from '../../core/data/portfolio.service';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { ReserveHeight } from '../../shared/ui/reserve-height.directive';
import {
  CONFIRMATION_MAX,
  CONFIRMATION_TEXT,
  CamsForm,
  IndmoneyForm,
  KiteForm,
  SECRET_MAX,
  validateCamsForm,
  validateIndmoneyForm,
  validateKiteForm,
} from './connections-form';

interface PortfolioConnections {
  portfolio: Portfolio;
  kite: KiteAccount | null;
  cams: CamsInvestor | null;
  indmoney: IndmoneyAccount | null;
}

/** Settings › Connections: the Zerodha, CAMS and INDmoney accounts each portfolio syncs with. */
@Component({
  selector: 'app-connections-section',
  imports: [
    FormsModule,
    ButtonModule,
    EditDialog,
    InputTextModule,
    MessageModule,
    ReserveHeight,
    TagModule,
    TextareaModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './connections-section.html',
  styleUrl: './connections-section.scss',
})
export class ConnectionsSection {
  protected readonly service = inject(ConnectionsService);
  protected readonly portfolios = inject(PortfolioService);

  protected readonly max = { secret: SECRET_MAX, confirmation: CONFIRMATION_MAX };
  protected readonly kite = new DialogForm<KiteForm>('Zerodha connection');
  protected readonly cams = new DialogForm<CamsForm>('CAMS connection');
  protected readonly indmoney = new DialogForm<IndmoneyForm>('INDmoney connection');
  /** The portfolio the open dialog is about. */
  protected readonly target = signal<PortfolioConnections | null>(null);

  protected readonly loaded = computed(() => this.service.loaded() && this.portfolios.loaded());
  protected readonly loading = computed(
    () => !this.loaded() && !this.service.error() && !this.portfolios.error(),
  );
  /** Active portfolios, and inactive ones whose saved connection can still be removed. */
  protected readonly groups = computed<PortfolioConnections[]>(() =>
    this.portfolios
      .portfolios()
      .map((portfolio) => ({
        portfolio,
        kite: this.service.kiteAccounts().find((k) => k.portfolio_id === portfolio.id) ?? null,
        cams: this.service.camsInvestors().find((c) => c.portfolio_id === portfolio.id) ?? null,
        indmoney:
          this.service.indmoneyAccounts().find((i) => i.portfolio_id === portfolio.id) ?? null,
      }))
      .filter(
        ({ portfolio, kite, cams, indmoney }) => portfolio.is_active || kite || cams || indmoney,
      ),
  );

  /** The label of a connection's button. */
  protected action(saved: object | null): string {
    return saved ? 'Edit' : 'Connect';
  }

  protected openKite(group: PortfolioConnections): void {
    this.target.set(group);
    this.kite.show({ apiKey: group.kite?.api_key ?? '', apiSecret: '' }, group.kite?.id);
  }

  protected openCams(group: PortfolioConnections): void {
    this.target.set(group);
    const row = group.cams;
    this.cams.show(
      {
        email: row?.email ?? '',
        pan: '',
        pdfPassword: '',
        gmailEmail: row?.gmail_email ?? '',
        gmailAppPassword: '',
        confirmationText: row?.confirmation_text ?? CONFIRMATION_TEXT,
      },
      row?.id,
    );
  }

  protected openIndmoney(group: PortfolioConnections): void {
    this.target.set(group);
    this.indmoney.show({ clientId: group.indmoney?.client_id ?? '' }, group.indmoney?.id);
  }

  protected async saveIndmoney(): Promise<void> {
    const target = this.target();
    if (!target) return;
    await this.indmoney.submit(
      (form) => validateIndmoneyForm(form, target.portfolio.id),
      (value) => this.service.saveIndmoney(value),
    );
  }

  protected removeIndmoney(): void {
    const id = this.indmoney.editingId();
    if (id) void this.indmoney.remove(() => this.service.removeIndmoney(id));
  }

  protected async saveKite(): Promise<void> {
    const target = this.target();
    if (!target) return;
    await this.kite.submit(
      (form) => validateKiteForm(form, target.portfolio.id, target.kite),
      (value) => this.service.saveKite(value),
    );
  }

  protected async saveCams(): Promise<void> {
    const target = this.target();
    if (!target) return;
    await this.cams.submit(
      (form) => validateCamsForm(form, target.portfolio.id, target.cams !== null),
      (value) => this.service.saveCams(value),
    );
  }

  protected removeKite(): void {
    const id = this.kite.editingId();
    if (id) void this.kite.remove(() => this.service.removeKite(id));
  }

  protected removeCams(): void {
    const id = this.cams.editingId();
    if (id) void this.cams.remove(() => this.service.removeCams(id));
  }
}
