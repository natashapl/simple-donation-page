import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const track = (page: Page) => page.getByRole('group', { name: 'Photos' });
const position = (page: Page) => page.locator('.slider [role="status"]');
const next = (page: Page) => page.getByRole('button', { name: 'Next photo' });
const previous = (page: Page) => page.getByRole('button', { name: 'Previous photo' });

/** Which photo fills the frame, counting from 1; 0 while between two. */
const shown = (page: Page) =>
  track(page).evaluate((element) => {
    const frame = element.getBoundingClientRect();
    const index = [...element.querySelectorAll('figure')].findIndex(
      (slide) => Math.abs(slide.getBoundingClientRect().x - frame.x) < 2,
    );
    return index + 1;
  });

async function expectPhoto(page: Page, number: number, total = 3) {
  await expect.poll(() => shown(page)).toBe(number);
  await expect(position(page)).toHaveText(`Photo ${String(number)} of ${String(total)}`);
  const image = track(page)
    .locator('img')
    .nth(number - 1);
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
}

test('one photo is shown as it is, with nothing to slide', async ({ page }) => {
  await page.goto('/general/');
  await expect(page.locator('.hero img')).toHaveCount(1);
  await expect(page.locator('.slider')).toHaveCount(0);
  await expect(track(page)).toHaveCount(0);
  await expect(next(page)).toHaveCount(0);
});

test('a page without photos has no photo area', async ({ page }) => {
  await page.goto('/no-photo/');
  await expect(page.locator('.hero, .slider')).toHaveCount(0);
});

test('buttons move one photo at a time and wrap around', async ({ page }) => {
  await page.goto('/full/');
  await expectPhoto(page, 1);
  await next(page).click();
  await expectPhoto(page, 2);
  await next(page).click();
  await expectPhoto(page, 3);
  await next(page).click();
  await expectPhoto(page, 1);
  await previous(page).click();
  await expectPhoto(page, 3);
});

test('quick presses are all counted', async ({ page }) => {
  await page.goto('/long/');
  await next(page).click();
  await next(page).click();
  await next(page).click();
  await expectPhoto(page, 4, 6);
});

test('works from the keyboard, keeping focus where it was', async ({ page }) => {
  await page.goto('/full/');
  await next(page).focus();
  await page.keyboard.press('Enter');
  await expectPhoto(page, 2);
  await expect(next(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expectPhoto(page, 3);
  // The photos themselves can be focused and scrolled with the arrow keys.
  await track(page).focus();
  await page.keyboard.press('ArrowLeft');
  await expectPhoto(page, 2);
});

test('follows swiping or scrolling', async ({ page }) => {
  await page.goto('/full/');
  await track(page).evaluate((element) => {
    element.scrollTo({ left: element.clientWidth * 2, behavior: 'instant' });
  });
  await expectPhoto(page, 3);
  await previous(page).click();
  await expectPhoto(page, 2);
});

test('never moves by itself', async ({ page }) => {
  await page.clock.install();
  await page.goto('/full/');
  await page.clock.runFor(60_000);
  expect(await shown(page)).toBe(1);
  await expect(position(page)).toHaveText('Photo 1 of 3');
});

test('moves at once for visitors who prefer reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/full/');
  const immediately = await next(page).evaluate((button: HTMLButtonElement) => {
    button.click();
    const element = document.querySelector('.slider__track') as HTMLElement;
    return element.scrollLeft / element.clientWidth;
  });
  expect(immediately).toBeCloseTo(1, 1);
});

test('stays aligned and within the page at every size', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto('/full/');
  await next(page).click();
  await expectPhoto(page, 2);
  for (const width of [320, 800]) {
    await page.setViewportSize({ width, height: 800 });
    await expectPhoto(page, 2);
    // Every photo has the same frame, so changing photo never moves the page.
    const frames = await track(page)
      .locator('img')
      .evaluateAll((images) =>
        images.map((image) => {
          const box = image.getBoundingClientRect();
          return `${String(Math.round(box.width))}x${String(Math.round(box.height))}`;
        }),
      );
    expect(new Set(frames).size, frames.join()).toBe(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  }
  for (const button of [previous(page), next(page)]) {
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the photos still scroll, and no dead buttons appear', async ({ page }) => {
    await page.goto('/full/');
    await expect(track(page).locator('img')).toHaveCount(3);
    await expect(next(page)).toBeHidden();
    await expect(position(page)).toBeHidden();
    await expect.poll(() => shown(page)).toBe(1);
    await track(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => shown(page)).toBe(2);
  });
});
