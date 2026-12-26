import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { TagModule } from '@openng/optimus-ui/tag';
import {
  JobTriggerService,
  TriggerNotice,
  isTriggerable,
} from '../../core/data/job-trigger.service';
import { RefreshService } from '../../core/data/refresh.service';
import { JOBS, JobName, JobRun, MarketService } from '../../core/data/market.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { ReserveHeight } from '../../shared/ui/reserve-height.directive';
import { JOB_LABEL, describeRun } from './settings-calc';

interface JobRow {
  id: JobName;
  label: string;
}

/** Constant objects: the table keeps its rows (and the focus on Run now) when data reloads. */
const ROWS: readonly JobRow[] = JOBS.map((id) => ({ id, label: JOB_LABEL[id] }));

/**
 * Settings › Job runs: when each scheduled job last ran and how it went. NAVs and prices can
 * also be run now, once every 30 minutes (JobTriggerService).
 */
@Component({
  selector: 'app-jobs-section',
  imports: [
    DatePipe,
    NgTemplateOutlet,
    ButtonModule,
    TagModule,
    DataTable,
    CardTemplate,
    CellTemplate,
    ReserveHeight,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="app-card flex flex-col gap-3" aria-labelledby="jobs-title">
      <div>
        <h2 class="section-title" id="jobs-title">Job runs</h2>
        <p class="section-hint">
          The latest run of each job in the past 3 days. You can run NAVs and prices once every 30
          minutes.
        </p>
      </div>
      @if (market.error(); as e) {
        <p class="field-error">{{ e }}</p>
      }
      <app-data-table
        label="Job runs"
        [columns]="columns()"
        [rows]="rows"
        [rowTestId]="testId"
        [holdingsLayout]="bp.isMobile()"
        [fitHeight]="true"
        minWidth="36rem"
      >
        <ng-template appCell="label" let-row>
          <span class="job-name">{{ row.label }}</span>
        </ng-template>
        <ng-template appCell="status" let-row>
          <div
            class="status"
            [appReserveHeight]="'job-' + row.id + '-status'"
            [reserveWhile]="!settled()"
          >
            <ng-container
              [ngTemplateOutlet]="status"
              [ngTemplateOutletContext]="{ $implicit: row }"
            />
            @if (!bp.isDesktop()) {
              <ng-container
                [ngTemplateOutlet]="finished"
                [ngTemplateOutletContext]="{ $implicit: row }"
              />
            }
          </div>
        </ng-template>
        <ng-template appCell="finished" let-row>
          <ng-container
            [ngTemplateOutlet]="finished"
            [ngTemplateOutletContext]="{ $implicit: row }"
          />
        </ng-template>
        <ng-template appCell="result" let-row>
          <div
            class="result"
            [appReserveHeight]="'job-' + row.id + '-result'"
            [reserveWhile]="!settled()"
          >
            @if (detail(row.id); as text) {
              <span>{{ text }}</span>
            }
            <ng-container
              [ngTemplateOutlet]="notice"
              [ngTemplateOutletContext]="{ $implicit: row }"
            />
          </div>
        </ng-template>
        <ng-template appCell="action" let-row>
          @if (triggerable(row.id)) {
            <div
              class="action"
              [appReserveHeight]="'job-' + row.id + '-action'"
              [reserveWhile]="!settled()"
            >
              <ng-container
                [ngTemplateOutlet]="runNow"
                [ngTemplateOutletContext]="{ $implicit: row }"
              />
              <ng-container
                [ngTemplateOutlet]="next"
                [ngTemplateOutletContext]="{ $implicit: row }"
              />
            </div>
          }
        </ng-template>

        <ng-template appCard let-row>
          <div
            class="job-card"
            [appReserveHeight]="'job-' + row.id + '-card'"
            [reserveWhile]="!settled()"
          >
            <span class="job-name">{{ row.label }}</span>
            <span class="card-end">
              <ng-container
                [ngTemplateOutlet]="status"
                [ngTemplateOutletContext]="{ $implicit: row }"
              />
            </span>
            <div class="card-facts">
              <ng-container
                [ngTemplateOutlet]="finished"
                [ngTemplateOutletContext]="{ $implicit: row }"
              />
              @if (detail(row.id); as text) {
                <span class="result">{{ text }}</span>
              }
              <ng-container
                [ngTemplateOutlet]="next"
                [ngTemplateOutletContext]="{ $implicit: row }"
              />
            </div>
            @if (triggerable(row.id)) {
              <span class="card-end card-action">
                <ng-container
                  [ngTemplateOutlet]="runNow"
                  [ngTemplateOutletContext]="{ $implicit: row }"
                />
              </span>
            }
            <div class="card-notice">
              <ng-container
                [ngTemplateOutlet]="notice"
                [ngTemplateOutletContext]="{ $implicit: row }"
              />
            </div>
          </div>
        </ng-template>
      </app-data-table>

      <ng-template #status let-row>
        @if (runOf(row.id); as run) {
          <p-tag
            [value]="run.status === 'success' ? 'Succeeded' : 'Failed'"
            [severity]="run.status === 'success' ? 'success' : 'danger'"
          />
        }
      </ng-template>
      <ng-template #finished let-row>
        <span class="muted">
          @if (runOf(row.id); as run) {
            {{ run.finished_at ?? run.started_at | date: 'd MMM y, h:mm a' }}
          } @else {
            {{ noRunText() }}
          }
        </span>
      </ng-template>
      <ng-template #runNow let-row>
        <button
          pButton
          type="button"
          size="small"
          severity="secondary"
          class="run-now"
          [loading]="trigger.pending() === row.id"
          [disabled]="!!trigger.pending() || !!nextAllowed(row.id)"
          [attr.aria-label]="'Run now: ' + row.label"
          (click)="run(row.id)"
        >
          Run now
        </button>
      </ng-template>
      <ng-template #next let-row>
        @if (nextAllowed(row.id); as at) {
          <span class="muted" [attr.data-testid]="'next-' + row.id"
            >Available again at {{ at | date: 'h:mm a' }}</span
          >
        }
      </ng-template>
      <ng-template #notice let-row>
        @if (noticeOf(row.id); as notice) {
          <p
            class="notice"
            role="status"
            [class.is-error]="notice.kind === 'error'"
            [attr.data-testid]="'notice-' + row.id"
          >
            {{ notice.text }}
            @if (notice.runUrl) {
              <a [href]="notice.runUrl" target="_blank" rel="noopener noreferrer">View on GitHub</a>
            }
          </p>
        }
      </ng-template>
    </section>
  `,
  styles: `
    /* Hallmark · component: table · genre: modern-minimal · theme: project tokens · redesign: full · v2.0.0 */
    app-data-table {
      --table-first-column-min-width: 9rem;
    }
    .job-name {
      font-weight: var(--app-weight-semibold);
    }
    .muted {
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
    }
    .result,
    .notice {
      color: var(--app-text-body);
      font-size: var(--app-size-support);
      line-height: 1.5;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    /* Table cells do not wrap by default; the result takes the spare width and wraps. */
    div.result {
      min-inline-size: 9rem;
    }
    .status {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.25rem;
    }
    .notice {
      margin: 0;
    }
    .notice.is-error {
      color: var(--app-down);
    }
    .notice a {
      color: var(--p-primary-color);
      text-decoration: underline;
      text-underline-offset: 0.2em;
      white-space: nowrap;
    }
    .notice a:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 2px;
    }
    .action {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 0.25rem;
    }
    .action .muted {
      max-inline-size: 7rem;
      white-space: normal;
    }
    .run-now {
      min-height: 2.75rem;
      white-space: nowrap;
    }
    .job-card {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      /* Spare height while loading goes below the text, and Run now stays at the bottom. */
      grid-template-rows: auto 1fr;
      gap: 0.25rem 0.75rem;
      padding-block: 0.875rem;
    }
    .card-facts {
      display: grid;
      align-content: start;
      gap: 0.25rem;
    }
    .card-end {
      justify-self: end;
    }
    .card-action {
      align-self: end;
    }
    .card-notice {
      grid-column: 1 / -1;
    }
    .card-notice:empty {
      display: none;
    }
    @media (min-width: 1024px) {
      app-data-table {
        --table-first-column-min-width: 16rem;
      }
      .action .muted {
        max-inline-size: none;
        white-space: nowrap;
      }
    }
    /* The height of row actions in the other tables; touch screens keep 44px. */
    @media (min-width: 1024px) and (pointer: fine) {
      .run-now {
        min-height: calc(2rem + 2px);
      }
    }
  `,
})
export class JobsSection {
  protected readonly market = inject(MarketService);
  protected readonly trigger = inject(JobTriggerService);
  private readonly refresher = inject(RefreshService);
  protected readonly bp = inject(BreakpointService);
  private readonly loaded = signal(false);
  /** Runs and locks have both answered once: every row has its final height. */
  protected readonly settled = signal(false);

  /** On tablets the time sits under the status, so the result and Run now fit without scrolling. */
  protected readonly columns = computed<Column<JobRow>[]>(() => [
    { key: 'label', header: 'Job', sortable: false },
    { key: 'status', header: this.bp.isDesktop() ? 'Status' : 'Last run', type: 'custom' },
    ...(this.bp.isDesktop()
      ? [{ key: 'finished', header: 'Last run', type: 'custom' } as const]
      : []),
    { key: 'result', header: 'Result', type: 'custom' },
    { key: 'action', header: 'Run now', type: 'custom', hiddenHeader: true, alignEnd: true },
  ]);
  protected readonly rows = ROWS;
  protected readonly noRunText = computed(() => {
    if (!this.loaded()) return 'Loading…';
    return this.market.error() ? 'Not available' : 'No recent run';
  });

  constructor() {
    effect(() => {
      this.refresher.tick();
      const loads = [this.loadRuns(), this.trigger.load()];
      for (const load of loads) void this.refresher.track(load);
      void Promise.allSettled(loads).then(() => this.settled.set(true));
    });
  }

  protected readonly triggerable = isTriggerable;

  protected run(job: JobName): void {
    if (isTriggerable(job)) void this.trigger.run(job);
  }

  protected readonly testId = (row: JobRow): string => 'job-' + row.id;

  protected runOf(job: JobName): JobRun | undefined {
    return this.market.lastRuns()[job];
  }

  protected detail(job: JobName): string {
    const run = this.runOf(job);
    return run ? describeRun(run) : '';
  }

  protected nextAllowed(job: JobName): string | undefined {
    return isTriggerable(job) ? this.trigger.nextAllowedAt()[job] : undefined;
  }

  protected noticeOf(job: JobName): TriggerNotice | undefined {
    return isTriggerable(job) ? this.trigger.notices()[job] : undefined;
  }

  private async loadRuns(): Promise<void> {
    try {
      await this.market.loadJobRuns();
    } finally {
      this.loaded.set(true);
    }
  }
}
