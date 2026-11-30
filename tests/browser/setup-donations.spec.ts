/**
 * Donation records in the setup form: calculated totals, switching typed figures
 * to records, and dates. The site folder is only reported, never written; the
 * download shows what would be saved.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { parseConfigText } from '../../src/core/config/load.ts';
import { progressView } from '../../src/core/view.ts';
import { LIVE_URL, SETUP_ORIGIN } from '../fixtures/sites.ts';
import { expect, test } from './fixtures.ts';

const BASE = {
  page: { type: 'fundraiser', title: 'Fictional fundraiser' },
  recipient: { name: 'Alex Rivera' },
  goal: { amount: '1000' },
  payment: { paypal: { donationUrl: LIVE_URL } },
  sections: { recognition: true },
};

const TYPED = {
  ...BASE,
  manual: {
    raised: '812.50',
    donationCount: 11,
    asOf: '2026-02-10',
    recentDonations: [
      { amount: '25', date: '2026-02-10', name: 'Jordan Example' },
      { amount: '140', date: '2026-02-08' },
    ],
  },
};

async function open(page: Page, config?: unknown) {
  await page.route('**/setup/api/state', (route) =>
    route.fulfill({
      json: {
        folder: 'site',
        isProjectSiteFolder: true,
        config: config ? { text: JSON.stringify(config), version: 'v1' } : null,
        story: null,
        photos: [],
      },
    }),
  );
  await page.goto(`${SETUP_ORIGIN}/setup`);
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
}

const field = (page: Page, setting: string) => page.locator(`#f-${setting.replaceAll('.', '-')}`);
const status = (page: Page) => page.getByRole('status');
const problems = (page: Page) => page.locator('#problems');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const add = (page: Page) => button(page, 'Add donation record').click();
const labelled = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const amount = (page: Page, n: number) => labelled(page, `Amount of donation ${String(n)}`);
const date = (page: Page, n: number) => labelled(page, `Date of donation ${String(n)}`);
const included = (page: Page, n: number) =>
  page.getByLabel(`Donation ${String(n)} is already included in the opening balance`);
const totals = (page: Page) => page.getByRole('group', { name: 'Calculated totals' });
const total = (page: Page, which: 'raised' | 'count' | 'through') =>
  page.locator(`#total-${which}`);

async function download(page: Page) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Download configuration').click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return { text, json: JSON.parse(text) as Record<string, unknown> };
}

/**
 * Firefox tabs have crashed during accessibility scans of the setup page, so the
 * scans in this file run in the other two engines.
 */
