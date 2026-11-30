/**
 * What a visitor can get from the public address: tried directly, with private
 * details planted everywhere they could be.
 */
import { describe, expect, it } from 'vitest';
import { readSummary } from '../../src/core/live.ts';
import { gofundme, paypal } from './apps-script-helpers.ts';
import { google, HOUR, mail, ready, START, type Google } from './fake-google.ts';

const PRIVATE = [
  'Privatedonor',
  'donor@example.com',
  'owner@example.com',
  'FICTIONALSECRET1',
  'fictionalmessage',
  'fictional-campaign',
  'SECRET-NOTE',
  'Requestedname',
  'Unapprovedname',
  'PayPal',
  'GoFundMe',
  'Reported',
  'uuid-',
  'm:',
  'Cash',
];

/** A sheet full of details that must stay private. */
function full() {
  const fake = ready({
    mailbox: [
      mail(
        'paypal',
        paypal({
          donor: 'Privatedonor One',
          number: 'FICTIONALSECRET1',
          note: 'Display my name publicly as Requestedname',
        }),
        START - 3 * HOUR,
      ),
      mail('gofundme', gofundme({ name: 'Privatedonor Two' }), START - 2 * HOUR),
      mail('paypal', { ...paypal(), html: 'SECRET-NOTE unreadable' }, START - HOUR),
    ],
  });
  fake.run('runImport');
  fake.type({
    Date: '2026-02-15',
    Amount: 50,
    Status: 'Counted',
    'Donor name (private)': 'Privatedonor Three',
    'Public name': 'Unapprovedname',
    Source: 'Cash',
    'Private note': 'SECRET-NOTE',
  });
  return fake;
}

const leaks = (fake: Google) => PRIVATE.filter((value) => fake.visit().text.includes(value));

const names = (fake: Google) =>
  (fake.visit().body.recent as { name: string | null }[]).map((donation) => donation.name);

describe('the public answer', () => {
  it('holds only the totals and what each recent donation may show', () => {
    const fake = full();
    const { body, type } = fake.visit();
    expect(type).toBe('application/json');
    expect(Object.keys(body).sort()).toEqual([
      'currency',
      'donationCount',
      'mayBeDelayed',
      'raisedMinor',
      'recent',
      'updatedAt',
    ]);
    for (const donation of body.recent) {
      expect(Object.keys(donation).sort()).toEqual(['amountMinor', 'date', 'name']);
    }
    expect(body.raisedMinor).toBe(10_100);
    expect(leaks(fake)).toEqual([]);
    expect(names(fake)).toEqual([null, null, null]);
    expect(readSummary(body, 'USD')).toEqual(body);
  });

  it.each([
    undefined,
    { parameter: { sheet: 'Donations' } },
    { parameter: { action: 'runImport', id: 'uuid-0001', callback: 'steal' } },
    { parameter: { fields: '*' }, pathInfo: 'Settings', postData: { contents: 'x' } },
  ])('is the same whatever a visitor sends: %o', (request) => {
    const fake = full();
    const plain = fake.visit().text;
    expect(fake.visit(request).text).toBe(plain);
  });

  it('changes nothing and reads neither the sheet nor Gmail', () => {
    const fake = full();
    const writes = () => fake.book.sheets.reduce((total, sheet) => total + sheet.writes, 0);
    const before = [writes(), JSON.stringify([...fake.properties]), fake.opened.length];
    fake.cache.clear();
    fake.evaluate(`
      var blocked = new Proxy({}, { get: function () { throw new Error('reached'); } });
      SpreadsheetApp = blocked; Gmail = blocked; ScriptApp = blocked; LockService = blocked;
    `);
    expect(fake.visit().body.raisedMinor).toBe(10_100);
    expect(fake.visit({ parameter: { action: 'import' } }).body.raisedMinor).toBe(10_100);
    expect([writes(), JSON.stringify([...fake.properties]), fake.opened.length]).toEqual(before);
  });

  it('accepts no changes: there is no way in but reading', () => {
    const fake = full();
    expect(fake.evaluate('typeof doPost')).toBe('undefined');
    const code = fake.evaluate('String(doGet) + String(readPublished_) + String(answer_)');
    expect(code).not.toMatch(/SpreadsheetApp|Gmail|setProperty|deleteProperty|ScriptApp/);
  });

  it('says when there is nothing yet, and gives no details of a fault', () => {
    const fake = google();
    expect(fake.visit().body).toEqual({ error: 'not-ready' });
    fake.properties.set('public', '{broken SECRET-NOTE');
    expect(fake.visit().text).toBe('{"error":"unavailable"}');
  });
});

