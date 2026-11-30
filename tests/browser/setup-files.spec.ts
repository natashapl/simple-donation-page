/**
 * The setup tool reading and saving a real folder through its own server. Each
 * test worker has its own server and temporary folder, never the project's
 * `site/`.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, openSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { LIVE_URL, SAVE_PORT, TEST_ORIGIN } from '../fixtures/sites.ts';
import { expect, test } from './fixtures.ts';

test.describe.configure({ mode: 'serial' });

let server: ChildProcess | undefined;
let origin = '';
let folder = '';
let siteDir = '';

test.beforeAll(async ({}, workerInfo) => {
  test.setTimeout(120_000);
  const worker = workerInfo.parallelIndex;
  const port = SAVE_PORT + worker;
  origin = `http://localhost:${String(port)}`;
  folder = `.test-sites/setup/w${String(worker)}`;
  siteDir = path.resolve(folder);
  // Kept for diagnosing a failure; outside the folder the tool edits.
  mkdirSync('.test-sites/logs', { recursive: true });
  const log = openSync(`.test-sites/logs/setup-w${String(worker)}.log`, 'a');
  // A server on this port from an earlier worker would be edited instead.
  await expect.poll(() => statusOf(port), { timeout: 30_000 }).toEqual([0, 0]);
  server = spawn(process.execPath, ['scripts/serve-setup-tests.ts', String(port)], {
    stdio: ['ignore', log, log],
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: '1',
      SITE_DIR: folder,
      SETUP_CACHE_DIR: `node_modules/.vite-setup-w${String(worker)}`,
    },
  });
  // Ready only when both addresses a browser may try can serve the page.
  await expect.poll(() => statusOf(port), { timeout: 90_000 }).toEqual([200, 200]);
});

/**
 * The setup page's HTTP status on each loopback address, or 0 when nothing is
 * listening there.
 */
const statusOf = (port: number) =>
  Promise.all(
    ['127.0.0.1', '[::1]'].map((host) =>
      fetch(`http://${host}:${String(port)}/setup`).then(
        (response) => response.status,
        () => 0,
      ),
    ),
  );

test.afterAll(async () => {
  const running = server;
  if (!running) return;
  if (running.exitCode !== null) {
    throw new Error(`The setup server stopped during the tests: ${String(running.exitCode)}`);
  }
  const stopped = new Promise((resolve) => running.once('exit', resolve));
  running.kill();
  await stopped;
});