const axe = async (page: Page, browserName: string) => {
  if (browserName === 'firefox') return [];
  return (
    await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze()
  ).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`);
};

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('a new file lists donations and has them added up', async ({ page }) => {
  await open(page);
  await expect(totals(page)).toBeVisible();
  await expect(field(page, 'manual.raised')).toBeHidden();
  await expect(button(page, 'Switch to calculated totals')).toBeHidden();
  await expect(total(page, 'raised')).toHaveText('$0');

  await field(page, 'donations.openingBalance.date').fill('2026-01-31');
  await field(page, 'donations.openingBalance.amount').fill('400');
  await expect(total(page, 'raised')).toHaveText('$400');
  await expect(total(page, 'count')).toHaveText('Not shown (not known)');
  await field(page, 'donations.openingBalance.count').fill('5');
  await expect(total(page, 'count')).toHaveText('5');
  await expect(total(page, 'through')).toHaveText('January 31, 2026');

  await add(page);
  await expect(amount(page, 1)).toBeFocused();
  // Left out of the totals until complete, and not yet reported as wrong.
  await amount(page, 1).fill('25.50');
  await expect(total(page, 'raised')).toHaveText('$400');
  await expect(page.locator('#totals-note')).toBeVisible();
  await expect(problems(page)).toBeHidden();
  await date(page, 1).fill('2026-02-03');
  await expect(total(page, 'raised')).toHaveText('$425.50');
  await expect(total(page, 'count')).toHaveText('6');
  await expect(total(page, 'through')).toHaveText('February 3, 2026');
  await expect(page.locator('#totals-note')).toBeHidden();

  // In the opening balance: listed, but not added again.
  await add(page);
  await amount(page, 1).fill('100');
  await included(page, 1).check();
  await expect(total(page, 'raised')).toHaveText('$425.50');
  await expect(total(page, 'count')).toHaveText('6');
  await included(page, 1).uncheck();
  await date(page, 1).fill('2026-02-04');
  await expect(total(page, 'raised')).toHaveText('$525.50');
  await button(page, 'Remove: donation 1').click();
  await expect(total(page, 'raised')).toHaveText('$425.50');

  await field(page, 'recipient.name').fill('Alex Rivera');
  await field(page, 'page.title').fill('Fictional fundraiser');
  await field(page, 'page.type').selectOption('fundraiser');
  await field(page, 'goal.amount').fill('1000');
  await field(page, 'payment.paypal.donationUrl').fill(LIVE_URL);
  const { text, json } = await download(page);
  expect(json['manual']).toBeUndefined();
  expect(json['donations']).toEqual({
    openingBalance: { date: '2026-01-31', amount: '400', count: 5 },
    records: [{ amount: '25.50', date: '2026-02-03' }],
  });
  expect(progressView(parseConfigText(text).config)).toMatchObject({
    amount: '$425.50',
    count: '6 donations',
    asOf: 'Includes donations through February 3, 2026',
  });
});

test('can hide the number of donations from the page', async ({ page }) => {
  const records = [{ amount: '5', date: '2026-02-03' }];
  await open(page, { ...BASE, donations: { records } });
  const box = page.getByLabel('Show donation count');
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(total(page, 'count')).toHaveText('1 (hidden on your page)');
  await expect(total(page, 'raised')).toHaveText('$5');
  const { text, json } = await download(page);
  expect(json['sections']).toEqual({ recognition: true, donationCount: false });
  expect(json['donations']).toEqual({ records });
  expect(progressView(parseConfigText(text).config)).toMatchObject({ amount: '$5', count: null });
});

test('reports a record without a date, or included in no balance', async ({ page }) => {
  await open(page, BASE);
  await add(page);
  await amount(page, 1).fill('5');
  await button(page, 'Validate settings').click();
  await expect(problems(page).getByRole('listitem')).toHaveText([
    'Date of donation 1: Required for a donation that adds to the total.',
  ]);
  await expect(date(page, 1)).toHaveAttribute('aria-invalid', 'true');
  await included(page, 1).check();
  await expect(problems(page)).toBeHidden();
  await button(page, 'Validate settings').click();
  await expect(problems(page)).toContainText('There is no opening balance to include it.');
  await expect(included(page, 1)).toHaveAttribute('aria-invalid', 'true');
  await field(page, 'donations.openingBalance.date').fill('2026-01-31');
  await expect(problems(page)).toBeHidden();
});

test('warns about unlikely and repeated entries without blocking them', async ({ page }) => {
  await open(page, {
    ...BASE,
    donations: {
      openingBalance: { amount: '400', date: '2026-01-31' },
      records: [
        { amount: '25', date: '2026-01-20' },
        { amount: '10', date: '2999-01-01' },
        { amount: '10', date: '2999-01-01' },
      ],
    },
  });
  await button(page, 'Validate settings').click();
  const warnings = page.locator('#warnings');
  await expect(warnings).toContainText('Donation 1 is dated on or before the opening balance');
  await expect(warnings).toContainText('Donation 2 is dated in the future');
  await expect(warnings).toContainText('Donations 2 and 3 have the same amount and date');
  await expect(status(page)).toHaveText('Your settings are valid.');
  expect((await download(page)).json['donations']).toBeDefined();
});

test('rejects a date that does not exist', async ({ page, browserName }) => {
  // Only Chromium's date field can be typed into reliably by a test.
  test.skip(browserName !== 'chromium');
  await open(page, BASE);
  await add(page);
  await amount(page, 1).fill('5');
  await included(page, 1).check();
  await field(page, 'donations.openingBalance.date').fill('2026-01-31');
  // Month, day, year: there is no 30 February.
  await date(page, 1).focus();
  await page.keyboard.type('02302026');
  expect(
    await date(page, 1).evaluate((input: HTMLInputElement) => [
      input.value,
      input.validity.badInput,
    ]),
  ).toEqual(['', true]);
  await button(page, 'Download configuration').click();
  await expect(problems(page)).toContainText(
    'Date of donation 1: This is not a real date. Enter it again, or clear the field.',
  );
  await expect(date(page, 1)).toHaveAttribute('aria-invalid', 'true');
});

test('shows the first ten entries, and the rest under a heading', async ({ page }) => {
  const records = Array.from({ length: 12 }, (_, i) => ({
    amount: String(i + 1),
    date: `2026-02-${String(28 - i).padStart(2, '0')}`,
  }));
  await open(page, { ...BASE, donations: { records } });
  await expect(page.locator('#record-list > li')).toHaveCount(10);
  const earlier = page.locator('#earlier-records');
  await expect(earlier.locator('summary')).toHaveText('Earlier donation records (2)');
  await expect(amount(page, 11)).toBeHidden();
  await earlier.locator('summary').click();
  await expect(amount(page, 11)).toHaveValue('11');

  // A problem further down opens the heading and can be reached.
  await amount(page, 12).fill('');
  await earlier.locator('summary').click();
  await button(page, 'Validate settings').click();
  await problems(page)
    .getByRole('link', { name: /Amount of donation 12/ })
    .click();
  await expect(amount(page, 12)).toBeFocused();

  // A new entry goes on top and moves one more under the heading.
  await add(page);
  await expect(amount(page, 1)).toBeFocused();
  await expect(earlier.locator('summary')).toHaveText('Earlier donation records (3)');
  await button(page, 'Remove: donation 13').click();
  await expect(amount(page, 12)).toBeFocused();
});

test('keeps typed figures as they are until the owner switches', async ({ page }) => {
  await open(page, TYPED);
  await expect(field(page, 'manual.raised')).toHaveValue('812.50');
  await expect(totals(page)).toBeHidden();
  await expect(button(page, 'Add donation record')).toBeHidden();
  await expect(button(page, 'Add recent donation')).toBeVisible();
  const { json } = await download(page);
  expect(json['manual']).toEqual(TYPED.manual);
  expect(json['donations']).toBeUndefined();
});

test('switches to calculated totals without changing the figures', async ({
  page,
  browserName,
}) => {
  await open(page, TYPED);
  await button(page, 'Switch to calculated totals').focus();
  await page.keyboard.press('Enter');
  const result = page.locator('#switched');
  await expect(result).toBeFocused();
  await expect(result).toBeInViewport();
  const row = (name: string) => result.getByRole('row').filter({ hasText: name }).getByRole('cell');
  await expect(row('Amount raised')).toHaveText(['$812.50', '$812.50']);
  await expect(row('Donation count')).toHaveText(['11', '11']);
  await expect(row('Donations listed')).toHaveText(['2', '2']);
  await expect(row('Date shown')).toHaveText([
    'Figures as of February 10, 2026',
    'Includes donations through February 10, 2026',
  ]);
  await expect(result).toContainText('Nothing is saved yet');
  await expect(status(page)).toHaveText('Switched to calculated totals. Nothing has been saved.');
  await expect(field(page, 'manual.raised')).toBeHidden();
  await expect(total(page, 'raised')).toHaveText('$812.50');
  await expect(total(page, 'count')).toHaveText('11');
  await expect(included(page, 1)).toBeChecked();
  await expect(included(page, 2)).toBeChecked();
  expect(await axe(page, browserName)).toEqual([]);

  const { json } = await download(page);
  expect(json['manual']).toBeUndefined();
  expect(json['donations']).toEqual({
    openingBalance: { amount: '812.50', count: 11, date: '2026-02-10' },
    records: TYPED.manual.recentDonations.map((entry) => ({ ...entry, inOpeningBalance: true })),
  });

  // The next donation is added once.
  await add(page);
  await amount(page, 1).fill('10');
  await date(page, 1).fill('2026-02-12');
  await expect(total(page, 'raised')).toHaveText('$822.50');
  await expect(total(page, 'count')).toHaveText('12');
});

test('asks for the date before switching, and invents none', async ({ page }) => {
  await open(page, { ...BASE, manual: { raised: '40' } });
  await button(page, 'Switch to calculated totals').click();
  await expect(problems(page)).toBeFocused();
  await expect(problems(page)).toContainText(
    'Enter the date these figures run through, then switch.',
  );
  await expect(status(page)).toHaveText(
    'Nothing was changed. Fix the problems listed, then switch.',
  );
  await expect(totals(page)).toBeHidden();
  await field(page, 'manual.asOf').fill('2026-02-10');
  await expect(problems(page)).toBeHidden();
  await button(page, 'Switch to calculated totals').click();
  await expect(total(page, 'raised')).toHaveText('$40');
  await expect(total(page, 'count')).toHaveText('Not shown (not known)');
});

test('does not switch while a typed figure is wrong', async ({ page }) => {
  await open(page, { ...BASE, manual: { raised: '1,000', asOf: '2026-02-10' } });
  await button(page, 'Switch to calculated totals').click();
  await expect(problems(page)).toContainText('is not a plain amount');
  await expect(field(page, 'manual.raised')).toHaveValue('1,000');
  expect(await page.locator('#switched').isHidden()).toBe(true);
});

test('says when a file has both, and lets the owner remove one', async ({ page }) => {
  await open(page, {
    ...BASE,
    manual: { raised: '40' },
    donations: { records: [{ amount: '5', date: '2026-02-03' }] },
  });
  await expect(field(page, 'manual.raised')).toBeVisible();
  await expect(totals(page)).toBeVisible();
  await expect(button(page, 'Switch to calculated totals')).toBeHidden();
  await button(page, 'Validate settings').click();
  await problems(page)
    .getByRole('link', { name: /Donations so far: The file has both/ })
    .click();
  await expect(page.locator('#section-donations')).toBeFocused();
  await button(page, 'Remove: donation 1').click();
  await expect(problems(page)).toBeHidden();
});

test('replaces the donation fields with a note while tracking is on', async ({ page }) => {
  await open(page, TYPED);
  await field(page, 'mode').check();
  await expect(page.locator('#donations-tracked')).toBeVisible();
  // Only the first sentence is emphasized.
  await expect(page.locator('#donations-tracked strong')).toHaveText(
    'Automatic tracking is enabled.',
  );
  await expect(page.locator('#donations-tracked')).toHaveCSS('font-weight', '400');
  await expect(field(page, 'manual.raised')).toBeHidden();
  await field(page, 'mode').uncheck();
  await expect(page.locator('#donations-tracked')).toBeHidden();
  await expect(field(page, 'manual.raised')).toHaveValue('812.50');
});

test('copies donation records for the spreadsheet, saying what it holds', async ({
  page,
  browserName,
}) => {
  await open(page, {
    ...BASE,
    donations: {
      openingBalance: { amount: '812.50', count: 11, date: '2026-02-10' },
      records: [{ amount: '10', date: '2026-02-12', name: 'Jordan Example' }],
    },
  });
  const copy = button(page, 'Copy donation records');
  await copy.focus();
  await page.keyboard.press('Enter');
  const text = page.getByLabel('Text to paste into cell A3 of the Transfer tab');
  await expect(text).toBeVisible();
  await expect(page.locator('#transfer-summary')).toContainText(
    '1 donation record. Your website shows $822.50 from 12 donations',
  );
  await expect(status(page)).toContainText(/Donation records copied|Select the text/);
  const value = await text.inputValue();
  expect(JSON.parse(value)).toMatchObject({
    kind: 'donation-page-transfer',
    expected: { raised: '822.50', count: 12 },
    records: [{ amount: '10', date: '2026-02-12', name: 'Jordan Example' }],
  });
  expect(await axe(page, browserName)).toEqual([]);
});

test('copies nothing from typed figures, and says what to do', async ({ page }) => {
  await open(page, TYPED);
  await button(page, 'Copy donation records').click();
  await expect(page.locator('#transfer-summary')).toContainText('Switch to calculated totals');
  await expect(page.locator('#transfer-field')).toBeHidden();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme}: records and totals pass axe and fit 320px`, async ({ page, browserName }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 320, height: 700 });
    const records = Array.from({ length: 11 }, () => ({
      amount: '9999999.99',
      date: '2026-02-03',
      name: 'N'.repeat(60),
    }));
    await open(page, { ...BASE, donations: { records } });
    await page.locator('#earlier-records summary').click();
    await button(page, 'Validate settings').click();
    expect(await axe(page, browserName)).toEqual([]);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}
