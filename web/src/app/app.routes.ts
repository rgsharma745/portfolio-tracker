import { Router, Routes } from '@angular/router';
import { inject } from '@angular/core';
import { authGuard, guestGuard } from './core/auth/auth.guards';
import { LoginPage } from './features/login/login-page';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Sign in',
    canActivate: [guestGuard],
    // Eager: a signed-out first visit then needs no second round trip before it can paint.
    component: LoginPage,
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./shared/layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'overview' },
      {
        path: 'overview',
        title: 'Overview',
        loadComponent: () =>
          import('./features/overview/overview-page').then((m) => m.OverviewPage),
      },
      {
        path: 'mutual-funds',
        title: 'Mutual funds',
        loadComponent: () => import('./features/mutual-funds/mf-page').then((m) => m.MfPage),
      },
      {
        path: 'sip-redemptions',
        title: 'SIP & Redemptions',
        loadComponent: () =>
          import('./features/sip-redemptions/sip-redemptions-page').then(
            (m) => m.SipRedemptionsPage,
          ),
      },
      {
        path: 'stocks/kite-callback',
        title: 'Sync from Kite',
        loadComponent: () =>
          import('./features/stocks/kite-callback').then((m) => m.KiteCallbackPage),
      },
      {
        path: 'stocks/india',
        title: 'Indian stocks',
        data: { market: 'IN' },
        loadComponent: () => import('./features/stocks/stocks-page').then((m) => m.StocksPage),
      },
      {
        path: 'stocks/us',
        title: 'US stocks',
        data: { market: 'US' },
        loadComponent: () => import('./features/stocks/stocks-page').then((m) => m.StocksPage),
      },
      {
        // Old links: /stocks and /stocks?market=US[&view=wallet].
        path: 'stocks',
        pathMatch: 'full',
        redirectTo: ({ queryParams }) => {
          const { market, ...rest } = queryParams;
          const page = market === 'US' ? 'us' : 'india';
          return inject(Router).createUrlTree(['/stocks', page], { queryParams: rest });
        },
      },
      {
        path: 'dividends',
        title: 'Dividends',
        loadComponent: () =>
          import('./features/dividends/dividends-page').then((m) => m.DividendsPage),
      },
      {
        path: 'rsu-esop',
        title: 'RSU/ESOP',
        data: { equityPage: 'grants' },
        loadComponent: () => import('./features/equity/equity-page').then((m) => m.EquityPage),
      },
      {
        path: 'espp',
        title: 'ESPP',
        data: { equityPage: 'espp' },
        loadComponent: () => import('./features/equity/equity-page').then((m) => m.EquityPage),
      },
      {
        path: 'schedule-fa',
        title: 'Schedule FA',
        loadComponent: () =>
          import('./features/schedule-fa/schedule-fa-page').then((m) => m.ScheduleFaPage),
      },
      {
        path: 'savings',
        title: 'Savings',
        loadComponent: () => import('./features/savings/savings-page').then((m) => m.SavingsPage),
      },
      {
        path: 'pf',
        title: 'Provident fund',
        loadComponent: () => import('./features/pf/pf-page').then((m) => m.PfPage),
      },
      {
        path: 'ppf',
        title: 'PPF',
        loadComponent: () => import('./features/ppf/ppf-page').then((m) => m.PpfPage),
      },
      {
        path: 'nps',
        title: 'NPS',
        loadComponent: () => import('./features/nps/nps-page').then((m) => m.NpsPage),
      },
      {
        path: 'fd',
        title: 'Fixed deposits',
        loadComponent: () => import('./features/fd/fd-page').then((m) => m.FdPage),
      },
      {
        path: 'insurance',
        title: 'Insurance',
        loadComponent: () =>
          import('./features/insurance/insurance-page').then((m) => m.InsurancePage),
      },
      {
        path: 'expenses',
        title: 'Expenses',
        loadComponent: () =>
          import('./features/expenses/expenses-page').then((m) => m.ExpensesPage),
      },
      {
        path: 'cards/year',
        title: 'Yearly card bills',
        loadComponent: () => import('./features/cards/card-year-page').then((m) => m.CardYearPage),
      },
      {
        path: 'cards',
        title: 'Credit cards',
        loadComponent: () => import('./features/cards/cards-page').then((m) => m.CardsPage),
      },
      {
        path: 'settings',
        title: 'Settings',
        loadComponent: () =>
          import('./features/settings/settings-page').then((m) => m.SettingsPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
