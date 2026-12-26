import {
  DestroyRef,
  Directive,
  ElementRef,
  Injectable,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
} from '@angular/core';

const STORAGE_KEY = 'pt-reserved-heights';

interface Saved {
  /** Text wraps differently at another window width, so heights belong to one width. */
  width: number;
  heights: Record<string, number>;
}

/** The last height of each block on this device. Sizes only, never what the block showed. */
@Injectable({ providedIn: 'root' })
export class ReservedHeights {
  private saved = read();

  get(name: string): number | null {
    return this.saved.width === window.innerWidth ? (this.saved.heights[name] ?? null) : null;
  }

  set(name: string, height: number): void {
    if (this.get(name) === height) return;
    const heights = this.saved.width === window.innerWidth ? this.saved.heights : {};
    this.saved = { width: window.innerWidth, heights: { ...heights, [name]: height } };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.saved));
    } catch {
      // Storage may be blocked; the heights then last until the page is closed.
    }
  }
}

/**
 * Keeps a block as tall while its data loads as it was the last time it had loaded, so what is
 * below it does not move under a tap. `appReserveHeight` names the block; nothing is reserved
 * the first time a device shows it.
 */
@Directive({ selector: '[appReserveHeight]', host: { '[style.min-height.px]': 'reserved()' } })
export class ReserveHeight {
  /** The block's name. */
  readonly appReserveHeight = input.required<string>();
  /** True while the block's data loads. */
  readonly reserveWhile = input.required<boolean>();

  private readonly heights = inject(ReservedHeights);
  protected readonly reserved = computed(() =>
    this.reserveWhile() ? this.heights.get(this.appReserveHeight()) : null,
  );

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    const save = () => {
      if (this.reserveWhile()) return;
      // Zero when the block is hidden or being removed.
      const height = host.getBoundingClientRect().height;
      if (height > 0) this.heights.set(this.appReserveHeight(), height);
    };
    // When loading ends (the block may have reached its size before that) and on each resize.
    afterRenderEffect({ read: save });
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(save);
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}

function read(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Saved | null;
    if (saved && typeof saved.width === 'number' && saved.heights) return saved;
  } catch {
    // Blocked or damaged storage: start again.
  }
  return { width: 0, heights: {} };
}
