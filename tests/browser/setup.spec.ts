/**
 * The setup form and story editor, run through the real development server with
 * an empty site folder reported to the page. Saving is in setup-files.spec.ts.
 */
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { parseConfigText } from '../../src/core/config/load.ts';
import { LIVE_URL, SETUP_ORIGIN } from '../fixtures/sites.ts';
import { expect, test } from './fixtures.ts';

async function open(page: Page) {
  await page.route('**/setup/api/state', (route) =>
    route.fulfill({
      json: {
        folder: 'site',
        isProjectSiteFolder: true,
        config: null,
        story: null,
        photos: [],
      },
    }),
  );
  await page.goto(`${SETUP_ORIGIN}/setup`);
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
}

const field = (page: Page, setting: string) => page.locator(`#f-${setting.replaceAll('.', '-')}`);
const problems = (page: Page) => page.locator('#problems');
const warnings = (page: Page) => page.locator('#warnings');
const status = (page: Page) => page.getByRole('status');
const check = (page: Page) => page.getByRole('button', { name: 'Validate settings' }).click();
const downloadButton = (page: Page) => page.getByRole('button', { name: 'Download configuration' });

async function download(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download'), downloadButton(page).click()]);
  expect(file.suggestedFilename()).toBe('site.config.json');
  return readFileSync(await file.path(), 'utf8');
}

const importFile = (page: Page, content: string, name = 'site.config.json') =>
  page.locator('#import').setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(content),
  });

async function fillRequired(page: Page) {
  await field(page, 'recipient.name').fill('Alex Rivera');
  await field(page, 'page.title').fill('Fictional fundraiser');
  await field(page, 'site.url').fill('https://example.org/');
  await field(page, 'payment.paypal.donationUrl').fill(LIVE_URL);
}

/** Fictional file with settings the tool does not show. */
const EXISTING = `${JSON.stringify(
  {
    site: { url: 'https://example.org/', name: 'Garden' },
    page: { type: 'fundraiser', title: 'Fictional fundraiser' },
    recipient: { name: 'Alex Rivera' },
    photos: [{ src: 'photos/a.jpg', alt: 'A garden' }],
    goal: { amount: '1000' },
    manual: { raised: '10', recentDonations: [{ amount: '10' }] },
    payment: { paypal: { donationUrl: LIVE_URL, buttonLabel: 'Give today' } },
    appearance: { palette: 'teal' },
    links: { contact: 'mailto:hello@example.org' },
    somethingNew: { nested: [1, 'two', null, true] },
  },
  null,
  2,
)}\n`;

test('starts with the defaults and no complaints', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('radio', { name: 'Refined Botanical' })).toBeChecked();
  await expect(page.getByRole('radio', { name: /Newsreader/ })).toBeChecked();
  await expect(field(page, 'appearance.theme')).toHaveValue('system');
  await expect(field(page, 'appearance.themeToggle')).toBeChecked();
  await expect(field(page, 'sections.updates')).toBeChecked();
  await expect(field(page, 'sections.recognition')).not.toBeChecked();
  await expect(field(page, 'payment.paypal.environment')).toHaveValue('production');
  await expect(field(page, 'mode')).not.toBeChecked();
  await expect(problems(page)).toBeHidden();
  await expect(warnings(page)).toBeHidden();
  await expect(page.locator('#goal')).toBeHidden();
  await expect(page.locator('#folder')).toHaveText('site');
  await expect(page.locator('#folder-note')).toBeVisible();
  await expect(status(page)).toHaveText(
    'No configuration found in site yet. Complete the form, then save.',
  );
  await expect(field(page, 'site.url')).not.toHaveAttribute('aria-required');
  await expect(field(page, 'site.url')).toHaveAccessibleDescription(
    /Enter the URL where your website will be published.*leave this blank/,
  );
});

test('explains every missing setting and links to it', async ({ page }) => {
  await open(page);
  await check(page);
  await expect(problems(page)).toBeFocused();
  // In the order the fields appear on the page.
  await expect(problems(page).getByRole('listitem')).toHaveText([
    /^Recipient name/,
    /^Page title/,
    /^PayPal donation URL/,
  ]);
  await expect(status(page)).toHaveText('3 settings need attention.');
  const name = field(page, 'recipient.name');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toHaveAccessibleDescription('Required.');
  await expect(field(page, 'payment.paypal.donationUrl')).toHaveAccessibleDescription(
    /Enter your PayPal donation URL.*Required\. Add your PayPal donation URL/,
  );
  await problems(page)
    .getByRole('link', { name: /Recipient name/ })
    .click();
  await expect(name).toBeFocused();

  await fillRequired(page);
  await expect(status(page)).toHaveText('Your settings are valid.');
  await expect(problems(page)).toBeHidden();
  await expect(name).not.toHaveAttribute('aria-invalid');
});

