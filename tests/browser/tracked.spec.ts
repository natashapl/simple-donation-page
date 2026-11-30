/**
 * Live totals on a tracked page. Each test answers the totals request itself, as
 * the Apps Script web app would: Google is never contacted.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { TOTALS_URL, TRACKED_ORIGIN } from '../fixtures/sites.ts';
import { expect, test } from './fixtures.ts';

const summary = (changes: Record<string, unknown> = {}) => ({
  currency: 'USD',
  raisedMinor: 147_500,
  donationCount: 23,
  recent: [
    { name: 'Jordan Lee', amountMinor: 2600, date: '2026-11-19' },
    { name: null, amountMinor: 30_000, date: '2026-11-18' },
  ],
  updatedAt: '2026-11-20T12:00:00.000Z',
  mayBeDelayed: false,
  ...changes,
});

/** Any website may read the answer, as Google allows. */
const SHARED = { 'access-control-allow-origin': '*' };

/** Answers the totals request. A string stands for a broken answer. */
async function answer(context: BrowserContext, body: () => unknown, delay = 0) {
  const asked: { method: string; headers: Record<string, string> }[] = [];
  await context.route(TOTALS_URL, async (route) => {
    asked.push({ method: route.request().method(), headers: await route.request().allHeaders() });
    if (delay) await new Promise((done) => setTimeout(done, delay));
    const data = body();
    await route.fulfill({
      headers: SHARED,
      contentType: 'application/json',
      body: typeof data === 'string' ? data : JSON.stringify(data),
    });
  });
  return asked;
}

const open = (page: Page) => page.goto(`${TRACKED_ORIGIN}/`);
const totals = (page: Page) => page.locator('[data-totals]');
const status = (page: Page) => page.locator('[data-totals] [role="status"]');
const recent = (page: Page) => page.locator('[data-recent]');
const stored = (page: Page) => page.evaluate(() => Object.values({ ...localStorage }).join(' '));

test('shows the fetched totals and recent donations', async ({ page, context }) => {
  const asked = await answer(context, summary);
  await open(page);
  await expect(totals(page)).toHaveAttribute('data-state', 'ready');
  const panel = page.locator('.panel');
  for (const text of [
    '$1,475',
    'raised of $60,000 goal',
    '2% of goal',
    '23 donations',
    '$58,525 to go',
  ]) {
    await expect(panel).toContainText(text);
  }
  await expect(status(page)).toHaveText(/^Updated November \d+, 2026$/);
  // The exact time stays with the date.
  await expect(status(page).locator('time')).toHaveAttribute('datetime', summary().updatedAt);
  // The explanation of the total is in the privacy notice, not the panel.
  await expect(panel).not.toContainText('records kept by the organizer');
  await expect(page.locator('.privacy-notice')).toContainText(
    'This total is updated from donation notifications and records kept by the organizer. It may be delayed or corrected later, for example after a refund.',
  );
  const bar = page.getByRole('progressbar', { name: 'Progress toward goal' });
  await expect(bar).toHaveAttribute('value', '147500');
  await expect(bar).toHaveAccessibleDescription('2% of goal');
  await expect(recent(page).getByRole('listitem')).toHaveText([
    /Jordan Lee.*November 19, 2026.*\$26/s,
    /Anonymous.*November 18, 2026.*\$300/s,
  ]);
  // Typed figures play no part.
  await expect(page.locator('body')).not.toContainText(/999\.99|Typed Donor|Figures as of/);
  await page.waitForTimeout(1500);
  expect(asked.map((request) => request.method)).toEqual(['GET']);
});

test('sends no cookies and not even the page’s address', async ({ page, context }) => {
  await context.addCookies([
    { name: 'signed', value: 'in', domain: 'script.google.com', path: '/', secure: true },
  ]);
  const asked = await answer(context, summary);
  await open(page);
  await expect(totals(page)).toHaveAttribute('data-state', 'ready');
  expect(asked[0]?.headers['cookie']).toBeUndefined();
  expect(asked[0]?.headers['referer']).toBeUndefined();
});

