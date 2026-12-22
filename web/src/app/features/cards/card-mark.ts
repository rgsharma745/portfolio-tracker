import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Decorative miniature shared by a saved card and its bills. */
@Component({
  selector: 'app-card-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[style.background-color]': 'colour()' },
  template: '',
  styles: `
    :host {
      display: inline-block;
      flex: none;
      width: 2.5rem;
      aspect-ratio: 1.55;
      border-radius: 0.3125rem;
      position: relative;
      background-image: radial-gradient(
        circle at 100% 0,
        #ffffff24 0 42%,
        transparent 43% 53%,
        #ffffff1c 54% 65%,
        transparent 66%
      );
      box-shadow: inset 0 0 0 1px #ffffff33;
    }
    :host::before,
    :host::after {
      content: '';
      position: absolute;
      left: 14%;
      border-radius: 2px;
    }
    :host::before {
      top: 24%;
      width: 22%;
      height: 24%;
      background: #f8d593;
    }
    :host::after {
      bottom: 20%;
      width: 54%;
      height: 8%;
      background: repeating-linear-gradient(to right, #ffffffca 0 18%, transparent 18% 27%);
    }
  `,
})
export class CardMark {
  readonly cardId = input.required<string>();
  protected readonly colour = computed(() => {
    const colours = ['#087763', '#4752a0', '#1e5d89', '#88486a', '#815327', '#445467'];
    let index = 0;
    for (const c of this.cardId()) index = (index * 31 + (c.codePointAt(0) ?? 0)) % colours.length;
    return colours[index];
  });
}
