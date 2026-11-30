/**
 * Runs the Apps Script files in an isolated context, with entirely fictional
 * emails built like the observed provider notifications.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export const OWNER = 'owner@example.com';

export interface Header {
  name: string;
  value: string;
}

export interface Message {
  id: string;
  receivedAt: string;
  headers: Header[];
  html: string | null;
  plain: string | null;
}

export type Source = 'paypal' | 'cashapp' | 'gofundme';

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const authResults = (domain: string, from = domain) =>
  `mx.google.com;\r\n       dkim=pass header.i=@${domain} header.s=s1 header.b="Ab/Cd+12";\r\n` +
  `       spf=pass (google.com: domain of bounce@${domain} designates 192.0.2.1 as permitted sender) smtp.mailfrom=bounce@${domain};\r\n` +
  `       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=${from}`;

const SENDERS = {
  paypal: { from: 'service@paypal.com', dkim: 'paypal.com', dmarc: 'paypal.com' },
  cashapp: { from: 'cash@square.com', dkim: 'square.com', dmarc: 'square.com' },
  gofundme: {
    from: 'support@messages.gofundme.com',
    dkim: 'messages.gofundme.com',
    dmarc: 'gofundme.com',
  },
};

function headers(source: Source, subject: string): Header[] {
  const { from, dkim, dmarc } = SENDERS[source];
  return [
    { name: 'Delivered-To', value: OWNER },
    { name: 'Return-Path', value: `<bounce@${dkim}>` },
    { name: 'Authentication-Results', value: authResults(dkim, dmarc) },
    { name: 'DKIM-Signature', value: `v=1; a=rsa-sha256; d=${dkim}; s=s1` },
    { name: 'Date', value: 'Sun, 1 Feb 2026 10:00:00 +0000' },
    { name: 'From', value: `"Fictional Sender" <${from}>` },
    { name: 'To', value: `Fictional Owner <${OWNER}>` },
    { name: 'Subject', value: subject },
  ];
}

let serial = 0;

function message(source: Source, subject: string, html: string, plain: string | null): Message {
  serial += 1;
  return {
    id: `fictionalmessage${String(serial)}`,
    receivedAt: '2026-02-01T10:00:00.000Z',
    headers: headers(source, subject),
    html,
    plain,
  };
}

const row = (label: string, value: string) =>
  `<tr><td><b>${label}</b></td><td><span>${value}</span></td></tr>`;

export interface PayPal {
  amount?: string;
  /** The total, when it should differ from the amount in the sentence. */
  total?: string;
  donor?: string;
  number?: string;
  /** Null leaves the message row out. */
  note?: string | null;
}

export function paypal(options: PayPal = {}): Message {
  const {
    amount = '$25.00 USD',
    total = amount,
    donor = 'Jordan Example',
    number = 'FICTIONAL0000001',
    note = 'Good luck!',
  } = options;
  const html = `<!doctype html><html><head><title>Fictional</title><style>.a > b { x: "<td>" }</style></head><body>
<!-- Total amount: $999.00 USD -->
<table><tr><td><h4 style="display:none">You received a donation</h4></td></tr>
<tr><td><span>Hello Fictional Owner,</span></td></tr>
<tr><td><p><span>Donation Received</span></p></td></tr>
<tr><td><p dir="ltr"><span>This email confirms that you have received a donation of ${escape(amount)} from ${escape(donor)} (donor@example.com).</span></p></td></tr>
<tr><td><p><span>You can view the <a href="https://example.com/a?x=1>2">transaction details</a> online.</span></p></td></tr>
<tr><td><p><span>Donation Details</span></p></td></tr>
<tr><td><table>
${row('Total amount:', escape(total))}
${row('Currency:', 'US Dollar')}
${row('Confirmation number:', escape(number))}
${row('Quantity:', '1')}
${note === null ? '' : row('Message:', escape(note).replace(/\n/g, '<br>'))}
</table></td></tr>
<tr><td class="ppsans"><a>Help &amp; Contact</a><span> | </span><a>Security</a></td></tr>
</table></body></html>`;
  return message('paypal', 'Notification of Donation Received', html, null);
}

export interface CashApp {
  amount?: string;
  sender?: string;
  number?: string;
  /** Null leaves the note out. */
  note?: string | null;
  status?: string;
  sign?: string;
}

export function cashapp(options: CashApp = {}): Message {
  const {
    amount = '25',
    sender = 'Jordan Example',
    number = '#D-FICTION1',
    note = 'donation',
    status = 'Complete',
    sign = '+',
  } = options;
  const step = (title: string, text: string) =>
    `<tr><td class="timeline-row-headline-title">${title}</td></tr><tr><td class="timeline-row-subheadline-title">${text}</td></tr>`;
  const html = `<html><head><style>td { color: black }</style></head><body>
<div style="display:none">${escape(sender)} paid you $${amount}.</div>
<table><tr><td class="text-standard">${escape(sender)}</td></tr>
<tr><td class="text-subtle profile-description">Today</td></tr>
${note === null ? '' : `<tr><td class="text-subtle profile-description">For ${escape(note).replace(/\n/g, '<br>')}</td></tr>`}
</table><table><tr><td>${sign}$${amount}.00</td></tr></table>
<table><tr><td class="text-standard">Transaction details</td></tr>
${step(status, 'Payment received')}
${step('Payment between', `Recipient: Fictional Owner<br>Sender: ${escape(sender)}`)}
${step('Deposited to', 'Cash balance')}
${step('Transaction number', number)}
</table><p>Cash App is a fictional footer.</p></body></html>`;
  return message(
    'cashapp',
    'Payment received',
    html,
    `You were sent $${amount} by ${sender}. To view your receipt, visit: https://example.com/r`,
  );
}

export interface GoFundMe {
  name?: string;
  amount?: string;
  heading?: string;
  slug?: string;
}

export function gofundme(options: GoFundMe = {}): Message {
  const { name = 'Jordan Example', amount = '$26.00', slug = 'fictional-campaign' } = options;
  const heading = options.heading ?? amount;
  const link = `<p>Your GoFundMe link is <a href="https://links.example.com/click/abc"><strong>https://www.gofundme.com/f/${slug}</strong></a></p>`;
  const html = `<html><body><table><tr><td><h1><span>${heading} donation received</span></h1>
<div><p></p><p>${escape(name)} donated ${amount} to <a href="https://links.example.com/click/def">A Fictional Campaign</a></p></div></td></tr>
<tr><td>${link}</td></tr><tr><td>${link}</td></tr></table></body></html>`;
  return message(
    'gofundme',
    `${name} donated ${amount}`,
    html,
    `${amount}\ndonation received\n( https://links.example.com/click/ghi )`,
  );
}

/** Replaces, or with null removes, the first header of a name. */
export function withHeader(source: Message, name: string, value: string | null): Message {
  const index = source.headers.findIndex((header) => header.name === name);
  const changed = [...source.headers];
  if (value === null) changed.splice(index, 1);
  else changed[index] = { name, value };
  return { ...source, headers: changed };
}

export interface Parsed {
  kind: 'donation' | 'attention';
  reason?: string;
  [key: string]: unknown;
}

export const context = { currency: 'USD', campaignSlug: 'fictional-campaign', recipients: [OWNER] };

/** Loads files from apps-script/ into a context with stand-ins for Google's services. */
export function loadScripts(files: string[], globals: Record<string, unknown> = {}) {
  const sandbox = vm.createContext({ ...globals });
  for (const file of files) {
    vm.runInContext(readFileSync(`apps-script/${file}`, 'utf8'), sandbox, { filename: file });
  }
  return sandbox;
}