test('will not download an invalid file', async ({ page }) => {
  await open(page);
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await downloadButton(page).click();
  await expect(problems(page)).toBeFocused();
  await page.waitForTimeout(500);
  expect(downloads).toBe(0);
});

test('downloads a usable file containing what was chosen', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await field(page, 'page.type').selectOption('fundraiser');
  await field(page, 'goal.amount').fill('2500.50');
  await field(page, 'goal.showRemaining').uncheck();
  await field(page, 'site.currency').fill('EUR');
  await field(page, 'site.locale').fill('fr-FR');
  await field(page, 'sections.recentCount').fill('3');
  await field(page, 'sections.recognition').check();
  await page.getByRole('radio', { name: 'Sophisticated Navy' }).check();
  await page.getByRole('radio', { name: /Lora/ }).check();
  await field(page, 'appearance.theme').selectOption('dark');
  await field(page, 'appearance.themeToggle').uncheck();

  const content = await download(page);
  expect(JSON.parse(content)).toEqual({
    recipient: { name: 'Alex Rivera' },
    page: { title: 'Fictional fundraiser', type: 'fundraiser' },
    site: { url: 'https://example.org/', currency: 'EUR', locale: 'fr-FR' },
    payment: { paypal: { donationUrl: LIVE_URL } },
    goal: { amount: '2500.50', showRemaining: false },
    sections: { recentCount: 3, recognition: true },
    appearance: {
      palette: 'navy',
      typography: 'lora-manrope',
      theme: 'dark',
      themeToggle: false,
    },
  });
  expect(parseConfigText(content).config.payment.paypal.donationUrl).toBe(LIVE_URL);
  await expect(status(page)).toHaveText('Configuration downloaded.');
});

test('imports a file and returns it unchanged apart from edits', async ({ page }) => {
  await open(page);
  await importFile(page, EXISTING);
  await expect(status(page)).toHaveText(
    'Imported site.config.json. Your settings are valid. Save to use it.',
  );
  await expect(field(page, 'recipient.name')).toHaveValue('Alex Rivera');
  await expect(page.getByRole('radio', { name: 'Contemporary Teal' })).toBeChecked();
  await expect(page.locator('#goal')).toBeVisible();
  await expect(warnings(page)).toContainText('Unknown setting "somethingNew" is not used.');

  expect(await download(page)).toBe(EXISTING);
  await field(page, 'recipient.name').fill('Sam Okafor');
  expect(await download(page)).toBe(EXISTING.replace('Alex Rivera', 'Sam Okafor'));
});

test('rejects a file that is not JSON and keeps the current settings', async ({ page }) => {
  await open(page);
  await field(page, 'recipient.name').fill('Kept');
  let questions = 0;
  page.on('dialog', (dialog) => {
    questions += 1;
    void dialog.dismiss();
  });
  await importFile(page, '{ nope', 'broken.json');
  await expect(problems(page)).toBeFocused();
  await expect(problems(page)).toContainText('The file is not valid JSON.');
  await expect(status(page)).toContainText('broken.json could not be imported');
  await expect(field(page, 'recipient.name')).toHaveValue('Kept');
  // Nothing would be replaced, so there is nothing to ask.
  expect(questions).toBe(0);
});

test('reports problems in settings it does not show, and secrets', async ({ page }) => {
  await open(page);
  const config = JSON.parse(EXISTING) as Record<string, unknown>;
  config['photos'] = [{ src: '../outside.jpg', alt: 'x' }];
  config['importToken'] = 'fictional';
  await importFile(page, JSON.stringify(config));
  await expect(problems(page)).toContainText(/Photo 1.*Must be a relative path/);
  await expect(problems(page)).toContainText('(edit this in the configuration file)');
  await expect(problems(page)).toContainText('importToken: This looks like a secret.');
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await downloadButton(page).click();
  await page.waitForTimeout(500);
  expect(downloads).toBe(0);
});

