/**
 * The spreadsheet: setting it up, entering donations by hand, what counts, and
 * what is held because it may be counted twice.
 */
import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/core/donations.ts';
import { gofundme, paypal } from './apps-script-helpers.ts';
import { google, HOUR, mail, ready, START, type Google } from './fake-google.ts';

const raised = (fake: Google) => fake.visit().body.raisedMinor as number;
const count = (fake: Google) => fake.visit().body.donationCount as number | null;
const row = (fake: Google, number: number) => fake.donations()[number - 2]!;

const cash = (changes: Record<string, string | number> = {}) => ({
  Date: '2026-02-15',
  Amount: 25,
  Status: 'Counted',
  ...changes,
});

function opening(fake: Google, date = '2026-02-10', amount = 400, number: number | '' = 5) {
  fake.setting('Opening balance runs through', fake.day(date), false);
  fake.setting('Opening balance amount', amount, false);
  fake.setting('Opening balance number of donations', number);
}

describe('setting up', () => {
  const snapshot = (fake: Google) =>
    JSON.stringify(fake.book.sheets.map((sheet) => [sheet.name, sheet.cells]));

  it('creates the tabs, the schedule and the triggers', () => {
    const fake = google();
    fake.run('setUp');
    expect(fake.book.sheets.map((sheet) => sheet.name)).toEqual(
      expect.arrayContaining([
        'Status',
        'Donations',
        'Settings',
        'Needs attention',
        'Transfer',
        'Log',
      ]),
    );
    expect(fake.triggers).toEqual([
      { handler: 'runImport', kind: 'every 15 minutes' },
      { handler: 'onSheetEdit', kind: 'edit' },
      { handler: 'onSheetChange', kind: 'change' },
    ]);
    expect(fake.state.scopesRequired).toBe(1);
    expect(fake.alerts.at(-1)).toContain('Ready.');
    // Nothing is published about anyone yet.
    expect(fake.visit().body).toMatchObject({ raisedMinor: 0, donationCount: 0, recent: [] });
  });

  it('formats the records and marks what the script writes', () => {
    const fake = google();
    fake.run('setUp');
    const donations = fake.sheet('Donations');
    expect(donations.frozen).toEqual({ rows: 1, columns: 2 });
    expect(donations.filter).not.toBeNull();
    const at = (title: string) => `2:${String(fake.column('Donations', title))}`;
    expect(donations.formats.get(at('Date'))).toBe('yyyy-mm-dd');
    expect(donations.formats.get(at('Amount'))).toBe('"$"#,##0.00');
    expect(donations.formats.get(at('Transaction number'))).toBe('@');
    expect(donations.validations.get(at('Status'))).toMatchObject({
      requireValueInList: [['Counted', 'Waiting', 'Excluded', 'In opening balance'], true],
      setAllowInvalid: [false],
    });
    const protectedTitles = donations.protections.map((protection) =>
      donations.getRange(1, protection.column).getValue(),
    );
    expect(protectedTitles).toContain('In your totals');
    expect(protectedTitles).toContain('Record ID');
    expect(protectedTitles).not.toContain('Amount');
    expect(donations.protections.every((protection) => protection.warningOnly)).toBe(true);
    expect(fake.sheet('Log').hidden).toBe(true);
    const settings = fake.table('Settings');
    expect(settings.find((item) => item['Setting'] === 'Send donor names to your page')).toEqual(
      expect.objectContaining({ 'Your value': 'No' }),
    );
    expect(settings.find((item) => item['Setting'] === 'New imports')?.['Your value']).toBe(
      'Wait for my review',
    );
  });

  it('can be run again without replacing or repeating anything', () => {
    const fake = ready({ mailbox: [mail('paypal', paypal())] });
    fake.run('runImport');
    fake.type(cash({ 'Public name': 'Sam', 'Private note': 'keep me' }));
    const before = snapshot(fake);
    const protections = fake.sheet('Donations').protections.length;
    const appended = fake.sheet('Settings').getLastRow();
    fake.run('setUp');
    fake.run('setUp');
    // Only the Status tab says when it was worked out.
    expect(snapshot(fake)).toBe(before);
    expect(fake.sheet('Donations').protections).toHaveLength(protections);
    expect(fake.sheet('Settings').getLastRow()).toBe(appended);
    expect(fake.triggers).toHaveLength(3);
  });

  it('restores a missing column or setting without touching the rest', () => {
    const fake = ready();
    fake.type(cash());
    const settings = fake.sheet('Settings');
    settings.cells = settings.cells.filter(
      (cells) => cells[0] !== 'Recent donations to send to your page',
    );
    const note = fake.column('Donations', 'Private note');
    fake.sheet('Donations').cells[0]![note - 1] = '';
    expect(() => fake.run('onSheetEdit')).toThrow(/missing the column “Private note”/);
    fake.run('setUp');
    expect(fake.donations()[0]).toMatchObject({ Amount: 25, 'Private note': '' });
    expect(fake.table('Settings').map((item) => item['Setting'])).toContain(
      'Recent donations to send to your page',
    );
  });

  it('finds columns by title, wherever they are moved', () => {
    const fake = ready();
    for (const cells of fake.sheet('Donations').cells) {
      // Move the first column to the end.
      cells.push(cells.shift()!);
    }
    fake.type(cash());
    expect(raised(fake)).toBe(2500);
  });

  it('adds a menu', () => {
    const fake = google();
    fake.run('onOpen');
    const [name, ...items] = fake.menus[0]!;
    expect(name).toBe('Donation page');
    for (const item of items) {
      expect(() => fake.evaluate(item.split(':')[1]!)).not.toThrow();
    }
  });

  it('turns automatic imports off, keeping the records and the other triggers', () => {
    const fake = ready();
    fake.type(cash());
    fake.run('turnOffImports');
    expect(fake.triggers.map((item) => item.handler)).toEqual(['onSheetEdit', 'onSheetChange']);
    expect(raised(fake)).toBe(2500);
  });
});

