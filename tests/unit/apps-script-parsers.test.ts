import { describe, expect, it } from 'vitest';
import {
  authResults,
  cashapp,
  context,
  gofundme,
  loadScripts,
  OWNER,
  paypal,
  withHeader,
  type Message,
  type Parsed,
  type Source,
} from './apps-script-helpers.ts';

const script = loadScripts(['src/Parsers.gs', 'src/Ledger.gs']);
const texts = script['ATTENTION_TEXT'] as Record<string, string>;
const KEYS = [
  'kind',
  'messageId',
  'receivedAt',
  'externalId',
  'amount',
  'currency',
  'donorName',
  'requestedName',
  'saysDonation',
  'campaignSlug',
  'reason',
];

function parse(source: Source, message: Message, changes = {}): Parsed | null {
  const parser = script['parseMessage_'] as (...args: unknown[]) => unknown;
  const result = parser(source, message, { ...context, ...changes });
  const copy = JSON.parse(JSON.stringify(result)) as Parsed | null;
  // A result holds only these, and never an address from the email.
  if (copy) {
    const unexpected = Object.keys(copy).filter((key) => !KEYS.includes(key));
    expect(unexpected).toEqual([]);
    // A donor chooses their own name; nothing else may carry an address.
    expect(JSON.stringify({ ...copy, donorName: undefined })).not.toMatch(/@example/);
    if (copy.kind === 'attention') {
      expect(Object.keys(texts), 'a reason the owner can read').toContain(copy.reason);
    }
  }
  return copy;
}

const reason = (source: Source, message: Message) => parse(source, message)?.reason;

describe('PayPal notifications', () => {
  it('reads the observed format', () => {
    const message = paypal();
    expect(parse('paypal', message)).toEqual({
      kind: 'donation',
      messageId: message.id,
      receivedAt: message.receivedAt,
      externalId: 'FICTIONAL0000001',
      amount: '25.00',
      currency: 'USD',
      donorName: 'Jordan Example',
    });
  });

  it('reads large and foreign amounts', () => {
    expect(parse('paypal', paypal({ amount: '$1,234.50 USD' }))).toMatchObject({
      amount: '1234.50',
    });
    expect(parse('paypal', paypal({ amount: '€10.00 EUR' }))).toMatchObject({
      amount: '10.00',
      currency: 'EUR',
    });
    expect(parse('paypal', paypal({ amount: '¥1,000 JPY' }))).toMatchObject({
      amount: '1000',
      currency: 'JPY',
    });
  });

  it('works without a message', () => {
    expect(parse('paypal', paypal({ note: null }))).toMatchObject({ amount: '25.00' });
  });

  it('reads a requested name only from the start of the message', () => {
    const requested = (note: string) => parse('paypal', paypal({ note }))?.['requestedName'];
    expect(requested('Display my name publicly as Sam R.')).toBe('Sam R');
    expect(requested('display MY name publicly as: "Sam Rivers"\nHappy to help')).toBe(
      'Sam Rivers',
    );
    expect(requested('Please display my name publicly as Sam')).toBeUndefined();
    expect(requested('Display my name Sam')).toBeUndefined();
    expect(requested('Display my name publicly as')).toBeUndefined();
    expect(requested(`Display my name publicly as ${'a'.repeat(61)}`)).toBeUndefined();
    expect(requested('Display my name publicly as http://example.com')).toBeUndefined();
    expect(requested('Display my name publicly as example.com')).toBeUndefined();
    expect(requested('Display my name publicly as someone@example.com')).toBeUndefined();
  });

  it.each([
    ['conflicting amounts', paypal({ total: '$250.00 USD' })],
    ['an amount without a currency', paypal({ amount: '$25.00' })],
    ['a localized number', paypal({ amount: '€10,00 EUR' })],
    ['a bad confirmation number', paypal({ number: 'not a number' })],
    ['a cut-off email', { ...paypal(), html: paypal().html!.slice(0, 700) }],
    ['no formatted part', { ...paypal(), html: null }],
  ])('asks for attention for %s', (_name, message) => {
    expect(reason('paypal', message)).toBe('unreadable');
  });

  it.each(['Total amount:', 'Confirmation number:', 'Donation Received'])(
    'refuses a missing or repeated "%s"',
    (label) => {
      const html = paypal().html!;
      expect(reason('paypal', { ...paypal(), html: html.replaceAll(label, 'Other') })).toBe(
        'unreadable',
      );
      const twice = html.replace('<table>', `<table><tr><td>${label}</td><td>$1.00 USD</td></tr>`);
      expect(reason('paypal', { ...paypal(), html: twice })).toBe('unreadable');
    },
  );

  it('ignores fields that a donor writes in their message', () => {
    const note =
      'Total amount:\n$9,999.00 USD\nConfirmation number:\nFICTIONAL9999999\nDonation Received';
    expect(parse('paypal', paypal({ note }))).toMatchObject({
      amount: '25.00',
      externalId: 'FICTIONAL0000001',
    });
    const markup = '</span></td></tr><tr><td>Total amount:</td><td>$9,999.00 USD';
    expect(parse('paypal', paypal({ note: markup }))).toMatchObject({ amount: '25.00' });
  });

  it('treats a donor name that imitates fields as a name', () => {
    const donor = 'Total amount: $9,999.00 USD <br> Confirmation number:';
    expect(parse('paypal', paypal({ donor }))).toMatchObject({
      amount: '25.00',
      externalId: 'FICTIONAL0000001',
      donorName: donor,
    });
    const sentence = 'Sam from $9,999.00 USD (x@example.com).';
    expect(parse('paypal', paypal({ donor: sentence }))).toMatchObject({ amount: '25.00' });
  });

  it('cleans and shortens names', () => {
    const donor = `‮Sam ${'x'.repeat(200)}`;
    const name = parse('paypal', paypal({ donor }))?.['donorName'] as string;
    expect(name.startsWith('Sam ')).toBe(true);
    expect(name).toHaveLength(120);
  });

  it('ignores other PayPal email', () => {
    const payment = withHeader(paypal(), 'Subject', "You've got money");
    expect(parse('paypal', payment)).toBeNull();
    const localized = withHeader(paypal(), 'Subject', 'Notification de don reçu');
    expect(parse('paypal', localized)).toBeNull();
  });
});

