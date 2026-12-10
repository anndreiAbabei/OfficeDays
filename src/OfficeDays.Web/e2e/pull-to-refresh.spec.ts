import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function installMode(page: Page, ios: boolean): Promise<void> {
  await page.addInitScript((useIos): void => {
    if (useIos) Object.defineProperty(navigator, 'standalone', { value: true });
    else {
      const original = window.matchMedia.bind(window);
      window.matchMedia = (query: string): MediaQueryList => {
        const result = original(query);
        if (query === '(display-mode: standalone)') Object.defineProperty(result, 'matches', { value: true });
        return result;
      };
    }
  }, ios);
}

async function pull(page: Page, distance: number, nativeTouch = false): Promise<void> {
  if (nativeTouch) {
    const bounds = await page.getByRole('heading', { level: 1 }).boundingBox();
    if (!bounds) throw new Error('Dashboard heading is not visible');
    const session = await page.context().newCDPSession(page);
    const x = bounds.x + 50;
    const y = bounds.y + 10;
    try {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (const fraction of [0.2, 0.5, 1]) {
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + distance * fraction }] });
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await session.detach();
    }
    return;
  }
  await page.getByRole('heading', { level: 1 }).evaluate((element, delta): void => {
    const dispatch = (type: string, y: number, active: boolean): void => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: active ? [{ identifier: 1, clientX: 100, clientY: y }] : [] });
      element.dispatchEvent(event);
    };
    dispatch('touchstart', 100, true);
    dispatch('touchmove', 100 + delta, true);
    dispatch('touchend', 100 + delta, false);
  }, distance);
}

async function login(page: Page): Promise<void> {
  const username = `pwa-${crypto.randomUUID()}`;
  const created = await page.request.post('/api/users', { data: {
    username, password: 'BrowserTestsOnly!123', countryCode: 'RO', timeZoneId: 'UTC'
  } });
  expect(created.ok()).toBe(true);
  await page.goto('/login');
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill('BrowserTestsOnly!123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByLabel('Monthly status')).toHaveAttribute('aria-busy', 'false');
}

test('Should_RefreshExternalChangesAndPreserveTheSelectedMonth_WhenPullingInInstalledMode', async ({ page }, testInfo): Promise<void> => {
  // Arrange
  await installMode(page, testInfo.project.name === 'iphone-webkit');
  await login(page);
  const response = await page.request.get('/api/planning?year=2026&month=9');
  const { today } = await response.json() as { today: string };
  const previousMonth = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  previousMonth.setUTCDate(0);
  const year = String(previousMonth.getUTCFullYear());
  const month = String(previousMonth.getUTCMonth() + 1);
  const date = `${year}-${month.padStart(2, '0')}-10`;
  const picker = page.getByLabel('Selected month');
  await picker.getByLabel('Year').fill(year);
  await picker.getByLabel('Year').press('Tab');
  await picker.getByRole('combobox').selectOption(month);
  await expect(page.getByLabel('Monthly status')).toHaveAttribute('aria-busy', 'false');
  const csrf = await (await page.request.get('/api/auth/csrf')).json() as { token: string };
  const headers = { 'X-CSRF-TOKEN': csrf.token };
  await expect(page.getByText('No office days recorded for this month.')).toBeVisible();
  const recorded = await page.request.put(`/api/attendance/${date}`, { headers });
  expect(recorded.ok()).toBe(true);
  const removal = page.getByRole('button', { name: /Remove office day/ });
  await expect(removal).toHaveCount(0);
  await page.evaluate((): void => window.scrollTo(0, 0));
  let documentRequests = 0;
  page.on('request', (request): void => { if (request.resourceType() === 'document') documentRequests++; });

  // Act: a short pull does not refresh; a deliberate pull retrieves the external visit.
  await pull(page, 30);
  await expect(removal).toHaveCount(0);
  const paths = ['status', 'planning', 'attendance', 'vacations'];
  const responses = paths.map((path): Promise<unknown> => page.waitForResponse((response): boolean =>
    response.url().includes(`/api/${path}?year=${year}&month=${month}`) && response.request().method() === 'GET'));
  await pull(page, 110, testInfo.project.name === 'android-chromium');
  await Promise.all(responses);

  // Assert
  await expect(removal).toHaveCount(1);
  await expect(picker.getByLabel('Year')).toHaveValue(year);
  await expect(picker.getByRole('combobox')).toHaveValue(month);
  await expect(page.getByRole('button', { name: 'Refresh data', exact: true })).toBeEnabled();
  const expectedDocumentRequests = 0;
  expect(documentRequests).toBe(expectedDocumentRequests);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    expect(await page.evaluate((): boolean => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.screenshot({ path: testInfo.outputPath('pwa-refreshed-dashboard.png'), fullPage: true });
  await page.request.delete(`/api/attendance/${date}`, { headers });
});

test('Should_ShowConnectionFailureAndAllowRetry_WhenRefreshingOffline', async ({ page, context }): Promise<void> => {
  // Arrange
  await installMode(page, false);
  await login(page);
  await context.setOffline(true);

  // Act
  await page.getByRole('button', { name: 'Refresh data', exact: true }).click();

  // Assert
  await expect(page.getByRole('alert')).toContainText('Could not refresh data.');
  await expect(page.getByRole('button', { name: 'Refresh data', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Monthly status')).toHaveAttribute('aria-busy', 'false');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Refresh data', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Refresh data', exact: true })).toBeEnabled();
});

test('Should_KeepBrowserTabBehavior_WhenTheAppIsNotInstalled', async ({ page }): Promise<void> => {
  // Arrange
  await login(page);
  await page.evaluate((): void => window.scrollTo(0, 0));
  let requests = 0;
  page.on('request', (request): void => { if (request.url().includes('/api/status?')) requests++; });

  // Act
  await pull(page, 110);

  // Assert
  await expect(page.getByRole('button', { name: 'Refresh data', exact: true })).toHaveCount(0);
  const expectedRequests = 0;
  expect(requests).toBe(expectedRequests);
  expect(await page.evaluate((): boolean => document.documentElement.classList.contains('pull-to-refresh-enabled'))).toBe(false);
});

test('Should_RefreshTheCurrentUrl_WhenPullingOnAnotherSignedInPage', async ({ page }): Promise<void> => {
  // Arrange
  await installMode(page, false);
  await login(page);
  await page.getByRole('link', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
  await page.evaluate((): void => window.scrollTo(0, 0));
  const navigation = page.waitForRequest((request): boolean => request.isNavigationRequest() && request.url().endsWith('/reports'));

  // Act
  await pull(page, 110);
  await navigation;

  // Assert
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh data', exact: true })).toBeEnabled();
});

test('Should_ReturnToSignIn_WhenTheSessionExpiresBeforeRefresh', async ({ page }): Promise<void> => {
  // Arrange
  await installMode(page, false);
  await login(page);
  const csrf = await (await page.request.get('/api/auth/csrf')).json() as { token: string };
  const logout = await page.request.post('/api/auth/logout', { headers: { 'X-CSRF-TOKEN': csrf.token } });
  expect(logout.ok()).toBe(true);

  // Act
  await page.getByRole('button', { name: 'Refresh data', exact: true }).click();

  // Assert
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByLabel('Monthly status')).toHaveCount(0);
});
