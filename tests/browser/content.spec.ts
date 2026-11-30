import { NO_URL_ORIGIN } from '../fixtures/sites.ts';
import { expect, test } from './fixtures.ts';

test('fundraiser shows progress, count, remaining and the date of the figures', async ({
  page,
}) => {
  await page.goto('/full/');
  const panel = page.getByRole('region', { name: 'Fundraising progress' });
  await expect(panel).toContainText('$477');
  await expect(panel).toContainText('raised of $60,000 goal');
  await expect(panel).toContainText('Under 1% of goal');
  await expect(panel).toContainText('6 donations');
  await expect(panel).toContainText('$59,523 to go');
  await expect(panel).toContainText('Figures as of November 20, 2026');
  const bar = page.getByRole('progressbar', { name: 'Progress toward goal' });
  await expect(bar).toHaveAttribute('value', '47700');
  await expect(bar).toHaveAttribute('max', '6000000');
  await expect(bar).toHaveAccessibleDescription('Under 1% of goal');
});

test('calculated totals add each record once and say what day they cover', async ({ page }) => {
  await page.goto('/records/');
  const panel = page.getByRole('region', { name: 'Fundraising progress' });
  await expect(panel).toContainText('$435.50');
  await expect(panel).toContainText('7 donations');
  await expect(panel).toContainText('43% of goal');
  await expect(panel).toContainText('Includes donations through November 5, 2026');
  await expect(panel).not.toContainText('Figures as of');
  // Newest first, with the one the opening balance includes.
  const items = page.getByRole('region', { name: 'Recent donations' }).getByRole('listitem');
  await expect(items).toHaveText([
    /Anonymous.*November 5, 2026.*\$10$/s,
    /Jordan Lee.*November 3, 2026.*\$25\.50$/s,
    /Earlier Donor.*October 15, 2026.*\$30$/s,
  ]);
  const html = await (await page.request.get('/records/')).text();
  expect(html).not.toMatch(/openingBalance|inOpeningBalance/);
});

test('a hidden number of donations is not in the page at all', async ({ page }) => {
  await page.goto('/no-count/');
  const panel = page.getByRole('region', { name: 'Fundraising progress' });
  await expect(panel).toContainText('$400');
  await expect(panel).toContainText('40% of goal');
  await expect(panel).toContainText('$600 to go');
  await expect(panel).not.toContainText(/\d donations?\b/);
  const html = await (await page.request.get('/no-count/')).text();
  expect(html).not.toMatch(/5[,.]?873/);
});

test('over the goal: real figures, capped bar, no negative remainder', async ({ page }) => {
  await page.goto('/long/');
  const bar = page.getByRole('progressbar');
  expect(await bar.getAttribute('value')).toBe(await bar.getAttribute('max'));
  await expect(page.locator('.panel')).toContainText('$9,876,543,210.99');
  await expect(page.locator('.panel')).toContainText('987% of goal');
  await expect(page.locator('.panel')).toContainText('$8,876,543,210.99 above the goal');
  await expect(page.locator('.panel')).not.toContainText('to go');
});

test('exactly at the goal', async ({ page }) => {
  await page.goto('/no-photo/');
  await expect(page.locator('.stats')).toHaveText('Goal reached');
  await expect(page.locator('.difference')).toHaveCount(0);
});

test('recent donations are limited and show only approved names', async ({ page }) => {
  await page.goto('/full/');
  const items = page.getByRole('region', { name: 'Recent donations' }).getByRole('listitem');
  await expect(items).toHaveCount(3);
  await expect(items.first()).toContainText('Jordan Lee');
  await expect(items.nth(1)).toContainText('Anonymous');
  await expect(page.locator('body')).not.toContainText('Beyond The Limit');
});

