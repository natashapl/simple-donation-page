import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { PALETTES, type PaletteId } from '../../src/core/appearance/palettes.ts';
import { TYPOGRAPHY, type TypographyId } from '../../src/core/appearance/typography.ts';
import { FIXTURES } from '../fixtures/sites.ts';
import { expect, test } from './fixtures.ts';

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

const PAIRS: [string, PaletteId, TypographyId][] = [
  ['full', 'botanical', 'newsreader-jakarta'],
  ['teal', 'teal', 'fraunces-dm'],
  ['navy', 'navy', 'playfair-inter'],
  ['terracotta', 'terracotta', 'lora-manrope'],
];

async function axe(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  return violations.map(
    (violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(', ')}`,
  );
}

for (const scheme of ['light', 'dark'] as const) {
  for (const [site, palette] of PAIRS) {
    test(`${palette} ${scheme}: palette applied and axe passes`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/${site}/`);
      expect(await background(page)).toBe(rgb(PALETTES[palette][scheme].background));
      expect(await axe(page)).toEqual([]);
    });
  }

  for (const site of Object.keys(FIXTURES).filter((name) => !PAIRS.some(([n]) => n === name))) {
    test(`${site} ${scheme}: axe passes`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/${site}/`);
      expect(await axe(page)).toEqual([]);
    });
  }
}

for (const [site, , typography] of PAIRS) {
  test(`${typography}: only the selected self-hosted pair is used`, async ({ page }) => {
    const fonts: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'font') fonts.push(request.url());
    });
    await page.goto(`/${site}/`);
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts]
        .filter((face) => face.status === 'loaded')
        .map((face) => face.family.replaceAll('"', ''));
    });
    const used = await page.evaluate(() =>
      ['h1', 'body'].map(
        (selector) => getComputedStyle(document.querySelector(selector) as Element).fontFamily,
      ),
    );
    const { heading, body } = TYPOGRAPHY[typography];
    const familyName = (id: string) =>
      id
        .split('-')
        .map((word) => (word === 'dm' ? 'DM' : word[0]?.toUpperCase() + word.slice(1)))
        .join(' ');
    expect(used[0]).toContain(familyName(heading));
    expect(used[1]).toContain(familyName(body));
    for (const family of loaded) {
      expect([familyName(heading), familyName(body)].some((name) => family.startsWith(name))).toBe(
        true,
      );
    }
    expect(loaded.some((family) => family.startsWith(familyName(heading)))).toBe(true);
    expect(loaded.some((family) => family.startsWith(familyName(body)))).toBe(true);
    expect(fonts.length).toBeGreaterThanOrEqual(2);
    for (const url of fonts) expect(url).toMatch(/^http:\/\/localhost:4400\/.+\.woff2$/);
  });
}

test.describe('theme choice', () => {
  const dark = rgb(PALETTES.botanical.dark.background);
  const light = rgb(PALETTES.botanical.light.background);
  const toggle = (page: Page) =>
    page.getByRole('button', { name: /^Switch to (dark|light) mode$/ });
  /** The button names the theme it would switch to, with that theme's icon. */
  const offers = async (page: Page, theme: 'dark' | 'light') => {
    const button = toggle(page);
    await expect(button).toHaveAccessibleName(`Switch to ${theme} mode`);
    await expect(button).not.toHaveAttribute('aria-pressed');
    const words = theme === 'dark' ? 'Dark mode' : 'Light mode';
    await expect(button.getByText(words, { exact: true })).toBeVisible();
    await expect(button.locator('svg:visible')).toHaveCount(1);
    // The sun is drawn with a circle; the moon is not.
    await expect(button.locator('svg:visible circle')).toHaveCount(theme === 'light' ? 1 : 0);
    await expect(button.locator('svg:visible')).toHaveAttribute('aria-hidden', 'true');
  };

  test('follows the system until chosen, then remembers the choice', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/full/');
    await offers(page, 'dark');
    await page.emulateMedia({ colorScheme: 'dark' });
    await offers(page, 'light');
    expect(await background(page)).toBe(dark);
    expect(await page.evaluate(() => localStorage.length)).toBe(0);

    await toggle(page).click();
    await offers(page, 'dark');
    expect(await background(page)).toBe(light);
    await page.reload();
    await offers(page, 'dark');
    expect(await background(page)).toBe(light);
    expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ theme: 'light' });
  });

  test('applies a stored choice before the page body exists', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => {
      localStorage.setItem('theme', 'dark');
      new MutationObserver((_records, observer) => {
        if (!document.body) return;
        observer.disconnect();
        (window as unknown as { first: unknown }).first = {
          theme: document.documentElement.dataset['theme'],
          background: getComputedStyle(document.body).backgroundColor,
        };
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto('/full/');
    expect(await page.evaluate(() => (window as unknown as { first: unknown }).first)).toEqual({
      theme: 'dark',
      background: dark,
    });
    await offers(page, 'light');
  });

  test('works when storage is blocked', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
    await page.goto('/full/');
    await toggle(page).click();
    await offers(page, 'light');
    expect(await background(page)).toBe(dark);
  });

  test('a configured theme without a toggle ignores system and storage', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => {
      localStorage.setItem('theme', 'light');
    });
    await page.goto('/fixed-dark/');
    await expect(toggle(page)).toHaveCount(0);
    expect(await background(page)).toBe(dark);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('content is complete and inactive controls are hidden', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/full/');
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Our story' })).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Make a donation' })).toBeVisible();
    expect(await background(page)).toBe(rgb(PALETTES.botanical.dark.background));
  });

  test('a general page keeps its donation link and column alignment', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.goto('/general/');
    await expect(page.getByRole('link', { name: 'Give with PayPal' })).toBeVisible();
    await expect(page.locator('.share')).toBeHidden();
    const hero = await page.locator('.hero').boundingBox();
    const panel = await page.locator('.panel').boundingBox();
    expect(panel?.y).toBeCloseTo(hero?.y ?? -1, 0);
  });
});
