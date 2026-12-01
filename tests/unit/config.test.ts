import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig, parseConfigText } from '../../src/core/config/load.ts';
import { exampleConfig } from './helpers.ts';

function problems(input: unknown): string[] {
  try {
    parseConfig(input);
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  return [];
}

describe('defaults', () => {
  it('needs only a site address, title, recipient and donation URL', () => {
    const { config, warnings } = parseConfig({
      site: { url: 'https://example.org/' },
      page: { title: 'Support my work' },
      recipient: { name: 'Alex Rivera' },
      payment: { paypal: { donationUrl: 'https://www.paypal.com/donate/' } },
      links: { contact: 'mailto:hello@example.org' },
    });
    expect(warnings).toEqual([]);
    expect(config).toMatchObject({
      mode: 'basic',
      site: { language: 'en', locale: 'en-US', currency: 'USD' },
      page: { type: 'general' },
      photos: [],
      manual: { recentDonations: [] },
      payment: { method: 'paypal', paypal: { environment: 'production' } },
      sections: { share: true, recognition: false, attribution: false, recentCount: 5 },
      appearance: {
        palette: 'botanical',
        typography: 'newsreader-jakarta',
        theme: 'system',
        themeToggle: true,
      },
      links: { social: [] },
      seo: { noindex: false },
    });
  });
});

describe('validation errors', () => {
  it('names every setting that is wrong', () => {
    const found = problems({
      site: { url: 'ftp://example.org', currency: 'XYZ1', locale: '??' },
      page: { title: '' },
      recipient: {},
    });
    for (const path of [
      'site.url',
      'site.currency',
      'site.locale',
      'page.title',
      'recipient.name',
    ]) {
      expect(
        found.some((problem) => problem.startsWith(`${path}:`)),
        path,
      ).toBe(true);
    }
  });

  it('explains unfinished and mistyped entries in plain words', () => {
    const found = problems(
      exampleConfig({
        manual: { raised: 5, donationCount: 1.5, recentDonations: [{}] },
        sections: { recentCount: 0 },
        links: { social: [{}] },
      }),
    );
    expect(found).toEqual(
      expect.arrayContaining([
        'manual.raised: Must be text.',
        'manual.donationCount: Must be a whole number, 0 or more.',
        'manual.recentDonations[0].amount: Required.',
        'sections.recentCount: Must be a whole number from 1 to 20.',
        'links.social[0].label: Required.',
        'links.social[0].url: Required.',
      ]),
    );
    expect(found.join(' ')).not.toContain('Invalid input');
  });

  it('checks amounts against the currency', () => {
    expect(problems(exampleConfig({ goal: { amount: '1,000' } }))[0]).toMatch(/^goal\.amount:/);
    expect(problems(exampleConfig({ goal: { amount: '0' } }))[0]).toMatch(/greater than zero/);
    expect(problems(exampleConfig({ manual: { raised: '1.001' } }))[0]).toMatch(/^manual\.raised:/);
    expect(
      problems(exampleConfig({ manual: { recentDonations: [{ amount: 'ten' }] } }))[0],
    ).toMatch(/^manual\.recentDonations\[0\]\.amount:/);
    expect(problems(exampleConfig({ goal: { amount: 1000 } }))[0]).toMatch(/^goal\.amount:/);
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,hi',
    'http://example.org',
    'https://user:secret@example.org',
    '//example.org',
  ])('rejects the link %s', (url) => {
    expect(problems(exampleConfig({ links: { contact: url } }))).toHaveLength(1);
    expect(problems(exampleConfig({ links: { social: [{ label: 'x', url }] } }))).toHaveLength(1);
  });

  it('allows https and mailto contact links, and a loopback site address', () => {
    expect(problems(exampleConfig({ links: { contact: 'mailto:a@example.org' } }))).toEqual([]);
    expect(problems(exampleConfig({ site: { url: 'http://localhost:4321/' } }))).toEqual([]);
  });

  it('rejects a site address with a query or fragment', () => {
    expect(problems(exampleConfig({ site: { url: 'https://example.org/?a=1' } }))).toHaveLength(1);
  });

  it.each([
    '../secret.jpg',
    '/etc/photo.jpg',
    'C:/photo.jpg',
    'photos\\a.jpg',
    'photos/../a.jpg',
    'https://example.org/a.jpg',
    'photos/a.svg',
    '.hidden/a.jpg',
  ])('rejects the photo path %s', (src) => {
    expect(problems(exampleConfig({ photos: [{ src, alt: 'x' }] }))).toHaveLength(1);
  });

  it('requires alternative text for photos', () => {
    expect(problems(exampleConfig({ photos: [{ src: 'photos/a.jpg', alt: ' ' }] }))[0]).toMatch(
      /^photos\[0\]\.alt:/,
    );
  });

  it('requires a totals address when tracking is on', () => {
    expect(problems(exampleConfig({ mode: 'tracked' }))[0]).toMatch(/^tracking\.totalsUrl: Requ/);
  });

  it.each([
    'https://script.google.com/macros/s/FICTIONAL-id_1/exec',
    'https://script.google.com/a/macros/example.org/s/FICTIONAL-id/exec',
    'http://localhost:4408/totals.json',
  ])('accepts the totals address %s', (totalsUrl) => {
    expect(problems(exampleConfig({ mode: 'tracked', tracking: { totalsUrl } }))).toEqual([]);
  });

  it.each([
    'https://script.google.com/macros/s/FICTIONAL-id/dev',
    'https://script.google.com/macros/s/FICTIONAL-id/exec?sheet=1',
    'http://script.google.com/macros/s/FICTIONAL-id/exec',
    'https://script.google.com.example.org/macros/s/FICTIONAL-id/exec',
    'https://example.org/macros/s/FICTIONAL-id/exec',
    'https://docs.google.com/spreadsheets/d/FICTIONAL/edit',
    'FICTIONAL-id',
  ])('refuses the totals address %s', (totalsUrl) => {
    expect(problems(exampleConfig({ tracking: { totalsUrl } }))).toHaveLength(1);
  });

  it('has no analytics unless a Tag Manager container is named', () => {
    expect(parseConfig(exampleConfig()).config.analytics).toBeUndefined();
    const analytics = { googleTagManagerId: ' GTM-EXAMPLE1 ' };
    expect(parseConfig(exampleConfig({ analytics })).config.analytics).toEqual({
      googleTagManagerId: 'GTM-EXAMPLE1',
    });
  });

  it.each([
    'G-EXAMPLE123',
    'gtm-example1',
    'GTM-',
    "GTM-EXAMPLE1');alert(1)//",
    'https://www.googletagmanager.com/gtm.js?id=GTM-EXAMPLE1',
  ])('refuses the container ID %s', (googleTagManagerId) => {
    expect(problems(exampleConfig({ analytics: { googleTagManagerId } }))).toEqual([
      expect.stringMatching(/^analytics\.googleTagManagerId: Must be your Google Tag Manager/),
    ]);
  });

  it('rejects unknown color tokens and malformed colors', () => {
    const appearance = (light: Record<string, string>) =>
      problems(exampleConfig({ appearance: { colorOverrides: { light } } }));
    expect(appearance({ sparkle: '#000000' })).not.toEqual([]);
    expect(appearance({ accent: 'red' })).not.toEqual([]);
    expect(appearance({ accent: '#112233' })).toEqual([]);
  });

  it('does not require a website address, and says how to add one', () => {
    for (const site of [undefined, {}, { name: 'Garden' }]) {
      const { config, warnings } = parseConfig(exampleConfig({ site }));
      expect(config.site.url).toBeUndefined();
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/site\.url is not set yet/);
      expect(warnings[0]).toMatch(/npm run setup/);
      expect(warnings[0]).toMatch(/site\.config\.json/);
    }
    expect(problems(exampleConfig({ site: { url: '' } }))).toHaveLength(1);
  });

  it('reports invalid JSON clearly and accepts a byte order mark', () => {
    expect(() => parseConfigText('{ nope')).toThrow(/not valid JSON/);
    expect(parseConfigText(`\uFEFF${JSON.stringify(exampleConfig())}`).config.mode).toBe('basic');
  });
});

