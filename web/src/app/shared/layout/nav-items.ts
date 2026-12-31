export interface NavItem {
  path: string;
  label: string;
  /** Short label for the mobile bottom bar. */
  shortLabel: string;
  icon: string;
  /** Shown in the mobile bottom bar; the rest go in the "More" sheet. */
  primary: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { path: '/overview', label: 'Overview', shortLabel: 'Home', icon: 'pi-home', primary: true },
  {
    path: '/mutual-funds',
    label: 'Mutual funds',
    shortLabel: 'Funds',
    icon: 'pi-chart-line',
    primary: true,
  },
  {
    path: '/sip-redemptions',
    label: 'SIP & Redemptions',
    shortLabel: 'SIP & Redemptions',
    icon: 'pi-calendar',
    primary: false,
  },
  {
    path: '/stocks/india',
    label: 'Indian stocks',
    shortLabel: 'IN Stocks',
    icon: 'pi-chart-bar',
    primary: true,
  },
  {
    path: '/stocks/us',
    label: 'US stocks',
    shortLabel: 'US Stocks',
    icon: 'pi-globe',
    primary: true,
  },
  {
    path: '/dividends',
    label: 'Dividends',
    shortLabel: 'Dividends',
    icon: 'pi-money-bill',
    primary: false,
  },
  {
    path: '/rsu-esop',
    label: 'RSU/ESOP',
    shortLabel: 'RSU/ESOP',
    icon: 'pi-briefcase',
    primary: false,
  },
  { path: '/espp', label: 'ESPP', shortLabel: 'ESPP', icon: 'pi-wallet', primary: false },
  {
    path: '/schedule-fa',
    label: 'Schedule FA',
    shortLabel: 'Schedule FA',
    icon: 'pi-file-export',
    primary: false,
  },
  { path: '/savings', label: 'Savings', shortLabel: 'Savings', icon: 'pi-wallet', primary: false },
  {
    path: '/pf',
    label: 'Provident fund',
    shortLabel: 'PF',
    icon: 'pi-building-columns',
    primary: false,
  },
  { path: '/ppf', label: 'PPF', shortLabel: 'PPF', icon: 'pi-shield', primary: false },
  { path: '/nps', label: 'NPS', shortLabel: 'NPS', icon: 'pi-sun', primary: false },
  {
    path: '/fd',
    label: 'Fixed deposits',
    shortLabel: 'FD',
    icon: 'pi-lock',
    primary: false,
  },
  {
    path: '/insurance',
    label: 'Insurance',
    shortLabel: 'Insurance',
    icon: 'pi-heart',
    primary: false,
  },
  {
    path: '/expenses',
    label: 'Expenses',
    shortLabel: 'Expenses',
    icon: 'pi-receipt',
    primary: false,
  },
  {
    path: '/cards',
    label: 'Credit cards',
    shortLabel: 'Cards',
    icon: 'pi-credit-card',
    primary: false,
  },
  { path: '/settings', label: 'Settings', shortLabel: 'Settings', icon: 'pi-cog', primary: false },
];

export const NAV_GROUPS = [
  {
    label: 'Investments',
    paths: [
      '/mutual-funds',
      '/sip-redemptions',
      '/stocks/india',
      '/stocks/us',
      '/dividends',
      '/rsu-esop',
      '/espp',
      '/schedule-fa',
    ],
  },
  {
    label: 'Savings & retirement',
    paths: ['/savings', '/pf', '/ppf', '/nps', '/fd', '/insurance'],
  },
  { label: 'Manage', paths: ['/expenses', '/cards', '/settings'] },
].map(({ label, paths }) => ({
  label,
  items: NAV_ITEMS.filter((item) => paths.includes(item.path)),
}));