test.beforeEach(async () => {
  // Another program, such as a development server watching the project, can
  // hold a folder open for a moment on Windows.
  await rm(siteDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const put = async (file: string, content: string | Buffer) => {
  await mkdir(path.dirname(path.join(siteDir, file)), { recursive: true });
  await writeFile(path.join(siteDir, file), content);
};
const read = (file: string) => readFile(path.join(siteDir, file), 'utf8');
const readConfig = async () =>
  JSON.parse(await read('site.config.json')) as Record<string, unknown>;
const list = (name: string) =>
  existsSync(path.join(siteDir, name)) ? readdir(path.join(siteDir, name)) : Promise.resolve([]);

/** A photo carrying details that must not be stored. */
const photo = (hue: number, format: 'jpeg' | 'png' = 'jpeg') =>
  sharp({
    create: {
      width: 640,
      height: 400,
      channels: 3,
      background: `hsl(${String(hue)}, 40%, 50%)`,
    },
  })
    .withExif({ IFD0: { Copyright: 'PRIVATE-EXIF-MARKER' } })
    .toFormat(format)
    .toBuffer();

const upload = (name: string, buffer: Buffer, mimeType = 'image/jpeg') => ({
  name,
  mimeType,
  buffer,
});

const EXISTING = {
  page: { type: 'general', title: 'Existing fictional page' },
  recipient: { name: 'Alex Rivera' },
  photos: [{ src: 'photos/garden.jpg', alt: 'A garden', focus: 'kept' }],
  payment: { paypal: { donationUrl: LIVE_URL } },
  somethingNew: { nested: [1, 'two'] },
};

async function existingSite() {
  await put('site.config.json', `${JSON.stringify(EXISTING, null, 2)}\n`);
  await put('content/story.md', '## Our story\n\nAlready written.\n');
  await put('photos/garden.jpg', await photo(100));
}

async function open(page: Page) {
  await page.goto(`${origin}/setup`);
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
}

const field = (page: Page, setting: string) => page.locator(`#f-${setting.replaceAll('.', '-')}`);
const status = (page: Page) => page.getByRole('status');
const story = (page: Page) => page.getByRole('textbox', { name: 'Story', exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();
const items = (page: Page) => page.locator('#photo-list > li');

async function fillRequired(page: Page) {
  await field(page, 'recipient.name').fill('Sam Okafor');
  await field(page, 'page.title').fill('A new fictional page');
  await field(page, 'payment.paypal.donationUrl').fill(LIVE_URL);
}

test('loads the current files when opened', async ({ page }) => {
  await existingSite();
  await open(page);
  await expect(status(page)).toHaveText(`Configuration loaded from ${folder}.`);
  await expect(page.locator('#folder')).toHaveText(folder);
  await expect(page.locator('#folder-note')).toBeHidden();
  // Another folder needs SITE_DIR for the preview and build commands.
  await expect(page.locator('#site-dir-note')).toBeVisible();
  await expect(page.locator('#site-dir')).toHaveText(folder);
  await expect(field(page, 'page.title')).toHaveValue('Existing fictional page');
  await expect(story(page)).toHaveValue('## Our story\n\nAlready written.\n');
  await expect(items(page)).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: 'Description of photo 1' })).toHaveValue(
    'A garden',
  );
  await expect
    .poll(() =>
      items(page)
        .locator('img')
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(page.locator('#problems')).toBeHidden();
});

test('saves only what changed, keeping the rest and a backup', async ({ page }) => {
  await existingSite();
  await open(page);
  const original = await read('site.config.json');

  await story(page).fill('A **new** story.');
  await save(page);
  await expect(status(page)).toHaveText(
    `Saved content/story.md in ${folder}. The previous version is in the .backups folder.`,
  );
  expect(await read('content/story.md')).toBe('A **new** story.\n');
  expect(await read('site.config.json'), 'settings not rewritten').toBe(original);

  await field(page, 'recipient.name').fill('Sam Okafor');
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  expect(await readConfig()).toEqual({ ...EXISTING, recipient: { name: 'Sam Okafor' } });
  expect(await list('.backups')).toHaveLength(2);

  await save(page);
  await expect(status(page)).toHaveText('There is nothing new to save.');
});

test('creates a new site, which loads again afterwards', async ({ page }) => {
  await open(page);
  await expect(status(page)).toContainText('No configuration found');
  await fillRequired(page);
  await story(page).fill('The first story.');
  await save(page);
  await expect(status(page)).toHaveText(
    `Saved site.config.json and content/story.md in ${folder}.`,
  );
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(field(page, 'recipient.name')).toHaveValue('Sam Okafor');
  await expect(story(page)).toHaveValue('The first story.\n');
  expect((await readConfig())['site']).toBeUndefined();
  await expect(page.locator('#warnings')).toBeHidden();
  await page.getByRole('button', { name: 'Validate settings' }).click();
  await expect(page.locator('#warnings')).toContainText('site.url is not set yet');
});

test('asks before replacing a file changed elsewhere', async ({ page, context }) => {
  await existingSite();
  // The refused first attempt is reported by the browser as a failed request.
  context.removeAllListeners('response');
  context.removeAllListeners('console');
  await open(page);
  await story(page).fill('Written on the page.');
  await put('content/story.md', 'Written in an editor.\n');

  let question = '';
  page.once('dialog', (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await save(page);
  await expect(status(page)).toHaveText(
    'Nothing was saved. Reload the page to see the newer files.',
  );
  expect(question).toContain('content/story.md changed since this page opened');
  expect(await read('content/story.md')).toBe('Written in an editor.\n');

  page.once('dialog', (dialog) => void dialog.accept());
  await save(page);
  await expect(status(page)).toContainText('Saved content/story.md');
  expect(await read('content/story.md')).toBe('Written on the page.\n');
  const kept = await Promise.all((await list('.backups')).map((file) => read(`.backups/${file}`)));
  expect(kept).toContain('Written in an editor.\n');
});

test('does not save invalid settings, or tracking without an address', async ({ page }) => {
  await open(page);
  await save(page);
  await expect(page.locator('#problems')).toBeFocused();
  await fillRequired(page);
  await field(page, 'mode').check();
  await save(page);
  await expect(page.locator('#problems')).toContainText(
    'Required for automatic donation tracking.',
  );
  await expect(field(page, 'tracking.totalsUrl')).toHaveAttribute('aria-invalid', 'true');
  expect(existsSync(siteDir)).toBe(false);
});

test('adds photos without metadata, then describes, orders and removes them', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await page
    .getByLabel('Add photos to your page')
    .setInputFiles([
      upload('IMG at home.jpg', await photo(10)),
      upload('second.png', await photo(200, 'png'), 'image/png'),
    ]);
  await expect(items(page)).toHaveCount(2);
  await expect(status(page)).toContainText(
    'Saved photos/photo-1.jpg, photos/photo-2.png to your folder, without metadata.',
  );
  expect((await list('photos')).sort()).toEqual(['photo-1.jpg', 'photo-2.png']);
  for (const name of await list('photos')) {
    const bytes = await readFile(path.join(siteDir, 'photos', name));
    expect(bytes.includes('PRIVATE-EXIF-MARKER'), name).toBe(false);
  }
  const description = (number: number) =>
    page.getByRole('textbox', { name: `Description of photo ${String(number)}` });
  await expect(description(1)).toBeFocused();

  // A photo needs a description before the page can be saved.
  await save(page);
  await expect(description(1)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#problems')).toContainText(
    'Description of photo 1: Must not be empty.',
  );
  await description(1).fill('First photo');
  await description(2).fill('Second photo');
  await expect(status(page)).toHaveText('Your settings are valid.');

  const move = page.getByRole('button', { name: 'Move down: photo 1' });
  await move.focus();
  await page.keyboard.press('Enter');
  await expect(description(1)).toHaveValue('Second photo');
  await expect(page.getByRole('button', { name: 'Move up: photo 2' })).toBeFocused();
  await page.getByRole('button', { name: 'Set as main photo: photo 2' }).click();
  await expect(description(1)).toHaveValue('First photo');
  await expect(page.getByRole('button', { name: 'Move up: photo 1' })).toBeDisabled();

  await page.getByRole('button', { name: 'Remove from page: photo 2' }).click();
  await expect(items(page)).toHaveCount(1);
  await expect(status(page)).toHaveText(
    'Photo removed from the page. Its file is still in your folder.',
  );
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  expect((await readConfig())['photos']).toEqual([
    { src: 'photos/photo-1.jpg', alt: 'First photo' },
  ]);
  expect(await list('photos')).toHaveLength(2);

  // The removed photo can be shown again from the folder. Nothing is chosen
  // until the owner chooses it.
  const spare = page.getByLabel('Choose an existing photo');
  await expect(spare).toHaveValue('');
  await expect(spare.locator('option').first()).toHaveText('None');
  await page.getByRole('button', { name: 'Add to page' }).click();
  await expect(status(page)).toHaveText('Choose a photo from the list first.');
  await expect(items(page)).toHaveCount(1);
  await page.getByLabel('Choose an existing photo').selectOption('photos/photo-2.png');
  await page.getByRole('button', { name: 'Add to page' }).click();
  await expect(items(page)).toHaveCount(2);
});

test('explains files it cannot use', async ({ page, context }) => {
  context.removeAllListeners('response');
  context.removeAllListeners('console');
  await open(page);
  const gif = await sharp({
    create: { width: 4, height: 4, channels: 3, background: '#000' },
  })
    .gif()
    .toBuffer();
  await page
    .getByLabel('Add photos to your page')
    .setInputFiles([
      upload('moving.gif', gif, 'image/gif'),
      upload('notes.jpg', Buffer.from('not a photo')),
      upload('good.jpg', await photo(40)),
    ]);
  const problems = page.locator('#photo-problems li');
  await expect(problems).toHaveText([
    /moving\.gif was not added\. GIF files are not supported/,
    /notes\.jpg was not added\. That file is not a photo/,
  ]);
  await expect(items(page)).toHaveCount(1);
  expect(await list('photos')).toEqual(['photo-1.jpg']);
});

test('chooses a picture beside the name and one for sharing', async ({ page }) => {
  await existingSite();
  await open(page);
  await expect(page.locator('#avatar-description')).toBeHidden();
  await page.getByLabel('Upload a new photo').setInputFiles(upload('me.jpg', await photo(70)));
  await expect(field(page, 'recipient.avatar.src')).toHaveValue('photos/photo-1.jpg');
  await field(page, 'recipient.avatar.alt').fill('Portrait');
  await field(page, 'seo.image').selectOption('photos/garden.jpg');
  await field(page, 'seo.imageAlt').fill('The garden');
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  expect(await readConfig()).toMatchObject({
    recipient: { avatar: { src: 'photos/photo-1.jpg', alt: 'Portrait' } },
    seo: { image: 'photos/garden.jpg', imageAlt: 'The garden' },
  });
  await field(page, 'recipient.avatar.src').selectOption('');
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  expect((await readConfig())['recipient']).toEqual({ name: 'Alex Rivera' });
});

test('adds a contact link, social links and donations', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await field(page, 'page.type').selectOption('fundraiser');
  await field(page, 'goal.amount').fill('1000');

  await field(page, 'links.contact').fill('sam@example.org');
  await field(page, 'links.contact').blur();
  await expect(field(page, 'links.contact')).toHaveValue('mailto:sam@example.org');

  await field(page, 'donations.openingBalance.date').fill('2026-11-01');
  await field(page, 'donations.openingBalance.amount').fill('75.50');
  await field(page, 'donations.openingBalance.count').fill('2');

  const addDonation = page.getByRole('button', { name: 'Add donation record' });
  const amount = (n: number) => page.getByLabel(`Amount of donation ${String(n)}`);
  await addDonation.click();
  await expect(amount(1)).toBeFocused();
  await amount(1).fill('25');
  await page.getByLabel('Date of donation 1').fill('2026-11-10');
  // A newer donation goes above the older one.
  await addDonation.click();
  await expect(amount(1)).toHaveValue('');
  await expect(amount(2)).toHaveValue('25');
  await page.getByLabel('Name for donation 1 (optional)').fill('Jordan Lee');
  await page.getByLabel('Date of donation 1').fill('2026-11-19');

  const addSocial = page.getByRole('button', { name: 'Add social link' });
  await addSocial.click();
  await expect(page.getByLabel('Name of social link 1')).toBeFocused();
  await page.getByLabel('Name of social link 1').fill('News');
  await page.getByLabel('URL of social link 1').fill('www.example.org/news');

  // An unfinished entry is pointed out and nothing is written.
  await save(page);
  await expect(page.locator('#problems')).toContainText('Amount of donation 1: Required.');
  await page.getByRole('link', { name: /Amount of donation 1/ }).click();
  await expect(amount(1)).toBeFocused();
  await expect(amount(1)).toHaveAttribute('aria-invalid', 'true');
  expect(existsSync(siteDir)).toBe(false);

  await amount(1).fill('50.50');
  await expect(status(page)).toHaveText('Your settings are valid.');
  await expect(page.locator('#warnings')).toContainText('sections.recognition is off');
  await page.getByLabel('Enable donor recognition').check();
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  expect(await readConfig()).toMatchObject({
    donations: {
      openingBalance: { date: '2026-11-01', amount: '75.50', count: 2 },
      records: [
        { amount: '50.50', name: 'Jordan Lee', date: '2026-11-19' },
        { amount: '25', date: '2026-11-10' },
      ],
    },
    links: {
      contact: 'mailto:sam@example.org',
      social: [{ label: 'News', url: 'https://www.example.org/news' }],
    },
  });

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(amount(2)).toHaveValue('25');
  await expect(page.getByLabel('Name of social link 1')).toHaveValue('News');
});

test('edits existing entries, keeping unknown details, and removes them', async ({ page }) => {
  await put(
    'site.config.json',
    JSON.stringify({
      ...EXISTING,
      photos: [],
      manual: { raised: '5', recentDonations: [{ amount: '5', note: 'kept' }, { amount: '9' }] },
      links: { social: [{ label: 'Old', url: 'https://example.org/', icon: 'kept' }] },
    }),
  );
  await open(page);
  // A general page shows saved figures, and says they are not published.
  await expect(page.locator('#figures-ignored')).toBeVisible();
  await expect(field(page, 'manual.raised')).toHaveValue('5');
  await page.getByLabel('Name of social link 1').fill('New');
  await page.getByLabel('Name for recent donation 1 (optional)').fill('A name');
  await page.getByLabel('Name for recent donation 1 (optional)').fill('');
  await page.getByRole('button', { name: 'Remove: recent donation 2' }).click();
  await expect(page.getByLabel('Amount of recent donation 1')).toBeFocused();
  await expect(status(page)).toHaveText('Recent donation removed.');
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  expect(await readConfig()).toMatchObject({
    manual: { recentDonations: [{ amount: '5', note: 'kept' }] },
    links: { social: [{ label: 'New', url: 'https://example.org/', icon: 'kept' }] },
  });
  expect(JSON.stringify(await readConfig())).not.toContain('"name":""');

  await page.getByRole('button', { name: 'Remove: recent donation 1' }).click();
  await expect(page.getByRole('button', { name: 'Add recent donation' })).toBeFocused();
  await page.getByRole('button', { name: 'Remove: social link 1' }).click();
  await field(page, 'manual.raised').fill('');
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  const saved = await readConfig();
  expect(saved['manual']).toBeUndefined();
  expect(saved['links']).toBeUndefined();
});

test('allows no more social links than a page can show', async ({ page }) => {
  await open(page);
  const add = page.getByRole('button', { name: 'Add social link' });
  for (let i = 0; i < 11; i += 1) await add.click();
  await expect(page.locator('#social-list > li')).toHaveCount(10);
  await expect(status(page)).toHaveText('You can add up to 10. Remove one first.');
});

test('switches between PayPal and Cash App, keeping both addresses', async ({ page }) => {
  await open(page);
  const paypal = page.getByRole('radio', { name: 'PayPal', exact: true });
  const cash = page.getByRole('radio', { name: 'Cash App', exact: true });
  const paypalUrl = field(page, 'payment.paypal.donationUrl');
  const cashtag = field(page, 'payment.cashapp.url');
  // A choice is always made.
  await expect(paypal).toBeChecked();
  await expect(cashtag).toBeHidden();
  await fillRequired(page);

  await cash.check();
  await expect(paypal).not.toBeChecked();
  await expect(paypalUrl).toBeHidden();
  await save(page);
  await expect(page.locator('#problems')).toContainText(
    'Cash App $Cashtag or payment URL: Required.',
  );
  await expect(cashtag).toHaveAttribute('aria-invalid', 'true');

  // A name without "$" is not guessed at.
  await cashtag.fill('FICTIONALTAG');
  await cashtag.blur();
  await expect(cashtag).toHaveValue('FICTIONALTAG');
  await expect(page.locator('#problems')).toContainText('Must be https://cash.app/');
  await cashtag.fill('$FICTIONALTAG');
  await cashtag.blur();
  await expect(cashtag).toHaveValue('https://cash.app/$FICTIONALTAG');
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  expect((await readConfig())['payment']).toEqual({
    method: 'cashapp',
    cashapp: { url: 'https://cash.app/$FICTIONALTAG' },
    paypal: { donationUrl: LIVE_URL },
  });

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(cash).toBeChecked();
  // Switching back keeps both addresses.
  await paypal.check();
  await expect(paypalUrl).toHaveValue(LIVE_URL);
  await expect(cashtag).toBeHidden();
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  expect((await readConfig())['payment']).toMatchObject({
    method: 'paypal',
    cashapp: { url: 'https://cash.app/$FICTIONALTAG' },
  });
});

test('offers both ways to pay, checking each', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await page.getByRole('radio', { name: 'PayPal and Cash App' }).check();
  await expect(field(page, 'payment.paypal.donationUrl')).toBeVisible();
  const cashtag = field(page, 'payment.cashapp.url');
  await expect(cashtag).toBeVisible();
  await save(page);
  await expect(page.locator('#problems')).toContainText(
    'Cash App $Cashtag or payment URL: Required.',
  );
  await cashtag.fill('$FICTIONALTAG');
  await cashtag.blur();
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  expect((await readConfig())['payment']).toEqual({
    method: 'both',
    cashapp: { url: 'https://cash.app/$FICTIONALTAG' },
    paypal: { donationUrl: LIVE_URL },
  });
});

test('keeps unsaved work if the page is about to close', async ({ page }) => {
  await existingSite();
  await open(page);
  await story(page).fill('Unsaved words.');
  await story(page).press('End');
  const asked = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.accept();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme}: axe and 320px reflow with photos and errors`, async ({ page, browserName }) => {
    await existingSite();
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 320, height: 700 });
    await open(page);
    await field(page, 'seo.image').selectOption('photos/garden.jpg');
    await page.getByRole('textbox', { name: 'Description of photo 1' }).fill('');
    await page.getByRole('button', { name: 'Add donation record' }).click();
    await page.getByRole('button', { name: 'Add social link' }).click();
    await page.getByRole('button', { name: 'Validate settings' }).click();
    // Firefox tabs have crashed during this scan when many tests run at once,
    // never when run alone. The scan runs in the other two engines.
    if (browserName !== 'firefox') {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`)).toEqual([]);
    }
    for (const size of ['100%', '200%']) {
      await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        size,
      ).toBeLessThanOrEqual(0);
    }
  });
}

