import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  cashAppLink,
  contactAddress,
  getSetting,
  readConfigFile,
  reviewConfig,
  secretSettings,
  setSetting,
  webAddress,
  writeConfigFile,
  type RawConfig,
} from '../../src/core/config/edit.ts';
import { ConfigError, parseConfigText } from '../../src/core/config/load.ts';

/** A fictional file with settings the setup tool does not show. */
const existing = () => ({
  site: { url: 'https://example.org/', futureSite: 'kept' },
  page: { type: 'fundraiser', title: 'Fictional fundraiser' },
  recipient: { name: 'Alex Rivera', avatar: { src: 'photos/a.jpg', alt: '' } },
  photos: [{ src: 'photos/b.jpg', alt: 'B', focal: [0.5, 0.2] }],
  goal: { amount: '1000' },
  manual: { raised: '10', recentDonations: [{ amount: '10' }] },
  payment: { paypal: { environment: 'demo', buttonLabel: 'Give' }, other: { a: 1 } },
  links: { social: [{ label: 'News', url: 'https://example.org/' }] },
  somethingNew: { nested: [1, 'two', null, true] },
});

describe('editing a configuration', () => {
  it('writes only the setting being changed', () => {
    const original = existing();
    const edited = setSetting(original, 'recipient.name', 'Sam Okafor');
    expect(edited).toEqual({
      ...existing(),
      recipient: { name: 'Sam Okafor', avatar: { src: 'photos/a.jpg', alt: '' } },
    });
    expect(original, 'the input is not changed').toEqual(existing());
    expect(Object.keys(edited)).toEqual(Object.keys(existing()));
  });

  it('survives a round trip with unknown settings intact', () => {
    const file = writeConfigFile(existing());
    expect(writeConfigFile(readConfigFile(`﻿${file}`))).toBe(file);
    const changed = setSetting(readConfigFile(file), 'appearance.palette', 'navy');
    expect(JSON.parse(writeConfigFile(changed))).toEqual({
      ...existing(),
      appearance: { palette: 'navy' },
    });
    expect(parseConfigText(writeConfigFile(changed)).config.appearance.palette).toBe('navy');
  });

  it('creates sections as needed and removes the ones it empties', () => {
    let config: RawConfig = {};
    config = setSetting(config, 'appearance.colorOverrides.light.accent', '#102030');
    expect(getSetting(config, 'appearance.colorOverrides.light.accent')).toBe('#102030');
    config = setSetting(config, 'appearance.colorOverrides.light.accent', undefined);
    expect(config).toEqual({});
  });

  it('keeps neighbouring settings when one is removed', () => {
    const edited = setSetting(existing(), 'payment.paypal.environment', undefined);
    expect(edited['payment']).toEqual({ paypal: { buttonLabel: 'Give' }, other: { a: 1 } });
  });

  it('keeps false and zero', () => {
    expect(setSetting({}, 'sections.share', false)).toEqual({ sections: { share: false } });
    expect(setSetting({}, 'manual.donationCount', 0)).toEqual({ manual: { donationCount: 0 } });
  });

  it.each(['{ nope', '[1]', '"text"', 'null'])('explains why %s cannot be imported', (source) => {
    expect(() => readConfigFile(source)).toThrow(ConfigError);
  });
});