describe('donations entered by hand', () => {
  it('count once they are complete', () => {
    const fake = ready();
    fake.type({ Amount: 25 });
    expect(row(fake, 2)['What to check']).toContain('Choose a status.');
    expect(row(fake, 2)['What to check']).toContain('Enter the date.');
    expect(raised(fake)).toBe(0);
    fake.edit(2, { Date: fake.day('2026-02-15') });
    expect(raised(fake)).toBe(0);
    fake.edit(2, { Status: 'Counted' });
    expect(row(fake, 2)).toMatchObject({
      'In your totals': 'Yes',
      'What to check': '',
      Basis: 'Manual',
    });
    expect(raised(fake)).toBe(2500);
    expect(count(fake)).toBe(1);
  });

  it('add up exactly', () => {
    const fake = ready();
    for (const [index, amount] of [0.1, 0.2, 1234.56].entries()) {
      fake.type(cash({ Amount: amount, 'Donor name (private)': `Donor ${String(index)}` }));
    }
    expect(raised(fake)).toBe(123486);
  });

  it.each([
    [{ Amount: 'ten' }, 'Amount must be digits'],
    [{ Amount: -5 }, 'Amount cannot be negative'],
    [{ Amount: 0 }, 'more than zero'],
    [{ Amount: 1.005 }, 'more decimal places than USD allows'],
    [{ Amount: 1e16 }, 'Amount is too large'],
    [{ Date: 'soon' }, 'not a real date'],
    [{ Date: '2026-02-30' }, 'not a real date'],
    [{ Status: 'Maybe' }, 'Choose a status from the list.'],
    [{ Refunded: 30 }, 'Refunded is more than the amount.'],
    [{ Refunded: 'all' }, 'Refunded must be digits'],
    [{ Status: 'In opening balance' }, 'There is no opening balance.'],
  ])('are left out while invalid: %o', (changes, message) => {
    const fake = ready();
    const values: Record<string, string | number> = cash(changes);
    // Typed as text, as a cell without date formatting would keep it.
    const date = String(values['Date']);
    delete values['Date'];
    const number = fake.type({ ...values });
    fake.edit(number, {
      Date: /^\d{4}-\d\d-\d\d$/.test(date) && date !== '2026-02-30' ? fake.day(date) : date,
    });
    expect(row(fake, number)['What to check']).toContain(message);
    expect(row(fake, number)['In your totals']).toBe('No');
    expect(raised(fake)).toBe(0);
  });

  it('can be excluded, corrected and refunded', () => {
    const fake = ready();
    fake.type(cash({ Amount: 100 }));
    fake.type(cash({ Amount: 40, Date: '2026-02-16' }));
    expect(raised(fake)).toBe(14000);
    fake.edit(2, { Status: 'Excluded' });
    expect([raised(fake), count(fake)]).toEqual([4000, 1]);
    fake.edit(2, { Status: 'Counted', Amount: 90 });
    expect(raised(fake)).toBe(13000);
    fake.edit(2, { Refunded: 15.5 });
    expect([raised(fake), count(fake)]).toEqual([11450, 2]);
    expect(fake.visit().body.recent.at(-1)).toMatchObject({ amountMinor: 7450 });
    // Fully refunded: gone from the total, the count and the list.
    fake.edit(2, { Refunded: 90 });
    expect([raised(fake), count(fake), fake.visit().body.recent.length]).toEqual([4000, 1, 1]);
  });

  it('point out unlikely dates without leaving them out', () => {
    const fake = ready();
    fake.type(cash({ Date: '2027-01-01' }));
    expect(row(fake, 2)['What to check']).toContain('Dated in the future');
    expect(raised(fake)).toBe(2500);
  });

  it('lose their findings when the row is emptied', () => {
    const fake = ready();
    fake.type(cash());
    fake.edit(2, { Date: '', Amount: '', Status: '' });
    expect(row(fake, 2)).toBeUndefined();
    expect(raised(fake)).toBe(0);
  });
});

