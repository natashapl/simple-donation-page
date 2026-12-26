/**
 * Managing campaign updates in the setup tool, against a real folder served by
 * its own setup server per worker, never the project's `site/`.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, openSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { LIVE_URL, SAVE_PORT } from '../fixtures/sites.ts';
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
  mkdirSync('.test-sites/logs', { recursive: true });
  const log = openSync(`.test-sites/logs/setup-updates-w${String(worker)}.log`, 'a');
  await expect.poll(() => statusOf(port), { timeout: 30_000 }).toEqual([0, 0]);
  server = spawn(process.execPath, ['scripts/serve-setup-tests.ts', String(port)], {
    stdio: ['ignore', log, log],
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: '1',
      SITE_DIR: folder,
      SETUP_CACHE_DIR: `node_modules/.vite-setup-w${String(worker)}`,
      SETUP_PREVIEW_URL: 'http://localhost:4499/',
    },
  });
  await expect.poll(() => statusOf(port), { timeout: 90_000 }).toEqual([200, 200]);
});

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
  const stopped = new Promise((resolve) => running.once('exit', resolve));
  running.kill();
  await stopped;
});

test.beforeEach(async () => {
  await rm(siteDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const put = async (file: string, content: string) => {
  await mkdir(path.dirname(path.join(siteDir, file)), { recursive: true });
  await writeFile(path.join(siteDir, file), content);
};
const read = (file: string) => readFile(path.join(siteDir, file), 'utf8');
const list = (name: string) =>
  existsSync(path.join(siteDir, name)) ? readdir(path.join(siteDir, name)) : Promise.resolve([]);
const updateFiles = async () => (await list('content/updates')).toSorted();

const CONFIG = {
  page: { type: 'general', title: 'Existing fictional page' },
  recipient: { name: 'Alex Rivera' },
  payment: { paypal: { donationUrl: LIVE_URL } },
};

/** Updates written by hand before the setup tool could manage them. */
async function handMade() {
  await put('site.config.json', `${JSON.stringify(CONFIG, null, 2)}\n`);
  await put(
    'content/updates/2026-11-02-first.md',
    '---\ntitle: First news\ndate: 2026-11-02\nauthor: Sam\n---\n\nThe **first** update.\n',
  );
  await put(
    'content/updates/2026-12-10-garden.md',
    '---\r\ntitle: "Garden: ready"\r\ndate: 2026-12-10\r\n---\r\n\r\nBeds are built.\r\n\r\nNext, soil.\r\n',
  );
  // A name no setup tool would make.
  await put(
    'content/updates/My Note.md',
    '---\ntitle: Same day\ndate: 2026-12-10\n---\n\nSecond item that day.\n',
  );
}

async function open(page: Page) {
  await page.goto(`${origin}/setup`);
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
}

