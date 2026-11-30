import type { Locator, Page } from '@playwright/test';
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

const dot = (page: Page, number: number, total = 3) =>
  page.getByRole('button', { name: `Show photo ${String(number)} of ${String(total)}` });

/** Which dot is marked as the photo shown, counting from 1. */
const marked = (page: Page) =>
  page
    .locator('[data-photo]')
    .evaluateAll((all) =>
      all.flatMap((element, index) => (element.hasAttribute('aria-current') ? [index + 1] : [])),
    );

const box = async (target: Locator) => {
  const found = await target.boundingBox();
  if (!found) throw new Error('Not shown');
  return { ...found, right: found.x + found.width, bottom: found.y + found.height };
};

test('each dot shows its photo', async ({ page }) => {
  await page.goto('/full/');
  await expect(page.getByRole('group', { name: 'Choose a photo' }).getByRole('button')).toHaveCount(
    3,
  );
  expect(await marked(page)).toEqual([1]);
  await dot(page, 3).click();
  await expectPhoto(page, 3);
  await expect.poll(() => marked(page)).toEqual([3]);
  await dot(page, 2).focus();
  await page.keyboard.press('Enter');
  await expectPhoto(page, 2);
  await expect(dot(page, 2)).toBeFocused();
  await expect(dot(page, 2)).toHaveAttribute('aria-current', 'true');
  // The arrows carry on from the photo a dot chose.
  await next(page).click();
  await expectPhoto(page, 3);
  await expect.poll(() => marked(page)).toEqual([3]);
});

test('the dots follow swiping or scrolling', async ({ page }) => {
  await page.goto('/full/');
  await track(page).evaluate((element) => {
    element.scrollTo({ left: element.clientWidth * 2, behavior: 'instant' });
  });
  await expect.poll(() => marked(page)).toEqual([3]);
});

test('has an arrow at each side of the photo and the dots centred below', async ({ page }) => {
  await page.goto('/full/');
  const frame = await box(track(page));
  const [back, forward, dots] = await Promise.all(
    [previous(page), next(page), page.locator('.slider__dots')].map(box),
  );
  if (!back || !forward || !dots) throw new Error('Not shown');
  for (const arrow of [back, forward]) {
    expect(arrow.y + arrow.height / 2).toBeCloseTo(frame.y + frame.height / 2, 0);
  }
  expect(back.x - frame.x).toBeCloseTo(8, 0);
  expect(frame.right - forward.right).toBeCloseTo(8, 0);
  expect(Math.abs(dots.x + dots.width / 2 - (frame.x + frame.width / 2))).toBeLessThanOrEqual(1);
  expect(frame.bottom - dots.bottom).toBeCloseTo(8, 0);
  const target = await box(dot(page, 1));
  expect(target.width).toBeGreaterThanOrEqual(24);
  expect(target.height).toBeGreaterThanOrEqual(24);
  // The position in words is for screen readers.
  expect((await box(position(page))).width).toBeLessThanOrEqual(1);
});

test('no control covers another on a narrow screen with large text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/long/');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  const frame = await box(track(page));
  const controls = await Promise.all(
    [previous(page), next(page), ...(await page.locator('[data-photo]').all())].map(box),
  );
  for (const [index, one] of controls.entries()) {
    expect(one.x).toBeGreaterThanOrEqual(frame.x);
    expect(one.right).toBeLessThanOrEqual(frame.right);
    expect(one.y).toBeGreaterThanOrEqual(frame.y);
    expect(one.bottom).toBeLessThanOrEqual(frame.bottom);
    expect(one.width).toBeGreaterThanOrEqual(24);
    for (const other of controls.slice(index + 1)) {
      const apart =
        one.right <= other.x + 0.5 ||
        other.right <= one.x + 0.5 ||
        one.bottom <= other.y + 0.5 ||
        other.bottom <= one.y + 0.5;
      expect(apart).toBe(true);
    }
  }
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