describe('the opening balance', () => {
  it('adds to the records, and hides an unknown number', () => {
    const fake = ready();
    opening(fake);
    fake.type(cash());
    expect([raised(fake), count(fake)]).toEqual([42500, 6]);
    fake.setting('Opening balance number of donations', '');
    expect([raised(fake), count(fake)]).toEqual([42500, null]);
  });

  it('lists the donations it holds without adding them', () => {
    const fake = ready();
    opening(fake);
    fake.type(cash({ Status: 'In opening balance', Date: '2026-02-01' }));
    fake.type({ Amount: 30, Status: 'In opening balance' });
    expect([raised(fake), count(fake)]).toEqual([40000, 5]);
    expect(fake.visit().body.recent).toEqual([
      { name: null, amountMinor: 2500, date: '2026-02-01' },
      { name: null, amountMinor: 3000, date: null },
    ]);
    fake.edit(2, { Refunded: 5 });
    expect(row(fake, 2)['What to check']).toContain('Lower the balance instead');
  });

  it('holds records dated within it until they are checked', () => {
    const fake = ready();
    opening(fake);
    fake.type(cash({ Date: '2026-02-10' }));
    expect(raised(fake)).toBe(40000);
    expect(row(fake, 2)).toMatchObject({ 'In your totals': 'No' });
    expect(row(fake, 2)['What to check']).toContain('within your opening balance');
    fake.edit(2, { 'Checked: not a repeat': 'Yes' });
    expect(raised(fake)).toBe(42500);
    // Moving the balance later does not ask again about what was checked.
    fake.setting('Opening balance runs through', fake.day('2026-02-12'));
    expect(raised(fake)).toBe(42500);
    // Unticking asks again.
    fake.edit(2, { 'Checked: not a repeat': '' });
    expect(raised(fake)).toBe(40000);
  });

  it('holds what a new or later balance covers, and only that', () => {
    const fake = ready();
    fake.type(cash({ Amount: 10, Date: '2026-02-05' }));
    fake.type(cash({ Amount: 20, Date: '2026-02-15' }));
    expect(raised(fake)).toBe(3000);
    opening(fake, '2026-02-10');
    expect(raised(fake)).toBe(42000);
    fake.setting('Opening balance runs through', fake.day('2026-02-15'));
    expect(raised(fake)).toBe(40000);
    fake.setting('Opening balance runs through', '', false);
    fake.setting('Opening balance amount', '', false);
    fake.setting('Opening balance number of donations', '');
    expect(raised(fake)).toBe(3000);
  });

  it('asks again when something new appears after a record was checked', () => {
    const fake = ready();
    fake.type(cash());
    // Ticked before anything was wrong.
    fake.edit(2, { 'Checked: not a repeat': 'Yes' });
    opening(fake, '2026-02-20');
    expect(row(fake, 2)).toMatchObject({ 'Checked: not a repeat': '', 'In your totals': 'No' });
    expect(raised(fake)).toBe(40000);
  });
});

