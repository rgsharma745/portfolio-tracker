import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { KiteService } from '../../core/data/kite.service';
import { ErrorState } from '../../shared/ui/error-state';

/**
 * Zerodha redirects here after its login (`?status=success&request_token=…&account=…&state=…`).
 * Checks the login started in this tab, fetches the holdings through the Worker and opens the
 * Stocks import preview. The one-time token is removed from the address bar straight away.
 */
@Component({
  selector: 'app-kite-callback',
  imports: [ErrorState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error(); as message) {
      <app-error-state title="Could not sync from Zerodha" [message]="message" (retry)="retry()" />
    } @else {
      <section class="app-card state" role="status">
        <i class="pi pi-spin pi-spinner state-icon" aria-hidden="true"></i>
        <h2 class="state-title">Sync from Kite</h2>
        <p class="state-message">Reading holdings from Zerodha…</p>
      </section>
    }
  `,
  styleUrl: '../../shared/ui/state.scss',
})
export class KiteCallbackPage implements OnInit {
  private readonly kite = inject(KiteService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly params = inject(ActivatedRoute).snapshot.queryParamMap;
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    void this.complete();
  }

  private async complete(): Promise<void> {
    const status = this.params.get('status');
    const requestToken = this.params.get('request_token');
    const account = this.params.get('account');
    const state = this.params.get('state');
    // Keep the one-time token out of history and out of anything that copies the address.
    this.location.replaceState('/stocks/kite-callback');

    const pending = this.kite.takePending();
    if (status !== 'success') {
      this.error.set('The Zerodha login was cancelled or failed. Nothing was changed.');
      return;
    }
    if (!pending || pending.state !== state || pending.account !== account) {
      this.error.set('This Zerodha login was not started from this tab. Sync again.');
      return;
    }
    if (!requestToken) {
      this.error.set('Zerodha did not return a login token. Sync again.');
      return;
    }

    const result = await this.kite.fetchHoldings(pending.account, requestToken);
    if ('error' in result) {
      this.error.set(result.error);
      return;
    }
    if (!this.kite.accounts().length) await this.kite.loadAccounts();
    const option = this.kite.accounts().find((a) => a.id === pending.account) ?? {
      id: pending.account,
      label: pending.account,
    };
    this.kite.setHandoff({
      account: option,
      portfolioId: pending.portfolioId,
      holdings: result.holdings,
    });
    await this.router.navigate(['/stocks/india'], { replaceUrl: true });
  }

  /** Back to Stocks with the Sync from Kite dialog open. */
  protected retry(): void {
    void this.router.navigate(['/stocks/india'], {
      queryParams: { sync: 'kite' },
      replaceUrl: true,
    });
  }
}
