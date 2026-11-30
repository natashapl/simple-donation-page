/** Font delivery for every preset, in both themes. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { TYPOGRAPHY, type TypographyId } from '../../src/core/appearance/typography.ts';
import { expect, test } from './fixtures.ts';

const PRESETS: [string, TypographyId][] = [
  ['full', 'newsreader-jakarta'],
  ['teal', 'fraunces-dm'],
  ['navy', 'playfair-inter'],
  ['terracotta', 'lora-manrope'],
];
const VIEWPORTS = { mobile: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };

const sha = (content: Buffer) => createHash('sha256').update(content).digest('hex');
const source = (id: string, style = 'normal') =>
  path.resolve('src/assets/fonts', id, `${id}-latin-wght-${style}.woff2`);

for (const [site, typography] of PRESETS) {
  const { heading, body } = TYPOGRAPHY[typography];

  for (const scheme of ['light', 'dark'] as const) {
    test(`${typography} ${scheme}: preloads the selected pair and requests nothing unused`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const requested: { url: string; hash: string }[] = [];
      const pending: Promise<void>[] = [];
      page.on('response', (response) => {
        if (response.request().resourceType() !== 'font') return;
        pending.push(
          response.body().then((content) => {
            requested.push({ url: response.url(), hash: sha(content) });
          }),
        );
      });
      await page.goto(`/${site}/`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await Promise.all(pending);
      const preloads = await page
        .locator('link[rel="preload"][as="font"]')
        .evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));

      const upright = [heading, body].map((id) => sha(readFileSync(source(id))));
      expect(preloads.map((url) => requested.find((font) => font.url === url)?.hash)).toEqual(
        upright,
      );
      // The test story has emphasis, so the body italic is needed where it exists.
      const italic = body === 'manrope' ? [] : [sha(readFileSync(source(body, 'italic')))];
      expect(requested.map((font) => font.hash).sort()).toEqual([...upright, ...italic].sort());
    });
  }

  for (const [device, viewport] of Object.entries(VIEWPORTS)) {
    test(`${typography} ${device}: late fonts cause no noticeable layout shift`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'Only Chromium reports layout shifts');
      await page.setViewportSize(viewport);
      // Hold the fonts back so the page is first drawn with the fallback fonts.
      await page.route('**/*.woff2', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        await route.fallback();
      });
      await page.addInitScript(() => {
        const state = window as unknown as { shift: number };
        state.shift = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as unknown as {
            value: number;
            hadRecentInput: boolean;
          }[]) {
            if (!entry.hadRecentInput) state.shift += entry.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await page.goto(`/${site}/`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      const result = await page.evaluate(() => ({
        shift: (window as unknown as { shift: number }).shift,
        firstPaint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0,
        fontsDone: Math.max(
          ...performance
            .getEntriesByType('resource')
            .filter((entry) => entry.name.endsWith('.woff2'))
            .map((entry) => (entry as PerformanceResourceTiming).responseEnd),
        ),
      }));
      process.stdout.write(
        `shift ${typography} ${device} ${result.shift.toFixed(4)} paint ${String(Math.round(result.firstPaint))} fonts ${String(Math.round(result.fontsDone))}\n`,
      );
      // Without this the fonts never swapped and the measurement means nothing.
      expect(result.firstPaint).toBeLessThan(result.fontsDone);
      expect(result.shift).toBeLessThanOrEqual(0.1);
    });
  }
}
