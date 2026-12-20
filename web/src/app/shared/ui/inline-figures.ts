import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

// Notes and ledger details arrive already formatted. Keep dates and prose in the UI font.
// The capturing group makes the odd parts of split() the numeric runs.
const FIGURES =
  /([+-]?[₹$]\d+(?:,\d+)*(?:\.\d+)?(?:Cr|L)?|(?<![\d,])[+-]?\d+(?:,\d+)*(?:\.\d+)?(?:%|(?= (?:shares?|units?|held)\b))|^[+-]?\d+(?:,\d+)*(?:\.\d+)?$|••••)/;

@Component({
  selector: 'app-inline-figures',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@for (part of parts(); track $index) {
    <span [class.app-num]="$odd">{{ part }}</span>
  }`,
})
export class InlineFigures {
  readonly text = input.required<string>();
  protected readonly parts = computed(() => this.text().split(FIGURES));
}
