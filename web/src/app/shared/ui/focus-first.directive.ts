import { DOCUMENT, Directive, ElementRef, afterNextRender, inject } from '@angular/core';
import { DomHandler } from '@openng/optimus-ui/dom';

/**
 * Focuses the first field when a form opens, unless one of its fields has the focus already.
 * Optimus UI's `pAutoFocus` does not check: it moved the focus away from a field tapped right
 * after opening, and what was typed next went into the first field.
 */
@Directive({ selector: '[appFocusFirst]' })
export class FocusFirst {
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const document = inject(DOCUMENT);
    // After the dialog has moved its panel to the body, which drops the focus.
    afterNextRender(() =>
      setTimeout(() => {
        if (host.contains(document.activeElement)) return;
        const [first] = DomHandler.getFocusableElements(host) as HTMLElement[];
        first?.focus();
      }),
    );
  }
}
