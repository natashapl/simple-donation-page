/**
 * Google Tag Manager, on a site whose settings name a container. Each test
 * answers Google's addresses itself: Google is never contacted.
 */
import type { BrowserContext, Page } from '@playwright/test';
import { CONTAINER_ID } from '../fixtures/sites.ts';
import { expect, test } from './fixtures.ts';

const CONTAINER = `https://www.googletagmanager.com/gtm.js?id=${CONTAINER_ID}`;
const COLLECT = 'https://region1.google-analytics.com/g/collect';

/** Stands in for the container: like a real one, it reports to Google Analytics. */
async function google(context: BrowserContext) {
  const asked: string[] = [];
  await context.route(CONTAINER, async (route) => {
    asked.push(route.request().url());
    await route.fulfill({
      contentType: 'text/javascript',
      body: `window.containerRan = true; fetch('${COLLECT}', { method: 'POST', mode: 'no-cors' });`,
    });
  });
  await context.route(COLLECT, async (route) => {
    asked.push(route.request().url());
    await route.fulfill({ status: 204 });
  });
  return asked;
}

const policy = (page: Page) =>
  page.locator('meta[http-equiv="content-security-policy"]').getAttribute('content');

test('loads the container once, which may report to Google Analytics', async ({
  page,
  context,
}) => {
  const asked = await google(context);
  await page.goto('/analytics/');
  await expect.poll(() => asked).toEqual([CONTAINER, COLLECT]);
  expect(await page.evaluate(() => (window as { containerRan?: boolean }).containerRan)).toBe(true);
  // The rest of Google's snippet ran too, which the security policy allows.
  const first = await page.evaluate(() => {
    const [entry] = (window as unknown as { dataLayer: IArguments[] }).dataLayer;
    return [entry?.[0] as unknown, entry?.[1] instanceof Date];
  });
  expect(first).toEqual(['js', true]);
  // As high in the head as Google asks, after the character set and viewport.
  const html = await (await page.request.get('/analytics/')).text();
  expect(html.indexOf('googletagmanager.com/gtm.js')).toBeLessThan(html.indexOf('<title>'));
});

test('says so in the privacy notice', async ({ page, context }) => {
  await google(context);
  await page.goto('/analytics/');
  const notice = page.locator('.privacy-notice');
  await notice.locator('summary').click();
  await expect(notice).toContainText('This website uses Google Analytics');
  await expect(notice).toContainText('Google sets cookies in your browser');
  await expect(notice).toContainText('your browser remembers that choice');
  await expect(notice).not.toContainText('no analytics');
  await expect(notice).not.toContainText('stores nothing else');
});

test('allows only Google’s analytics addresses', async ({ page, context }) => {
  await google(context);
  await page.goto('/analytics/');
  const content = await policy(page);
  expect(content).toContain("script-src 'self' https://www.googletagmanager.com 'sha256-");
  expect(content).toContain('https://*.google-analytics.com');
  expect(content).not.toContain('unsafe');
  expect(content).not.toContain('doubleclick');
});

test.describe('a tag that adds a script of its own', () => {
  test.use({ expectedErrors: /Content.Security.Policy|CSP script-src|Refused to/i });

  test('cannot run it, inline or from another company', async ({ page, context }) => {
    await google(context);
    await page.goto('/analytics/');
    const ran = await page.evaluate(async () => {
      const inline = document.createElement('script');
      inline.textContent = 'window.injectedInline = true';
      document.head.append(inline);
      const other = document.createElement('script');
      other.src = 'https://example.org/other.js';
      const blocked = new Promise((done) => {
        other.onerror = () => done(true);
        other.onload = () => done(false);
      });
      document.head.append(other);
      return {
        inline: (window as { injectedInline?: boolean }).injectedInline === true,
        otherBlocked: await blocked,
      };
    });
    expect(ran).toEqual({ inline: false, otherBlocked: true });
  });
});

test('the donation link and page do not depend on the container', async ({ page, context }) => {
  await context.route(CONTAINER, (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  );
  await page.goto('/analytics/');
  await expect(page.getByRole('link', { name: 'Make a donation' })).toHaveAttribute(
    'href',
    /^https:\/\/www\.sandbox\.paypal\.com\//,
  );
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('a site without analytics allows and asks Google for nothing', async ({ page }) => {
  // The guard fails this test if the page asks any other server for anything.
  await page.goto('/general/');
  await page.waitForLoadState('load');
  expect(await policy(page)).not.toContain('google');
  expect(await page.content()).not.toContain('googletagmanager');
});
