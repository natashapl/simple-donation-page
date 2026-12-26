/**
 * When the setup form reports problems, how it leads to them, and its contents
 * list and title preview. Nothing is saved: the site folder is reported empty.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { LIVE_URL, SETUP_ORIGIN } from '../fixtures/sites.ts';
import { expect, test } from './fixtures.ts';

async function open(page: Page) {
  await page.route('**/setup/api/state', (route) =>
    route.fulfill({
      json: { folder: 'site', isProjectSiteFolder: true, config: null, story: null, photos: [] },
    }),
  );
  await page.goto(`${SETUP_ORIGIN}/setup`);
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
}

const field = (page: Page, setting: string) => page.locator(`#f-${setting.replaceAll('.', '-')}`);
const problems = (page: Page) => page.locator('#problems');
const listed = (page: Page) => problems(page).getByRole('listitem');
const status = (page: Page) => page.getByRole('status');
const check = (page: Page) => page.getByRole('button', { name: 'Validate settings' }).click();
const addDonation = (page: Page) =>
  page.getByRole('button', { name: 'Add donation record' }).click();
const addSocial = (page: Page) => page.getByRole('button', { name: 'Add social link' }).click();
const amount = (page: Page, n: number) => page.getByLabel(`Amount of donation ${String(n)}`);
const date = (page: Page, n: number) => page.getByLabel(`Date of donation ${String(n)}`);
const invalid = (page: Page) => page.locator('[aria-invalid="true"]');

async function fillRequired(page: Page) {
  await field(page, 'recipient.name').fill('Alex Rivera');
  await field(page, 'page.title').fill('Fictional fundraiser');
  await field(page, 'payment.paypal.donationUrl').fill(LIVE_URL);
}

test('accepts a Tag Manager container ID and refuses other identifiers', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  const container = page.getByLabel('Google Tag Manager container ID');
  await container.fill('G-EXAMPLE123');
  await check(page);
  await expect(listed(page)).toHaveCount(1);
  await expect(container).toHaveAccessibleDescription(
    /Leave blank for no analytics.*starts with GTM-/,
  );
  await container.fill('GTM-EXAMPLE1');
  await check(page);
  await expect(status(page)).toHaveText('Your settings are valid.');
});

test('reports nothing while the form is being filled in', async ({ page }) => {
  await open(page);
  await field(page, 'recipient.name').fill('A');
  await field(page, 'recipient.name').fill('');
  await addDonation(page);
  await addSocial(page);
  await page.getByLabel('Name of social link 1').fill('News');
  await expect(problems(page)).toBeHidden();
  await expect(invalid(page)).toHaveCount(0);
  await expect(page.locator('.field__error:visible')).toHaveCount(0);
});

test('does not report an entry added after a check until the next one', async ({ page }) => {
  await open(page);
  await check(page);
  await expect(listed(page)).toHaveCount(3);
  await addDonation(page);
  await addSocial(page);
  await page.getByLabel('Name of social link 1').fill('News');
  await expect(listed(page)).toHaveCount(3);
  await expect(amount(page, 1)).not.toHaveAttribute('aria-invalid');
  await expect(page.getByLabel('URL of social link 1')).not.toHaveAttribute('aria-invalid');
  await check(page);
  // The donation needs an amount and a date, the link an address.
  await expect(listed(page)).toHaveCount(6);
  await expect(amount(page, 1)).toHaveAttribute('aria-invalid', 'true');
});

test('also stays quiet for new entries when everything was valid', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await check(page);
  await expect(status(page)).toHaveText('Your settings are valid.');
  await addDonation(page);
  await addSocial(page);
  await expect(problems(page)).toBeHidden();
  await expect(invalid(page)).toHaveCount(0);
});

