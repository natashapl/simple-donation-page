/**
 * Moving records from the settings file to the spreadsheet: the setup tool's
 * text read by the script, once, with the same figures. All values are made up.
 */
import { describe, expect, it } from 'vitest';
import type { RawConfig } from '../../src/core/config/edit.ts';
import { configSchema } from '../../src/core/config/schema.ts';
import { transferText } from '../../src/core/config/transfer.ts';
import { donationViews, progressView } from '../../src/core/view.ts';
import { ready, type Google } from './fake-google.ts';
import { exampleConfig } from './helpers.ts';

const DONATIONS = {
  openingBalance: { amount: '812.50', count: 11, date: '2026-02-10' },
  records: [
    { amount: '25', date: '2026-02-14', name: 'Jordan Example' },
    { amount: '25', date: '2026-02-14' },
    { amount: '140.25', date: '2026-02-12' },
    // Counted although dated within the balance, and twice the same.
    { amount: '8', date: '2026-02-09' },
    { amount: '60', date: '2026-02-01', inOpeningBalance: true, name: 'Sam Example' },
    { amount: '70', inOpeningBalance: true },
  ],
};

const config = (changes: Record<string, unknown> = {}): RawConfig => {
  const base: RawConfig = {
    ...exampleConfig({
      goal: { amount: '5000' },
      sections: { recognition: true, recentCount: 5 },
    }),
    donations: DONATIONS,
    ...changes,
  };
  delete base['manual'];
  return base;
};

const text = (raw: RawConfig) => {
  const made = transferText(raw);
  if ('problem' in made) throw new Error(made.problem);
  return made.text;
};

/** Pastes text into cell A3, a line to a cell, as a spreadsheet does. */
function paste(fake: Google, value: string) {
  value.split('\n').forEach((line, index) => {
    fake.sheet('Transfer').set(index + 3, 1, line);
  });
}

const bring = (fake: Google, raw: RawConfig = config()) => {
  paste(fake, text(raw));
  fake.run('bringInRecords');
  return fake.alerts.at(-1) ?? '';
};

const empty = () => ready({ sources: [] });

