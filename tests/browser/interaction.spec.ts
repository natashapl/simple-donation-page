import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const URL = 'http://localhost:4400/full/';

/** Replaces the browser's share and clipboard features with recorded stubs. */
async function stubSharing(
  page: Page,
  share: 'ok' | 'abort' | 'fail' | 'absent',
  clipboard: 'ok' | 'fail',
) {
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
  test('uses the native share sheet', async ({ page }) => {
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
      await expect(status(page)).toHaveText('Link copied.');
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
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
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
