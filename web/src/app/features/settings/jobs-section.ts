import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { TagModule } from '@openng/optimus-ui/tag';
import { JobTriggerService, isTriggerable } from '../../core/data/job-trigger.service';
import { RefreshService } from '../../core/data/refresh.service';
import { JOBS, JobName, JobRun, MarketService } from '../../core/data/market.service';
import { JOB_LABEL, describeRun } from './settings-calc';

/**
 * Settings › Job runs: when each scheduled job last ran and how it went. NAVs and prices can
 * also be run now, once every 30 minutes (JobTriggerService).
 */
@Component({
  selector: 'app-jobs-section',
  imports: [DatePipe, ButtonModule, TagModule],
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
      <ul class="jobs" aria-label="Job runs">
        @for (job of jobs; track job) {
          <li [attr.data-testid]="'job-' + job">
            <span class="job-name">{{ label[job] }}</span>
            @if (market.lastRuns()[job]; as run) {
              <p-tag
                [value]="run.status === 'success' ? 'Succeeded' : 'Failed'"
                [severity]="run.status === 'success' ? 'success' : 'danger'"
              />
              <span class="muted">{{
                run.finished_at ?? run.started_at | date: 'd MMM y, h:mm a'
              }}</span>
              @if (describe(run); as text) {
                <span class="detail">{{ text }}</span>
              }
            } @else {
              <span class="muted">No recent run</span>
            }
            @if (triggerable(job)) {
              <div class="run">
                @if (trigger.nextAllowedAt()[job]; as next) {
                  <span class="muted" [attr.data-testid]="'next-' + job"
                    >Available again at {{ next | date: 'h:mm a' }}</span
                  >
                }
                <button
                  pButton
                  type="button"
                  size="small"
                  severity="secondary"
                  [loading]="trigger.pending() === job"
                  [disabled]="!!trigger.pending() || !!trigger.nextAllowedAt()[job]"
                  [attr.aria-label]="'Run now: ' + label[job]"
                  (click)="run(job)"
                >
                  Run now
                </button>
              </div>
              @if (trigger.notices()[job]; as notice) {
                <p
                  class="notice"
                  role="status"
                  [class.is-error]="notice.kind === 'error'"
                  [attr.data-testid]="'notice-' + job"
                >
                  {{ notice.text }}
                  @if (notice.runUrl) {
                    <a [href]="notice.runUrl" target="_blank" rel="noopener noreferrer"
                      >View on GitHub</a
                    >
                  }
                </p>
              }
            }
          </li>
        }
      </ul>
    </section>
  `,
  styles: `
    .jobs {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .jobs li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem 0.75rem;
      padding-block: 0.75rem;
      border-bottom: 1px solid var(--app-hairline);
    }
    .jobs li:last-child {
      border-bottom: 0;
    }
    .job-name {
      flex: 1 1 12rem;
      font-weight: var(--app-weight-semibold);
    }
    .muted {
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
    }
    .run {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 0.5rem;
      margin-inline-start: auto;
    }
    .run button {
      min-height: 2.75rem;
    }
    .notice {
      flex-basis: 100%;
      margin: 0;
      color: var(--app-text-body);
      font-size: var(--app-size-support);
    }
    .notice.is-error {
      color: var(--app-down);
    }
    .detail {
      flex-basis: 100%;
      color: var(--app-text-body);
      font-size: var(--app-size-support);
      overflow-wrap: anywhere;
    }
  `,
})
export class JobsSection {
  protected readonly market = inject(MarketService);
  protected readonly trigger = inject(JobTriggerService);
  private readonly refresher = inject(RefreshService);
  protected readonly jobs = JOBS;
  protected readonly label: Record<JobName, string> = JOB_LABEL;

  constructor() {
    effect(() => {
      this.refresher.tick();
      void this.refresher.track(this.market.loadJobRuns());
      void this.refresher.track(this.trigger.load());
    });
  }

  protected readonly triggerable = isTriggerable;

  protected run(job: JobName): void {
    if (isTriggerable(job)) void this.trigger.run(job);
  }

  protected describe(run: JobRun): string {
    return describeRun(run);
  }
}
