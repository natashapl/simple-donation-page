import type { Page } from '@playwright/test';
import { FIXTURES } from '../fixtures/sites.ts';
import { expect, test } from './fixtures.ts';

const WIDTHS = [320, 375, 390, 768, 1024, 1440];
const SITES = Object.keys(FIXTURES);

async function box(page: Page, selector: string) {
  const result = await page.locator(selector).boundingBox();
  expect(result, selector).not.toBeNull();
  return result as NonNullable<typeof result>;
}

/** Elements that stick out of the viewport, ignoring intentionally hidden ones. */
function overflowing(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return [...document.querySelectorAll('body *')]
      .filter((element) => {
        // Photos waiting their turn are clipped by the slider that holds them.
        if (element.closest('pre, .skip-link, .slider__track > *')) return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && (rect.right > width + 0.5 || rect.left < -0.5);
      })
      .map((element) => `${element.tagName}.${element.className.toString()}`);
  });
}

for (const site of SITES) {
  test(`${site}: no horizontal scrolling at any target width`, async ({ page }) => {
    await page.goto(`/${site}/`);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const scroll = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(scroll, `scroll at ${String(width)}px`).toBeLessThanOrEqual(0);
      expect(await overflowing(page), `overflow at ${String(width)}px`).toEqual([]);
    }
  });

  test(`${site}: text can be doubled at 320px and 1280px`, async ({ page }) => {
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/${site}/`);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      const scroll = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(scroll, `scroll at ${String(width)}px`).toBeLessThanOrEqual(0);
    }
  });

  test(`${site}: one h1, ordered headings, no empty containers`, async ({ page }) => {
    await page.goto(`/${site}/`);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    const levels = await page
      .locator('h1, h2, h3, h4, h5, h6')
      .evaluateAll((headings) => headings.map((heading) => Number(heading.tagName.slice(1))));
    levels.reduce((previous, level) => {
      expect(level - previous, levels.join(' ')).toBeLessThanOrEqual(1);
      return level;
    }, 0);
    const empty = await page
      .locator('section, aside, nav, footer, ul, figure, header, .layout, .content, .prose')
      .evaluateAll((elements) =>
        elements
          .filter((element) => !element.textContent.trim() && !element.querySelector('img'))
          .map((element) => element.outerHTML.slice(0, 80)),
      );
    expect(empty).toEqual([]);
  });
}

test('small screens: recipient, title, photo, progress, story, recent', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/full/');
  const order = ['.identity', 'h1', '.hero', '.panel', '.content', '.recent'];
  let previousBottom = 0;
  for (const selector of order) {
    const current = await box(page, selector);
    expect(current.y, selector).toBeGreaterThanOrEqual(previousBottom);
    previousBottom = current.y + current.height;
  }
  const inDocument = await page.evaluate(
    (selectors) =>
      selectors
        .map((selector) => document.querySelector(selector) as Element)
        .every(
          (element, index, all) =>
            index === 0 ||
            Boolean(
              (all[index - 1] as Element).compareDocumentPosition(element) &
              Node.DOCUMENT_POSITION_FOLLOWING,
            ),
        ),
    order,
  );
  expect(inDocument, 'source order matches visual order').toBe(true);
});

for (const width of [800, 1024, 1440]) {
  test(`full-width title and aligned columns at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/full/');
    const title = await box(page, 'h1');
    const layout = await box(page, '.layout');
    const hero = await box(page, '.hero');
    const panel = await box(page, '.panel');
    const content = await box(page, '.content');
    const recent = await box(page, '.recent');
    expect(title.width).toBeCloseTo(layout.width, 0);
    expect(panel.y).toBeCloseTo(hero.y, 0);
    expect(hero.width / panel.width).toBeCloseTo(1.7, 1);
    expect(panel.x).toBeGreaterThan(hero.x + hero.width);
    expect(content.x).toBeCloseTo(hero.x, 0);
    expect(recent.x).toBeGreaterThanOrEqual(panel.x);
    // Each column stacks without a gap caused by the other.
    expect(content.y - (hero.y + hero.height)).toBeCloseTo(20, 0);
    expect(recent.y - (panel.y + panel.height)).toBeCloseTo(20, 0);
    expect(layout.width).toBeLessThanOrEqual(1200);
  });
}

for (const site of ['general', 'recent-only', 'no-photo', 'long']) {
  test(`${site}: columns stack without large gaps`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.goto(`/${site}/`);
    const gaps = await page.evaluate(() => {
      const layout = document.querySelector('.layout') as Element;
      const columns = new Map<number, DOMRect[]>();
      for (const child of layout.children) {
        const rect = child.getBoundingClientRect();
        const x = Math.round(rect.x);
        columns.set(x, [...(columns.get(x) ?? []), rect]);
      }
      const top = layout.getBoundingClientRect().top;
      return [...columns.values()].map((rects) => {
        rects.sort((a, b) => a.top - b.top);
        return rects.map((rect, index) => rect.top - (rects[index - 1]?.bottom ?? top));
      });
    });
    expect(gaps).toHaveLength(2);
    // A shorter panel beside a taller photo may leave the next item aligned
    // below the panel, never far below.
    for (const gap of gaps.flat()) expect(gap).toBeLessThanOrEqual(21);
  });
}

test('a page with only a donation panel keeps it narrow', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/minimal/');
  expect((await box(page, '.panel')).width).toBeLessThanOrEqual(512);
});
