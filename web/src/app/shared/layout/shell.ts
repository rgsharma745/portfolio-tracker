import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet, TitleStrategy } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DrawerModule } from 'primeng/drawer';
import { Popover, PopoverModule } from 'primeng/popover';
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

const SIDEBAR_KEY = 'pt.sidebarCollapsed';
type ShellSheet = 'More' | 'Choose portfolio';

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
    PopoverModule,
    PortfolioSwitcher,
    ErrorState,
    ListSkeleton,
    Welcome,
  ],
  templateUrl: './shell.html',
  styleUrls: ['./shell.scss', './shell-sheet.scss'],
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
  protected readonly mobile = this.breakpoint.isMobile;
  protected readonly collapsed = signal(readSidebarPreference());
  protected readonly scopeName = computed(
    () =>
      this.portfolios.active().find((item) => item.id === this.portfolios.scope())?.name ??
      'All portfolios',
  );
  protected readonly sheet = signal<ShellSheet>('More');
  protected readonly sheetOpen = signal(false);
  private readonly portfolioPopover = viewChild(Popover);
  private sheetTrigger: HTMLButtonElement | undefined;
  protected readonly amountsHidden = amountsHidden;
  /** PrimeNG renders the drawer as an <aside>; expose it as the modal dialog it is. */
  /** PrimeNG gives a bottom drawer a fixed 10rem height, which cut the sheet off: size to content. */
  protected readonly sheetStyle = computed(() => ({
    height: 'auto',
    maxHeight: '85dvh',
    borderRadius: '20px 20px 0 0',
    width: this.sheet() === 'Choose portfolio' ? 'min(100%, 32rem)' : '100%',
    marginInline: 'auto',
  }));
  protected readonly sheetPt = computed(() => ({
    root: { id: 'shell-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': this.sheet() },
  }));

  constructor() {
    effect(() => {
      if (this.mobile()) {
        this.portfolioPopover()?.hide();
      } else {
        this.sheetOpen.set(false);
        this.sheetTrigger = undefined;
      }
    });
  }

  protected openSheet(sheet: ShellSheet, trigger: HTMLButtonElement): void {
    this.sheetTrigger = trigger;
    this.sheet.set(sheet);
    this.sheetOpen.set(true);
  }

  protected closeSheet(): void {
    this.sheetOpen.set(false);
    this.sheetTrigger?.focus({ preventScroll: true });
    this.sheetTrigger = undefined;
  }

  protected toggleSidebar(): void {
    this.collapsed.update((collapsed) => !collapsed);
    try {
      localStorage.setItem(SIDEBAR_KEY, this.collapsed() ? '1' : '0');
    } catch {
      // The sidebar still toggles if browser storage is unavailable.
    }
  }

  protected skipToContent(event: MouseEvent, target: HTMLElement): void {
    event.preventDefault();
    target.focus();
  }

  protected togglePrivacy(): void {
    setAmountsHidden(!amountsHidden());
  }

  protected signOut(): void {
    this.closeSheet();
    void this.auth.signOut();
  }
}

function readSidebarPreference(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === '1';
  } catch {
    return false;
  }
}