test('shows errors beside the field and clears them when fixed', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await field(page, 'page.type').selectOption('fundraiser');
  await field(page, 'goal.amount').fill('1,000');
  await field(page, 'payment.paypal.donationUrl').fill('https://paypal.example.org/donate');
  await check(page);
  await expect(page.locator('#f-payment-paypal-donationUrl-error')).toContainText(
    'Must be an https:// address on www.paypal.com',
  );
  await field(page, 'payment.paypal.donationUrl').fill(LIVE_URL);
  await expect(page.locator('#f-goal-amount-error')).toContainText('not a plain amount');
  await field(page, 'goal.amount').fill('1000');
  await expect(status(page)).toHaveText('Your settings are valid.');
});

test('a demonstration needs no donation URL', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await field(page, 'payment.paypal.donationUrl').fill('');
  await field(page, 'payment.paypal.environment').selectOption('demo');
  expect(JSON.parse(await download(page))).toMatchObject({
    payment: { paypal: { environment: 'demo' } },
  });
});

test('a goal is offered for fundraisers and never silently dropped', async ({ page }) => {
  await open(page);
  await expect(page.locator('#goal')).toBeHidden();
  await field(page, 'page.type').selectOption('fundraiser');
  await field(page, 'goal.amount').fill('500');
  await field(page, 'page.type').selectOption('general');
  await expect(page.locator('#goal')).toBeVisible();
  await expect(page.locator('#goal-ignored')).toBeVisible();
  await fillRequired(page);
  expect(JSON.parse(await download(page))).toMatchObject({ goal: { amount: '500' } });
});

test('tracking needs the totals address, and saves only that', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await field(page, 'mode').check();
  await check(page);
  await expect(problems(page)).toContainText('Required for automatic donation tracking.');
  const address = field(page, 'tracking.totalsUrl');
  await expect(address).toHaveAttribute('aria-invalid', 'true');
  await address.fill('https://docs.google.com/spreadsheets/d/FICTIONAL/edit');
  await expect(problems(page)).toContainText('ends in /exec');
  await address.fill('https://script.google.com/macros/s/FICTIONAL-totals/exec');
  await expect(problems(page)).toBeHidden();
  const content = await download(page);
  expect(JSON.parse(content)).toMatchObject({
    mode: 'tracked',
    tracking: { totalsUrl: 'https://script.google.com/macros/s/FICTIONAL-totals/exec' },
  });
});

test('custom colors update the samples and warn about contrast', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await page.getByText('Custom colors (optional)').click();
  const accent = field(page, 'appearance.colorOverrides.light.accent');
  await expect(accent).toHaveAttribute('placeholder', '#315B48');
  await page.getByRole('radio', { name: 'Muted Terracotta' }).check();
  await expect(accent).toHaveAttribute('placeholder', '#A3523E');
  await accent.fill('#EEEEEE');
  await expect(page.locator('[data-swatch="light.accent"]')).toHaveCSS(
    'background-color',
    'rgb(238, 238, 238)',
  );
  await check(page);
  await expect(warnings(page)).toContainText('Low contrast in light theme');
  await accent.fill('red');
  // It was valid at the last check, so it is reported at the next one.
  await check(page);
  await expect(page.locator('#f-appearance-colorOverrides-light-accent-error')).toContainText(
    '#RRGGBB',
  );
});

test('asks before discarding unsaved changes', async ({ page }) => {
  await open(page);
  await field(page, 'recipient.name').fill('Unsaved');
  page.once('dialog', (dialog) => void dialog.dismiss());
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(field(page, 'recipient.name')).toHaveValue('Unsaved');
  // The import reads the file first, so wait for its question to appear.
  const asked = page.waitForEvent('dialog');
  await importFile(page, EXISTING);
  await (await asked).dismiss();
  await expect(field(page, 'recipient.name')).toHaveValue('Unsaved');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(field(page, 'recipient.name')).toHaveValue('');
  await expect(status(page)).toHaveText('Configuration reset to defaults. Nothing has been saved.');
});

test('changes nothing and sends nothing until Save', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(`${request.method()} ${request.url()}`));
  await open(page);
  await fillRequired(page);
  await page.locator('#story').fill('A story');
  await check(page);
  await download(page);
  for (const request of requests) {
    expect(request).toMatch(new RegExp(`^GET (${SETUP_ORIGIN}|data:|blob:)`));
  }
  expect(
    await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length),
  ).toBe(0);
});

