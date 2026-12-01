/**
 * Keeps real payment details out of the public template, the demo and the test
 * fixtures. Failures name the file only, never the value.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Every file that is committed, or would be by `git add`. */
const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  {
    cwd: root,
    encoding: 'utf8',
  },
)
  .split('\0')
  .filter((file) => file && !/\.(woff2|jpe?g|png|webp|avif)$/i.test(file));

const read = (file: string) =>
  existsSync(`${root}${file}`) ? readFileSync(`${root}${file}`, 'utf8') : '';

const BUTTON_ID = /hosted_button_id["']?\s*[:=]\s*["']?([A-Za-z0-9]{6,})/g;
const PLACEHOLDER = /^(FICTIONAL|EXAMPLE)/;
// "yourcashtag" is the example shown to owners.
const CASHTAG = /cash\.app\/(?:\$|%24)([A-Za-z0-9_-]+)/gi;
const EXAMPLE_TAG = /^(FICTIONAL|EXAMPLE|yourcashtag$)/i;

describe('private payment details', () => {
  it('scans the project files', () => {
    expect(files).toContain('site/site.config.json');
    expect(files.some((file) => /^(references|private)\//.test(file))).toBe(false);
  });

  it('uses only obviously fictional PayPal button IDs', () => {
    const offenders = files.filter((file) =>
      [...read(file).matchAll(BUTTON_ID)].some((match) => !PLACEHOLDER.test(match[1] ?? '')),
    );
    expect(offenders).toEqual([]);
  });

  it('uses only obviously fictional Cash App links', () => {
    const offenders = files.filter((file) =>
      [...read(file).matchAll(CASHTAG)].some((match) => !EXAMPLE_TAG.test(match[1] ?? '')),
    );
    expect(offenders).toEqual([]);
  });

  it('holds no real totals address or spreadsheet', () => {
    // An owner's script and spreadsheet identifiers belong in no public file.
    const identifiers =
      /(?:script\.google\.com\/[^\s"'`<>)]*?\/s\/|docs\.google\.com\/spreadsheets\/d\/)([A-Za-z0-9_-]{4,})/g;
    const offenders = files.filter((file) =>
      [...read(file).matchAll(identifiers)].some((match) => !PLACEHOLDER.test(match[1] ?? '')),
    );
    expect(offenders).toEqual([]);
  });

  it('holds no real analytics identifier', () => {
    // Tag Manager containers and Analytics measurement IDs.
    const identifiers = /\b(?:GTM-([A-Z0-9]{5,12})|G-([A-Z0-9]{8,12}))\b/g;
    const offenders = files.filter((file) =>
      [...read(file).matchAll(identifiers)].some(
        // A run of "X" is the example shown to owners.
        (match) => !/^(FICTIONAL|EXAMPLE|X+$)/.test(match[1] ?? match[2] ?? ''),
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('keeps the sample site in demo mode with no donation URL', () => {
    const config = JSON.parse(read('site/site.config.json')) as {
      payment?: {
        method?: string;
        cashapp?: unknown;
        paypal?: { environment?: string; donationUrl?: string };
      };
    };
    expect(config.payment?.method ?? 'paypal').toBe('paypal');
    expect(config.payment?.cashapp).toBeUndefined();
    expect(config.payment?.paypal?.environment).toBe('demo');
    expect(config.payment?.paypal?.donationUrl).toBeUndefined();
    // The demonstration takes nothing and reads nobody's records.
    expect((config as { mode?: string }).mode ?? 'basic').toBe('basic');
    expect((config as { tracking?: unknown }).tracking).toBeUndefined();
    expect((config as { analytics?: unknown }).analytics).toBeUndefined();
  });

  // Only possible where the private reference files exist.
  const sample = `${root}references/paypal-sdk-example.html`;
  it.skipIf(!existsSync(sample))('contains nothing from the private PayPal sample', () => {
    const ids = [...readFileSync(sample, 'utf8').matchAll(BUTTON_ID)].map(
      (match) => match[1] ?? '',
    );
    expect(ids.length, 'an ID was found to compare with').toBeGreaterThan(0);
    expect(files.filter((file) => ids.some((id) => read(file).includes(id)))).toEqual([]);
  });
});
