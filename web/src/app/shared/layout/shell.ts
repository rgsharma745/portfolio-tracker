import { SuccessNotifications } from '../ui/success-notifications';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
  TitleStrategy,
} from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { MessageService, ToastMessageOptions } from '@openng/optimus-ui/api';
import { ToastModule } from '@openng/optimus-ui/toast';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DrawerModule } from '@openng/optimus-ui/drawer';
import { PopoverModule } from '@openng/optimus-ui/popover';
import { AuthService } from '../../core/auth/auth.service';
import { RefreshService } from '../../core/data/refresh.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { PageTitleStrategy } from '../../core/page-title.strategy';
import { AppUpdateService } from '../../core/pwa/app-update.service';
import { ThemeService } from '../../core/theme/theme.service';
import { Welcome } from '../../features/welcome/welcome';
import { amountsHidden, setAmountsHidden } from '../format/privacy';
import { closeOnBack } from '../ui/close-on-back';
import { ErrorState } from '../ui/error-state';
import { ListSkeleton } from '../ui/list-skeleton';
import { BreakpointService } from './breakpoint.service';
import { NAV_GROUPS, NAV_ITEMS } from './nav-items';
import { PortfolioSwitcher } from './portfolio-switcher';
import { PullToRefresh } from './pull-to-refresh';

const SIDEBAR_KEY = 'pt.sidebarCollapsed';

/**
 * Responsive app frame: left sidebar from 1024px, icon rail from 768px,
 * bottom tab bar plus a "More" sheet below 768px.
 */
@Component({
  selector: 'app-shell',
  imports: [
    DatePipe,
    NgTemplateOutlet,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    ButtonModule,
    DrawerModule,
    PopoverModule,
    ToastModule,
    PortfolioSwitcher,
    PullToRefresh,
    ErrorState,
    ListSkeleton,
    Welcome,
  ],
  providers: [{ provide: MessageService, useExisting: SuccessNotifications }],
  templateUrl: './shell.html',
  styleUrls: ['./shell.scss', './shell-topbar.scss', './shell-sheet.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  protected readonly breakpoint = inject(BreakpointService);
  private readonly notifications = inject(SuccessNotifications);
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly refresher = inject(RefreshService);
  private readonly appUpdate = inject(AppUpdateService);
  protected readonly portfolios = inject(PortfolioService);
  protected readonly title = (inject(TitleStrategy) as PageTitleStrategy).current;

  protected readonly overviewItem = NAV_ITEMS[0];
  protected readonly navGroups = NAV_GROUPS;
  protected readonly primaryItems = NAV_ITEMS.filter((item) => item.primary);
  protected readonly moreGroups = NAV_GROUPS.map(({ label, items }) => ({
    label,
    items: items.filter((item) => !item.primary),
  }));
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** The open page is one of those behind More, which stands for it in the bottom bar. */
  protected readonly moreIsCurrent = computed(() => {
    const path = this.url().split(/[?#]/)[0];
    return NAV_ITEMS.some(
      (item) => !item.primary && (path === item.path || path.startsWith(`${item.path}/`)),
    );
  });
  protected readonly collapsed = signal(readSidebarPreference());
  protected readonly scopeName = computed(
    () =>
      this.portfolios.active().find((item) => item.id === this.portfolios.scope())?.name ??
      'All portfolios',
  );
  protected readonly sheetOpen = signal(false);
  private sheetTrigger: HTMLButtonElement | undefined;
  protected readonly amountsHidden = amountsHidden;
  protected readonly topbarActions = computed(() => [
    {
      id: 'refresh',
      label: 'Refresh data',
      title: null as string | null,
      icon: this.refresher.busy() ? 'pi-refresh refresh-icon pi-spin' : 'pi-refresh refresh-icon',
      busy: this.refresher.busy(),
      pressed: null as boolean | null,
      testId: 'refresh',
      action: () => this.refresh(),
    },
    {
      id: 'privacy',
      label: 'Hide amounts',
      title: this.amountsHidden() ? 'Show amounts' : 'Hide amounts',
      icon: this.amountsHidden() ? 'pi-eye-slash' : 'pi-eye',
      busy: null as boolean | null,
      pressed: this.amountsHidden(),
      testId: null as string | null,
      action: () => this.togglePrivacy(),
    },
    {
      id: 'theme',
      label: this.theme.isDark() ? 'Switch to light theme' : 'Switch to dark theme',
      title: null as string | null,
      icon: this.theme.isDark() ? 'pi-sun' : 'pi-moon',
      busy: null as boolean | null,
      pressed: null as boolean | null,
      testId: null as string | null,
      action: () => this.theme.toggle(),
    },
  ]);
  /** Optimus UI gives a bottom drawer a fixed 10rem height, which cut the sheet off: size to content. */
  protected readonly sheetStyle = {
    height: 'auto',
    maxHeight: '85dvh',
    borderRadius: '1.25rem 1.25rem 0 0',
  };
  protected readonly sheetPt = {
    root: { id: 'shell-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'More' },
  };

  constructor() {
    closeOnBack(this.sheetOpen, () => {
      this.closeSheet();
      return true;
    });
    effect(() => {
      if (!this.breakpoint.isMobile()) {
        this.sheetOpen.set(false);
        this.sheetTrigger = undefined;
      }
    });
  }

  protected openSheet(trigger: HTMLButtonElement): void {
    this.sheetTrigger = trigger;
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

  protected undo(message: ToastMessageOptions, main: HTMLElement, event: Event): void {
    // The button goes away with its toast, so give focus a place to go.
    main.focus({ preventScroll: true });
    // Close it with its own button: Optimus UI shows a toast cleared through MessageService
    // again when the pointer leaves it during the fade, and a used Undo would stay on screen.
    (event.currentTarget as HTMLElement)
      .closest('.p-toast-message')
      ?.querySelector<HTMLElement>('.p-toast-close-button')
      ?.click();
    void this.notifications.undo(message);
  }

  /** Optimus UI pauses a toast's timer only under the mouse; do the same for keyboard focus. */
  protected holdToast(event: FocusEvent, hold: boolean): void {
    const toast = (event.target as HTMLElement).closest('.p-toast-message');
    toast?.dispatchEvent(new MouseEvent(hold ? 'mouseenter' : 'mouseleave'));
  }

  /** From the Refresh button, or by pulling down on a phone. */
  protected refresh(): void {
    this.refresher.refresh();
    void this.appUpdate.check();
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