describe('reviewing a configuration', () => {
  it('names every required setting of an empty form', () => {
    const { errors } = reviewConfig({});
    expect(errors.map((error) => error.path)).toEqual([
      'page.title',
      'recipient.name',
      'payment.paypal.donationUrl',
    ]);
    for (const error of errors) expect(error.message).toMatch(/^Required\./);
  });

  it('accepts the smallest live configuration the form can produce', () => {
    let config: RawConfig = {};
    for (const [path, value] of [
      ['recipient.name', 'Alex Rivera'],
      ['page.title', 'Fictional page'],
      ['site.url', 'https://example.org/'],
      ['payment.paypal.donationUrl', 'https://www.paypal.com/donate/?hosted_button_id=FICTIONAL01'],
    ] as const) {
      config = setSetting(config, path, value);
    }
    const { errors, warnings } = reviewConfig(config);
    expect(errors).toEqual([]);
    expect(warnings).toEqual(['Add links.contact so that donors have a way to reach you.']);
  });

  it('lists unused settings as warnings, not errors', () => {
    const review = reviewConfig(existing());
    expect(review.errors).toEqual([]);
    expect(review.warnings).toContain('Unknown setting "somethingNew" is not used.');
    expect(review.warnings).toContain('Unknown setting "photos[0].focal" is not used.');
  });

  it('refuses anything that looks like a secret', () => {
    const config = {
      ...existing(),
      payment: { paypal: { environment: 'demo', clientSecret: 'x' } },
      tracking: { importToken: 'y' },
      list: [{ api_key: 'z' }],
    };
    expect(secretSettings(config)).toEqual([
      'payment.paypal.clientSecret',
      'tracking.importToken',
      'list.0.api_key',
    ]);
    expect(reviewConfig(config).errors).toHaveLength(3);
    expect(secretSettings(existing())).toEqual([]);
  });
});

describe('addresses typed by a beginner', () => {
  it.each([
    ['you@example.org', 'mailto:you@example.org'],
    ['  first.last+gifts@mail.example.org ', 'mailto:first.last+gifts@mail.example.org'],
    ['www.example.org/contact', 'https://www.example.org/contact'],
    ['example.org', 'https://example.org'],
    ['mailto:you@example.org', 'mailto:you@example.org'],
    ['https://example.org/c', 'https://example.org/c'],
  ])('completes the contact link %s', (input, link) => {
    expect(contactAddress(input)).toBe(link);
    const config = { ...existing(), links: { contact: contactAddress(input) } };
    expect(reviewConfig(config).errors).toEqual([]);
  });

  it.each([
    'javascript:alert(1)',
    'http://example.org/',
    'two words.org',
    '@example',
    'you@example.org?subject=x',
    'example',
    '',
  ])('leaves "%s" for validation to report or ignore', (input) => {
    expect(contactAddress(input)).toBe(input);
  });

  it('does not turn an email address into a web address', () => {
    expect(webAddress('you@example.org')).toBe('you@example.org');
    expect(webAddress('example.org/news?a=1#b')).toBe('https://example.org/news?a=1#b');
  });
});

describe('a Cash App name typed by a beginner', () => {
  it.each([
    '$FICTIONALTAG',
    ' cash.app/$FICTIONALTAG ',
    'www.cash.app/$FICTIONALTAG/',
    'http://cash.app/$FICTIONALTAG',
    'https://cash.app/$FICTIONALTAG',
  ])('turns "%s" into the link', (input) => {
    expect(cashAppLink(input)).toBe('https://cash.app/$FICTIONALTAG');
  });

  // Guessing could send money to someone else.
  it.each([
    'FICTIONALTAG',
    'https://example.org/$FICTIONALTAG',
    'https://cash.app/$FICTIONALTAG?x=1',
    'two $words',
    '',
  ])('leaves "%s" as typed', (input) => {
    expect(cashAppLink(input)).toBe(input);
  });
});

describe('the setup tool stays local', () => {
  const refused = (...args: string[]) => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    try {
      execFileSync(
        process.execPath,
        ['node_modules/astro/bin/astro.mjs', ...args, '--config', 'astro.setup.config.ts'],
        {
          cwd: root,
          stdio: 'pipe',
          timeout: 30_000,
          env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
        },
      );
    } catch (error) {
      const failure = error as { stdout: Buffer; stderr: Buffer };
      return `${String(failure.stdout)}${String(failure.stderr)}`;
    }
    return '';
  };

  it('refuses to be built', () => {
    expect(refused('build')).toContain('only runs on your own computer');
  }, 60_000);

  it('refuses to listen on the network', () => {
    expect(refused('dev', '--ignore-lock', '--port', '4498', '--host')).toContain(
      'only listens on this computer',
    );
  }, 60_000);
});
