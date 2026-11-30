/** Title sizes and button hover states on the public page. */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { contrastRatio } from '../../src/core/appearance/contrast.ts';
import { PALETTE_IDS } from '../../src/core/appearance/palettes.ts';
import { themeCss } from '../../src/core/appearance/theme.ts';
import { TITLE_SIZE_IDS, titleSizeCss } from '../../src/core/appearance/title.ts';
import { TYPOGRAPHY_IDS } from '../../src/core/appearance/typography.ts';
import { expect, test } from './fixtures.ts';

/** The custom properties of one theme, as the build would write them. */
function properties(options: Partial<Parameters<typeof themeCss>[0]>, mode: 'light' | 'dark') {
  const css = themeCss({
    palette: 'botanical',
    typography: 'newsreader-jakarta',
    titleSize: 'default',
    colorOverrides: { light: {}, dark: {} },
    ...options,
  });
  const block =
    mode === 'light'
      ? /:root\{([^}]*)\}/.exec(css)?.[1]
      : /:root\[data-theme=dark\]\{([^}]*)\}/.exec(css)?.[1];
  return (block ?? '')
    .split(';')
    .filter((line) => line.startsWith('--'))
    .map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1)]);
}

/** Applies another theme to a built page without rebuilding it. */
const apply = (page: Page, values: string[][]) =>
  page.evaluate((entries) => {
    for (const [name = '', value = ''] of entries) {
      document.documentElement.style.setProperty(name, value);
    }
  }, values);

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const hex = (rgb: string) => {
  const parts = rgb.match(/\d+(\.\d+)?/g)?.slice(0, 3) ?? [];
  const scale = rgb.startsWith('color(') ? 255 : 1;
  return `#${parts
    .map((part) =>
      Math.round(Number(part) * scale)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase();
};

for (const site of ['full', 'long']) {
  test(`title sizes grow in order and fit at every width and typography: ${site}`, async ({
    page,
  }) => {
    test.slow();
    await page.goto(`/${site}/`);
    const title = page.getByRole('heading', { level: 1 });
    const size = () => title.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const typography of TYPOGRAPHY_IDS) {
        const sizes = [];
        for (const titleSize of TITLE_SIZE_IDS) {
          await apply(page, properties({ typography, titleSize }, 'light'));
          sizes.push(await size());
          expect(await overflow(page), `${titleSize} ${typography} ${String(width)}`).toBe(0);
        }
        expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
        expect(new Set(sizes).size).toBe(sizes.length);
      }
    }
  });
}

for (const titleSize of TITLE_SIZE_IDS) {
  test(`the ${titleSize} title still enlarges with the text and fits`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/full/');
    await apply(page, [['--title-size', titleSizeCss(titleSize)]]);
    const title = page.getByRole('heading', { level: 1 });
    const size = () => title.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    const before = await size();
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    expect(await size()).toBeGreaterThanOrEqual(before * 1.5);
    expect(await overflow(page)).toBe(0);
  });
}

test('the default title size is the original one', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/full/');
  // 3.625rem, the size before the setting existed.
  await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('font-size', '58px');
});

const BUTTONS = [
  ['Donate with PayPal', 'link', '--color-accent-hover'],
  ['Donate with Cash App', 'link', '--color-surface-alt-hover'],
  ['Share fundraiser', 'button', '--color-surface-hover'],
] as const;

const style = (target: Locator) =>
  target.evaluate((node) => {
    const computed = getComputedStyle(node);
    return {
      background: computed.backgroundColor,
      color: computed.color,
      underline: computed.textDecorationLine,
      outline: computed.outlineStyle,
    };
  });

for (const palette of PALETTE_IDS) {
  for (const mode of ['light', 'dark'] as const) {
    test(`buttons change only their background on hover: ${palette} ${mode}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/both/');
      const values = properties({ palette }, mode);
      await apply(page, values);
      const theme = Object.fromEntries(values) as Record<string, string>;
      for (const [name, role, hover] of BUTTONS) {
        const button = page.getByRole(role, { name });
        await page.mouse.move(0, 0);
        const resting = await style(button);
        await button.hover();
        const hovered = await style(button);
        expect(hovered.background, name).not.toBe(resting.background);
        expect(hex(hovered.background), name).toBe(theme[hover]);
        expect(hovered.color, name).toBe(resting.color);
        expect(hovered.underline, name).toBe('none');
        expect(contrastRatio(hex(hovered.color), hex(hovered.background))).toBeGreaterThanOrEqual(
          4.5,
        );
        // The focus outline is drawn as well as the hover color.
        await button.focus();
        await page.keyboard.press('Shift');
        expect((await style(button)).outline, name).toBe('solid');
      }
    });
  }
}

for (const mode of ['light', 'dark'] as const) {
  test(`axe passes with each button hovered, ${mode}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
    await page.goto('/both/');
    for (const [name, role] of BUTTONS) {
      await page.getByRole(role, { name }).hover();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations, name).toEqual([]);
    }
  });
}

test('the color change is gradual only for visitors who accept motion', async ({ page }) => {
  const duration = () =>
    page
      .getByRole('link', { name: 'Donate with PayPal' })
      .evaluate((node) => getComputedStyle(node).transitionDuration);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/both/');
  expect(await duration()).toBe('0.15s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await duration()).toBe('0s');
});

test('ordinary links in text keep their underline', async ({ page }) => {
  await page.goto('/full/');
  const link = page.getByRole('link', { name: 'more', exact: true });
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
  await link.hover();
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
});