describe('possible repeats', () => {
  const emailed = (changes: Parameters<typeof paypal>[0] = {}) =>
    mail('paypal', paypal(changes), Date.parse('2026-02-16T15:00:00Z'));

  it('hold an email that matches a donation entered first', () => {
    const fake = ready({ mailbox: [] });
    fake.type(cash({ Date: '2026-02-14' }));
    fake.mailbox.push(emailed());
    fake.run('runImport');
    expect(raised(fake)).toBe(2500);
    expect(row(fake, 3)).toMatchObject({ Status: 'Counted', 'In your totals': 'No' });
    expect(row(fake, 3)['What to check']).toContain(
      'Same amount as row 2, which was entered by hand.',
    );
    fake.edit(3, { Status: 'Excluded' });
    expect(raised(fake)).toBe(2500);
  });

  it('hold an entry that matches an email imported first', () => {
    const fake = ready({ mailbox: [emailed()] });
    fake.run('runImport');
    fake.type(cash({ Date: '2026-02-18' }));
    expect(raised(fake)).toBe(2500);
    expect(row(fake, 3)['What to check']).toContain('which came by email');
    // Both are real: the owner says so.
    fake.edit(3, { 'Checked: not a repeat': 'Yes' });
    expect(raised(fake)).toBe(5000);
  });

  it('allow another amount, or another week', () => {
    const fake = ready({ mailbox: [emailed()] });
    fake.run('runImport');
    fake.type(cash({ Amount: 26 }));
    fake.type(cash({ Date: '2026-02-19' }));
    expect(raised(fake)).toBe(7600);
  });

  it('compare an excluded record with nothing', () => {
    const fake = ready({ mailbox: [emailed()] });
    fake.run('runImport');
    fake.edit(2, { Status: 'Excluded' });
    fake.type(cash({ Date: '2026-02-16' }));
    expect(raised(fake)).toBe(2500);
    // Counting the first again holds neither twice: the later one is held.
    fake.edit(2, { Status: 'Counted' });
    expect(raised(fake)).toBe(2500);
  });

  it('hold the same hand entry made twice, and a copied row', () => {
    const fake = ready();
    fake.type(cash({ 'Donor name (private)': 'Jordan Example' }));
    fake.type(cash({ 'Donor name (private)': 'jordan example' }));
    fake.type(cash({ 'Donor name (private)': 'Sam Example' }));
    expect(raised(fake)).toBe(5000);
    const donations = fake.sheet('Donations');
    donations.cells.push([...donations.cells[1]!]);
    fake.run('onSheetChange', { changeType: 'INSERT_ROW' });
    const ids = fake.donations().map((item) => item['Record ID']);
    expect(new Set(ids).size).toBe(4);
    expect(raised(fake)).toBe(5000);
  });

  it('hold a second GoFundMe email for one name and amount', () => {
    const fake = ready({
      mailbox: [
        mail('gofundme', gofundme(), START - 3 * HOUR),
        mail('gofundme', gofundme(), START - 2 * HOUR),
      ],
    });
    fake.run('runImport');
    expect(raised(fake)).toBe(2600);
    expect(row(fake, 3)['What to check']).toContain('same GoFundMe donation as row 2');
  });

  it('hold an email dated within the opening balance, or the day after', () => {
    const fake = ready({
      mailbox: [
        mail('paypal', paypal({ number: 'FICTIONAL0000010' }), Date.parse('2026-02-11T15:00:00Z')),
        mail(
          'paypal',
          paypal({ number: 'FICTIONAL0000011', amount: '$30.00 USD' }),
          Date.parse('2026-02-12T15:00:00Z'),
        ),
      ],
    });
    opening(fake);
    fake.run('backfill');
    expect(raised(fake)).toBe(43000);
    expect(row(fake, 2)['In your totals']).toBe('No');
    fake.edit(2, { Status: 'In opening balance' });
    expect([raised(fake), count(fake)]).toEqual([43000, 6]);
    expect(fake.visit().body.recent).toHaveLength(2);
  });

  it('follow the rows when they are sorted', () => {
    const fake = ready();
    fake.type(cash());
    fake.type(cash({ Amount: 40 }));
    fake.type(cash());
    expect(raised(fake)).toBe(6500);
    const donations = fake.sheet('Donations');
    donations.cells.splice(1, 3, ...donations.cells.slice(1, 4).reverse());
    fake.run('onSheetChange', { changeType: 'OTHER' });
    expect(raised(fake)).toBe(6500);
  });
});

describe('the same figures as basic mode', () => {
  const records = [
    { amount: '25.50', date: '2026-02-11' },
    { amount: '10', date: '2026-02-12' },
    { amount: '30', date: '2026-02-01', inOpeningBalance: true },
  ];

  it.each([
    ['with a known number', { amount: '400', count: 5 }],
    ['with an unknown number', { amount: '400', count: undefined }],
  ])('%s', (_, balance) => {
    const fake = ready();
    opening(fake, '2026-02-10', Number(balance.amount), balance.count ?? '');
    for (const record of records) {
      fake.type({
        Date: record.date,
        Amount: Number(record.amount),
        Status: record.inOpeningBalance ? 'In opening balance' : 'Counted',
      });
    }
    const basic = calculate({ openingBalance: { ...balance, date: '2026-02-10' }, records }, 'USD');
    expect([raised(fake), count(fake)]).toEqual([basic.raisedMinor, basic.donationCount]);
  });

  it('in a currency without cents', () => {
    const fake = ready();
    fake.setting('Currency', 'JPY');
    fake.type(cash({ Amount: 500 }));
    fake.type(cash({ Amount: 1.5, Date: '2026-02-16' }));
    expect(raised(fake)).toBe(500);
    expect(row(fake, 3)['What to check']).toContain('more decimal places than JPY allows');
  });
});

describe('the status tab', () => {
  it('says what needs the owner and what the page shows', () => {
    const fake = ready({ mailbox: [mail('paypal', paypal())], automatic: false });
    fake.run('runImport');
    fake.type({ Amount: 5 });
    expect(fake.status()).toMatchObject({
      'Donations waiting for you': '1',
      'Rows with something to correct': '1',
      'Amount raised on your page': '0.00 USD',
      'Number of donations on your page': '0',
      'Last successful check: PayPal': new Date(START).toISOString(),
    });
  });
});