test.describe('story editor', () => {
  const box = (page: Page) => page.getByRole('textbox', { name: 'Story', exact: true });
  const button = (page: Page, name: string) =>
    page.getByRole('group', { name: 'Formatting' }).getByRole('button', { name });
  const select = (page: Page, start: number, end: number) =>
    box(page).evaluate(
      (element: HTMLTextAreaElement, [from, to]) => {
        element.focus();
        element.setSelectionRange(from ?? 0, to ?? 0);
      },
      [start, end],
    );

  test('buttons add the symbols and keep the selection', async ({ page }) => {
    await open(page);
    await box(page).fill('Our story\n\nWe need soil and seeds.\nTools\nWater');
    await select(page, 0, 0);
    await button(page, 'Heading').click();
    await expect(box(page)).toBeFocused();
    const text = () => box(page).inputValue();
    expect(await text()).toContain('## Our story\n');
    const soil = (await text()).indexOf('soil');
    await select(page, soil, soil + 4);
    await button(page, 'Bold').click();
    expect(await text()).toContain('need **soil** and');
    const seeds = (await text()).indexOf('seeds');
    await select(page, seeds, seeds + 5);
    await button(page, 'Italic').click();
    expect(await text()).toContain('and _seeds_.');
    await select(page, (await text()).indexOf('Tools'), (await text()).length);
    await button(page, 'List').click();
    expect(await text()).toContain('- Tools\n- Water');
  });

  test('works from the keyboard, with shortcuts and Undo', async ({ page }) => {
    await open(page);
    await box(page).focus();
    await page.keyboard.type('plant');
    await select(page, 0, 5);
    await button(page, 'Bold').focus();
    await page.keyboard.press('Enter');
    await expect(box(page)).toHaveValue('**plant**');
    await expect(box(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(box(page)).toHaveValue('plant');
    await select(page, 0, 5);
    await page.keyboard.press('ControlOrMeta+i');
    await expect(box(page)).toHaveValue('_plant_');
    await page.keyboard.press('ControlOrMeta+i');
    await expect(box(page)).toHaveValue('plant');
    await page.keyboard.press('ControlOrMeta+b');
    await expect(box(page)).toHaveValue('**plant**');
    // Tab leaves the box, as in any form.
    await page.keyboard.press('Tab');
    await expect(box(page)).not.toBeFocused();
  });

  test('adds a link from an address, and explains a bad one', async ({ page }) => {
    await open(page);
    await box(page).fill('Read the news');
    await select(page, 9, 13);
    page.once('dialog', (dialog) => void dialog.accept('example.org/news'));
    await button(page, 'Link').click();
    await expect(box(page)).toHaveValue('Read the [news](https://example.org/news)');
    page.once('dialog', (dialog) => void dialog.accept('javascript:alert(1)'));
    await button(page, 'Link').click();
    await expect(status(page)).toContainText('No link was added');
    page.once('dialog', (dialog) => void dialog.dismiss());
    await button(page, 'Link').click();
    await expect(box(page)).toHaveValue('Read the [news](https://example.org/news)');
  });

  for (const [name, html, expected] of [
    ['formatted', '<p>One.</p><p>Two.</p>', 'One.\n\nTwo.'],
    ['plain', '', 'One.\nTwo.'],
  ] as const) {
    test(`pasting ${name} text keeps its paragraphs`, async ({ page }) => {
      await open(page);
      await box(page).focus();
      const handled = await box(page).evaluate((element, rich) => {
        const data = new DataTransfer();
        data.setData('text/plain', 'One.\nTwo.');
        if (rich) data.setData('text/html', rich);
        const event = new ClipboardEvent('paste', {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        });
        // False when the editor took over from the browser.
        const untouched = element.dispatchEvent(event);
        return { untouched, readable: event.clipboardData?.getData('text/plain') === 'One.\nTwo.' };
      }, html);
      test.skip(!handled.readable, 'This browser cannot create a clipboard event with text');
      expect(handled.untouched).toBe(name === 'plain');
      if (name === 'formatted') await expect(box(page)).toHaveValue(expected);
    });
  }
});

const GUIDES = [
  ['help', 'Setup guide'],
  ['tracking', 'Automatic donation tracking with Google Sheets'],
  ['publishing', 'Publishing and privacy'],
] as const;

test('every help link leads to its part of the guide', async ({ page, context }) => {
  await open(page);
  const targets = await page
    .locator('a[href^="/setup/help#"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')?.split('#')[1]));
  expect(targets.length).toBeGreaterThanOrEqual(6);
  for (const [name, guide] of [
    [/Follow the automatic tracking guide \(opens in a new tab\)/, '/setup/tracking'],
    [/Read the publishing guide \(opens in a new tab\)/, '/setup/publishing'],
  ] as const) {
    const link = page.getByRole('link', { name });
    await expect(link).toHaveAttribute('href', guide);
    await expect(link).toHaveAttribute('target', '_blank');
  }
  const opened = context.waitForEvent('page');
  await page.getByRole('link', { name: /Help with payment methods/ }).click();
  const help = await opened;
  await expect(help.getByRole('heading', { level: 1, name: 'Setup guide' })).toBeVisible();
  for (const target of targets) {
    await expect(help.locator(`[id="${target ?? ''}"]`), target).toHaveCount(1);
  }
});

