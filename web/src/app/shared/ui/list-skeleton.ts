import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SkeletonModule } from '@openng/optimus-ui/skeleton';

/** Placeholder rows while a list or table loads. */
@Component({
  selector: 'app-list-skeleton',
  imports: [SkeletonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="app-card list-skeleton" role="status" aria-busy="true" aria-label="Loading">
      @for (row of rowIndexes(); track row) {
        <div class="skeleton-row">
          <p-skeleton width="45%" height="1rem" />
          <p-skeleton width="25%" height="1rem" />
        </div>
      }
    </div>
  `,
  styles: `
    .list-skeleton {
      padding-block: 4px;
    }
    .skeleton-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      min-block-size: 44px;
    }
    .skeleton-row:not(:last-child) {
      border-block-end: 1px solid var(--app-hairline);
    }
  `,
})
export class ListSkeleton {
  readonly rows = input(5);
  protected readonly rowIndexes = computed(() => Array.from({ length: this.rows() }, (_, i) => i));
}