test('shows no more donations than the page allows, and one without a date', async ({
  page,
  context,
}) => {
  const donation = (n: number) => ({ name: null, amountMinor: n * 100, date: '2026-11-19' });
  await answer(context, () =>
    summary({
      recent: [
        { name: 'Sam Rivers', amountMinor: 900, date: null },
        ...[1, 2, 3, 4, 5, 6].map(donation),
      ],
      secret: 'never shown',
    }),
  );
  await open(page);
  const items = recent(page).getByRole('listitem');
  await expect(items).toHaveCount(5);
  await expect(items.first()).toHaveText(/Sam Rivers\s*\$9$/);
  await expect(items.first().locator('time')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('never shown');
  expect(await stored(page)).not.toMatch(/Sam|never shown/);
});

test('forgets a name once it is withdrawn', async ({ page, context }) => {
  let name: string | null = 'Jordan Lee';
  await answer(context, () =>
    summary({ recent: [{ name, amountMinor: 100, date: '2026-11-19' }] }),
  );
  await open(page);
  await expect(recent(page)).toContainText('Jordan Lee');
  name = null;
  await page.reload();
  await expect(recent(page)).toContainText('Anonymous');
  await expect(page.locator('body')).not.toContainText('Jordan');
  expect(await stored(page)).not.toContain('Jordan');
});

test('says when newer donations may be missing', async ({ page, context }) => {
  await answer(context, () => summary({ mayBeDelayed: true }));
  await open(page);
  await expect(status(page)).toHaveText(
    /^Updated November \d+, 2026\. Recent donations may not be included yet\.$/,
  );
});

test('shows an amount above the goal, and an unknown count as nothing', async ({
  page,
  context,
}) => {
  await answer(context, () => summary({ raisedMinor: 6_000_100, donationCount: null }));
  await open(page);
  await expect(page.locator('.difference')).toHaveText('$1 above the goal');
  await expect(page.locator('.panel')).not.toContainText('donations');
});

test('puts the percentage and the remaining amount on one line when there is room', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await answer(context, () => summary());
  await open(page);
  await expect(totals(page)).toHaveAttribute('data-state', 'ready');
  const [percent, remaining, bar] = await Promise.all(
    ['[data-figure="status"]', '[data-figure="difference"]', '.bar'].map((selector) =>
      page.locator(selector).boundingBox(),
    ),
  );
  expect(remaining?.y).toBeCloseTo(percent?.y ?? -1, 0);
  expect(remaining?.x ?? 0).toBeGreaterThan((percent?.x ?? 0) + (percent?.width ?? 0));
  expect(percent?.y ?? 0).toBeGreaterThan(bar?.y ?? Infinity);
});

test('shows names only as text', async ({ page, context }) => {
  const name = '<img src=x onerror="window.injected=true">';
  await answer(context, () =>
    summary({ recent: [{ name, amountMinor: 100, date: '2026-11-19' }] }),
  );
  await open(page);
  await expect(recent(page).locator('bdi')).toHaveText(name);
  await expect(recent(page).locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => 'injected' in window)).toBe(false);
});

test('keeps only totals, and shows them marked when a later visit fails', async ({
  page,
  context,
}) => {
  let working = true;
  await answer(context, () => (working ? summary() : 'broken'));
  await open(page);
  await expect(totals(page)).toHaveAttribute('data-state', 'ready');
  expect(await stored(page)).toContain('147500');
  expect(await stored(page)).not.toMatch(/Jordan|recent|2600/);

  working = false;
  await page.reload();
  await expect(totals(page)).toHaveAttribute('data-state', 'stale');
  await expect(page.locator('.amount')).toHaveText('$1,475');
  await expect(status(page)).toHaveText(
    /^Showing the total as of November \d+, 2026 at .+\. We couldn’t check for newer donations\.$/,
  );
  // Names are never kept, so none come back.
  await expect(recent(page)).toBeHidden();
  await expect(page.locator('body')).not.toContainText('Jordan');
});