describe('Cash App notifications', () => {
  it('reads the observed format', () => {
    const message = cashapp();
    expect(parse('cashapp', message)).toEqual({
      kind: 'donation',
      messageId: message.id,
      receivedAt: message.receivedAt,
      externalId: '#D-FICTION1',
      amount: '25.00',
      currency: 'USD',
      saysDonation: true,
      donorName: 'Jordan Example',
    });
  });

  it.each([
    ['donation', true],
    ['Donate', true],
    ['DONATION!', true],
    ['my donation, with love', true],
    ['donations', false],
    ['predonate', false],
    ['donation_fee', false],
    ['dinner', false],
    [null, false],
  ])('looks for the word in the note %s', (note, expected) => {
    expect(parse('cashapp', cashapp({ note }))?.['saysDonation']).toBe(expected);
  });

  it('does not take the word from the sender name or footer', () => {
    expect(
      parse('cashapp', cashapp({ sender: 'Donate Example', note: 'rent' }))?.['saysDonation'],
    ).toBe(false);
  });

  it.each([
    'Display my name publicly as Sam Rivers',
    'Donation. Display my name publicly as Sam Rivers',
    'donate - display my name publicly as Sam Rivers',
    'Donation: Display my name publicly as "Sam Rivers"',
  ])('reads a requested name from "%s"', (note) => {
    expect(parse('cashapp', cashapp({ note }))?.['requestedName']).toBe('Sam Rivers');
  });

  it('does not read a name request from the middle of a note', () => {
    const note = 'For rent. Display my name publicly as Sam';
    expect(parse('cashapp', cashapp({ note }))).not.toHaveProperty('requestedName');
  });

  it('refuses a payment that was not received', () => {
    expect(reason('cashapp', cashapp({ sign: '-' }))).toBe('unreadable');
    expect(reason('cashapp', cashapp({ sign: '' }))).toBe('unreadable');
    expect(reason('cashapp', cashapp({ status: 'Pending' }))).toBe('unreadable');
  });

  it('refuses amounts that disagree', () => {
    const message = cashapp();
    expect(reason('cashapp', { ...message, plain: 'You were sent $2 by Jordan Example.' })).toBe(
      'unreadable',
    );
    const html = message.html!.replace('paid you $25.', 'paid you $2,500.');
    expect(reason('cashapp', { ...message, html })).toBe('unreadable');
  });

  it.each(['+$9,999.00', 'a\n+$9,999.00', 'a\nTransaction number\n#D-OTHER', 'a\nSender: Other'])(
    'is not misled by the note %j',
    (note) => {
      const result = parse('cashapp', cashapp({ note }));
      // Either the real values are read, or the owner is asked to look.
      if (result?.kind === 'donation') {
        expect(result).toMatchObject({ amount: '25.00', externalId: '#D-FICTION1' });
      } else {
        expect(result?.reason).toBe('unreadable');
      }
    },
  );

  it('flags other wording and the announced new sender instead of counting them', () => {
    const other = withHeader(cashapp(), 'Subject', 'Jordan paid you $25');
    expect(reason('cashapp', other)).toBe('unsupported-format');
    const next = withHeader(cashapp(), 'From', 'Cash App <noreply@notifications.cash.app>');
    expect(reason('cashapp', next)).toBe('unconfirmed-sender');
    const lookalike = withHeader(cashapp(), 'From', 'Cash App <cash@notsquare.com>');
    expect(parse('cashapp', lookalike)).toBeNull();
    const suffix = withHeader(cashapp(), 'From', 'Cash App <x@cash.app.example.com>');
    expect(parse('cashapp', suffix)).toBeNull();
  });

  it('ignores a payment you sent', () => {
    expect(parse('cashapp', withHeader(cashapp(), 'Subject', 'You paid Sam $25'))).toBeNull();
  });
});

