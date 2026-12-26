/**
 * The development preview (`npm run dev`, and the preview `npm run edit` starts) in
 * a real browser: content changes made to the site folder while the page is open
 * must appear without restarting the server or reloading by hand. The preview
 * watches a copy of the sample, never the project's own folders.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { expect, test } from './fixtures.ts';

test.describe.configure({ mode: 'serial' });

const WAIT = { timeout: 30_000 };
let server: ChildProcess | undefined;
let origin = '';
let siteDir = '';

test.beforeAll(async ({}, workerInfo) => {
  test.setTimeout(180_000);
  const worker = workerInfo.parallelIndex;
  const port = 4450 + worker;
  origin = `http://localhost:${String(port)}`;
  const folder = `.test-sites/preview/w${String(worker)}`;
  siteDir = path.resolve(folder);
  await rm(siteDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  await mkdir(path.dirname(siteDir), { recursive: true });
  await cp('site', siteDir, { recursive: true });
  // The sample brings an update of its own; these tests add and remove their own.
  await rm(path.join(siteDir, 'content/updates'), { recursive: true, force: true });
  await mkdir(path.join(siteDir, 'content/updates'));
  mkdirSync('.test-sites/logs', { recursive: true });
  const log = openSync(`.test-sites/logs/preview-w${String(worker)}.log`, 'a');
  server = spawn(
    process.execPath,
    ['node_modules/astro/bin/astro.mjs', 'dev', '--port', String(port), '--ignore-lock'],
    {
      stdio: ['ignore', log, log],
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', SITE_DIR: folder },
    },
  );
  await expect
    .poll(
      () =>
        fetch(origin).then(
          (response) => response.status,
          () => 0,
        ),
      { timeout: 120_000 },
    )
    .toBe(200);
});

test.afterAll(async () => {
  const running = server;
  if (!running) return;
  const stopped = new Promise((resolve) => running.once('exit', resolve));
  running.kill();
  await stopped;
});

const write = async (file: string, content: string | Buffer) => {
  await mkdir(path.dirname(path.join(siteDir, file)), { recursive: true });
  await writeFile(path.join(siteDir, file), content);
};
const update = (title: string, date: string, body: string) =>
  `---\ntitle: ${title}\ndate: ${date}\n---\n\n${body}\n`;
const headings = (page: Page) => page.locator('section.updates article h3');

test('a new update file appears without a restart or a manual reload', async ({ page }) => {
  await page.goto(origin);
  await expect(headings(page)).toHaveCount(0);
  await write('content/updates/2026-12-01-first.md', update('Fresh news', '2026-12-01', 'Hello.'));
  await expect(headings(page)).toHaveText(['Fresh news'], WAIT);
  await expect(page.locator('section.updates .update__date')).toContainText('December 1, 2026');
});

test('a changed title, date and text of an existing update appear', async ({ page }) => {
  await page.goto(origin);
  await expect(headings(page)).toHaveText(['Fresh news']);
  await write(
    'content/updates/2026-12-01-first.md',
    update('Fresh news, retitled', '2026-12-05', 'Hello.'),
  );
  await expect(headings(page)).toHaveText(['Fresh news, retitled'], WAIT);
  await expect(page.locator('section.updates .update__date')).toContainText('December 5, 2026');
  await write(
    'content/updates/2026-12-01-first.md',
    update('Fresh news, retitled', '2026-12-05', 'Different words.'),
  );
  await expect(page.locator('section.updates .prose')).toContainText('Different words.', WAIT);
});

test('a second update is ordered newest first, and a rename and a delete are followed', async ({
  page,
}) => {
  await page.goto(origin);
  await write('content/updates/older.md', update('Older', '2026-11-01', 'Old.'));
  await expect(headings(page)).toHaveText(['Fresh news, retitled', 'Older'], WAIT);
  await rename(
    path.join(siteDir, 'content/updates/older.md'),
    path.join(siteDir, 'content/updates/2026-11-01-older.md'),
  );
  await expect(headings(page)).toHaveText(['Fresh news, retitled', 'Older'], WAIT);
  await rm(path.join(siteDir, 'content/updates/2026-12-01-first.md'));
  await expect(headings(page)).toHaveText(['Older'], WAIT);
  await rm(path.join(siteDir, 'content/updates/2026-11-01-older.md'));
  await expect(headings(page)).toHaveCount(0, WAIT);
});

test('a changed story appears', async ({ page }) => {
  await page.goto(origin);
  const story = await readFile(path.join(siteDir, 'content/story.md'), 'utf8');
  await write('content/story.md', `${story}\nA sentence added to the story.\n`);
  await expect(page.getByText('A sentence added to the story.')).toBeVisible(WAIT);
});

test.describe('a changed configuration', () => {
  // The development server restarts, and the browser has to reconnect to it.
  test.use({ expectedErrors: /failed to connect to websocket|WebSocket/ });

  test('appears without a manual reload', async ({ page, browserName }) => {
    // Not reliable in Firefox: after the restart it did not always show the change
    // or reload by itself in repeated runs. Reload the page there (see docs/setup.md).
    test.skip(browserName === 'firefox', 'Firefox does not reliably follow a server restart.');
    await page.goto(origin);
    const file = path.join(siteDir, 'site.config.json');
    const config = JSON.parse(await readFile(file, 'utf8')) as { page: { title: string } };
    config.page.title = 'A changed fictional title';
    await writeFile(file, JSON.stringify(config, null, 2));
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'A changed fictional title',
      WAIT,
    );
  });
});

test('a replaced photo appears', async ({ page }) => {
  await page.goto(origin);
  const picture = page.locator('main img').first();
  const before = await picture.evaluate((image: HTMLImageElement) => image.currentSrc);
  const bytes = await sharp({
    create: { width: 1200, height: 800, channels: 3, background: '#aa3355' },
  })
    .jpeg()
    .toBuffer();
  await write('photos/garden.jpg', bytes);
  await expect
    .poll(() => picture.evaluate((image: HTMLImageElement) => image.currentSrc), WAIT)
    .not.toBe(before);
});
