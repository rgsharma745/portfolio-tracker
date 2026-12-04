import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet, TitleStrategy } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DrawerModule } from 'primeng/drawer';
import { AuthService } from '../../core/auth/auth.service';
import { RefreshService } from '../../core/data/refresh.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { PageTitleStrategy } from '../../core/page-title.strategy';
import { ThemeService } from '../../core/theme/theme.service';
import { Welcome } from '../../features/welcome/welcome';
import { amountsHidden, setAmountsHidden } from '../format/privacy';
import { ErrorState } from '../ui/error-state';
import { ListSkeleton } from '../ui/list-skeleton';
import { BreakpointService } from './breakpoint.service';
import { NAV_GROUPS, NAV_ITEMS } from './nav-items';
import { PortfolioSwitcher } from './portfolio-switcher';

/**
 * Responsive app frame: left sidebar from 1024px, icon rail from 768px,
 * bottom tab bar plus a "More" sheet below 768px.
 */
@Component({
  selector: 'app-shell',
  imports: [
    DatePipe,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    ButtonModule,
    DrawerModule,
    PortfolioSwitcher,
    ErrorState,
    ListSkeleton,
    Welcome,
  ],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  private readonly breakpoint = inject(BreakpointService);
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly refresher = inject(RefreshService);
  protected readonly portfolios = inject(PortfolioService);
  protected readonly title = (inject(TitleStrategy) as PageTitleStrategy).current;

  protected readonly overviewItem = NAV_ITEMS[0];
  protected readonly navGroups = NAV_GROUPS;
  protected readonly primaryItems = NAV_ITEMS.filter((item) => item.primary);
  protected readonly moreGroups = NAV_GROUPS.map(({ label, items }) => ({
    label,
    items: items.filter((item) => !item.primary),
  }));
  protected readonly moreOpen = signal(false);
  protected readonly amountsHidden = amountsHidden;
  /** PrimeNG renders the drawer as an <aside>; expose it as the modal dialog it is. */
  /** PrimeNG gives a bottom drawer a fixed 10rem height, which cut the sheet off: size to content. */
  protected readonly sheetStyle = {
    height: 'auto',
    maxHeight: '85dvh',
    borderRadius: '20px 20px 0 0',
  };
  protected readonly sheetPt = {
    root: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'More' },
  };

  constructor() {
    effect(() => {
      if (!this.breakpoint.isMobile()) this.moreOpen.set(false);
    });
  }

  protected closeMore(trigger: HTMLButtonElement): void {
    this.moreOpen.set(false);
    trigger.focus({ preventScroll: true });
  }

  protected skipToContent(event: MouseEvent, target: HTMLElement): void {
    event.preventDefault();
    target.focus();
  }

  protected togglePrivacy(): void {
    setAmountsHidden(!amountsHidden());
  }

  protected signOut(): void {
    this.moreOpen.set(false);
    void this.auth.signOut();
  }
}
