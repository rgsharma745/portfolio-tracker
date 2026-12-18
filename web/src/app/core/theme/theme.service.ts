import { DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';

export type ThemeMode = 'system' | 'light' | 'dark';

export const ACCENTS = ['emerald', 'blue', 'violet', 'teal', 'rose', 'slate'] as const;
export type Accent = (typeof ACCENTS)[number];

const STORAGE_KEY = 'pt.theme';
const ACCENT_KEY = 'pt.accent';
const DARK_CLASS = 'app-dark';

/** Applies the colour mode and the independent accent palette to the app root. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly media = this.document.defaultView?.matchMedia?.('(prefers-color-scheme: dark)');
  private readonly systemDark = signal(this.media?.matches ?? false);

  readonly mode = signal<ThemeMode>(storedChoice(STORAGE_KEY, ['system', 'light', 'dark']));
  readonly accent = signal<Accent>(storedChoice(ACCENT_KEY, ACCENTS));
  readonly isDark = computed(() =>
    this.mode() === 'system' ? this.systemDark() : this.mode() === 'dark',
  );

  constructor() {
    this.media?.addEventListener('change', (e) => this.systemDark.set(e.matches));
    effect(() => {
      this.document.documentElement.classList.toggle(DARK_CLASS, this.isDark());
    });
    effect(() => {
      // Repoint only Aura's primary scale. Financial status and chart colours stay independent.
      const style = this.document.documentElement.style;
      const accent = this.accent();
      for (const shade of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]) {
        style.setProperty(`--p-primary-${shade}`, `var(--p-${accent}-${shade})`);
      }
    });
  }

  setMode(mode: ThemeMode): void {
    this.mode.set(mode);
    saveChoice(STORAGE_KEY, mode);
  }

  setAccent(accent: Accent): void {
    this.accent.set(accent);
    saveChoice(ACCENT_KEY, accent);
  }

  toggle(): void {
    this.setMode(this.isDark() ? 'light' : 'dark');
  }
}

function storedChoice<T extends string>(key: string, choices: readonly T[]): T {
  try {
    const saved = localStorage.getItem(key);
    return choices.find((choice) => choice === saved) ?? choices[0];
  } catch {
    return choices[0];
  }
}

function saveChoice(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // In private mode the choice may only last for this session.
  }
}
