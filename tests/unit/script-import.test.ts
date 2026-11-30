/**
 * The whole path from a notification email to the spreadsheet and the public
 * totals, with the file an owner pastes. Every email is made up.
 */
import { describe, expect, it } from 'vitest';
import { buildScript } from '../../scripts/build-apps-script.ts';
import { readFileSync } from 'node:fs';
import { cashapp, gofundme, paypal, withHeader } from './apps-script-helpers.ts';
import { google, HOUR, mail, ready, START } from './fake-google.ts';

const three = () => [
  mail('paypal', paypal({ note: 'Display my name publicly as Jordan' }), START - 3 * HOUR),
  mail('cashapp', cashapp({ amount: '40', number: '#D-FICTION2' }), START - 2 * HOUR),
  mail('gofundme', gofundme(), START - HOUR),
];

const logOf = (fake: ReturnType<typeof google>) =>
  fake.table('Log').map((row) => `${String(row['Source'])} ${String(row['Outcome'])}`);

describe('the file to paste', () => {
  it('matches its sources', () => {
    expect(readFileSync('apps-script/Code.gs', 'utf8').replaceAll('\r\n', '\n')).toBe(
      buildScript(),
    );
  });

  it('asks only for reading mail, this spreadsheet and its own schedule', () => {
    const manifest = JSON.parse(readFileSync('apps-script/appsscript.json', 'utf8')) as {
      oauthScopes: string[];
      webapp: unknown;
    };
    expect(manifest.oauthScopes.map((scope) => scope.split('/').at(-1))).toEqual([
      'gmail.readonly',
      'spreadsheets.currentonly',
      'script.scriptapp',
    ]);
    expect(manifest.webapp).toEqual({ executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' });
    // It sends nothing anywhere.
    expect(buildScript()).not.toMatch(/UrlFetchApp|MailApp|GmailApp|DriveApp|openById|openByUrl/);
  });
});

describe('importing', () => {
  it('records each provider’s notification once, with the totals published', () => {
    const fake = ready({ mailbox: three() });
    fake.run('runImport');
    expect(
      fake.donations().map((row) => [row['Source'], row['Amount'], row['Status'], row['Basis']]),
    ).toEqual([
      ['PayPal', 25, 'Counted', 'Reported'],
      ['Cash App', 40, 'Counted', 'Reported'],
      ['GoFundMe', 26, 'Counted', 'Reported'],
    ]);
    expect(fake.donations()[0]).toMatchObject({
      'Donor name (private)': 'Jordan Example',
      'Name requested': 'Jordan',
      'Public name': '',
      'Transaction number': 'FICTIONAL0000001',
      'In your totals': 'Yes',
    });
    expect(fake.visit().body).toMatchObject({
      raisedMinor: 9100,
      donationCount: 3,
      mayBeDelayed: false,
      updatedAt: new Date(START).toISOString(),
    });
    expect(logOf(fake)).toEqual(['paypal added', 'cashapp added', 'gofundme added']);
  });

  it('changes nothing when runs repeat, overlap or read everything again', () => {
    const fake = ready({ mailbox: three() });
    fake.run('runImport');
    const first = JSON.stringify(fake.donations());
    fake.opened.length = 0;
    fake.run('runImport');
    fake.run('backfill');
    fake.run('backfill');
    expect(JSON.stringify(fake.donations())).toBe(first);
    expect(logOf(fake)).toHaveLength(3);
    // Handled emails are not even opened again.
    expect(fake.opened).toEqual([]);
  });

  it('does not add a row you deleted', () => {
    const fake = ready({ mailbox: three() });
    fake.run('runImport');
    fake.sheet('Donations').getRange(2, 1, 1, 21).clearContent();
    fake.run('onSheetChange', { changeType: 'REMOVE_ROW' });
    fake.run('backfill');
    expect(fake.donations()).toHaveLength(2);
    expect(fake.visit().body.raisedMinor).toBe(6600);
  });

  it('counts a payment once when a second email carries it', () => {
    const first = paypal();
    const fake = ready({
      mailbox: [
        mail('paypal', first, START - 2 * HOUR),
        mail('paypal', { ...first, id: 'fictionalforwarded' }, START - HOUR),
      ],
    });
    fake.run('runImport');
    expect(fake.donations()).toHaveLength(1);
    expect(logOf(fake)).toEqual(['paypal added', 'paypal duplicate']);
  });

  it('asks for attention when a transaction number returns with another amount', () => {
    const fake = ready({
      mailbox: [
        mail('paypal', paypal(), START - 2 * HOUR),
        mail('paypal', paypal({ amount: '$900.00 USD' }), START - HOUR),
      ],
    });
    fake.run('runImport');
    expect(fake.visit().body.raisedMinor).toBe(2500);
    expect(fake.table('Needs attention')).toEqual([
      expect.objectContaining({ Source: 'PayPal', Done: '' }),
    ]);
    expect(fake.status()['Emails needing attention']).toBe('1');
  });

  it('can be repeated safely after stopping part way', () => {
    const fake = ready({ mailbox: three() });
    // Each source writes its row, then fails before logging it.
    const log = fake.sheet('Log');
    const append = log.appendRow.bind(log);
    log.appendRow = () => {
      throw new Error('Interrupted');
    };
    expect(() => fake.run('runImport')).toThrow(/Interrupted/);
    expect(fake.donations()).toHaveLength(3);
    log.appendRow = append;
    fake.run('runImport');
    fake.run('backfill');
    expect(fake.donations()).toHaveLength(3);
    expect(fake.visit().body.raisedMinor).toBe(9100);
  });

  it('waits while another run holds the lock', () => {
    const fake = ready({ mailbox: three() });
    fake.state.locked = true;
    fake.run('runImport');
    expect(fake.queries).toEqual([]);
    expect(fake.log.join()).toContain('Another run is still working');
  });

  it('stops before the time limit and continues later', () => {
    const mailbox = [3, 2, 1].map((hours) =>
      mail('paypal', paypal({ number: `FICTIONAL000000${String(hours)}` }), START - hours * HOUR),
    );
    const fake = ready({ mailbox, slowness: 5 * 60 * 1000, sources: ['paypal'] });
    fake.run('runImport');
    expect(fake.donations()).toHaveLength(1);
    expect(Number(fake.properties.get('cursor:paypal'))).toBe(mailbox[0]!.time);
    // Not a successful check: part of it is still to be read.
    expect(fake.properties.has('checked:paypal')).toBe(false);
    expect(fake.visit().body).toMatchObject({ updatedAt: null, mayBeDelayed: true });
    fake.run('runImport');
    fake.run('runImport');
    expect(fake.donations()).toHaveLength(3);
    expect(fake.properties.has('checked:paypal')).toBe(true);
  });

  it('reports a failing source, finishes the others, and shows it', () => {
    const fake = ready({ mailbox: three() });
    fake.state.gmailFails = 'paypal';
    expect(() => fake.run('runImport')).toThrow('Import failed. PayPal: Gmail is unavailable.');
    expect(fake.donations()).toHaveLength(2);
    expect(fake.properties.has('cursor:paypal')).toBe(false);
    expect(fake.status()['The last import failed']).toContain('PayPal');
    expect(fake.status()['Last successful check: PayPal']).toBe('Not yet');
    expect(fake.visit().body.mayBeDelayed).toBe(true);
    fake.state.gmailFails = null;
    fake.run('runImport');
    expect(fake.donations()).toHaveLength(3);
    expect(fake.status()['The last import failed']).toBeUndefined();
    expect(fake.visit().body.mayBeDelayed).toBe(false);
  });

  it('reads again an email that could not be read, and marks it done', () => {
    const broken = { ...paypal(), html: '<p>changed layout</p>' };
    const fake = ready({ mailbox: [mail('paypal', broken)] });
    fake.run('runImport');
    fake.run('runImport');
    expect(fake.table('Needs attention')).toHaveLength(1);
    // As after pasting a corrected script.
    fake.mailbox[0] = mail('paypal', { ...paypal(), id: broken.id });
    fake.run('runImport');
    expect(fake.donations()).toHaveLength(1);
    expect(fake.table('Needs attention')[0]).toMatchObject({ Done: 'Yes' });
    expect(fake.status()['Emails needing attention']).toBe('0');
  });

  it('never counts mail that cannot be shown to come from the provider', () => {
    const forged = withHeader(paypal(), 'Authentication-Results', 'mx.google.com; dkim=fail');
    const fake = ready({ mailbox: [mail('paypal', forged)] });
    fake.run('runImport');
    expect(fake.donations()).toEqual([]);
    expect(fake.table('Needs attention')[0]?.['Problem']).toContain('could not confirm');
  });

  it('leaves out Spam, Trash and unrelated mail', () => {
    const fake = ready({
      mailbox: [
        { ...mail('paypal', paypal()), labels: ['SPAM'] },
        { ...mail('paypal', paypal()), labels: ['TRASH'] },
        mail('paypal', withHeader(paypal(), 'Subject', "You've got money")),
      ],
    });
    fake.run('runImport');
    expect(fake.donations()).toEqual([]);
    expect(fake.table('Needs attention')).toEqual([]);
  });

  it('waits for review unless counting automatically', () => {
    const fake = ready({ mailbox: three(), automatic: false });
    fake.run('runImport');
    expect(fake.donations().map((row) => row['Status'])).toEqual(Array(3).fill('Waiting'));
    expect(fake.visit().body.raisedMinor).toBe(0);
    fake.edit(2, { Status: 'Counted' });
    expect(fake.visit().body.raisedMinor).toBe(2500);
  });

  it('holds a Cash App payment whose note does not say donation', () => {
    const fake = ready({ mailbox: [mail('cashapp', cashapp({ note: 'rent' }))] });
    fake.run('runImport');
    expect(fake.donations()[0]).toMatchObject({ Status: 'Waiting' });
    expect(fake.donations()[0]?.['What to check']).toContain('does not say “donation”');
  });

  it('asks for the amount received when paid in another currency', () => {
    const fake = ready({ mailbox: [mail('paypal', paypal({ amount: '€20.00 EUR' }))] });
    fake.run('runImport');
    expect(fake.donations()[0]).toMatchObject({
      Amount: '',
      'Original amount': '20.00 EUR',
      Status: 'Waiting',
    });
    fake.edit(2, { Status: 'Counted' });
    expect(fake.donations()[0]?.['What to check']).toContain('Paid as 20.00 EUR');
    expect(fake.visit().body.raisedMinor).toBe(0);
    fake.edit(2, { Amount: 21.4 });
    expect(fake.visit().body.raisedMinor).toBe(2140);
  });

  it('ignores earlier emails and other campaigns, keeping no names', () => {
    const fake = ready({
      mailbox: [
        mail('gofundme', gofundme({ slug: 'someone-else', name: 'Private Person' })),
        mail('paypal', paypal({ donor: 'Earlier Person' }), Date.parse('2026-01-09T15:00:00Z')),
      ],
    });
    fake.run('backfill');
    expect(fake.donations()).toEqual([]);
    expect(logOf(fake).sort()).toEqual(['gofundme ignored', 'paypal ignored']);
    expect(JSON.stringify(fake.book.sheets.map((sheet) => sheet.cells))).not.toMatch(
      /Private Person|Earlier Person/,
    );
  });

  it('dates a donation by the spreadsheet’s time zone', () => {
    // 02:00 UTC on the 15th is the evening of the 14th in New York.
    const fake = ready({
      mailbox: [mail('paypal', paypal(), Date.parse('2026-02-15T02:00:00Z'))],
    });
    fake.run('backfill');
    expect(fake.visit().body.recent[0].date).toBe('2026-02-14');
  });

  it('starts at the start date, then looks 48 hours behind the last success', () => {
    const fake = ready({ sources: ['paypal'] });
    const after = () => Number(/after:(\d+)/.exec(fake.queries.at(-1)!)?.[1]) * 1000;
    fake.run('runImport');
    expect(after()).toBe(Date.parse('2026-01-09T00:00:00Z'));
    fake.state.clock += 10 * HOUR;
    fake.run('runImport');
    expect(after()).toBe(START - 48 * HOUR);
    fake.run('backfill');
    expect(after()).toBe(Date.parse('2026-01-09T00:00:00Z'));
  });

  it('reads only the sources turned on, and imports nothing while settings are wrong', () => {
    const fake = ready({ mailbox: three(), sources: ['cashapp'] });
    fake.run('runImport');
    expect(fake.queries).toHaveLength(1);
    expect(fake.donations()).toHaveLength(1);
    fake.setting('Currency', 'dollars', false);
    expect(() => fake.run('runImport')).toThrow(/Fix Settings: Currency/);
    expect(fake.queries).toHaveLength(1);
  });

  it('previews without changing anything or showing names', () => {
    const fake = ready({ mailbox: three() });
    const writes = () => fake.book.sheets.reduce((total, sheet) => total + sheet.writes, 0);
    const before = writes();
    fake.run('previewImport');
    expect(writes()).toBe(before);
    expect(fake.alerts.at(-1)).toContain('25.00 USD, asks for a name');
    expect(fake.alerts.at(-1)).not.toMatch(/Jordan|FICTIONAL/);
  });
});

describe('text from outside', () => {
  it('never becomes a formula, and long numbers stay as written', () => {
    const fake = ready({
      mailbox: [
        mail(
          'paypal',
          paypal({
            donor: '=HYPERLINK("https://example.com";"x")',
            note: 'Display my name publicly as +SUM(A1:A9)',
            number: '00000012345678901',
          }),
        ),
        mail('gofundme', gofundme({ name: '@everyone' })),
      ],
    });
    fake.run('runImport');
    expect(fake.sheet('Donations').formulas()).toEqual([]);
    const [first, second] = fake.donations();
    expect(first?.['Donor name (private)']).toBe('HYPERLINK("https://example.com";"x")');
    expect(String(first?.['Name requested'])).not.toMatch(/^[=+]/);
    expect(first?.['Transaction number']).toBe('00000012345678901');
    expect(second?.['Donor name (private)']).toBe('everyone');
    expect(String(first?.['Email ID'])).toMatch(/^m:/);
  });
});
