import { DOCUMENT, DestroyRef, Injectable, computed, effect, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';

/** Marks the browser history entry that stands for an open dialog or sheet. */
const MARK = 'ptOverlay';

/** Closes the overlay and returns true, or returns false when it has to stay open. */
type Dismiss = () => boolean;

/**
 * Lets Back close the open dialog or sheet instead of leaving the page. Opening one adds a
 * history entry with the same address, so Back lands on the same page. An overlay closed
 * another way leaves that entry in place: it is used again by the next overlay on the page,
 * and Back passes over it. (Removing it with `history.back()` would race with a navigation
 * started by the same click, such as a link in the More sheet.)
 */
@Injectable({ providedIn: 'root' })
export class OverlayHistory {
  private readonly window = inject(DOCUMENT).defaultView as Window;
  private readonly open: Dismiss[] = [];
  /** Address of the marked entry while the browser is on it. */
  private current = this.markedAddress();

  constructor() {
    const onPop = () => this.onPop();
    this.window.addEventListener('popstate', onPop);
    // Moving to another page leaves the marked entry behind.
    const events = inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationEnd) this.current = this.markedAddress();
    });
    inject(DestroyRef).onDestroy(() => {
      this.window.removeEventListener('popstate', onPop);
      events.unsubscribe();
    });
  }

  /** Registers an open overlay; call the returned function when it has closed. */
  add(dismiss: Dismiss): () => void {
    this.open.push(dismiss);
    this.ensureEntry();
    return () => this.remove(dismiss);
  }

  private remove(dismiss: Dismiss): void {
    const index = this.open.indexOf(dismiss);
    if (index >= 0) this.open.splice(index, 1);
  }

  private onPop(): void {
    const left = this.current;
    this.current = this.markedAddress();
    this.window.history.scrollRestoration = 'auto';

    const top = this.open.at(-1);
    if (top) {
      if (top()) this.remove(top);
      // Still open (or one below it is): the next Back has to be caught too.
      if (this.open.length) this.ensureEntry();
    } else if (this.current === null && left === this.window.location.href) {
      this.window.history.back();
    }
  }

  private ensureEntry(): void {
    const { history } = this.window;
    if (this.markedAddress() === null) {
      // The page behind the overlay stays where it is when Back closes the overlay.
      history.scrollRestoration = 'manual';
      history.pushState({ ...history.state, [MARK]: true }, '');
      history.scrollRestoration = 'auto';
    }
    this.current = this.markedAddress();
  }

  private markedAddress(): string | null {
    return this.window.history.state?.[MARK] ? this.window.location.href : null;
  }
}

/** Makes Back close this overlay while `visible` is true. Call in an injection context. */
export function closeOnBack(visible: () => boolean, dismiss: () => boolean): void {
  const overlays = inject(OverlayHistory);
  const isVisible = computed(visible);
  effect((onCleanup) => {
    // A new function each time, so every opening is registered on its own.
    if (isVisible()) onCleanup(overlays.add(() => dismiss()));
  });
}
