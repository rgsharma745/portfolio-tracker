import { DOCUMENT, Injectable, computed, inject, signal } from '@angular/core';

/** Breakpoints from AGENTS.md. Layout visibility uses CSS media queries; this is for behaviour. */
export const TABLET_MIN = 768;
export const DESKTOP_MIN = 1024;

const TEXT_ENTRY = `:is(
  textarea,
  input:not([type]),
  input:is([type='text'], [type='search'], [type='email'], [type='number'], [type='password'], [type='tel'], [type='url'])
):not([readonly]):not([inputmode='none'])`;

@Injectable({ providedIn: 'root' })
export class BreakpointService {
  private readonly document = inject(DOCUMENT);
  private readonly view = this.document.defaultView;
  private readonly width = signal(this.view?.innerWidth ?? DESKTOP_MIN);
  private readonly keyboard = signal(false);

  readonly isMobile = computed(() => this.width() < TABLET_MIN);
  readonly isTablet = computed(() => this.width() >= TABLET_MIN && this.width() < DESKTOP_MIN);
  readonly isDesktop = computed(() => this.width() >= DESKTOP_MIN);
  readonly isKeyboardOpen = this.keyboard.asReadonly();

  constructor() {
    const view = this.view;
    if (!view) return;
    const viewport = view.visualViewport;
    const updateKeyboard = () => {
      if (!viewport) return;
      // Ignore pinch zoom and small changes from browser chrome. Once detected,
      // wait for the viewport to recover so the bar stays hidden during dismissal.
      const obscured = view.innerHeight - viewport.height;
      this.keyboard.set(
        this.isMobile() &&
          Math.abs(viewport.scale - 1) < 0.01 &&
          obscured > 120 &&
          (this.keyboard() || this.document.activeElement?.matches(TEXT_ENTRY) === true),
      );
    };
    view.addEventListener(
      'resize',
      () => {
        this.width.set(view.innerWidth);
        updateKeyboard();
      },
      { passive: true },
    );
    if (viewport) {
      viewport.addEventListener('resize', updateKeyboard, { passive: true });
      this.document.addEventListener('focusin', updateKeyboard);
    }
  }
}
