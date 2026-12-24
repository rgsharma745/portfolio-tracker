import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { SelectModule } from '@openng/optimus-ui/select';
import { TagModule } from '@openng/optimus-ui/tag';
import { ToggleSwitchModule } from '@openng/optimus-ui/toggleswitch';
import {
  PORTFOLIO_NAME_MAX,
  Portfolio,
  PortfolioContents,
  PortfolioService,
} from '../../core/data/portfolio.service';
import { closeOnBack } from '../../shared/ui/close-on-back';
import { retryAdvice } from '../../core/data/connection';

const SLAB_NOT_SET = 'none';
const SLAB_OPTIONS = [
  { label: 'Not set', value: SLAB_NOT_SET },
  ...[0, 5, 10, 15, 20, 25, 30].map((rate) => ({ label: `${rate}%`, value: String(rate) })),
];

/** Settings › Portfolios: add, edit (name and tax slab), reorder, (de)activate, delete with strong confirmation. */
@Component({
  selector: 'app-portfolios-section',
  imports: [
    FormsModule,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TagModule,
    ToggleSwitchModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './portfolios-section.html',
  styleUrl: './portfolios-section.scss',
})
export class PortfoliosSection {
  private readonly notifications = inject(SuccessNotifications);
  protected readonly service = inject(PortfolioService);
  protected readonly maxLength = PORTFOLIO_NAME_MAX;

  protected readonly newName = signal('');
  protected readonly editingId = signal<string | null>(null);
  protected readonly editName = signal('');
  protected readonly editSlab = signal(SLAB_NOT_SET);
  protected readonly slabOptions = SLAB_OPTIONS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly deleting = signal<Portfolio | null>(null);
  protected readonly deleteContents = signal<PortfolioContents | null>(null);
  protected readonly deleteConfirm = signal('');
  protected readonly deleteOpen = computed(() => this.deleting() !== null);
  protected readonly deleteAllowed = computed(
    () => this.deleteConfirm().trim() === this.deleting()?.name,
  );

  constructor() {
    closeOnBack(this.deleteOpen, () => {
      this.closeDelete();
      return true;
    });
  }

  protected async add(): Promise<void> {
    if (await this.run(() => this.service.create(this.newName()), 'Portfolio added'))
      this.newName.set('');
  }

  protected startEdit(portfolio: Portfolio): void {
    this.error.set(null);
    this.editingId.set(portfolio.id);
    this.editName.set(portfolio.name);
    this.editSlab.set(slabValue(portfolio));
  }

  protected async saveEdit(portfolio: Portfolio): Promise<void> {
    const slab = this.editSlab();
    if (this.editName().trim() === portfolio.name && slab === slabValue(portfolio)) {
      this.editingId.set(null);
      return;
    }
    if (
      await this.run(
        () =>
          this.service.update(
            portfolio.id,
            this.editName(),
            slab === SLAB_NOT_SET ? null : Number(slab),
          ),
        'Portfolio updated',
      )
    ) {
      this.editingId.set(null);
    }
  }

  protected move(portfolio: Portfolio, direction: -1 | 1): void {
    void this.run(() => this.service.move(portfolio.id, direction), 'Portfolio reordered');
  }

  protected setActive(portfolio: Portfolio, isActive: boolean): void {
    void this.run(
      () => this.service.setActive(portfolio.id, isActive),
      isActive ? 'Portfolio activated' : 'Portfolio deactivated',
    );
  }

  protected async askDelete(portfolio: Portfolio): Promise<void> {
    this.deleteConfirm.set('');
    this.deleteContents.set(null);
    this.deleting.set(portfolio);
    this.deleteContents.set(await this.service.contents(portfolio.id));
  }

  protected closeDelete(): void {
    this.deleting.set(null);
  }

  protected async confirmDelete(): Promise<void> {
    const portfolio = this.deleting();
    if (!portfolio || !this.deleteAllowed()) return;
    if (await this.run(() => this.service.remove(portfolio.id), 'Portfolio deleted'))
      this.closeDelete();
  }

  protected async deactivateInstead(): Promise<void> {
    const portfolio = this.deleting();
    if (!portfolio) return;
    if (await this.run(() => this.service.setActive(portfolio.id, false), 'Portfolio deactivated'))
      this.closeDelete();
  }

  /** Runs a write, tracking busy/error state. Returns true on success. */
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
      this.error.set(`Could not update portfolios. ${retryAdvice()}`);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}

function slabValue({ tax_slab: slab }: Portfolio): string {
  return slab === null ? SLAB_NOT_SET : String(slab);
}