test('clears each problem as it is put right, keeping what was typed', async ({ page }) => {
  await open(page);
  await field(page, 'page.title').fill('Kept title');
  await field(page, 'payment.paypal.donationUrl').fill('not an address');
  await check(page);
  await expect(listed(page)).toHaveCount(2);
  await expect(status(page)).toHaveText('2 settings need attention.');
  await expect(field(page, 'page.title')).toHaveValue('Kept title');
  await expect(field(page, 'payment.paypal.donationUrl')).toHaveValue('not an address');

  await field(page, 'recipient.name').fill('Alex Rivera');
  await expect(listed(page)).toHaveCount(1);
  await expect(field(page, 'recipient.name')).not.toHaveAttribute('aria-invalid');
  await expect(field(page, 'recipient.name')).not.toHaveAttribute('aria-describedby', /error/);

  const url = field(page, 'payment.paypal.donationUrl');
  await expect(url).toHaveAccessibleDescription(/Enter your PayPal.*Must be an https:/);
  await url.fill(LIVE_URL);
  await expect(problems(page)).toBeHidden();
  await expect(url).toHaveAccessibleDescription(/^Enter your PayPal(?!.*Must be)/);
  await expect(status(page)).toHaveText('Your settings are valid.');
});

test('says when other problems remain beyond those listed', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await field(page, 'recipient.name').fill('');
  await check(page);
  await addDonation(page);
  await field(page, 'recipient.name').fill('Alex Rivera');
  await expect(problems(page)).toBeHidden();
  await expect(status(page)).toHaveText('The problems listed are fixed. Save to check the rest.');
});

test('keeps each message with its entry as entries are added and removed', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  // An older entry that is complete, below a newer one that is not.
  await addDonation(page);
  await amount(page, 1).fill('25');
  await date(page, 1).fill('2026-02-01');
  await addDonation(page);
  await date(page, 1).fill('2026-02-02');
  await check(page);
  await expect(listed(page)).toHaveText(['Amount of donation 1: Required.']);

  // A new entry takes the first place; the unfinished one moves to second.
  await addDonation(page);
  await expect(amount(page, 1)).not.toHaveAttribute('aria-invalid');
  await expect(amount(page, 2)).toHaveAttribute('aria-invalid', 'true');
  await expect(amount(page, 3)).not.toHaveAttribute('aria-invalid');
  await expect(listed(page)).toHaveText(['Amount of donation 2: Required.']);

  await page.getByRole('button', { name: 'Remove: donation 1' }).click();
  await expect(listed(page)).toHaveText(['Amount of donation 1: Required.']);
  await expect(amount(page, 1)).toHaveAttribute('aria-invalid', 'true');
  await expect(amount(page, 2)).toHaveValue('25');
  await expect(amount(page, 2)).not.toHaveAttribute('aria-invalid');

  await page.getByRole('button', { name: 'Remove: donation 1' }).click();
  await expect(problems(page)).toBeHidden();
  await expect(invalid(page)).toHaveCount(0);
});

test('follows social link messages when an earlier link is removed', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  await addSocial(page);
  await page.getByLabel('Name of social link 1').fill('First');
  await page.getByLabel('URL of social link 1').fill('https://example.org/1');
  await addSocial(page);
  await page.getByLabel('Name of social link 2').fill('Second');
  await check(page);
  await expect(page.getByLabel('URL of social link 2')).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Remove: social link 1' }).click();
  await expect(page.getByLabel('URL of social link 1')).toHaveAttribute('aria-invalid', 'true');
  // An address is tidied, and so judged, once the field is left.
  await page.getByLabel('URL of social link 1').fill('example.org/2');
  await page.getByLabel('URL of social link 1').blur();
  await expect(problems(page)).toBeHidden();
});

for (const [name, action] of [
  ['saving', 'Save'],
  ['downloading', 'Download configuration'],
  ['checking', 'Validate settings'],
] as const) {
  test(`moves to the list of problems after ${name}, by keyboard too`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width: 800, height: 500 });
    await open(page);
    const button = page.getByRole('button', { name: action, exact: true });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(problems(page)).toBeFocused();
    await expect(problems(page)).toBeInViewport();
    expect((await problems(page).boundingBox())?.y).toBeLessThan(60);

    // The first link is the next stop, and leads to its field. WebKit leaves
    // links out of the Tab order by default.
    if (browserName === 'webkit') await problems(page).getByRole('link').first().focus();
    else await page.keyboard.press('Tab');
    await expect(problems(page).getByRole('link').first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(field(page, 'recipient.name')).toBeFocused();
    await expect(field(page, 'recipient.name')).toBeInViewport();
  });
}