describe('PayPal donation URL', () => {
  const paypal = (donationUrl: string, environment = 'production') =>
    problems(exampleConfig({ payment: { paypal: { donationUrl, environment } } }));

  it('accepts PayPal hosts for the environment and keeps the URL unchanged', () => {
    const url = 'https://www.paypal.com/donate/?hosted_button_id=EXAMPLE';
    expect(paypal(url)).toEqual([]);
    const { config } = parseConfig(exampleConfig({ payment: { paypal: { donationUrl: url } } }));
    expect(config.payment.paypal.donationUrl).toBe(url);
    expect(paypal('https://www.sandbox.paypal.com/donate/', 'sandbox')).toEqual([]);
  });

  it.each([
    'http://www.paypal.com/donate/',
    'https://www.paypal.com.example.org/donate/',
    'https://paypa1.com/donate/',
    'https://evil.example/?https://www.paypal.com',
    'https://www.paypal.com@evil.example/',
    'https://www.paypal.com:8443/donate/',
    'https://www.sandbox.paypal.com/donate/',
    'javascript:alert(1)',
  ])('rejects %s in production', (url) => {
    expect(paypal(url)).toHaveLength(1);
  });

  it('is required unless the page is a demonstration', () => {
    for (const environment of ['production', 'sandbox']) {
      const found = problems(exampleConfig({ payment: { paypal: { environment } } }));
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(/^payment\.paypal\.donationUrl: Required\./);
    }
    expect(problems(exampleConfig({ payment: undefined }))).toHaveLength(1);
    expect(problems(exampleConfig({ payment: { paypal: { environment: 'demo' } } }))).toEqual([]);
  });

  it.each([
    ' https://www.paypal.com/donate/',
    'https://www.paypal.com/donate/ ',
    'https://www.paypal.com/do nate/',
    'https://www.paypal.com/donate/\n',
  ])('is used exactly as written, so rejects %j', (url) => {
    expect(paypal(url)).toHaveLength(1);
  });

  it('warns about demo, sandbox and a missing contact link', () => {
    const warnings = (donationUrl: string, environment: string) =>
      parseConfig(
        exampleConfig({ payment: { paypal: { donationUrl, environment } } }),
      ).warnings.join(' ');
    expect(warnings('https://www.paypal.com/donate/', 'demo')).toMatch(/not used while/);
    expect(warnings('https://www.sandbox.paypal.com/donate/', 'sandbox')).toMatch(/not real/);
    expect(warnings('https://www.paypal.com/donate/', 'production')).toMatch(/links\.contact/);
  });

  it('rejects a live URL in the sandbox environment', () => {
    expect(paypal('https://www.paypal.com/donate/', 'sandbox')).toHaveLength(1);
  });
});