describe('donor names', () => {
  const named = () => {
    const fake = full();
    // Row 4 is the donation typed by hand.
    fake.edit(4, { 'Public name': 'Sam Example', 'Show name': 'Yes' });
    return fake;
  };

  it('need the setting, the row’s Yes and a public name', () => {
    const fake = named();
    expect(names(fake)).not.toContain('Sam Example');
    fake.setting('Send donor names to your page', 'Yes');
    expect(names(fake).filter(Boolean)).toEqual(['Sam Example']);
    // A name asked for in a payment note is not shown until you agree.
    expect(leaks(fake)).toEqual([]);
    fake.edit(2, { 'Public name': 'Requestedname' });
    expect(fake.visit().text).not.toContain('Requestedname');
    fake.edit(2, { 'Show name': 'Yes' });
    expect(names(fake)).toContain('Requestedname');
  });

  it.each([
    ['the row’s Yes is cleared', (fake: Google) => fake.edit(4, { 'Show name': '' })],
    ['the name is cleared', (fake: Google) => fake.edit(4, { 'Public name': '' })],
    ['the row is excluded', (fake: Google) => fake.edit(4, { Status: 'Excluded' })],
    ['names are turned off', (fake: Google) => fake.setting('Send donor names to your page', 'No')],
    [
      'a setting is broken at the same time',
      (fake: Google) => {
        fake.setting('Currency', 'oops', false);
        fake.edit(4, { 'Show name': '' });
      },
    ],
  ])('are withdrawn at once when %s', (_, revoke) => {
    const fake = named();
    fake.setting('Send donor names to your page', 'Yes');
    // A visit leaves a copy ready for the next one.
    expect(fake.visit().text).toContain('Sam Example');
    revoke(fake);
    expect(fake.visit().text).not.toContain('Sam Example');
    fake.cache.clear();
    expect(fake.visit().text).not.toContain('Sam Example');
    expect(fake.properties.get('public')).not.toContain('Sam Example');
  });
});

describe('what the owner chooses to send', () => {
  it('can leave out the number of donations', () => {
    const fake = full();
    fake.setting('Send the number of donations to your page', 'No');
    expect(fake.visit().body.donationCount).toBeNull();
    expect(fake.properties.get('public')).toContain('"donationCount":null');
  });

  it('can send fewer recent donations, or none', () => {
    const fake = full();
    fake.setting('Recent donations to send to your page', 1);
    expect(fake.visit().body.recent).toHaveLength(1);
    fake.setting('Recent donations to send to your page', 0);
    expect(fake.visit().body).toMatchObject({ recent: [], raisedMinor: 10_100 });
  });

  it('stays small enough to store with twenty long names', () => {
    const fake = ready();
    fake.setting('Recent donations to send to your page', 20);
    fake.setting('Send donor names to your page', 'Yes');
    for (let index = 0; index < 22; index += 1) {
      fake.type({
        Date: '2026-02-15',
        Amount: 1000 + index,
        Status: 'Counted',
        'Public name': '☺'.repeat(60),
        'Show name': 'Yes',
      });
    }
    expect(fake.visit().body.recent).toHaveLength(20);
  });
});

describe('how current the totals are', () => {
  it('is the oldest successful check, and delayed after two hours', () => {
    const fake = full();
    expect(fake.visit().body).toMatchObject({
      updatedAt: new Date(START).toISOString(),
      mayBeDelayed: false,
    });
    fake.state.clock += 2 * HOUR + 1;
    // Judged when visited, even if the schedule has stopped altogether.
    expect(fake.visit().body.mayBeDelayed).toBe(true);
    fake.run('runImport');
    expect(fake.visit().body.mayBeDelayed).toBe(false);
  });

  it('is the last change to the records when nothing is imported', () => {
    const fake = ready({ sources: [] });
    fake.type({ Date: '2026-02-15', Amount: 5, Status: 'Counted' });
    const changed = fake.visit().body.updatedAt;
    fake.state.clock += 24 * HOUR;
    fake.run('runImport');
    expect(fake.visit().body).toMatchObject({ updatedAt: changed, mayBeDelayed: false });
    fake.edit(2, { Amount: 6 });
    expect(fake.visit().body.updatedAt).toBe(new Date(fake.state.clock).toISOString());
  });
});