test('general pages hide goal progress and unapproved names', async ({ page }) => {
  await page.goto('/general/');
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('raised of');
  await expect(page.locator('.donation')).toContainText('Anonymous');
  await expect(page.locator('body')).not.toContainText('Hidden Donor Name');
  await expect(page.locator('.identity')).toContainText('Support Sam Okafor');
  await expect(page.locator('span.avatar')).toHaveText('SO');
  await expect(page.getByRole('button', { name: 'Share this page' })).toBeVisible();
});

test('a page with nothing optional renders only what exists', async ({ page }) => {
  await page.goto('/minimal/');
  await expect(page.locator('h1')).toHaveText('A small fundraiser');
  for (const selector of ['.recent', '.share', '.content', '.footer nav', 'progress', 'img']) {
    await expect(page.locator(selector), selector).toHaveCount(0);
  }
  // The donation panel and the privacy information are always there.
  await expect(page.getByRole('region', { name: 'Donate' })).toBeVisible();
  await expect(page.getByRole('contentinfo')).toContainText('Privacy and payments');
});

test('stories and updates render safely and newest first', async ({ page }) => {
  await page.goto('/full/');
  expect(await page.evaluate(() => 'injected' in window)).toBe(false);
  await expect(page.locator('a[href^="javascript"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'Our story' })).toBeVisible();
  await expect(page.locator('.update h3')).toHaveText(['Second update', 'First update']);
  await expect(page.getByRole('heading', { level: 4, name: 'Detail' })).toBeVisible();
});

test('photos have text alternatives, sizes and sensible loading', async ({ page }) => {
  await page.goto('/full/');
  const photos = page.locator('.hero img');
  await expect(photos).toHaveCount(3);
  const hero = photos.first();
  await expect(hero).toHaveAttribute('alt', 'Test illustration hero');
  await expect(hero).toHaveAttribute('loading', 'eager');
  await expect(hero).toHaveAttribute('fetchpriority', 'high');
  for (const image of (await photos.all()).slice(1)) {
    await expect(image).toHaveAttribute('loading', 'lazy');
    await expect(image).toHaveAttribute('fetchpriority', 'auto');
  }
  for (const image of await page.locator('img').all()) {
    await expect(image).toHaveAttribute('width', /^\d+$/);
    await expect(image).toHaveAttribute('height', /^\d+$/);
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0);
  }
});

test('search and social metadata', async ({ page }) => {
  await page.goto('/full/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Help Rebuild the Maple Street Community Garden');
  const content = (selector: string) => page.locator(selector).getAttribute('content');
  expect(await content('meta[name="description"]')).toBe('Fictional test fundraiser.');
  const card = (await content('meta[property="og:image"]')) ?? '';
  expect(card).toMatch(/^http:\/\/localhost:4400\/full\/_astro\/card\..+\.jpg$/);
  expect((await page.request.get(card)).headers()['content-type']).toBe('image/jpeg');
  expect(await content('meta[property="og:image:alt"]')).toBe('Test card');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'http://localhost:4400/full/',
  );
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
});

test('footer links are labelled', async ({ page }) => {
  await page.goto('/full/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'Contact' })).toHaveAttribute(
    'href',
    'mailto:hello@example.org',
  );
  await expect(footer.getByRole('link', { name: 'News' })).toBeVisible();
});

test('a page without a website address works and shares where it is', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          (window as unknown as { copied: string }).copied = text;
          return Promise.resolve();
        },
      },
    });
  });
  await page.goto(`${NO_URL_ORIGIN}/?from=test#part`);
  await expect(page.locator('h1')).toHaveText('No address yet');
  for (const selector of [
    'link[rel="canonical"]',
    'meta[property="og:url"]',
    'meta[property="og:image"]',
  ]) {
    await expect(page.locator(selector), selector).toHaveCount(0);
  }
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary');
  await expect(page.locator('#share-link')).toHaveValue(`${NO_URL_ORIGIN}/`);
  await page.getByRole('button', { name: 'Share this page' }).click();
  await expect(page.locator('.share [role="status"]')).toHaveText('Link copied.');
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(
    `${NO_URL_ORIGIN}/`,
  );
  await expect(page.locator('.hero img')).toBeVisible();
});
