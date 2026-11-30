import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const URL = 'http://localhost:4400/full/';

/**
 * Replaces the browser's share and clipboard features with recorded stubs. A
 * "phone" also answers that its main pointer is a finger; a "computer" answers
 * for itself, as the desktop browser the test runs in.
 */
async function stubSharing(
  page: Page,
  share: 'ok' | 'abort' | 'fail' | 'absent',
  clipboard: 'ok' | 'fail',
  device: 'phone' | 'computer' = 'phone',
) {
  if (device === 'phone') {
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (query) => {
        const list = real(query);
        if (query === '(pointer: coarse)') {
          Object.defineProperty(list, 'matches', { value: true });
        }
        return list;
      };
    });
  }
  await page.addInitScript(
    ([shareMode, clipboardMode]) => {
      const log: unknown[] = [];
      (window as unknown as { log: unknown[] }).log = log;
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value:
          shareMode === 'absent'
            ? undefined
            : (data: unknown) => {
                log.push(['share', data]);
                if (shareMode === 'ok') return Promise.resolve();
                const name = shareMode === 'abort' ? 'AbortError' : 'NotAllowedError';
                return Promise.reject(new DOMException('stub', name));
              },
      });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (text: string) => {
            log.push(['copy', text]);
            return clipboardMode === 'ok'
              ? Promise.resolve()
              : Promise.reject(new DOMException('stub', 'NotAllowedError'));
          },
        },
      });
    },
    [share, clipboard] as const,
  );
  await page.goto('/full/');
  await page.getByRole('button', { name: 'Share fundraiser' }).click();
}

const log = (page: Page) => page.evaluate(() => (window as unknown as { log: unknown[] }).log);
const status = (page: Page) => page.locator('.share [role="status"]');
const field = (page: Page) => page.getByRole('textbox', { name: 'Page link' });

test.describe('share', () => {
  test('copies the link on a computer, even where a share window exists', async ({ page }) => {
    await stubSharing(page, 'ok', 'ok', 'computer');
    await expect(status(page)).toHaveText('Link copied!');
    expect(await log(page)).toEqual([['copy', URL]]);
    // By keyboard it leaves nothing to close, and focus stays on the button.
    const button = page.getByRole('button', { name: 'Share fundraiser' });
    await button.press('Enter');
    await expect(button).toBeFocused();
    await expect.poll(() => log(page)).toHaveLength(2);
  });

  test('shows the confirmation for a few seconds, taking no room', async ({ page }) => {
    await page.clock.install();
    await stubSharing(page, 'absent', 'ok');
    await expect(status(page)).toHaveText('Link copied!');
    // In the ordinary text color, which is near black on the light theme.
    await expect(status(page)).toHaveCSS('text-align', 'center');
    await expect(status(page)).toHaveCSS('font-weight', '700');
    expect(await status(page).evaluate((element) => getComputedStyle(element).color)).toBe(
      await page.evaluate(() => getComputedStyle(document.body).color),
    );
    // It lies inside the panel, under the button, and adds nothing to its height.
    const panel = page.locator('.panel');
    const height = async () => (await panel.boundingBox())?.height ?? 0;
    const [frame, words, button] = await Promise.all(
      [panel, status(page), page.getByRole('button', { name: 'Share fundraiser' })].map((target) =>
        target.boundingBox(),
      ),
    );
    expect(words?.y ?? 0).toBeGreaterThanOrEqual((button?.y ?? 0) + (button?.height ?? 0) - 0.5);
    expect((words?.y ?? 0) + (words?.height ?? 0)).toBeLessThanOrEqual(
      (frame?.y ?? 0) + (frame?.height ?? 0),
    );
    const during = await height();
    await page.clock.runFor(3000);
    await expect(status(page)).toHaveText('Link copied!');
    // Pressing again starts the time again.
    await page.getByRole('button', { name: 'Share fundraiser' }).click();
    await expect(status(page)).toHaveText('Link copied!');
    await page.clock.runFor(3000);
    await expect(status(page)).toHaveText('Link copied!');
    await page.clock.runFor(1500);
    await expect(status(page)).toHaveText('');
    expect(await height()).toBeCloseTo(during, 0);
    // The same height as a page where the button was never pressed.
    await page.reload();
    expect(await height()).toBeCloseTo(during, 0);
  });

  test('leaves the instructions for copying by hand in place', async ({ page }) => {
    await page.clock.install();
    await stubSharing(page, 'absent', 'fail');
    await expect(status(page)).toHaveText('Copy this link:');
    await page.clock.runFor(60_000);
    await expect(status(page)).toHaveText('Copy this link:');
    await expect(field(page)).toBeVisible();
  });

  test('uses the share menu of a phone', async ({ page }) => {
    await stubSharing(page, 'ok', 'ok');
    expect(await log(page)).toEqual([
      ['share', { title: 'Help Rebuild the Maple Street Community Garden', url: URL }],
    ]);
    await expect(status(page)).toHaveText('');
    await expect(field(page)).toBeHidden();
  });

  test('stays quiet when the visitor closes the share sheet', async ({ page }) => {
    await stubSharing(page, 'abort', 'ok');
    expect(await log(page)).toHaveLength(1);
    await expect(status(page)).toHaveText('');
  });

  for (const share of ['absent', 'fail'] as const) {
    test(`copies the link when native sharing is ${share}`, async ({ page }) => {
      await stubSharing(page, share, 'ok');
      await expect(status(page)).toHaveText('Link copied!');
      expect(await log(page)).toContainEqual(['copy', URL]);
      await expect(field(page)).toBeHidden();
    });
  }

  test('offers the link to copy by hand when copying fails', async ({ page }) => {
    await stubSharing(page, 'absent', 'fail');
    await expect(status(page)).toHaveText('Copy this link:');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue(URL);
    expect(
      await field(page).evaluate((input: HTMLInputElement) =>
        input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0),
      ),
    ).toBe(URL);
  });
});

