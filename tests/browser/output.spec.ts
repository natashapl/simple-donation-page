/** Checks of the built files and of what a visitor downloads. */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import manifest from '../../src/assets/fonts/manifest.json' with { type: 'json' };
import { TYPOGRAPHY, type TypographyId } from '../../src/core/appearance/typography.ts';
import { expect, test } from './fixtures.ts';

test.skip(({ browserName }) => browserName !== 'chromium', 'Browser independent');

const workspace = path.resolve('.test-sites');
const dist = (site: string) => path.join(workspace, 'dist', site);
const files = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

test('private settings, unapproved names and photo metadata are not published', () => {
  for (const [site, secrets] of [
    ['full', ['FICTIONAL-totals', 'totalsUrl', 'script.google', 'Beyond The Limit']],
    ['general', ['Hidden Donor Name']],
  ] as const) {
    for (const file of files(dist(site))) {
      const content = readFileSync(file);
      for (const secret of [...secrets, 'PRIVATE-EXIF-MARKER']) {
        expect(content.includes(secret), `${secret} in ${file}`).toBe(false);
      }
    }
  }
});

test('source photos are never copied into the output', () => {
  const sources = files(path.join(workspace, 'src', 'full', 'photos'));
  expect(sources.length).toBeGreaterThan(1);
  const originals = new Set(sources.map(hash));
  const output = files(dist('full'));
  for (const file of output) expect(originals.has(hash(file)), file).toBe(false);
  expect(output.some((file) => file.includes('unused-private'))).toBe(false);
});

test('no external font service, setup tool, admin page or source map', () => {
  for (const file of files(dist('full'))) {
    const name = path.relative(dist('full'), file).replaceAll('\\', '/');
    expect(name).not.toMatch(/^(setup|admin|api)\b|\.map$/);
    if (/\.(html|js|css)$/.test(name)) {
      expect(readFileSync(file, 'utf8')).not.toMatch(/fonts\.(googleapis|gstatic)\.com/i);
    }
  }
});

for (const [site, typography] of [
  ['full', 'newsreader-jakarta'],
  ['teal', 'fraunces-dm'],
  ['navy', 'playfair-inter'],
  ['terracotta', 'lora-manrope'],
] as [string, TypographyId][]) {
  test(`${site}: the build contains exactly the selected font files`, () => {
    const { heading, body } = TYPOGRAPHY[typography];
    const expected = [heading, body].flatMap((id) =>
      manifest[id as keyof typeof manifest].variants.map((variant) =>
        hash(path.resolve('src/assets/fonts', id, variant.file)),
      ),
    );
    const actual = files(dist(site))
      .filter((file) => file.endsWith('.woff2'))
      .map(hash);
    expect(actual.sort()).toEqual(expected.sort());
  });
}

test('the only JavaScript shipped is for the theme, sharing and photos', () => {
  const output = files(dist('full'));
  expect(output.filter((file) => /\.(m?js|cjs)$/.test(file))).toEqual([]);
  const html = readFileSync(path.join(dist('full'), 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(
    (match) => match[1] ?? '',
  );
  // The head script that restores the theme, the theme button, sharing and the
  // photo slider.
  expect(scripts).toHaveLength(4);
  expect(scripts.join('').length).toBeLessThan(3072);
  // Build-time packages leave no trace in what visitors download.
  for (const file of output.filter((name) => /\.(html|css)$/.test(name))) {
    expect(readFileSync(file, 'utf8')).not.toMatch(/satteri|node:|@types/i);
  }
});

test('inline script and style sizes stay within the ceilings', () => {
  const html = readFileSync(path.join(dist('full'), 'index.html'), 'utf8');
  const inline = (tag: string) =>
    [...html.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))]
      .map((match) => match[1])
      .join('\n');
  const external = (extension: string) =>
    files(dist('full'))
      .filter((file) => file.endsWith(extension))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
  // An empty measurement would pass any ceiling.
  expect(inline('script').length).toBeGreaterThan(0);
  expect(inline('style').length).toBeGreaterThan(0);
  expect(gzipSync(inline('script') + external('.js')).length).toBeLessThanOrEqual(8 * 1024);
  expect(gzipSync(inline('style') + external('.css')).length).toBeLessThanOrEqual(20 * 1024);
});

for (const site of ['full', 'teal', 'navy', 'terracotta']) {
  test(`${site}: mobile requests and transfer stay within the ceilings`, async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      baseURL: 'http://localhost:4400',
    });
    const page = await context.newPage();
    const sizes: { type: string; url: string; bytes: number; raw: number }[] = [];
    const pending: Promise<void>[] = [];
    page.on('response', (response) => {
      pending.push(
        response.body().then((body) => {
          const type = response.request().resourceType();
          // The test server does not compress; estimate text as it would be sent.
          const text = ['document', 'script', 'stylesheet'].includes(type);
          sizes.push({
            type,
            url: response.url(),
            raw: body.length,
            bytes: text ? gzipSync(body).length : body.length,
          });
        }),
      );
    });
    await page.goto(`/${site}/`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await Promise.all(pending);
    await context.close();

    const sum = (type?: string) =>
      sizes.filter((s) => !type || s.type === type).reduce((total, s) => total + s.bytes, 0);
    const hero = sizes.find((s) => s.type === 'image' && s.url.includes('hero'));
    const summary = {
      requests: sizes.length,
      totalBytes: sum(),
      documentGzipBytes: sum('document'),
      fontBytes: sum('font'),
      imageBytes: sum('image'),
      heroBytes: hero?.bytes,
    };
    await testInfo.attach('transfer', { body: JSON.stringify({ summary, sizes }, null, 2) });
    process.stdout.write(`transfer ${site} ${JSON.stringify(summary)}\n`);

    expect(summary.requests).toBeLessThanOrEqual(15);
    expect(summary.totalBytes).toBeLessThanOrEqual(400 * 1024);
    expect(summary.fontBytes).toBeLessThanOrEqual(150 * 1024);
    expect(summary.heroBytes).toBeLessThanOrEqual(120 * 1024);
  });
}