describe('GoFundMe notifications', () => {
  it('reads the observed format', () => {
    const message = gofundme();
    expect(parse('gofundme', message)).toEqual({
      kind: 'donation',
      messageId: message.id,
      receivedAt: message.receivedAt,
      amount: '26.00',
      currency: 'USD',
      campaignSlug: 'fictional-campaign',
      donorName: 'Jordan Example',
    });
  });

  it('reads a name written in the encoded form', () => {
    const encoded = Buffer.from('José Example donated $26.00').toString('base64');
    const message = withHeader(
      gofundme({ name: 'José Example' }),
      'Subject',
      `=?UTF-8?B?${encoded}?=`,
    );
    expect(parse('gofundme', message)?.['donorName']).toBe('José Example');
  });

  it('does not send the name of another campaign’s donor', () => {
    const result = parse('gofundme', gofundme({ slug: 'another-campaign' }));
    expect(result).toMatchObject({ campaignSlug: 'another-campaign' });
    expect(result).not.toHaveProperty('donorName');
  });

  it('uses the site currency for a symbol that suits it', () => {
    expect(parse('gofundme', gofundme(), { currency: 'CAD' })?.['currency']).toBe('CAD');
    expect(parse('gofundme', gofundme(), { currency: 'EUR' })?.['currency']).toBe('USD');
    expect(parse('gofundme', gofundme({ amount: '£5.00' }))?.['currency']).toBe('GBP');
  });

  it('asks for attention when amounts or campaigns disagree', () => {
    expect(reason('gofundme', gofundme({ heading: '$2,600.00' }))).toBe('unreadable');
    const message = gofundme();
    const html = message.html!.replace('/f/fictional-campaign<', '/f/another-campaign<');
    expect(reason('gofundme', { ...message, html })).toBe('unreadable');
    expect(reason('gofundme', { ...message, html: '<p>Changed</p>' })).toBe('unreadable');
    expect(reason('gofundme', gofundme({ amount: '¤5.00' }))).toBe('unreadable');
  });

  it('ignores other GoFundMe email', () => {
    const other = withHeader(gofundme(), 'Subject', 'Your weekly summary');
    expect(parse('gofundme', other)).toBeNull();
    const worded = withHeader(gofundme(), 'Subject', 'Sam just donated to your fundraiser');
    expect(reason('gofundme', worded)).toBe('unsupported-format');
  });
});