const rows = (page: Page) => page.locator('#update-list > li');
const addButton = (page: Page) => page.getByRole('button', { name: 'Add update', exact: true });
const titleBox = (page: Page) => page.getByRole('textbox', { name: 'Update title (required)' });
const dateBox = (page: Page) => page.getByLabel('Update date (required)');
const bodyBox = (page: Page) => page.getByRole('textbox', { name: 'Update text (required)' });
const done = (page: Page) => page.getByRole('button', { name: 'Done', exact: true });
const status = (page: Page) => page.getByRole('status');
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Delete this update?' });
const localToday = () => {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, '0');
  return `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
};

async function addUpdate(page: Page, title: string, body: string, date?: string) {
  await addButton(page).click();
  await titleBox(page).fill(title);
  if (date) await dateBox(page).fill(date);
  await bodyBox(page).fill(body);
  await done(page).click();
}

test('shows updates made by hand, newest first, with an excerpt', async ({ page }) => {
  await handMade();
  await open(page);
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(0)).toContainText('Garden: ready');
  await expect(rows(page).nth(0)).toContainText('December 10, 2026');
  await expect(rows(page).nth(0)).toContainText('Beds are built. Next, soil.');
  await expect(rows(page).nth(1)).toContainText('Same day');
  await expect(rows(page).nth(2)).toContainText('First news');
  // Markdown marks are not shown in the excerpt.
  await expect(rows(page).nth(2)).toContainText('The first update.');
  await expect(page.locator('#updates-empty')).toBeHidden();
  // Nothing is pending, and no file names or front matter are shown.
  await expect(page.locator('.update__state')).toHaveCount(0);
  await expect(page.locator('#section-updates')).not.toContainText('.md');
  await expect(page.locator('#section-updates')).not.toContainText('---');
});

test('shows a short empty state when there are no updates', async ({ page }) => {
  await put('site.config.json', `${JSON.stringify(CONFIG)}\n`);
  await open(page);
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator('#updates-empty')).toBeVisible();
});

test('adds an update, pending until the page is saved', async ({ page }) => {
  await put('site.config.json', `${JSON.stringify(CONFIG)}\n`);
  await open(page);
  await addButton(page).click();
  // Nothing is reported before an attempt, and the date starts as today.
  await expect(titleBox(page)).toBeFocused();
  await expect(dateBox(page)).toHaveValue(localToday());
  await expect(page.locator('#update-editor .field__error:visible')).toHaveCount(0);

  await done(page).click();
  await expect(page.locator('#update-title-error')).toHaveText('Enter a title.');
  await expect(page.locator('#update-body-error')).toHaveText('Write the update.');
  await expect(titleBox(page)).toBeFocused();
  await expect(titleBox(page)).toHaveAttribute('aria-invalid', 'true');
  expect(await updateFiles()).toEqual([]);

  await titleBox(page).fill('Thank you, <everyone>');
  await expect(page.locator('#update-title-error')).toBeHidden();
  await bodyBox(page).fill('We reached **half** of the goal.');
  await done(page).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText('New. Not saved yet.');
  await expect(addButton(page)).toBeFocused;
  await expect(
    page.getByRole('button', { name: 'Edit update: Thank you, <everyone>' }),
  ).toBeFocused();
  expect(await updateFiles(), 'nothing is written before Save').toEqual([]);
  // Leaving would lose it, so the browser is asked to warn.
  expect(
    await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);

  await save(page);
  await expect(status(page)).toHaveText(`Saved campaign updates (1 added) in ${folder}.`);
  await expect(rows(page).first()).not.toContainText('Not saved');
  const files = await updateFiles();
  expect(files).toEqual([`${localToday()}-thank-you-everyone.md`]);
  expect(await read(`content/updates/${files[0] ?? ''}`)).toBe(
    `---\ntitle: "Thank you, <everyone>"\ndate: ${localToday()}\n---\n\nWe reached **half** of the goal.\n`,
  );
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(rows(page)).toHaveCount(1);
});

test('keeps same-day updates apart', async ({ page }) => {
  await put('site.config.json', `${JSON.stringify(CONFIG)}\n`);
  await open(page);
  await addUpdate(page, 'Update', 'One.', '2026-12-20');
  await addUpdate(page, 'Update', 'Two.', '2026-12-20');
  await addUpdate(page, 'Update', 'Three.', '2026-12-20');
  await save(page);
  await expect(status(page)).toContainText('3 added');
  expect(await updateFiles()).toEqual([
    '2026-12-20-update-2.md',
    '2026-12-20-update-3.md',
    '2026-12-20-update.md',
  ]);
  expect(await read('content/updates/2026-12-20-update-2.md')).toContain('Two.');
});

test('edits an update in place: same file, other lines kept, a backup made', async ({ page }) => {
  await handMade();
  await open(page);
  await page.getByRole('button', { name: 'Edit update: First news' }).click();
  await expect(titleBox(page)).toHaveValue('First news');
  await expect(dateBox(page)).toHaveValue('2026-11-02');
  await expect(bodyBox(page)).toHaveValue('The **first** update.');
  // Other buttons wait while an editor is open.
  await expect(addButton(page)).toBeDisabled();
  await titleBox(page).fill('First news, revised');
  await dateBox(page).fill('2026-11-05');
  await bodyBox(page).fill('Changed text.');
  await done(page).click();
  await expect(rows(page).nth(2)).toContainText('Changed. Not saved yet.');
  await save(page);
  await expect(status(page)).toContainText('1 changed');

  expect(await updateFiles()).toEqual([
    '2026-11-02-first.md',
    '2026-12-10-garden.md',
    'My Note.md',
  ]);
  expect(await read('content/updates/2026-11-02-first.md')).toBe(
    '---\ntitle: First news, revised\ndate: 2026-11-05\nauthor: Sam\n---\n\nChanged text.\n',
  );
  expect((await list('.backups')).some((name) => name.startsWith('update-2026-11-02-first~'))).toBe(
    true,
  );
  // A file with Windows line endings keeps them when only its text changes.
  await page.getByRole('button', { name: 'Edit update: Garden: ready' }).click();
  await bodyBox(page).fill('Beds are built.');
  await done(page).click();
  await save(page);
  await expect
    .poll(() => read('content/updates/2026-12-10-garden.md'))
    .toBe('---\r\ntitle: "Garden: ready"\r\ndate: 2026-12-10\r\n---\r\n\r\nBeds are built.\r\n');
});

test('cancelling an edit changes nothing', async ({ page }) => {
  await handMade();
  await open(page);
  await page.getByRole('button', { name: 'Edit update: First news' }).click();
  await titleBox(page).fill('Something else');
  await page.keyboard.press('Escape');
  await expect(page.locator('#update-editor')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Edit update: First news' })).toBeFocused();
  await expect(rows(page).nth(2)).toContainText('First news');
  await expect(page.locator('.update__state')).toHaveCount(0);
});

test('deletes only after confirming, keeps a copy, and can be undone before saving', async ({
  page,
}) => {
  await handMade();
  await open(page);
  const garden = 'Delete update: Garden: ready';
  await page.getByRole('button', { name: garden }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Keep update' })).toBeFocused();
  await dialog(page).getByRole('button', { name: 'Keep update' }).click();
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByRole('button', { name: garden })).toBeFocused();
  expect(await updateFiles()).toHaveLength(3);

  await page.getByRole('button', { name: garden }).click();
  await dialog(page).getByRole('button', { name: 'Delete update' }).click();
  await expect(rows(page).first()).toContainText('Will be deleted when you save.');
  expect(await updateFiles(), 'nothing is deleted before Save').toHaveLength(3);
  await page.getByRole('button', { name: 'Undo delete update: Garden: ready' }).click();
  await expect(page.locator('.update__state')).toHaveCount(0);

  await page.getByRole('button', { name: garden }).click();
  await dialog(page).getByRole('button', { name: 'Delete update' }).click();
  await save(page);
  await expect(status(page)).toContainText('1 deleted');
  await expect(rows(page)).toHaveCount(2);
  expect(await updateFiles()).toEqual(['2026-11-02-first.md', 'My Note.md']);
  const backups = (await list('.backups')).filter((name) =>
    name.startsWith('update-2026-12-10-garden~'),
  );
  expect(backups).toHaveLength(1);
  expect(await read(`.backups/${backups[0] ?? ''}`)).toContain('Beds are built.');
});

test('saving with an unfinished update open reports it and loses nothing', async ({ page }) => {
  await handMade();
  await open(page);
  await addButton(page).click();
  await bodyBox(page).fill('Typed but untitled.');
  await save(page);
  await expect(status(page)).toContainText('Nothing was saved');
  await expect(page.locator('#problems')).toBeVisible();
  await expect(page.locator('#problems')).toContainText('Update title: Enter a title.');
  await expect(bodyBox(page)).toHaveValue('Typed but untitled.');
  expect(await updateFiles()).toHaveLength(3);
  await page.locator('#problems a', { hasText: 'Update title' }).click();
  await expect(titleBox(page)).toBeFocused();
  await titleBox(page).fill('Now titled');
  await save(page);
  await expect(status(page)).toContainText('1 added');
});

test('asks before replacing an update changed elsewhere', async ({ page, context }) => {
  // The refused first attempt is reported by the browser as a failed request.
  context.removeAllListeners('response');
  context.removeAllListeners('console');
  await handMade();
  await open(page);
  await page.getByRole('button', { name: 'Edit update: First news' }).click();
  await bodyBox(page).fill('Written on the page.');
  await done(page).click();
  await put(
    'content/updates/2026-11-02-first.md',
    '---\ntitle: First news\ndate: 2026-11-02\n---\n\nWritten in an editor.\n',
  );
  let question = '';
  page.once('dialog', (confirm) => {
    question = confirm.message();
    void confirm.accept();
  });
  await save(page);
  await expect(status(page)).toContainText('1 changed');
  expect(question).toContain('Campaign updates changed since this page opened');
  expect(await read('content/updates/2026-11-02-first.md')).toContain('Written on the page.');
  expect((await list('.backups')).some((name) => name.startsWith('update-2026-11-02-first~'))).toBe(
    true,
  );
});

test('formatting buttons and shortcuts work in the update, not the story', async ({ page }) => {
  await handMade();
  await open(page);
  await page.getByRole('textbox', { name: 'Story', exact: true }).fill('Story text');
  await addButton(page).click();
  await bodyBox(page).fill('plain');
  await bodyBox(page).selectText();
  await page
    .getByRole('group', { name: 'Formatting for the update' })
    .getByRole('button', { name: 'Bold' })
    .click();
  await expect(bodyBox(page)).toHaveValue('**plain**');
  await bodyBox(page).selectText();
  await page.keyboard.press('Control+I');
  await expect(bodyBox(page)).toHaveValue('_**plain**_');
  await expect(page.getByRole('textbox', { name: 'Story', exact: true })).toHaveValue('Story text');
});

test('shows or hides the updates section from the same place', async ({ page }) => {
  await handMade();
  await open(page);
  const toggle = page.getByRole('checkbox', { name: 'Show campaign updates on my page' });
  await expect(toggle).toBeChecked();
  await expect(page.locator('#section-sections').getByLabel(/campaign updates/i)).toHaveCount(0);
  await toggle.uncheck();
  await save(page);
  await expect(status(page)).toContainText('Saved site.config.json');
  const config = JSON.parse(await read('site.config.json')) as { sections?: { updates?: boolean } };
  expect(config.sections?.updates).toBe(false);
  expect(await updateFiles(), 'hiding keeps the updates').toHaveLength(3);
});

test('says which site is being edited, and links the preview when there is one', async ({
  page,
}) => {
  await handMade();
  await open(page);
  await expect(page.locator('#site-banner')).toContainText('Editing a folder you chose:');
  await expect(page.locator('#site-banner')).toContainText(folder);
  await expect(page.getByRole('link', { name: /Open your page preview/ })).toHaveAttribute(
    'href',
    'http://localhost:4499/',
  );
});

test('works from the keyboard and has no accessibility violations', async ({
  page,
  browserName,
}) => {
  await handMade();
  await open(page);
  await addButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(titleBox(page)).toBeFocused();
  await page.keyboard.type('By keyboard');
  await page.keyboard.press('Tab');
  await expect(dateBox(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(addButton(page)).toBeFocused();
  await page.getByRole('button', { name: 'Edit update: First news' }).click();
  await done(page).click();
  await page.getByRole('button', { name: 'Delete update: Same day' }).click();
  await dialog(page).getByRole('button', { name: 'Delete update' }).click();
  await page.getByRole('button', { name: 'Edit update: First news' }).click();
  await titleBox(page).fill('');
  await done(page).click();
  if (browserName !== 'firefox') {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`)).toEqual([]);
  }
  // At the narrowest width nothing spills sideways.
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('each theme and forced colors keep the section readable', async ({ page }) => {
  await handMade();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await open(page);
    await expect(rows(page).first()).toBeVisible();
  }
  await page.emulateMedia({ forcedColors: 'active' });
  await open(page);
  const edit: Locator = page.getByRole('button', { name: 'Edit update: First news' });
  await edit.focus();
  await expect(edit).toBeFocused();
});

