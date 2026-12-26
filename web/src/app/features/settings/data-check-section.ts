import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  Injector,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { TagModule } from '@openng/optimus-ui/tag';
import { DataProblem, DataProblemKind } from '../../core/calc/data-check';
import { DataCheckService } from '../../core/data/data-check.service';
import { RefreshService } from '../../core/data/refresh.service';
import { ErrorState } from '../../shared/ui/error-state';
import { ReserveHeight } from '../../shared/ui/reserve-height.directive';

interface ProblemGroup {
  kind: DataProblemKind;
  title: string;
  hint: string;
  items: DataProblem[];
}

const GROUPS: Record<DataProblemKind, { title: string; hint: string }> = {
  mf_no_code: {
    title: 'Funds without a scheme code',
    hint: 'Add the AMFI scheme code (a number, listed on amfiindia.com or your statement) so the daily NAV job can value these funds.',
  },
  mf_code_not_found: {
    title: 'Scheme codes not found in the AMFI file',
    hint: 'The last NAV job could not find these codes. Check them for typos, or whether the fund was merged or renamed.',
  },
  mf_no_nav: {
    title: 'Funds with no NAV yet',
    hint: 'The NAV job has not priced these codes yet. If this remains after the next daily run, check the code.',
  },
  nps_no_code: {
    title: 'NPS schemes without a scheme code',
    hint: "Add the scheme code (such as SM008001, on NPS Trust's NAV page or your statement) so the daily NAV job can value these schemes.",
  },
  nps_code_not_found: {
    title: 'NPS scheme codes not found',
    hint: 'The last NPS NAV job could not find these codes. Check them for typos, or whether the scheme was renamed.',
  },
  nps_no_nav: {
    title: 'NPS schemes with no NAV yet',
    hint: 'The NAV job has not priced these codes yet. If this remains after the next daily run, check the code.',
  },
  stock_no_price: {
    title: 'Stocks without a price',
    hint: 'Check that the stock symbol or ticker matches the exchange or broker, or set a price under Manual prices below.',
  },
  equity_no_price: {
    title: 'Employee equity lots without a value',
    hint: "Check the company's ticker or private valuation. A missing USD/INR rate can be set under Manual prices below.",
  },
  card_missing_days: {
    title: 'Cards missing a bill day or due day',
    hint: 'Set both days so bill due dates can be computed.',
  },
};

/** Settings › Data check: what the jobs cannot price, grouped with how to fix it. */
@Component({
  selector: 'app-data-check-section',
  imports: [RouterLink, ButtonModule, TagModule, ErrorState, ReserveHeight],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="app-card flex flex-col gap-4"
      aria-labelledby="data-check-title"
      appReserveHeight="data-check"
      [reserveWhile]="check.loading()"
    >
      <div class="flex items-start justify-between gap-3">
        <div>
          <h2 #heading class="section-title" id="data-check-title" tabindex="-1">Data check</h2>
          <p class="section-hint">Holdings the daily jobs cannot value, and incomplete cards.</p>
        </div>
        <button
          pButton
          type="button"
          iconOnly
          rounded
          text
          severity="secondary"
          aria-label="Run data check again"
          [disabled]="check.loading()"
          (click)="check.load()"
        >
          <i class="pi pi-refresh" aria-hidden="true"></i>
        </button>
      </div>

      @if (check.loading() && !groups().length) {
        <!-- One line, as tall as the usual result, so the sections below stay in place. -->
        <p class="result-line muted" role="status">
          <i class="pi pi-spin pi-spinner" aria-hidden="true"></i>
          Checking…
        </p>
      } @else if (check.error(); as message) {
        <app-error-state [message]="message" (retry)="check.load()" />
      } @else if (!groups().length) {
        <p class="result-line all-good" role="status">
          <i class="pi pi-check-circle" aria-hidden="true"></i>
          All good: everything can be valued.
        </p>
      } @else {
        @for (group of groups(); track group.kind) {
          <div class="group" [attr.data-testid]="'check-' + group.kind">
            <h3 class="group-title">
              {{ group.title }}
              <p-tag [value]="'' + group.items.length" severity="warn" />
            </h3>
            <p class="section-hint">{{ group.hint }}</p>
            <ul class="items">
              @for (item of group.items; track item.id) {
                <li class="item">
                  @if (item.edit; as edit) {
                    <a
                      class="item-label"
                      [routerLink]="edit.path"
                      [queryParams]="{ edit: edit.id }"
                      >{{ item.label }}</a
                    >
                  } @else {
                    <span class="item-label">{{ item.label }}</span>
                  }
                  <span class="item-meta">{{ item.detail }} · {{ item.portfolio }}</span>
                </li>
              }
            </ul>
          </div>
        }
      }
    </section>
  `,
  styles: `
    .result-line {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin: 0;
    }
    .muted {
      color: var(--app-text-muted);
    }
    .all-good {
      color: var(--app-up);
      font-weight: var(--app-weight-semibold);
    }
    .group {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
    }
    .group-title {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin: 0;
      font-size: var(--app-size-body);
      font-weight: var(--app-weight-semibold);
    }
    .items {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .item {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0.125rem 0.75rem;
      padding: 0.5rem 0;
      border-bottom: 1px solid var(--app-hairline);
    }
    .item-label {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    #data-check-title:focus {
      outline: none;
    }
    .item a.item-label {
      text-decoration: underline;
    }
    .item-meta {
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
    }
  `,
})
export class DataCheckSection {
  protected readonly check = inject(DataCheckService);
  private readonly refresher = inject(RefreshService);

  protected readonly groups = computed<ProblemGroup[]>(() => {
    const byKind = new Map<DataProblemKind, DataProblem[]>();
    for (const problem of this.check.problems()) {
      byKind.set(problem.kind, [...(byKind.get(problem.kind) ?? []), problem]);
    }
    return (Object.keys(GROUPS) as DataProblemKind[])
      .filter((kind) => byKind.has(kind))
      .map((kind) => ({ kind, ...GROUPS[kind], items: byKind.get(kind) ?? [] }));
  });

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  /** Opened from a "Settings › Data check" link: bring the section into view once. */
  private readonly linked = signal(inject(ActivatedRoute).snapshot.fragment === 'data-check');
  private readonly injector = inject(Injector);

  constructor() {
    // Runs on open and whenever the top bar Refresh is pressed.
    effect(() => {
      this.refresher.tick();
      void this.refresher.track(this.check.load());
    });
    effect(() => {
      // The list is in place by then, so the page is tall enough to scroll to the section.
      if (!this.linked() || this.check.loading()) return;
      this.linked.set(false);
      afterNextRender(
        () => {
          const heading = this.heading().nativeElement;
          heading.focus({ preventScroll: true });
          heading.closest('section')?.scrollIntoView();
        },
        { injector: this.injector },
      );
    });
  }
}