test('another website cannot read or change the files', async ({ browser }) => {
  await existingSite();
  const before = await read('site.config.json');
  // A separate context: the browser is expected to report these refusals.
  const context = await browser.newContext();
  const page = await context.newPage();
  // The test sites forbid connections, so use a page without that policy.
  await page.goto(`${TEST_ORIGIN}/does-not-exist`);
  const results = await page.evaluate(async (target) => {
    const attempt = async (url: string, init?: RequestInit) => {
      try {
        const response = await fetch(url, init);
        return response.type === 'opaque' ? 'sent, unreadable' : `read ${String(response.status)}`;
      } catch {
        return 'blocked';
      }
    };
    const body = JSON.stringify({ story: 'attacked', storyVersion: null });
    return {
      page: await attempt(`${target}/setup`),
      state: await attempt(`${target}/setup/api/state`),
      withKeyHeader: await attempt(`${target}/setup/api/state`, {
        headers: { 'x-setup-key': 'guess' },
      }),
      json: await attempt(`${target}/setup/api/save`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      }),
      simple: await attempt(`${target}/setup/api/save`, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'content-type': 'text/plain' },
        body,
      }),
    };
  }, origin);
  expect(results).toMatchObject({
    page: 'blocked',
    state: 'blocked',
    withKeyHeader: 'blocked',
    json: 'blocked',
  });
  expect(results.simple).not.toMatch(/^read/);

  // Framing the setup page is refused too.
  await page.setContent(`<iframe src="${origin}/setup"></iframe>`);
  await page.waitForTimeout(1500);
  const [, framed] = page.frames();
  // Some browsers never answer questions about a frame they refused to load.
  const found = await Promise.race([
    framed
      ?.locator('#settings')
      .count()
      .catch(() => 0) ?? 0,
    page.waitForTimeout(3000).then(() => 0),
  ]);
  expect(found).toBe(0);

  await context.close();
  expect(await read('site.config.json')).toBe(before);
  expect(await read('content/story.md')).toBe('## Our story\n\nAlready written.\n');
  expect(await list('.backups')).toEqual([]);
});

