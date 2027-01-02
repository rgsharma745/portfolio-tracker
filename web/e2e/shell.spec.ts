import type { Page } from '@playwright/test';
import {
  expect,
  test,
  expectNoHorizontalScroll,
  isMobile,
  designPx,
  previewScreenshots,
  screenshot,
  openSettings,
} from './support/fixtures';

const PAGES = [
  { label: 'Overview', heading: 'Overview' },
  { label: 'Mutual funds', heading: 'Mutual funds' },
  { label: 'SIP & Redemptions', heading: 'SIP & Redemptions' },
  { label: 'Indian stocks', heading: 'Indian stocks' },
  { label: 'US stocks', heading: 'US stocks' },
  { label: 'Dividends', heading: 'Dividends' },
  { label: 'RSU/ESOP', heading: 'RSU/ESOP' },
  { label: 'ESPP', heading: 'ESPP' },
  { label: 'Savings', heading: 'Savings' },
  { label: 'Provident fund', heading: 'Provident fund' },
  { label: 'PPF', heading: 'PPF' },
  { label: 'NPS', heading: 'NPS' },
  { label: 'Fixed deposits', heading: 'Fixed deposits' },
  { label: 'Insurance', heading: 'Insurance' },
  { label: 'Expenses', heading: 'Expenses' },
  { label: 'Credit cards', heading: 'Credit cards' },
  { label: 'Settings', heading: 'Settings' },
];

const MOBILE_LABELS: Record<string, string> = {
  Overview: 'Home',
  'Mutual funds': 'Funds',
  'Indian stocks': 'IN Stocks',
  'US stocks': 'US Stocks',
};

const sidebar = (page: Page) => page.locator('nav.sidebar');
const bottomNav = (page: Page) => page.locator('nav.bottom-nav');