test.describe('keyboard', () => {
  test('reaches every control once, in reading order, with visible focus', async ({
    page,
    browserName,
  }) => {
    await page.goto('/full/');
    // The photo area has a name instead of text of its own.
    const buttons = [
      'Switch to dark mode',
      'Photos',
      'Previous photo',
      'Next photo',
      'Show photo 1 of 3',
      'Show photo 2 of 3',
      'Show photo 3 of 3',
      'Share fundraiser',
    ];
    // WebKit follows Safari's default and may skip links when pressing Tab, so
    // only the buttons are checked there.
    const webkit = browserName === 'webkit';
    const expected = webkit
      ? buttons
      : [
          'Skip to content',
          'Switch to dark mode',
          'Photos',
          'Previous photo',
          'Next photo',
          'Show photo 1 of 3',
          'Show photo 2 of 3',
          'Show photo 3 of 3',
          'Make a donation (opens in a new tab or app)',
          'Share fundraiser',
          'more',
          'Privacy and payments',
          'Contact',
          'News',
        ];
    for (const name of expected) {
      await page.keyboard.press('Tab');
      if (webkit && (await page.locator('a:focus').count()) > 0) {
        await page.keyboard.press('Tab');
      }
      const focused = page.locator(':focus');
      await expect(focused).toHaveAccessibleName(name);
      await expect(focused).toBeInViewport();
      expect(await focused.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe(
        'solid',
      );
    }
  });

  test('the skip link is off screen until focused and moves to the content', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === 'webkit', 'WebKit does not Tab to links by default');
    await page.goto('/full/');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).not.toBeInViewport();
    await page.keyboard.press('Tab');
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
  });

  test('the theme toggle responds to Enter and Space', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/full/');
    const toggle = page.getByRole('button', { name: /^Switch to (dark|light) mode$/ });
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAccessibleName('Switch to light mode');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAccessibleName('Switch to dark mode');
  });

  test('controls are large enough to touch', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/full/');
    for (const button of await page.getByRole('button').all()) {
      // The photo dots repeat what the larger arrows do, so they take the smaller size.
      const least = (await button.getAttribute('data-photo')) === null ? 44 : 24;
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(least);
    }
    const donate = await page.getByRole('link', { name: 'Make a donation' }).boundingBox();
    expect(donate?.height).toBeGreaterThanOrEqual(44);
    const summary = await page.locator('summary').boundingBox();
    expect(summary?.height).toBeGreaterThanOrEqual(24);
    for (const link of await page.getByRole('contentinfo').getByRole('link').all()) {
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(24);
    }
  });

  test('visible text is at least 13px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/full/');
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        .filter((element) =>
          [...element.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
          ),
        )
        .filter((element) => parseFloat(getComputedStyle(element).fontSize) < 13)
        .map((element) => element.className.toString() || element.tagName),
    );
    expect(small).toEqual([]);
  });
});
