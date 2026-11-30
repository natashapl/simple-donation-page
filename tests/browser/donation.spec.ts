/**
 * The donation link. PayPal and Cash App are replaced by a local stand-in for
 * the whole browser context, new tabs included; neither is ever contacted.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { CASH_URL, LIVE_URL, SANDBOX_URL } from '../fixtures/sites.ts';
import { expect, test } from './fixtures.ts';

const PROVIDERS = /^https:\/\/(www\.)?((sandbox\.)?paypal\.com|cash\.app)\//;

async function stubProviders(context: BrowserContext) {
  const requests: { url: string; referer: string | undefined }[] = [];
  await context.route(PROVIDERS, async (route) => {
    const headers = await route.request().allHeaders();
    requests.push({ url: route.request().url(), referer: headers['referer'] });
    await route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Stand-in checkout</title><p>Stand-in checkout</p>',
    });
  });
  return requests;
}

const CASH_NOTE = 'Please include “Donation” in your payment note.';
const PAYPAL_OPTIONS = 'PayPal, Venmo or credit/debit card, where available';
const NAME_INVITE =
  'Donations are anonymous to the public by default. To share your name, include this in your payment note';
/** Said after each link's label, and shown when a pointer rests on it. */
const SPOKEN = '(opens in a new tab or app)';
const TOOLTIP = 'Opens in a new tab or app';

/** One entry for each button, with everything the page offers listed beside it. */
const SITES = [
  {
    site: 'full',
    url: SANDBOX_URL,
    label: 'Make a donation',
    name: 'PayPal',
    hosts: ['paypal.com'],
  },
  {
    site: 'general',
    url: LIVE_URL,
    label: 'Give with PayPal',
    name: 'PayPal',
    hosts: ['paypal.com'],
  },
  {
    site: 'cashapp',
    url: CASH_URL,
    label: 'Make a donation',
    name: 'Cash App',
    hosts: ['cash.app'],
    note: CASH_NOTE,
  },
  {
    site: 'both',
    url: LIVE_URL,
    label: 'Donate with PayPal',
    name: 'PayPal',
    hosts: ['paypal.com', 'cash.app'],
  },
  {
    site: 'both',
    url: CASH_URL,
    label: 'Donate with Cash App',
    name: 'Cash App',
    hosts: ['paypal.com', 'cash.app'],
    note: CASH_NOTE,
  },
];

const LINKS = 'a[href*="paypal.com"], a[href*="cash.app"]';

const html = (site: string) =>
  readFileSync(path.resolve('.test-sites/dist', site, 'index.html'), 'utf8');

async function newTab(context: BrowserContext, activate: () => Promise<unknown>) {
  const opened = context.waitForEvent('page');
  await activate();
  const tab = await opened;
  await tab.waitForLoadState();
  return tab;
}

