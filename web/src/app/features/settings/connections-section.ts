import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { SelectModule } from '@openng/optimus-ui/select';
import { TextareaModule } from '@openng/optimus-ui/textarea';
import { CamsService } from '../../core/data/cams.service';
import { CamsInvestor, ConnectionsService, KiteAccount } from '../../core/data/connections.service';
import { KiteService } from '../../core/data/kite.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { ReserveHeight } from '../../shared/ui/reserve-height.directive';
import {
  CONFIRMATION_MAX,
  CONFIRMATION_TEXT,
  CamsForm,
  KiteForm,
  LABEL_MAX,
  NO_PORTFOLIO,
  SECRET_MAX,
  suggestId,
  validateCamsForm,
  validateKiteForm,
} from './connections-form';

/** Settings › Connections: the Zerodha accounts and CAMS investors the syncs use. */
@Component({
  selector: 'app-connections-section',
  imports: [
    FormsModule,
    ButtonModule,
    EditDialog,
    InputTextModule,
    MessageModule,
    ReserveHeight,
    SelectModule,
    TextareaModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './connections-section.html',
  // The same rows as Settings › Portfolios.
  styleUrl: './portfolios-section.scss',
  styles: `
    .group-title {
      margin: 0;
      font-size: var(--app-size-body);
      font-weight: var(--app-weight-semibold);
    }
    .group-title + .rows {
      margin-block-start: 0.5rem;
    }
  `,
})
export class ConnectionsSection {
  protected readonly service = inject(ConnectionsService);
  private readonly kiteSync = inject(KiteService);
  private readonly camsSync = inject(CamsService);
  private readonly portfolios = inject(PortfolioService);

  protected readonly max = { label: LABEL_MAX, secret: SECRET_MAX, confirmation: CONFIRMATION_MAX };
  protected readonly kite = new DialogForm<KiteForm>('Zerodha account');
  protected readonly cams = new DialogForm<CamsForm>('CAMS investor');

  protected readonly loading = computed(() => !this.service.loaded() && !this.service.error());
  /** Nothing is saved here yet, but the Worker still offers choices from its older settings. */
  protected readonly olderKite = computed(
    () =>
      this.service.loaded() &&
      !this.service.kiteAccounts().length &&
      this.kiteSync.accounts().length > 0,
  );
  protected readonly olderCams = computed(
    () =>
      this.service.loaded() &&
      !this.service.camsInvestors().length &&
      this.camsSync.investors().length > 0,
  );
  protected readonly editedInvestor = computed(() =>
    this.service.camsInvestors().find(({ id }) => id === this.cams.editingId()),
  );
  protected readonly portfolioOptions = computed(() => [
    { label: 'Not set', value: NO_PORTFOLIO },
    ...this.portfolios.portfolios().map(({ id, name }) => ({ label: name, value: id })),
  ]);

  protected openKite(row?: KiteAccount): void {
    const saved = this.service.kiteAccounts().map(({ account }) => account);
    this.kite.show(
      {
        account: row?.account ?? suggestId(saved, this.kiteSync.accounts()),
        label: row?.label ?? '',
        apiKey: row?.api_key ?? '',
        apiSecret: '',
      },
      row?.id,
    );
  }

  protected openCams(row?: CamsInvestor): void {
    const saved = this.service.camsInvestors().map(({ investor }) => investor);
    this.cams.show(
      {
        investor: row?.investor ?? suggestId(saved, this.camsSync.investors()),
        label: row?.label ?? '',
        email: row?.email ?? '',
        pan: '',
        pdfPassword: '',
        gmailEmail: row?.gmail_email ?? '',
        gmailAppPassword: '',
        portfolio: row?.portfolio_id ?? NO_PORTFOLIO,
        confirmationText: row?.confirmation_text ?? CONFIRMATION_TEXT,
      },
      row?.id,
    );
  }

  protected async saveKite(): Promise<void> {
    const row = this.service.kiteAccounts().find(({ id }) => id === this.kite.editingId());
    await this.kite.submit(
      (form) => validateKiteForm(form, row ?? null),
      (value) => this.service.saveKite(value),
    );
  }

  protected async saveCams(): Promise<void> {
    await this.cams.submit(
      (form) => validateCamsForm(form, this.cams.editingId()),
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