test.describe('app shell', () => {
  test('opens on Overview with no horizontal scroll', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/overview$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page).toHaveTitle('Overview · Portfolio Tracker');
    await expectNoHorizontalScroll(page);
  });

  test('every page is reachable from the navigation', async ({ page }, testInfo) => {
    await page.goto('/overview');
    const mobile = isMobile(testInfo);
    for (const target of PAGES) {
      if (!mobile) {
        await sidebar(page).getByRole('link', { name: target.label }).click();
      } else if (MOBILE_LABELS[target.label]) {
        await bottomNav(page).getByRole('link', { name: MOBILE_LABELS[target.label] }).click();
      } else {
        await bottomNav(page).getByRole('button', { name: 'More' }).click();
        await page.getByRole('dialog').getByRole('link', { name: target.label }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
      }
      if (mobile) {
        const more = bottomNav(page).getByRole('button', { name: 'More' });
        // More stands for the pages behind it; only one tab is marked at a time.
        await expect(bottomNav(page).locator('[aria-current]')).toHaveCount(1);
        if (MOBILE_LABELS[target.label]) await expect(more).not.toHaveAttribute('aria-current');
        else await expect(more).toHaveAttribute('aria-current', 'true');
      }
      await expect(page.getByRole('heading', { level: 1, name: target.heading })).toBeVisible();
      await expectNoHorizontalScroll(page);
      if (!mobile) {
        const sidebarTop = (await sidebar(page).boundingBox())!.y;
        const firstCard = page.locator('#main-content .app-card').first();
        await expect
          .poll(
            async () => {
              // No box while the loading card is being replaced by the loaded one: poll again.
              const box = await firstCard.boundingBox();
              return box ? Math.abs(box.y - sidebarTop) : Infinity;
            },
            { message: `${target.label} starts level with the sidebar` },
          )
          .toBeLessThan(0.1);
      }
    }
  });

  test('layout switches at 768px and 1024px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'viewport sweep runs once');
    await page.goto('/overview');
    const overviewLabel = sidebar(page).locator('.nav-label', { hasText: 'Overview' });
    const portfolioButton = page.getByRole('button', { name: /^Change portfolio:/ });
    const sizes = [
      { width: 360, layout: 'bottom' },
      { width: 767, layout: 'bottom' },
      { width: 768, layout: 'rail' },
      { width: 1023, layout: 'rail' },
      { width: 1024, layout: 'sidebar' },
      { width: 1440, layout: 'sidebar' },
    ];
    for (const { width, layout } of sizes) {
      await page.setViewportSize({ width, height: 900 });
      if (layout === 'bottom') {
        await expect(bottomNav(page), `${width}px`).toBeVisible();
        await expect(sidebar(page), `${width}px`).toBeHidden();
        await expect(portfolioButton).toBeVisible();
        await expect(
          page.getByRole('banner').getByRole('link', { name: 'Portfolio Tracker' }),
        ).toBeVisible();
      } else {
        await expect(bottomNav(page), `${width}px`).toBeHidden();
        await expect(sidebar(page), `${width}px`).toBeVisible();
        await expect(portfolioButton).toBeVisible();
        const box = await overviewLabel.boundingBox();
        const labelShown = !!box && box.width > 1;
        expect(labelShown, `${width}px sidebar labels`).toBe(layout === 'sidebar');
      }
      await expectNoHorizontalScroll(page);
    }

    await page.setViewportSize({ width: 767, height: 900 });
    await bottomNav(page).getByRole('button', { name: 'More' }).click();
    const more = page.getByRole('dialog', { name: 'More' });
    await expect(more).toBeVisible();
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(more).toBeHidden();
  });

  test('desktop sidebar collapses to icons and remembers the choice', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop sidebar only');
    await page.goto('/overview');
    const nav = sidebar(page);
    const banner = page.getByRole('banner');
    await expect(banner.getByRole('link', { name: 'Portfolio Tracker' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Portfolio Tracker' })).toHaveCount(0);
    const headerBox = (await banner.boundingBox())!;
    const menuBox = (await nav.boundingBox())!;
    expect(headerBox.x).toBe(0);
    expect(headerBox.width).toBe(page.viewportSize()?.width);
    expect(menuBox.x).toBeGreaterThan(0);
    expect(menuBox.y).toBeGreaterThan(headerBox.y + headerBox.height);
    const collapse = banner.getByRole('button', { name: 'Collapse sidebar' });
    const expand = banner.getByRole('button', { name: 'Expand sidebar' });
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await collapse.click();
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
    await expect(expand).toBeFocused();
    await expect
      .poll(async () => (await nav.boundingBox())?.width)
      .toBeCloseTo(designPx(testInfo, 72), 1);
    await nav.getByRole('link', { name: 'Indian stocks' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Indian stocks' })).toBeVisible();
    await page.reload();
    await expect(expand).toBeVisible();
    await expand.click();
    await expect
      .poll(async () => (await nav.boundingBox())?.width)
      .toBeCloseTo(designPx(testInfo, 240), 1);
    await expectNoHorizontalScroll(page);
  });

  test('navigation and top bar touch targets are at least 44px', async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo), 'mobile only');
    await page.goto('/overview');
    const controls = bottomNav(page)
      .locator('.tab')
      .or(page.getByRole('banner').getByRole('button'));
    for (const control of await controls.all()) {
      const box = await control.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
    }
  });

  test('keeps the phone header clear of the safe area and hides navigation during typing', async ({
    page,
  }, testInfo) => {
    test.skip(!isMobile(testInfo), 'mobile only');
    await page.goto('/mutual-funds');
    const brand = page.getByRole('banner').getByRole('link', { name: 'Portfolio Tracker' });
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--app-safe-area-top', '54px');
    });
    await expect(page.getByRole('banner')).toHaveCSS('padding-top', '90px');
    await expect.poll(async () => (await brand.boundingBox())?.y).toBeGreaterThanOrEqual(90);

    const resizeVisualViewport = (obscured: number, scale = 1) =>
      page.evaluate(
        ({ obscured, scale }) => {
          const viewport = window.visualViewport!;
          Object.defineProperties(viewport, {
            height: { configurable: true, value: window.innerHeight - obscured },
            scale: { configurable: true, value: scale },
          });
          viewport.dispatchEvent(new Event('resize'));
        },
        { obscured, scale },
      );

    const addFund = page.getByRole('button', { name: 'Add fund' });
    await expect(addFund).toBeVisible();
    await resizeVisualViewport(300);
    await expect(bottomNav(page)).toBeVisible();
    await resizeVisualViewport(0);
    await addFund.click();
    const field = page.getByRole('dialog', { name: 'Add fund' }).getByLabel('Fund name');
    await field.focus();
    await expect(bottomNav(page)).toBeVisible();
    await resizeVisualViewport(200, 1.5);
    await expect(bottomNav(page)).toBeVisible();
    await resizeVisualViewport(300);
    await expect(bottomNav(page)).toBeHidden();
    await resizeVisualViewport(0);
    await expect(field).toBeFocused();
    await expect(bottomNav(page)).toBeVisible();
    await resizeVisualViewport(300);
    await expect(bottomNav(page)).toBeHidden();
    await field.blur();
    await expect(bottomNav(page)).toBeHidden();
    await resizeVisualViewport(0);
    await expect(bottomNav(page)).toBeVisible();
  });

  test('accent colours update the app and persist independently of dark mode', async ({
    page,
  }, testInfo) => {
    await openSettings(page);
    const group = page.getByRole('group', { name: 'Accent colour' });
    const choices = group.getByRole('radio');
    await expect(choices).toHaveCount(6);
    await expect(group.getByRole('radio', { name: /emerald/i })).toBeChecked();
    // Keep the swatches clear of the sticky header and bottom navigation on phones.
    await group.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const banner = page.getByRole('banner');
    const mobile = isMobile(testInfo);
    const accentColour = () =>
      mobile
        ? banner.evaluate((el) => getComputedStyle(el).backgroundColor)
        : banner.locator('.brand-mark').evaluate((el) => getComputedStyle(el).backgroundColor);
    const colours: string[] = [];
    for (const choice of await choices.all()) {
      await choice.click();
      await expect(choice).toBeChecked();
      await expect.poll(async () => colours.includes(await accentColour())).toBe(false);
      colours.push(await accentColour());
    }

    const blue = group.getByRole('radio', { name: /blue/i });
    await blue.click();
    await expect(blue).toBeChecked();
    await expect.poll(accentColour).toBe(colours[1]);
    const light = await accentColour();
    await group.screenshot({ path: `test-results/screens/accents-${testInfo.project.name}.png` });
    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect.poll(accentColour).not.toBe(light);
    await page.reload();
    await expect(blue).toBeChecked();
    await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible();
    await page.goto('/sip-redemptions');
    const title = banner.getByRole('heading', { name: 'SIP & Redemptions' });
    const picker = banner.getByRole('button', { name: /^Change portfolio:/ });
    await expect(picker).toBeVisible();
    if (mobile) {
      await page.setViewportSize({ width: 360, height: 800 });
      await expect(title).toHaveCSS('font-size', '24px');
      const box = (await title.boundingBox())!;
      const trigger = (await picker.boundingBox())!;
      expect(trigger.x).toBeGreaterThanOrEqual(box.x + box.width);
      expect(trigger.x + trigger.width).toBeCloseTo(360 - box.x, 0);
      expect(trigger.y + trigger.height / 2).toBeCloseTo(box.y + box.height / 2, 0);
    }
    await previewScreenshots(page, 'blue-header', testInfo.project.name);
  });

  test('theme toggle switches dark mode', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/overview');
    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect(page.locator('html')).toHaveClass(/app-dark/);
    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    await expect(page.locator('html')).not.toHaveClass(/app-dark/);
  });

  test('refresh button re-queries and shows the update time', async ({ page }, testInfo) => {
    await page.goto('/overview');
    const refresh = page.getByRole('button', { name: 'Refresh data' });
    await expect(refresh).toHaveAttribute('aria-busy', 'false');
    await refresh.click();
    // Shows it is working (the icon spins), then settles once the data is back
    await expect(refresh).toHaveAttribute('aria-busy', 'true');
    await expect(refresh.locator('.pi-refresh')).toHaveClass(/pi-spin/);
    await expect(refresh).toHaveAttribute('aria-busy', 'false');
    await expect(refresh.locator('.pi-refresh')).not.toHaveClass(/pi-spin/);
    // The local development build has no service worker or update to offer.
    await expect(page.getByRole('button', { name: 'Reload', exact: true })).toHaveCount(0);
    // On phones the time is for screen readers only; on desktop it is shown
    const updated = page.getByText(/^Updated \d{1,2}:\d{2}/);
    await expect(updated).toBeAttached();
    if (testInfo.project.name === 'desktop') await expect(updated).toBeVisible();
  });

  test('pulling down refreshes the data on phones only', async ({ page }, testInfo) => {
    await page.goto('/overview');
    const refresh = page.getByRole('button', { name: 'Refresh data' });
    await expect(refresh).toHaveAttribute('aria-busy', 'false');
    await expect(page.getByText(/^Updated \d{1,2}:\d{2}/)).toBeAttached();
    await page.evaluate(() => Object.assign(window, { samePage: true }));
    const indicator = page.getByTestId('pull-to-refresh');
    const finger = await touchscreen(page, testInfo.project.name);

    // A short pull does nothing
    await finger.down(200, 200);
    await finger.move(200, 250);
    if (!isMobile(testInfo)) {
      await expect(indicator).toBeHidden();
      await finger.move(200, 400);
      await finger.up();
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      return;
    }
    await expect(indicator).toBeVisible();
    await finger.up();
    await expect(indicator).toBeHidden();
    await expect(refresh).toHaveAttribute('aria-busy', 'false');

    const reloaded = page.waitForResponse('**/rest/v1/portfolios?*');
    await finger.down(200, 200);
    await finger.move(200, 250);
    await finger.move(200, 380);
    await expect(indicator).toHaveClass(/ready/);
    await screenshot(page, 'pull-to-refresh', testInfo.project.name);
    await finger.up();
    await expect(indicator.locator('.pi-spin')).toBeVisible();
    expect((await reloaded).ok()).toBe(true);
    await expect(indicator).toBeHidden();
    // The data was reloaded, not the page
    expect(await page.evaluate(() => 'samePage' in window)).toBe(true);
    await expectNoHorizontalScroll(page);
  });
});

/** One finger: real touches in Chrome, and touch events in WebKit, which has no touch drag. */
async function touchscreen(page: Page, project: string) {
  const at = (x: number, y: number) => [{ x, y }];
  if (project !== 'iphone') {
    const cdp = await page.context().newCDPSession(page);
    const send = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      touchPoints: { x: number; y: number }[],
    ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    return {
      down: (x: number, y: number) => send('touchStart', at(x, y)),
      move: (x: number, y: number) => send('touchMove', at(x, y)),
      up: () => send('touchEnd', []),
    };
  }
  const send = (type: string, points: { x: number; y: number }[]) =>
    page.evaluate(
      ([name, list]) => {
        const event = new Event(name, { bubbles: true, cancelable: true });
        const touches = list.map(({ x, y }) => ({ clientX: x, clientY: y }));
        Object.defineProperty(event, 'touches', { value: touches });
        document.querySelector('main')!.dispatchEvent(event);
      },
      [type, points] as const,
    );
  return {
    down: (x: number, y: number) => send('touchstart', at(x, y)),
    move: (x: number, y: number) => send('touchmove', at(x, y)),
    up: () => send('touchend', []),
  };
}