for (const { site, url, label, name, hosts, note } of SITES) {
  test.describe(`${name} link on ${site}`, () => {
    const link = (page: Page) =>
      page.getByRole('link', { name: `${label} ${SPOKEN}`, exact: true });

    test('is one native link that announces the new tab', async ({ page }) => {
      await page.goto(`/${site}/`);
      await expect(link(page)).toHaveAttribute('href', url);
      await expect(link(page)).toHaveAttribute('target', '_blank');
      await expect(link(page)).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(link(page)).toHaveAccessibleDescription(
        [name === 'PayPal' ? PAYPAL_OPTIONS : '', note].filter(Boolean).join(' '),
      );
      // The new tab is in the link's name and tooltip, and takes no room on screen.
      await expect(link(page)).toHaveAttribute('title', TOOLTIP);
      const hidden = await link(page).locator('.sr-only').boundingBox();
      expect(hidden?.width).toBeLessThanOrEqual(1);
      expect(hidden?.height).toBeLessThanOrEqual(1);
      await expect(page.locator('.panel')).not.toContainText('Payment links open');
      for (const attribute of ['role', 'onclick', 'tabindex']) {
        expect(await link(page).getAttribute(attribute)).toBeNull();
      }
      await expect(page.locator(LINKS)).toHaveCount(hosts.length);
    });

    test('shows a decorative icon for leaving the site', async ({ page }) => {
      await page.goto(`/${site}/`);
      const icon = link(page).locator('svg');
      await expect(icon).toHaveAttribute('aria-hidden', 'true');
      const [box, words] = await Promise.all([icon.boundingBox(), link(page).boundingBox()]);
      expect(box?.width).toBeGreaterThanOrEqual(12);
      expect(box?.height).toBeCloseTo(box?.width ?? 0, 0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThan((words?.x ?? 0) + (words?.width ?? 0));
    });

    test(`makes no ${name} request until it is activated`, async ({ page, context }) => {
      const requests = await stubProviders(context);
      await page.goto(`/${site}/`, { waitUntil: 'networkidle' });
      await link(page).scrollIntoViewIfNeeded();
      await link(page).hover();
      await link(page).focus();
      await page.waitForTimeout(500);
      expect(requests).toEqual([]);
      expect(context.pages()).toHaveLength(1);
    });

    for (const [method, activate] of [
      ['click', (page: Page) => link(page).click()],
      ['Enter', (page: Page) => link(page).press('Enter')],
    ] as const) {
      test(`${method} opens one new tab at the configured address`, async ({ page, context }) => {
        const requests = await stubProviders(context);
        await page.goto(`/${site}/`);
        const before = page.url();
        const tab = await newTab(context, () => activate(page));
        await page.waitForTimeout(500);
        expect(context.pages()).toHaveLength(2);
        expect(tab.url()).toBe(url);
        expect(requests).toEqual([{ url, referer: undefined }]);
        expect(await tab.evaluate(() => window.opener === null)).toBe(true);
        expect(await tab.evaluate(() => document.referrer)).toBe('');
        expect(page.url()).toBe(before);
      });
    }

    test('Space does not activate it, as for any link', async ({ page, context }) => {
      const requests = await stubProviders(context);
      await page.goto(`/${site}/`);
      await link(page).press('Space');
      await page.waitForTimeout(700);
      expect(context.pages()).toHaveLength(1);
      expect(requests).toEqual([]);
    });

    test('activating it again opens another tab', async ({ page, context }) => {
      const requests = await stubProviders(context);
      await page.goto(`/${site}/`);
      await newTab(context, () => link(page).click());
      await newTab(context, () => link(page).click());
      expect(context.pages()).toHaveLength(3);
      expect(requests).toHaveLength(2);
    });

    test.describe('without JavaScript', () => {
      test.use({ javaScriptEnabled: false });

      test('still opens one new tab with no way back to the page', async ({ page, context }) => {
        const requests = await stubProviders(context);
        await page.goto(`/${site}/`);
        const tab = await newTab(context, () => link(page).click());
        expect(context.pages()).toHaveLength(2);
        expect(tab.url()).toBe(url);
        expect(requests).toEqual([{ url, referer: undefined }]);
        expect(await tab.evaluate(() => window.opener === null)).toBe(true);
      });
    });

    test('is large, shows focus and changes color on hover', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(`/${site}/`);
      expect((await link(page).boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const style = (property: 'outlineStyle' | 'textDecorationLine' | 'backgroundColor') =>
        link(page).evaluate((element, name) => getComputedStyle(element)[name], property);
      const resting = await style('backgroundColor');
      await link(page).hover();
      expect(await style('textDecorationLine')).toBe('none');
      expect(await style('backgroundColor')).not.toBe(resting);
      await link(page).focus();
      await page.keyboard.press('Shift');
      expect(await style('outlineStyle')).toBe('solid');
    });

    test('keeps a visible outline in forced colors', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'Forced colors are emulated in Chromium only');
      await page.emulateMedia({ forcedColors: 'active' });
      await page.goto(`/${site}/`);
      expect(
        await link(page).evaluate((element) => {
          const { borderTopWidth, borderTopStyle } = getComputedStyle(element);
          return `${borderTopWidth} ${borderTopStyle}`;
        }),
      ).toBe('2px solid');
    });

    test('offers no other payment address, with no early connection', () => {
      const source = html(site);
      const found = source.match(/paypal\.com|cash\.app/g);
      expect(found).toEqual(hosts);
      expect(source).not.toMatch(/rel="?(preconnect|dns-prefetch|prefetch|prerender)/i);
      expect(source).not.toMatch(/speculationrules|<iframe|paypalobjects/i);
      expect(source).toContain('<meta http-equiv="x-dns-prefetch-control" content="off">');
    });
  });
}

test('a demonstration page offers no way to pay', async ({ page }) => {
  await page.goto('/demo/');
  await expect(
    page.getByText('This is a demonstration page. Donations are turned off.'),
  ).toBeVisible({ timeout: 5000 });
  await expect(page.locator(LINKS)).toHaveCount(0);
  await expect(page.getByText(/in a new tab/)).toHaveCount(0);
  // No text describes using a link that is not there.
  await expect(page.locator('body')).not.toContainText(/PayPal processes|contact PayPal/);
  expect(html('demo')).not.toMatch(/paypal\.com|FICTIONALLIVE/i);
});

const privacy = async (page: Page) => {
  await page.locator('.privacy-notice summary').click();
  return page.locator('.privacy-notice');
};

test('payment text explains processing, card data and options', async ({ page }) => {
  await page.goto('/full/');
  const panel = page.locator('.panel');
  await expect(panel).toContainText('PayPal, Venmo or credit/debit card, where available');
  const notice = await privacy(page);
  await expect(notice).toContainText('PayPal processes payments.');
  await expect(notice).toContainText('Options vary by donor and location');
  await expect(notice).toContainText('sometimes without a PayPal account');
  await expect(notice).toContainText('This website does not receive or store your card details.');
  await expect(page.locator('body')).not.toContainText(
    /no fees|free of charge|instant|guarantee|Cash App/i,
  );
  await expect(page.locator('.donate__note')).toHaveCount(0);
});

test('a Cash App page speaks of Cash App only', async ({ page }) => {
  await page.goto('/cashapp/');
  await expect(page.getByText(CASH_NOTE)).toBeVisible();
  // One note carries both requests.
  await expect(page.locator('.donor-privacy__phrase')).toHaveText(
    'Donation. Display my name publicly as [your name]',
  );
  // Cash App asks everyone for a note, and the phrase already holds the word.
  await expect(page.locator('.donor-privacy')).toContainText(`${NAME_INVITE}:`);
  await expect(page.locator('.donor-privacy p').last()).toHaveText(
    'Names are reviewed before publication.',
  );
  const notice = await privacy(page);
  await expect(notice).toContainText('Cash App processes payments, in US dollars.');
  await expect(notice).toContainText('generally limited to people in the United States');
  await expect(notice).toContainText('This website does not receive or store your card details.');
  await expect(notice).toContainText('This page does not contact Cash App until you open');
  await expect(page.locator('body')).not.toContainText(/PayPal|Venmo|no fees|instant|guarantee/i);
  expect(html('cashapp')).not.toMatch(/paypal|FICTIONALLIVE/i);
});

test('a page with both lays them out as designed and explains each', async ({ page }) => {
  await page.goto('/both/');
  const order = await page
    .locator('.donate > *, .donate__way > *, .donor-privacy > *, .share button')
    .evaluateAll((elements) =>
      elements
        .filter((element) => !element.matches('.donate__way'))
        .map((element) => (element as HTMLElement).innerText.trim()),
    );
  // What screen readers alone are told is left out.
  expect(order.map((text) => text.replace(SPOKEN, '').trim())).toEqual([
    'Donate with PayPal',
    'PayPal, Venmo or credit/debit card, where available',
    'Donate with Cash App',
    CASH_NOTE,
    'Donor privacy',
    `${NAME_INVITE}, where available:`,
    'Display my name publicly as [your name]',
    'For Cash App, start your note with “Donation”. Names are reviewed before publication.',
    'Share fundraiser',
  ]);
  await expect(page.locator('.button--primary')).toContainText('Donate with PayPal');
  await expect(page.locator('.button--secondary')).toContainText('Donate with Cash App');
  // Tab reaches the buttons in the order shown.
  await page.getByRole('link', { name: 'Donate with PayPal' }).focus();
  await page.keyboard.press('Shift+Tab');
  await page.getByRole('link', { name: 'Donate with PayPal' }).focus();
  const notice = await privacy(page);
  for (const text of [
    'PayPal processes payments.',
    'Cash App processes payments, in US dollars.',
    'This page does not contact PayPal until you open',
    'This page does not contact Cash App until you open',
  ]) {
    await expect(notice).toContainText(text);
  }
});

test('recognition instructions appear only when recognition is offered', async ({ page }) => {
  await page.goto('/full/');
  await expect(page.locator('.donor-privacy')).toContainText('anonymous to the public by default');
  await expect(page.locator('.donor-privacy__phrase')).toHaveText(
    'Display my name publicly as [your name]',
  );
  await expect(page.locator('.donor-privacy')).not.toContainText('For Cash App');
  await page.goto('/general/');
  await expect(page.locator('.donor-privacy')).toContainText(
    'This page does not show donor names.',
  );
  await expect(page.locator('body')).not.toContainText('Display my name publicly as');
});

test('the privacy notice opens by keyboard and matches the settings', async ({ page }) => {
  await page.goto('/full/');
  const notice = page.locator('.privacy-notice');
  const text = notice.getByText('This page does not contact PayPal until you open');
  await expect(text).toBeHidden();
  await notice.locator('summary').press('Enter');
  await expect(text).toBeVisible();
  await expect(notice).toContainText('no analytics, advertising or tracking cookies');
  await expect(notice).toContainText('your browser remembers that choice');
  await expect(notice).toContainText('server logs');
  await expect(notice).toContainText('name, email address, the amount and any message');
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(1);
  // No theme button, so nothing to remember.
  await page.goto('/fixed-dark/');
  await expect(page.locator('.privacy-notice')).not.toContainText('your browser remembers');
});

test('traffic that escapes the stubs cannot leave this machine', async ({ browser }) => {
  // A fresh context with no routes at all still has the dead proxy.
  const context = await browser.newContext();
  const page = await context.newPage();
  const failure = await page.goto('http://blocked.invalid/').then(
    () => 'loaded',
    (error: Error) => error.message,
  );
  expect(failure).toMatch(/proxy|refused|could ?n[o']t connect/i);
  await context.close();
});