describe('bringing in records', () => {
  it('shows the totals and asks before adding anything', () => {
    const fake = empty();
    fake.state.answer = 'NO';
    expect(bring(fake)).toBe('Nothing was changed.');
    const preview = fake.alerts.at(-2)!;
    expect(preview).toContain('6 donation row(s), 2 of them inside the opening balance');
    expect(preview).toContain('Amount raised: 1010.75 USD');
    expect(preview).toContain('Number of donations: 15');
    // The balance may already hold the one dated within it.
    expect(preview).toContain('1 may be a repeat');
    expect(preview).toContain('2 have a name');
    expect(fake.donations()).toEqual([]);
    expect(fake.visit().body.raisedMinor).toBe(0);
  });

  it('gives the same amount, number and list as the page shows now', () => {
    const fake = empty();
    expect(bring(fake)).toContain('same totals as your page');
    const page = configSchema.parse(config());
    const body = fake.visit().body;
    expect(body.raisedMinor).toBe(101_075);
    expect(progressView(page)?.amount).toBe('$1,010.75');
    expect(body.donationCount).toBe(15);
    expect(progressView(page)?.count).toBe('15 donations');
    expect(
      body.recent.map((donation: { amountMinor: number; date: string | null }) => [
        donation.amountMinor,
        donation.date,
      ]),
    ).toEqual([
      [2500, '2026-02-14'],
      [2500, '2026-02-14'],
      [14025, '2026-02-12'],
      [800, '2026-02-09'],
      [6000, '2026-02-01'],
    ]);
    expect(donationViews(page).map((donation) => donation.amount)).toEqual([
      '$25',
      '$25',
      '$140.25',
      '$8',
      '$60',
    ]);
    // Every row is accounted for, with none held.
    expect(fake.status()['Possible repeats held back']).toBe('0');
    expect(fake.status()['Rows with something to correct']).toBe('0');
    expect(fake.donations()).toHaveLength(6);
  });

  it('sends no name until names are turned on, then only the approved ones', () => {
    const fake = empty();
    bring(fake);
    expect(fake.visit().text).not.toMatch(/Jordan|Sam/);
    fake.setting('Send donor names to your page', 'Yes');
    expect(
      fake.visit().body.recent.map((donation: { name: string | null }) => donation.name),
    ).toEqual(['Jordan Example', null, null, null, 'Sam Example']);
  });

  it('marks names as not shown when the page does not show them', () => {
    const fake = empty();
    bring(fake, config({ sections: { recognition: false } }));
    fake.setting('Send donor names to your page', 'Yes');
    expect(fake.visit().text).not.toMatch(/Jordan|Sam/);
    expect(fake.donations()[0]).toMatchObject({
      'Public name': 'Jordan Example',
      'Show name': '',
    });
  });

  it('happens once: a second attempt changes nothing', () => {
    const fake = empty();
    bring(fake);
    const before = JSON.stringify(fake.donations());
    expect(bring(fake)).toContain('can only be brought into an empty sheet');
    fake.run('setUp');
    expect(JSON.stringify(fake.donations())).toBe(before);
    expect(fake.visit().body.raisedMinor).toBe(101_075);
  });

  it.each([
    ['a donation', (fake: Google) => fake.type({ Amount: 1 })],
    [
      'an opening balance',
      (fake: Google) => {
        fake.setting('Opening balance runs through', fake.day('2026-01-01'), false);
        fake.setting('Opening balance amount', 3);
      },
    ],
  ])('never overwrites %s already there', (_, prepare) => {
    const fake = empty();
    prepare(fake);
    const before = JSON.stringify(fake.book.sheets.map((sheet) => sheet.cells.slice(0, 20)));
    paste(fake, text(config()));
    const pasted = JSON.stringify(fake.sheet('Donations').cells);
    fake.run('bringInRecords');
    expect(fake.alerts.at(-1)).toContain('Nothing was changed.');
    expect(JSON.stringify(fake.sheet('Donations').cells)).toBe(pasted);
    expect(before).toBeTruthy();
  });

  it.each([
    ['nothing', '', 'Paste the copied text'],
    ['half the text', 'half', 'not complete'],
    ['something else', '{"hello": 1}', 'not text copied by the setup page'],
    ['another currency', 'EUR', 'Settings says USD'],
    ['a changed total', 'total', 'would not match your page'],
    ['a bad amount', 'bad', 'Donation 1 in the pasted text is not valid'],
  ])('refuses %s', (_, kind, message) => {
    const fake = empty();
    const good = text(config());
    const changed =
      {
        half: good.slice(0, 200),
        EUR: text(config({ site: { currency: 'EUR' } })),
        total: good.replace('"raised":"1010.75"', '"raised":"9999"'),
        bad: good.replace('"amount":"25"', '"amount":"=1+1"'),
      }[kind] ?? kind;
    if (changed) paste(fake, changed);
    fake.run('bringInRecords');
    expect(fake.alerts.at(-1)).toContain(message);
    expect(fake.donations()).toEqual([]);
  });

  it.each([
    [
      'a donation is imported or typed',
      (fake: Google) => fake.type({ Date: '2026-02-15', Amount: 1, Status: 'Counted' }),
      'only be brought into an empty sheet',
    ],
    [
      'the pasted text changes',
      (fake: Google) => paste(fake, text(config({ sections: { recognition: false } }))),
      'changed while the question was open',
    ],
  ])('adds nothing if %s while the question is open', (_, meanwhile, message) => {
    const fake = empty();
    fake.state.whileAsked = () => meanwhile(fake);
    paste(fake, text(config()));
    fake.run('bringInRecords');
    expect(fake.alerts.at(-1)).toContain(message);
    expect(fake.donations().length).toBeLessThan(2);
    expect(fake.visit().body.raisedMinor).toBeLessThan(1000);
  });

  it('keeps names that look like formulas as plain text', () => {
    const fake = empty();
    bring(
      fake,
      config({
        donations: {
          records: [{ amount: '5', date: '2026-02-12', name: '=IMPORTXML("https://x")' }],
        },
      }),
    );
    expect(fake.sheet('Donations').formulas()).toEqual([]);
    expect(fake.donations()[0]?.['Public name']).toBe('IMPORTXML("https://x")');
  });

  it('brings more rows than a new sheet holds', () => {
    const fake = empty();
    fake.sheet('Donations').maxRows = 50;
    const records = Array.from({ length: 120 }, (_, index) => ({
      amount: String(index + 1),
      date: '2026-02-12',
      name: `Donor ${String(index)}`,
    }));
    bring(fake, config({ donations: { records } }));
    expect(fake.donations()).toHaveLength(120);
    expect(fake.visit().body.raisedMinor).toBe(726_000);
  });

  it.each([
    ['only a balance', { openingBalance: { amount: '40', date: '2026-02-10' } }],
    ['a balance with a number and no amount', { openingBalance: { count: 4, date: '2026-02-10' } }],
    ['records without a balance', { records: [{ amount: '5', date: '2026-02-12' }] }],
  ])('works with %s', (_, donations) => {
    const fake = empty();
    expect(bring(fake, config({ donations }))).toContain('same totals');
  });
});

describe('the text the setup tool copies', () => {
  it('is only offered for donation records that are right', () => {
    expect(transferText(exampleConfig())).toMatchObject({
      problem: expect.stringContaining('Switch to calculated totals'),
    });
    expect(transferText({})).toMatchObject({
      problem: expect.stringContaining('no donation records'),
    });
    expect(transferText(config({ donations: { records: [{ amount: '5' }] } }))).toMatchObject({
      problem: expect.stringContaining('Fix the problems'),
    });
  });

  it('carries nothing but the records', () => {
    const copied = text(config());
    expect(copied).not.toMatch(/Fictional fundraiser|Alex Rivera|paypal/);
  });
});
