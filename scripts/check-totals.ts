/**
 * Checks your own totals address from outside, as any visitor could:
 *
 *   npm run check:totals -- <the address ending in /exec>
 *
 * It asks for the totals, tries to get something more, and tries to change
 * something. Only your address is contacted. Nothing is saved, and donor names
 * are counted, not printed.
 */
import { isDeepStrictEqual } from 'node:util';
import { readSummary } from '../src/core/live.ts';

const address = process.argv[2] ?? '';
if (!/^(https:\/\/script\.google\.com\/|http:\/\/localhost[:/])[^?#]*\/exec$/.test(address)) {
  console.error('Give your totals address: it starts https://script.google.com/ and ends /exec.');
  process.exit(1);
}

let failed = false;
function check(name: string, ok: boolean, detail = '') {
  failed ||= !ok;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `\n      ${detail}` : ''}`);
}

async function ask(url: string, init?: RequestInit) {
  const started = Date.now();
  const response = await fetch(url, {
    ...init,
    headers: { origin: 'https://visitor.example.org', ...init?.headers },
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // A page from Google, not data.
  }
  return { response, text, body, ms: Date.now() - started };
}

const FIELDS = ['currency', 'donationCount', 'mayBeDelayed', 'raisedMinor', 'recent', 'updatedAt'];
const DONATION = ['amountMinor', 'date', 'name'];
const keys = (value: unknown) => Object.keys((value ?? {}) as object).sort();

const first = await ask(address);
const data = first.body as { currency?: unknown; recent?: unknown[] } | null;
const summary = readSummary(data, String(data?.currency));
check(
  'Visitors can read it without signing in',
  first.response.ok && summary !== null,
  summary
    ? `Answered in ${(first.ms / 1000).toFixed(1)}s.`
    : `Status ${String(first.response.status)}, answer begins: ${first.text.slice(0, 100)}`,
);
check(
  'A page on another website may read it',
  first.response.headers.get('access-control-allow-origin') === '*',
);

if (summary) {
  check(
    'It sends only the expected fields',
    isDeepStrictEqual(keys(data), FIELDS),
    keys(data).join(', '),
  );
  check(
    'Each recent donation has only a name, amount and date',
    (data?.recent ?? []).every((donation) => isDeepStrictEqual(keys(donation), DONATION)),
  );
  check('It holds no email address', !/[\w.+-]+@[\w-]+\.\w+/.test(first.text));
  const named = summary.recent.filter((donation) => donation.name !== null).length;
  console.log(
    `INFO  ${String(summary.recent.length)} recent donation(s), ${String(named)} with a name; number of donations ${summary.donationCount === null ? 'not sent' : 'sent'}.`,
  );
  console.log(
    `INFO  Last updated ${summary.updatedAt ?? 'never'}${summary.mayBeDelayed ? ', marked as possibly delayed' : ''}.`,
  );

  const probes = '?sheet=Donations&action=runImport&id=1&range=A1:Z999&callback=steal&fields=*';
  const second = await ask(address + probes);
  check('Asking for more gets the same answer', isDeepStrictEqual(second.body, first.body));

  const posted = await ask(address, {
    method: 'POST',
    body: '{"action":"change"}',
    headers: { 'content-type': 'text/plain' },
  });
  check(
    'Sending it something changes nothing',
    posted.body === null || isDeepStrictEqual(posted.body, first.body),
  );
  const after = await ask(address);
  check('The totals are the same afterwards', isDeepStrictEqual(after.body, first.body));
}

console.log(failed ? '\nSomething needs attention.' : '\nEvery check passed.');
process.exitCode = failed ? 1 : 0;