const axe = async (page: Page) =>
  (
    await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze()
  ).violations.map(
    (violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(', ')}`,
  );

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme}: axe passes when empty, with errors and with everything open`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    expect(await axe(page)).toEqual([]);
    await field(page, 'page.type').selectOption('fundraiser');
    await field(page, 'mode').check();
    await page.getByText('Custom colors (optional)').click();
    await check(page);
    await expect(problems(page)).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });
}

for (const [guide, title] of GUIDES) {
  test(`the ${guide} guide passes axe and links only to places that exist`, async ({
    page,
    request,
  }) => {
    await page.goto(`${SETUP_ORIGIN}/setup/${guide}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    // Links between guide files are turned into the tool's pages.
    await expect(page.locator('.prose a[href*=".md"]:not([href^="http"])')).toHaveCount(0);
    const local = await page
      .locator('.prose a[href^="/"], .prose a[href^="#"]')
      .evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href));
    const ids = new Map<string, string>();
    for (const address of new Set(local)) {
      const url = new URL(address);
      let html = ids.get(url.pathname);
      if (html === undefined) {
        const response = await request.get(`${url.origin}${url.pathname}`);
        expect(response.status(), address).toBe(200);
        html = await response.text();
        ids.set(url.pathname, html);
      }
      if (url.hash) expect(html, address).toContain(`id="${url.hash.slice(1)}"`);
    }
    expect(await page.locator('.prose a:not([href^="http"])').count()).toBe(local.length);
  });
}

test('fits a 320px screen, also with doubled text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page);
  await field(page, 'page.type').selectOption('fundraiser');
  await page.getByText('Custom colors (optional)').click();
  await check(page);
  const scroll = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await scroll()).toBeLessThanOrEqual(0);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  expect(await scroll()).toBeLessThanOrEqual(0);
});

test('controls are reachable by keyboard and large enough', async ({ page }) => {
  await open(page);
  const reached = new Set<string>();
  for (let step = 0; step < 110; step += 1) {
    await page.keyboard.press('Tab');
    const id = await page.evaluate(() => document.activeElement?.id ?? '');
    reached.add(id);
    if (id === 'download') break;
  }
  for (const id of [
    'import',
    'reset',
    'f-recipient-name',
    'f-page-type',
    'story',
    'add-photos',
    'f-recipient-avatar-src',
    'add-sharing',
    'save',
    'f-appearance-palette',
    'f-appearance-themeToggle',
    'f-payment-paypal-donationUrl',
    'f-mode',
    'check',
    'download',
  ]) {
    expect([...reached], id).toContain(id);
  }
  const small = await page
    .locator('input:not([type="checkbox"], [type="radio"]), select, button, label.choice')
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length > 0)
        .filter((element) => element.getBoundingClientRect().height < 43.5)
        .map((element) => element.id || element.textContent.trim()),
    );
  expect(small).toEqual([]);
});

test('keeps saving off when the files cannot be read', async ({ page, context }) => {
  context.removeAllListeners('response');
  context.removeAllListeners('console');
  await page.route('**/setup/api/state', (route) =>
    route.fulfill({ status: 500, json: { error: 'The folder is locked.' } }),
  );
  await page.goto(`${SETUP_ORIGIN}/setup`);
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(problems(page)).toContainText('saving is turned off. The folder is locked.');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
});