test('a page left over from an earlier start cannot save', async ({ page, context }) => {
  context.removeAllListeners('response');
  context.removeAllListeners('console');
  await existingSite();
  await open(page);
  // Stands in for a restart, after which the page holds the previous key.
  await page.route('**/setup/api/save', async (route) => {
    await route.continue({
      headers: { ...(await route.request().allHeaders()), 'x-setup-key': 'previous' },
    });
  });
  await story(page).fill('Change');
  await save(page);
  await expect(status(page)).toContainText('The setup tool was restarted. Reload the page.');
  await expect(status(page)).toContainText('copy your story');
  await expect(story(page)).toHaveValue('Change');
  expect(await read('content/story.md')).toBe('## Our story\n\nAlready written.\n');
});

test('the saved folder builds into the page', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Browser independent');
  test.setTimeout(90_000);
  await open(page);
  await fillRequired(page);
  await story(page).fill('## Our plan\n\nPlant [seeds](https://example.org/).');
  await page.getByLabel('Add photos to your page').setInputFiles(upload('a.jpg', await photo(120)));
  await page.getByRole('textbox', { name: 'Description of photo 1' }).fill('Seed trays');
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  const output = path.resolve(`.test-sites/dist/saved-${path.basename(folder)}`);
  execFileSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build'], {
    stdio: 'pipe',
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', SITE_DIR: folder, OUT_DIR: output },
  });
  const html = await readFile(path.join(output, 'index.html'), 'utf8');
  expect(html).toContain('A new fictional page');
  expect(html).toContain('<h2 id="our-plan">Our plan</h2>');
  expect(html).toContain('alt="Seed trays"');
  expect(html).toContain('href="https://example.org/"');
  expect(html).not.toContain('.backups');
});