test.describe('unsaved changes', () => {
  const bar = (page: Page) => page.getByRole('button', { name: 'Save changes' });
  const storyNote = (page: Page) => page.locator('#story-unsaved');

  test('are flagged in the story and the updates, and a bar offers Save out of view', async ({
    page,
  }) => {
    await handMade();
    await open(page);
    await expect(storyNote(page)).toBeHidden();
    await expect(bar(page)).toBeHidden();

    await page.getByRole('textbox', { name: 'Story' }).fill('A changed story.');
    await expect(storyNote(page)).toBeVisible();
    await expect(page.locator('#updates-unsaved')).toBeHidden();
    // The real Save is far below, so the bar offers one.
    await expect(bar(page)).toBeVisible();
    await expect(page.getByText('You have unsaved changes.', { exact: true })).toBeVisible();

    // Not while the real Save is on screen: there are never two in view.
    await page.locator('#section-save').scrollIntoViewIfNeeded();
    await expect(bar(page)).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(bar(page)).toBeVisible();

    // Undoing the edit by hand clears it.
    await page.getByRole('textbox', { name: 'Story' }).fill('');
    await expect(storyNote(page)).toBeHidden();
    await expect(bar(page)).toBeHidden();
  });

  test('the bar saves, then both notes and the bar go away', async ({ page }) => {
    await handMade();
    await open(page);
    await page.getByRole('textbox', { name: 'Story' }).fill('Saved from the bar.');
    await addUpdate(page, 'Bar update', 'Written before saving.');
    await expect(page.locator('#updates-unsaved')).toBeVisible();
    const before = await page.evaluate(() => window.scrollY);
    await bar(page).click();
    await expect(status(page)).toContainText('Saved');
    // It says so in place and keeps your position, then goes away.
    await expect(bar(page)).toBeHidden();
    await expect(page.locator('#savebar')).toContainText('Saved.');
    // Notes above disappear, so allow a little shift; the Save section is far below.
    const after = await page.evaluate(() => window.scrollY);
    expect(Math.abs(after - before)).toBeLessThan(150);
    await expect(storyNote(page)).toBeHidden();
    await expect(page.locator('#updates-unsaved')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeFocused();
    await expect(page.locator('#savebar')).toBeHidden();
    expect(await read('content/story.md')).toContain('Saved from the bar.');
    expect(await updateFiles()).toHaveLength(4);
  });

  test('moves Back to top above the bar and passes axe', async ({ page }) => {
    await handMade();
    await open(page);
    await page.getByRole('textbox', { name: 'Story' }).fill('Changed.');
    await page.locator('#section-appearance').scrollIntoViewIfNeeded();
    await expect(bar(page)).toBeVisible();
    const back = page.getByRole('link', { name: 'Back to top' });
    await expect(back).toBeVisible();
    const [barBox, backBox] = [await bar(page).boundingBox(), await back.boundingBox()];
    expect((backBox?.y ?? 0) + (backBox?.height ?? 0)).toBeLessThanOrEqual(barBox?.y ?? 0);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test('the publish guidance names the folder and warns about unsaved changes', async ({
    page,
  }) => {
    await handMade();
    await open(page);
    // This test folder is one the tool was pointed at, so deploy needs SITE_DIR.
    await expect(page.locator('#publish-folder-custom')).toBeVisible();
    await expect(page.locator('#publish-folder-custom-name')).toHaveText(folder);
    await expect(page.locator('#publish-folder-personal')).toBeHidden();
    await expect(page.locator('#publish-folder-sample')).toBeHidden();
    await expect(
      page.getByText('Open a second terminal window in the project folder.'),
    ).toBeVisible();
    await expect(page.locator('#publish-unsaved')).toBeHidden();
    await page.getByRole('textbox', { name: 'Story' }).fill('Not saved yet.');
    await expect(page.locator('#publish-unsaved')).toBeVisible();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.locator('#publish-unsaved')).toBeHidden();
  });

  test('says near the top that the page preview is open in another tab', async ({ page }) => {
    await handMade();
    await open(page);
    await expect(page.locator('#preview-top')).toBeVisible();
    await expect(page.locator('#preview-top')).toContainText('open in another browser tab');
    await expect(page.getByRole('link', { name: /Open it again/ })).toHaveAttribute(
      'href',
      'http://localhost:4499/',
    );
  });
});