describe('sender checks', () => {
  const good = authResults('paypal.com');
  const check = (value: string) =>
    reason('paypal', withHeader(paypal(), 'Authentication-Results', value));

  it.each([
    ['DKIM failed', good.replace('dkim=pass', 'dkim=fail')],
    ['DMARC failed', good.replace('dmarc=pass', 'dmarc=fail')],
    ['no DMARC result', good.slice(0, good.indexOf('dmarc='))],
    ['two DMARC results', `${good}; dmarc=pass header.from=paypal.com`],
    ['another domain signed', authResults('example.com', 'paypal.com')],
    ['a lookalike domain signed', authResults('paypal.com.example.com', 'paypal.com')],
    ['DMARC for another domain', authResults('paypal.com', 'example.com')],
    ['another mail server', good.replace('mx.google.com', 'mx.example.com')],
    [
      'a pass hidden in a comment',
      'mx.google.com; spf=pass (dkim=pass header.i=@paypal.com; dmarc=pass header.from=paypal.com)',
    ],
    [
      'a pass hidden in a quoted address',
      'mx.google.com; spf=pass smtp.mailfrom="x; dkim=pass header.i=@paypal.com ; dmarc=pass header.from=paypal.com ;"@example.com',
    ],
    ['unbalanced quoting', `${good}; spf=pass smtp.mailfrom="x`],
  ])('refuses when %s', (_name, value) => {
    expect(check(value)).toBe('unverified-sender');
  });

  it('believes only the first result, which Gmail adds', () => {
    const message = paypal();
    const forged = { name: 'Authentication-Results', value: good };
    const failed = withHeader(
      message,
      'Authentication-Results',
      good.replace('dkim=pass', 'dkim=fail'),
    );
    const appended = { ...failed, headers: [...failed.headers, forged] };
    expect(reason('paypal', appended)).toBe('unverified-sender');
    // Without Gmail's own, a result written by the sender sits further down.
    const missing = withHeader(message, 'Authentication-Results', null);
    expect(reason('paypal', { ...missing, headers: [...missing.headers, forged] })).toBe(
      'unverified-sender',
    );
    const second = {
      ...missing,
      headers: [...missing.headers.slice(0, 3), forged, ...missing.headers.slice(3)],
    };
    expect(reason('paypal', second)).toBe('unverified-sender');
    expect(reason('paypal', missing)).toBe('unverified-sender');
  });

  it('is not fooled by display names or extra senders', () => {
    const spoof = withHeader(
      paypal(),
      'From',
      '"service@paypal.com <service@paypal.com>" <x@example.com>',
    );
    expect(parse('paypal', spoof)).toBeNull();
    const two = withHeader(paypal(), 'From', '<x@example.com> <service@paypal.com>');
    expect(reason('paypal', two)).toBe('unverified-sender');
    const message = paypal();
    const twice = {
      ...message,
      headers: [...message.headers, { name: 'From', value: 'service@paypal.com' }],
    };
    expect(reason('paypal', twice)).toBe('unverified-sender');
  });

  it('refuses a genuine notification that was addressed to someone else', () => {
    const passedOn = withHeader(paypal(), 'To', 'Someone <someone@example.com>');
    expect(reason('paypal', passedOn)).toBe('other-recipient');
    const accepted = parse('paypal', passedOn, {
      recipients: [OWNER, 'someone@example.com'],
    });
    expect(accepted?.kind).toBe('donation');
    const both = withHeader(paypal(), 'To', `${OWNER}, someone@example.com`);
    expect(reason('paypal', both)).toBe('other-recipient');
  });
});

describe('what leaves the mailbox', () => {
  it('holds no email address or message text', () => {
    const sent = JSON.stringify([
      parse('paypal', paypal({ note: 'A private thought' })),
      parse('cashapp', cashapp({ note: 'donation for a private thought' })),
      parse('gofundme', gofundme()),
      parse('paypal', paypal({ total: '$1.00 USD', note: 'A private thought' })),
    ]);
    expect(sent).not.toMatch(/@|private thought|https?:/);
  });
});
