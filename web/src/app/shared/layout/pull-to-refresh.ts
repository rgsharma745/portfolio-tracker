import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  computed,
  effect,
  inject,
  output,
  signal,
} from '@angular/core';
import { RefreshService } from '../../core/data/refresh.service';
import { BreakpointService } from './breakpoint.service';

/** How far the indicator must come down, in px, for letting go to refresh. */
export const PULL_THRESHOLD = 64;
const MAX_OFFSET = 88;
/** The indicator moves half as far as the finger, so a refresh takes a deliberate pull. */
const RESISTANCE = 0.5;

const PULL_AREA = '.topbar, main';
/** Dialogs, sheets and popovers scroll by themselves and may hold unsaved input. */
const OVERLAY = '[role="dialog"], dialog';
const MODAL = '[aria-modal="true"], dialog[open]';

/**
 * Pull down from the top of a page to refresh, on phones only. It reloads data, not the page;
 * `html` turns off the browser's own pull to reload (styles.scss). The Refresh button does the
 * same for everyone else, so the indicator is hidden from screen readers.
 */
@Component({
  selector: 'app-pull-to-refresh',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="indicator"
      data-testid="pull-to-refresh"
      aria-hidden="true"
      [class.pulling]="pulling()"
      [class.shown]="offset() > 0"
      [class.ready]="ready()"
      [style.transform]="'translate(-50%, ' + offset() + 'px)'"
    >
      <i
        class="pi pi-refresh"
        [class.pi-spin]="refreshing()"
        [style.rotate]="refreshing() ? null : offset() * 3 + 'deg'"
      ></i>
    </div>
  `,
  styles: `
    .indicator {
      position: fixed;
      z-index: 30;
      inset-block-start: calc(var(--app-safe-area-top) - 3rem);
      inset-inline-start: 50%;
      display: grid;
      place-items: center;
      inline-size: 2.5rem;
      block-size: 2.5rem;
      border: 1px solid var(--app-hairline);
      border-radius: 50%;
      background: var(--app-bg);
      color: var(--app-text-muted);
      box-shadow: 0 2px 8px rgb(0 0 0 / 20%);
      visibility: hidden;
      pointer-events: none;
      transition:
        transform 0.2s ease-out,
        visibility 0.2s;
    }
    .shown {
      visibility: visible;
    }
    .pulling {
      transition: none;
    }
    .ready {
      color: var(--p-primary-color);
    }
    @media (prefers-reduced-motion: reduce) {
      .indicator {
        transition: none;
      }
      .pi-spin {
        animation: none;
        opacity: 0.4;
      }
    }
  `,
})
export class PullToRefresh {
  private readonly document = inject(DOCUMENT);
  private readonly breakpoint = inject(BreakpointService);
  private readonly refresher = inject(RefreshService);

  /** Let go past the threshold. */
  readonly refresh = output();

  private start: { x: number; y: number } | null = null;
  private readonly distance = signal(0);
  protected readonly pulling = signal(false);
  protected readonly refreshing = signal(false);
  protected readonly offset = computed(() =>
    this.refreshing() ? PULL_THRESHOLD : this.distance(),
  );
  protected readonly ready = computed(() => this.offset() >= PULL_THRESHOLD);

  constructor() {
    const start = (event: TouchEvent) => this.onStart(event);
    const move = (event: TouchEvent) => this.onMove(event);
    const end = () => this.onEnd();
    const cancel = () => this.reset();
    this.document.addEventListener('touchstart', start, { passive: true });
    // Not passive: a pull has to stop the browser's own overscroll. It is always attached
    // because Safari ignores a listener added once the touch has started.
    this.document.addEventListener('touchmove', move, { passive: false });
    this.document.addEventListener('touchend', end);
    this.document.addEventListener('touchcancel', cancel);
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('touchstart', start);
      this.document.removeEventListener('touchmove', move);
      this.document.removeEventListener('touchend', end);
      this.document.removeEventListener('touchcancel', cancel);
    });
    effect(() => {
      if (!this.refresher.busy()) this.refreshing.set(false);
    });
  }

  private onStart(event: TouchEvent): void {
    this.reset();
    if (event.touches.length !== 1 || !this.canPull(event.target)) return;
    const { clientX: x, clientY: y } = event.touches[0];
    this.start = { x, y };
  }

  private onMove(event: TouchEvent): void {
    if (!this.start) return;
    // A second finger is a pinch, and a move that cannot be cancelled is already a scroll.
    if (event.touches.length !== 1 || !event.cancelable) {
      this.reset();
      return;
    }
    const dx = event.touches[0].clientX - this.start.x;
    const dy = event.touches[0].clientY - this.start.y;
    if (!this.pulling()) {
      if (dx === 0 && dy === 0) return;
      // The first move decides: up or sideways belongs to the page.
      if (dy <= Math.abs(dx)) {
        this.reset();
        return;
      }
      this.pulling.set(true);
    }
    event.preventDefault();
    this.distance.set(Math.min(Math.max(dy, 0) * RESISTANCE, MAX_OFFSET));
  }

  private onEnd(): void {
    const refresh = this.pulling() && this.ready();
    this.reset();
    if (!refresh) return;
    this.refresh.emit();
    // The effect above clears it once the data is back.
    this.refreshing.set(this.refresher.busy());
  }

  private reset(): void {
    this.start = null;
    this.pulling.set(false);
    this.distance.set(0);
  }

  private canPull(target: EventTarget | null): boolean {
    const view = this.document.defaultView;
    if (!view || !(target instanceof Element)) return false;
    return (
      this.breakpoint.isMobile() &&
      !this.refreshing() &&
      view.scrollY <= 0 &&
      (view.visualViewport?.scale ?? 1) <= 1.01 &&
      target.closest(PULL_AREA) !== null &&
      target.closest(OVERLAY) === null &&
      this.document.querySelector(MODAL) === null &&
      !insideScrolled(target)
    );
  }
}

/** A list or table around the touch is scrolled down, so the pull scrolls that back up. */
function insideScrolled(target: Element): boolean {
  for (let el: Element | null = target; el; el = el.parentElement) {
    if (el.scrollTop > 0) return true;
  }
  return false;
}
