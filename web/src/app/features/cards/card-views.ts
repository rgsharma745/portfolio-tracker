import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-card-views',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Card bills">
      <a
        routerLink="/cards"
        [queryParams]="{ month: month() }"
        [attr.aria-current]="yearly() ? null : 'page'"
        >Monthly</a
      >
      <a
        routerLink="/cards/year"
        [queryParams]="{ year: month().slice(0, 4), from: month().slice(5, 7) }"
        [attr.aria-current]="yearly() ? 'page' : null"
        >Yearly</a
      >
    </nav>
  `,
  styles: `
    nav {
      display: flex;
      width: fit-content;
      border-bottom: 1px solid var(--app-hairline);
    }
    a {
      display: grid;
      place-items: center;
      min-height: 44px;
      padding-inline: 16px;
      color: var(--app-text-muted);
      text-decoration: none;
      font-weight: 600;
    }
    a[aria-current],
    a:hover {
      color: var(--app-text);
      box-shadow: inset 0 -2px var(--p-primary-color);
    }
  `,
})
export class CardViews {
  readonly month = input.required<string>();
  readonly yearly = input(false);
}
