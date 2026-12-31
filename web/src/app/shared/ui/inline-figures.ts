import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** A number with an optional sign and currency, or a hidden amount. */
const NUMBER = /[+-]?[₹$]?\d+(?:,\d+)*(?:\.\d+)?|••••/g;
const MONEY_UNIT = /^(?:Cr|L)/;
const COUNTED = /^ (?:shares?|units?|held)\b/;

/** The figure that starts with `number`, with its unit, or null for a date or other prose. */
function figure(text: string, number: string, rest: string): string | null {
  if (number === '••••' || number === text) return number;
  if (/[₹$]/.test(number)) return number + (MONEY_UNIT.exec(rest)?.[0] ?? '');
  if (rest.startsWith('%')) return `${number}%`;
  return COUNTED.test(rest) ? number : null;
}

/**
 * Notes and ledger details arrive already formatted. Splits them so the odd parts are figures
 * (money, percentages and counts); dates and prose stay in the UI font.
 */
export function splitFigures(text: string): string[] {
  const parts: string[] = [];
  let end = 0;
  for (const match of text.matchAll(NUMBER)) {
    const found = figure(text, match[0], text.slice(match.index + match[0].length));
    if (found === null) continue;
    parts.push(text.slice(end, match.index), found);
    end = match.index + found.length;
  }
  return [...parts, text.slice(end)];
}

@Component({
  selector: 'app-inline-figures',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@for (part of parts(); track $index) {
    <span [class.app-num]="$odd">{{ part }}</span>
  }`,
})
export class InlineFigures {
  readonly text = input.required<string>();
  protected readonly parts = computed(() => splitFigures(this.text()));
}