describe('warnings', () => {
  it('lists settings it does not use', () => {
    const { warnings } = parseConfig(
      exampleConfig({ extra: true, sections: { shar: false }, $schema: './schema.json' }),
    );
    expect(warnings.sort()).toEqual([
      'Unknown setting "extra" is not used.',
      'Unknown setting "sections.shar" is not used.',
    ]);
  });

  it('explains settings that have no effect', () => {
    const general = parseConfig(exampleConfig({ page: { type: 'general', title: 'x' } }));
    expect(general.warnings.join()).toMatch(/goal is ignored/);
    const hidden = parseConfig(
      exampleConfig({ manual: { recentDonations: [{ name: 'Sam', amount: '5' }] } }),
    );
    expect(hidden.warnings.join()).toMatch(/recognition is off/);
  });

  it('warns when color overrides fail contrast', () => {
    const { warnings } = parseConfig(
      exampleConfig({ appearance: { colorOverrides: { light: { accent: '#EEEEEE' } } } }),
    );
    expect(warnings.some((warning) => warning.startsWith('Low contrast in light theme'))).toBe(
      true,
    );
    expect(warnings.some((warning) => warning.includes('dark theme'))).toBe(false);
  });
});

describe('the way to pay', () => {
  const link = 'https://cash.app/$FICTIONALTAG';
  const cash = (cashapp: object, paypal?: object) =>
    exampleConfig({ payment: { method: 'cashapp', cashapp, ...(paypal ? { paypal } : {}) } });

  it('is PayPal unless the owner chooses otherwise', () => {
    expect(parseConfig(exampleConfig()).config.payment.method).toBe('paypal');
  });

  it('is PayPal, Cash App or both, never nothing', () => {
    for (const method of ['venmo', '', [], null]) {
      expect(problems(exampleConfig({ payment: { method } }))[0]).toMatch(/^payment\.method:/);
    }
  });

  it('needs only the settings of the chosen one', () => {
    expect(problems(cash({ url: link }))).toEqual([]);
    expect(problems(cash({ url: link }, { donationUrl: 'not an address' }))).toEqual([]);
    expect(
      problems(
        exampleConfig({
          payment: { paypal: { environment: 'demo' }, cashapp: { url: 'not an address' } },
        }),
      ),
    ).toEqual([]);
    expect(problems(cash({}))).toEqual([
      'payment.cashapp.url: Required. Add your Cash App $Cashtag, or choose PayPal only.',
    ]);
  });

  it.each([
    'http://cash.app/$FICTIONALTAG',
    'https://cash.app.example.org/$FICTIONALTAG',
    'https://example.org/$FICTIONALTAG',
    'https://cash.app/FICTIONALTAG',
    'https://cash.app/$',
    ['https://cash.app/', '12345'].join('$'),
    'https://cash.app/$FICTIONALTAGTHATISTOOLONG',
    'https://cash.app/$FICTIONALTAG/25',
    'https://cash.app/$FICTIONALTAG?x=1',
    ' https://cash.app/$FICTIONALTAG',
    'javascript:alert(1)',
  ])('refuses "%s" as a Cash App link', (url) => {
    expect(problems(cash({ url }))[0]).toMatch(/^payment\.cashapp\.url: Must be/);
  });

  it('checks both addresses when both are offered', () => {
    const both = (paypal: object, cashapp: object) =>
      problems(exampleConfig({ payment: { method: 'both', paypal, cashapp } }));
    const donationUrl = 'https://www.paypal.com/donate/';
    expect(both({ donationUrl }, { url: link })).toEqual([]);
    expect(both({}, {}).map((problem) => problem.split(':')[0])).toEqual([
      'payment.cashapp.url',
      'payment.paypal.donationUrl',
    ]);
    expect(both({ donationUrl: 'https://example.org/' }, { url: link })).toHaveLength(1);
    // A demonstration offers nothing, so nothing is checked.
    expect(both({ environment: 'demo' }, { url: 'not an address' })).toEqual([]);
  });

  it('explains what two buttons change', () => {
    const warnings = (paypal: object, cashapp: object = {}) =>
      parseConfig(
        exampleConfig({
          payment: { method: 'both', paypal, cashapp: { url: link, ...cashapp } },
        }),
      ).warnings.join(' ');
    expect(warnings({ environment: 'demo' })).toContain('no payment buttons at all');
    expect(
      warnings({ donationUrl: 'https://www.sandbox.paypal.com/donate/', environment: 'sandbox' }),
    ).toContain('Cash App payments are');
    expect(
      warnings({ donationUrl: 'https://www.paypal.com/donate/' }, { buttonLabel: 'Give' }),
    ).toContain('"Donate with Cash App" is shown');
  });

  it('says typed figures are not used by a tracked page', () => {
    const tracking = { totalsUrl: 'https://script.google.com/macros/s/FICTIONAL-id/exec' };
    const { warnings } = parseConfig(
      exampleConfig({ mode: 'tracked', tracking, manual: { raised: '10' } }),
    );
    expect(warnings.join(' ')).toContain('not shown while automatic tracking is enabled');
  });

  it('warns when the page is not in US dollars or has no contact', () => {
    const { warnings } = parseConfig({
      ...cash({ url: link }),
      site: { url: 'https://example.org/', currency: 'EUR' },
    });
    expect(warnings.join(' ')).toContain('Cash App payments are in US dollars');
    expect(warnings.join(' ')).toContain('Add links.contact');
    expect(warnings.join(' ')).not.toContain('PayPal environment');
  });
});