test('the contents list leads to each section, and Tab continues there', async ({
  page,
  browserName,
}) => {
  await open(page);
  const contents = page.getByRole('navigation', { name: 'On this page' });
  await expect(contents.getByRole('link')).toHaveText([
    'Website details',
    'Story',
    'Campaign updates',
    'Photos',
    'Donations so far',
    'Payment methods',
    'Contact and social links',
    'Display options',
    'Appearance',
    'Automatic donation tracking',
    'Analytics',
    'Save',
  ]);
  for (const [link, target] of [
    ['Appearance', 'section-appearance'],
    ['Website details', 'section-page'],
    ['Save', 'section-save'],
  ] as const) {
    await contents.getByRole('link', { name: link }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(`#${target}`)).toBeInViewport();
    expect(new URL(page.url()).hash).toBe(`#${target}`);
  }
  await contents.getByRole('link', { name: 'Appearance' }).click();
  // WebKit leaves links and buttons out of the Tab order by default.
  if (browserName !== 'webkit') {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => document.activeElement?.closest('#section-appearance') !== null),
    ).toBe(true);
  }
});

test('a back-to-top link appears once the contents are out of view', async ({ page }) => {
  await open(page);
  const back = page.getByRole('link', { name: 'Back to top' });
  await expect(back).toBeHidden();
  await page.locator('#section-save').scrollIntoViewIfNeeded();
  await expect(back).toBeVisible();
  const box = await back.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  await back.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator('#main')).toBeFocused();
  await expect(back).toBeHidden();
});

test('the goal appears in the contents only when it is on the page', async ({ page }) => {
  await open(page);
  const link = page.getByRole('navigation').getByRole('link', { name: 'Fundraising goal' });
  await expect(link).toBeHidden();
  await field(page, 'page.type').selectOption('fundraiser');
  await link.click();
  await expect(page.locator('#goal')).toBeInViewport();
});

test('every contents link has a target', async ({ page }) => {
  await open(page);
  const targets = await page
    .locator('nav.contents a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
  for (const target of targets) await expect(page.locator(target), target).toHaveCount(1);
});

test('previews the title in the chosen typography and size', async ({ page }) => {
  await open(page);
  const preview = page.locator('#title-preview');
  const size = () => preview.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  const select = field(page, 'appearance.titleSize');
  await expect(select).toHaveValue('default');
  await expect(select).toHaveAccessibleName('Page title size');
  await expect(preview).toHaveText('A place to grow together');
  await field(page, 'page.title').fill('Help the Fictional Garden');
  await expect(preview).toHaveText('Help the Fictional Garden');

  const sizes = [];
  for (const value of ['small', 'default', 'large', 'extra-large']) {
    await select.selectOption(value);
    sizes.push(await size());
  }
  expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
  expect(new Set(sizes).size).toBe(4);

  await page.getByRole('radio', { name: /Playfair/ }).check();
  await expect(preview).toHaveCSS('font-family', /setup-playfair-display/);
  await expect(preview).toHaveCSS('font-weight', '600');
});

test('the title size is written to the file only when chosen', async ({ page }) => {
  await open(page);
  await fillRequired(page);
  const read = async () => {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download configuration' }).click(),
    ]);
    const stream = await file.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      appearance?: { titleSize?: string };
    };
  };
  expect((await read()).appearance).toBeUndefined();
  await field(page, 'appearance.titleSize').selectOption('large');
  expect((await read()).appearance?.titleSize).toBe('large');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme}: errors, new entries and contents pass axe and fit 320px`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 320, height: 700 });
    await open(page);
    await field(page, 'page.title').fill('A'.repeat(80));
    await field(page, 'appearance.titleSize').selectOption('extra-large');
    await addDonation(page);
    await addSocial(page);
    await check(page);
    await addDonation(page);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    expect(results.violations).toEqual([]);
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
}