for (const [name, body] of [
  ['a broken answer', 'broken'],
  ['an error answer', { error: 'unavailable' }],
  ['totals not ready', { error: 'not-ready' }],
  ['another currency', summary({ currency: 'EUR' })],
  ['a sign-in page', '<!doctype html><title>Sign in</title>'],
  ['a quota error page', '<!doctype html><p>Service invoked too many times for one day.</p>'],
] as const) {
  test(`says totals are unavailable after ${name}, and still takes donations`, async ({
    page,
    context,
  }) => {
    await answer(context, () => body);
    await open(page);
    await expect(totals(page)).toHaveAttribute('data-state', 'unavailable');
    await expect(status(page)).toHaveText('Totals are temporarily unavailable.');
    await expect(page.locator('.amount')).toBeHidden();
    await expect(recent(page)).toBeHidden();
    await expect(page.getByRole('link', { name: 'Donate with PayPal' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Donate with Cash App' })).toBeVisible();
  });
}

test.describe('when the address cannot be reached', () => {
  // The browser reports each of these in its console, as expected.
  test.use({
    expectedErrors:
      /Failed to load resource|CORS|Access-Control|blocked|500 http|access control|NetworkError|Cross-Origin/i,
  });

  const unavailable = async (page: Page) => {
    await expect(totals(page)).toHaveAttribute('data-state', 'unavailable', { timeout: 20_000 });
    await expect(status(page)).toHaveText('Totals are temporarily unavailable.');
    await expect(page.getByRole('link', { name: 'Donate with PayPal' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Donate with Cash App' })).toBeVisible();
  };

  test('because Google answers with an error', async ({ page, context }) => {
    await context.route(TOTALS_URL, (route) =>
      route.fulfill({ status: 500, headers: SHARED, body: 'error' }),
    );
    await open(page);
    await unavailable(page);
  });

  test('because the answer may not be read by this page', async ({ page, context }) => {
    // As when the web app is not shared with “Anyone”.
    await context.route(TOTALS_URL, (route) =>
      route.fulfill({ contentType: 'text/html', body: 'Sign in' }),
    );
    await open(page);
    await unavailable(page);
  });

  test('because the connection fails', async ({ page, context }) => {
    await context.route(TOTALS_URL, (route) => route.abort('connectionrefused'));
    await open(page);
    await unavailable(page);
  });

  test('because it is too slow, while the page works meanwhile', async ({ page, context }) => {
    test.setTimeout(60_000);
    await context.route(TOTALS_URL, () => new Promise(() => undefined));
    await open(page);
    await expect(totals(page)).toHaveAttribute('data-state', 'loading');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Donate with PayPal' })).toBeVisible();
    await unavailable(page);
  });
});

test('works when the browser refuses storage', async ({ page, context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
  let working = true;
  await answer(context, () => (working ? summary() : 'broken'));
  await open(page);
  await expect(page.locator('.amount')).toHaveText('$1,475');
  working = false;
  await page.reload();
  await expect(totals(page)).toHaveAttribute('data-state', 'unavailable');
});

for (const [width, name, body] of [
  [320, 'current totals', summary({ mayBeDelayed: true })],
  [1440, 'current totals', summary()],
  [320, 'no totals', 'broken'],
  [1440, 'totals without a count', summary({ donationCount: null })],
] as const) {
  test(`nothing in the panel moves as ${name} arrive at ${String(width)}px`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await answer(context, () => body, 700);
    await open(page);
    await page.evaluate(() => document.fonts.ready);
    const button = page.getByRole('link', { name: 'Donate with PayPal' });
    const before = await button.boundingBox();
    await expect(totals(page)).not.toHaveAttribute('data-state', 'loading');
    const after = await button.boundingBox();
    expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1);
  });
}

for (const width of [320, 1440]) {
  test(`nothing moves when a later visit shows stored totals at ${String(width)}px`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let working = true;
    await answer(context, () => (working ? summary() : 'broken'), 700);
    await open(page);
    await expect(totals(page)).toHaveAttribute('data-state', 'ready');
    working = false;
    await page.reload();
    await page.evaluate(() => document.fonts.ready);
    const button = page.getByRole('link', { name: 'Donate with PayPal' });
    const before = await button.boundingBox();
    await expect(totals(page)).toHaveAttribute('data-state', 'stale');
    const after = await button.boundingBox();
    expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1);
  });
}

test('does not mention scripts when they run', async ({ page, context }) => {
  await answer(context, summary);
  await open(page);
  await expect(page.getByText('Totals need JavaScript')).toBeHidden();
});

for (const theme of ['light', 'dark'] as const) {
  for (const [name, body] of [
    ['totals', summary({ mayBeDelayed: true })],
    ['no totals', 'broken'],
  ] as const) {
    test(`passes automated accessibility checks with ${name}, ${theme}`, async ({
      page,
      context,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 320, height: 900 });
      await answer(context, () => body);
      await open(page);
      await expect(totals(page)).not.toHaveAttribute('data-state', 'loading');
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
    });
  }
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('says why there are no totals and keeps the donation links', async ({ page, context }) => {
    const asked = await answer(context, summary);
    await open(page);
    await expect(
      page.getByText('Totals need JavaScript, which is turned off in this browser.'),
    ).toBeVisible();
    await expect(totals(page)).toBeHidden();
    await expect(recent(page)).toBeHidden();
    await expect(page.getByRole('link', { name: 'Donate with PayPal' })).toBeVisible();
    expect(asked).toEqual([]);
  });
});

test('the privacy notice covers records and what the browser keeps', async ({ page, context }) => {
  await answer(context, summary);
  await open(page);
  await page.locator('.privacy-notice summary').click();
  const notice = page.locator('.privacy-notice');
  await expect(notice).toContainText(
    'keeps a private spreadsheet of donations, including donor names',
  );
  await expect(notice).toContainText('your browser asks Google for the current totals');
  await expect(notice).toContainText('the last totals this page showed');
});

test('a tracked build is plain files that any static host can serve', () => {
  const folder = path.resolve('.test-sites/dist/tracked');
  expect(readdirSync(folder).sort()).toEqual(
    expect.arrayContaining(['.nojekyll', '_astro', 'index.html']),
  );
  for (const name of ['server', 'client', 'api', '_worker.js']) {
    expect(existsSync(path.join(folder, name)), name).toBe(false);
  }
  const policy = (site: string) =>
    /connect-src ([^;]*);/.exec(
      readFileSync(path.resolve('.test-sites/dist', site, 'index.html'), 'utf8'),
    )?.[1];
  expect(policy('tracked')).toBe(
    "'self' https://script.google.com https://script.googleusercontent.com",
  );
  // A basic page may contact nobody.
  expect(policy('full')).toBe("'self'");
  expect(existsSync(path.resolve('.test-sites/dist/full/.nojekyll'))).toBe(true);
});

test('the tracked page stays within the script ceiling and hides its settings', () => {
  const html = readFileSync(path.resolve('.test-sites/dist/tracked/index.html'), 'utf8');
  const inline = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? '');
  const external = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) =>
    readFileSync(path.resolve('.test-sites/dist/tracked', `.${m[1] ?? ''}`), 'utf8'),
  );
  const script = [...inline, ...external].join('\n');
  expect(script).toContain('donation-totals');
  expect(gzipSync(script).length).toBeLessThanOrEqual(12 * 1024);
  expect(html + script).not.toMatch(/999\.99|Typed Donor/);
});
