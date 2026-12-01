import { z } from 'zod';
import { PALETTE_IDS, TOKENS } from '../appearance/palettes.ts';
import { TYPOGRAPHY_IDS } from '../appearance/typography.ts';
import { TITLE_SIZE_IDS } from '../appearance/title.ts';
import { calculate } from '../donations.ts';
import { isCurrencyCode, MAX_MINOR, parseAmount } from '../money.ts';
import { cleanName } from '../text.ts';

export const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isWebUrl(value: string): boolean {
  const url = parseUrl(value);
  if (!url || url.username || url.password) return false;
  return (
    url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname))
  );
}

const string = () =>
  z.string({ error: (issue) => (issue.input === undefined ? 'Required.' : 'Must be text.') });
const text = (max: number) =>
  string()
    .trim()
    .min(1, 'Must not be empty.')
    .max(max, `Must be ${String(max)} characters or fewer.`);
const webUrl = string().refine(isWebUrl, 'Must be a full https:// address.');

const siteUrl = webUrl.refine((value) => {
  const url = parseUrl(value);
  return !url || (!url.search && !url.hash);
}, 'Must not include a query string or fragment.');

const contactUrl = z
  .string()
  .refine(
    (value) => isWebUrl(value) || /^mailto:[^\s@?]+@[^\s@?]+$/.test(value),
    'Must be an https:// address or a mailto: address.',
  );

function relativeFile(extensions: string[]) {
  const pattern = new RegExp(
    `^[^\\\\/:?#*]+(?:/[^\\\\/:?#*]+)*\\.(?:${extensions.join('|')})$`,
    'i',
  );
  return z
    .string()
    .refine(
      (value) => pattern.test(value) && !value.split('/').some((part) => part.startsWith('.')),
      `Must be a relative path using forward slashes and ending in ${extensions.join(', ')}.`,
    );
}

const photoPath = relativeFile(['jpg', 'jpeg', 'png', 'webp', 'avif']);

const date = z.iso.date('Must be a date written as YYYY-MM-DD.');

const wholeNumber = (least: number, most: number, message: string) =>
  z.int(message).min(least, message).max(most, message);

const language = z.string().refine((value) => {
  try {
    return Intl.getCanonicalLocales(value).length === 1;
  } catch {
    return false;
  }
}, 'Must be a language tag such as "en" or "en-GB".');

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Must be a color written as #RRGGBB.');
const overrides = z.partialRecord(z.enum(TOKENS), color).default({});

const publicName = z
  .string()
  .transform(cleanName)
  .pipe(z.string().min(1, 'Must not be empty.').max(60));

const count = () => wholeNumber(0, Number.MAX_SAFE_INTEGER, 'Must be a whole number, 0 or more.');

/** Checked even while other settings are wrong, so all problems show together. */
const whenObject = {
  when: ({ value }: { value: unknown }) => typeof value === 'object' && value !== null,
};

const donationRecord = z
  .object({
    amount: string(),
    date: date.optional(),
    name: publicName.optional(),
    inOpeningBalance: z.boolean().optional(),
  })
  .refine((record) => record.inOpeningBalance === true || record.date !== undefined, {
    path: ['date'],
    message: 'Required for a donation that adds to the total.',
    ...whenObject,
  });

/**
 * Donations from which the totals are worked out. It takes the place of
 * "manual", where the totals are typed.
 */
const donations = z
  .object({
    openingBalance: z
      .object({
        amount: string().optional(),
        count: count().optional(),
        date: z.iso.date({
          error: (issue) =>
            issue.input === undefined ? 'Required.' : 'Must be a date written as YYYY-MM-DD.',
        }),
      })
      .optional(),
    records: z.array(donationRecord).default([]),
  })
  .superRefine((value, ctx) => {
    if (value.openingBalance) return;
    value.records.forEach((record, index) => {
      if (record.inOpeningBalance !== true) return;
      ctx.addIssue({
        code: 'custom',
        path: ['records', index, 'inOpeningBalance'],
        message: 'There is no opening balance to include it. Add one, or untick this.',
      });
    });
  });

const APPS_SCRIPT_PATH =
  /^\/(?:a\/(?:macros\/)?[A-Za-z0-9.-]+\/)?(?:macros\/)?s\/[A-Za-z0-9_-]+\/exec$/;

/**
 * An Apps Script web app's address. An address on this computer is accepted for
 * testing.
 */
function isTotalsUrl(value: string): boolean {
  const url = parseUrl(value);
  if (!url || !isWebUrl(value) || url.search || url.hash) return false;
  if (LOOPBACK_HOSTS.includes(url.hostname)) return true;
  return (
    url.protocol === 'https:' &&
    url.hostname === 'script.google.com' &&
    url.port === '' &&
    APPS_SCRIPT_PATH.test(url.pathname)
  );
}

export const PAYPAL_HOSTS = {
  production: ['www.paypal.com', 'paypal.com'],
  sandbox: ['www.sandbox.paypal.com', 'sandbox.paypal.com'],
} as const;

/** Left out, the page chooses the wording. */
const buttonLabel = () => text(60).optional();

const paypal = z.object({
  donationUrl: string().optional(),
  buttonLabel: buttonLabel(),
  environment: z.enum(['production', 'sandbox', 'demo']).default('production'),
});

const cashapp = z.object({ url: string().optional(), buttonLabel: buttonLabel() });

/** A Cash App link is the address of a $Cashtag, which has at least one letter. */
export const CASH_APP_LINK =
  /^https:\/\/cash\.app\/\$(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{1,20}$/;

/** The ways to pay that each choice offers, the main one first. */
export const PAYMENT_METHODS = {
  paypal: ['paypal'],
  cashapp: ['cashapp'],
  both: ['paypal', 'cashapp'],
} as const;
export type Provider = 'paypal' | 'cashapp';

/** A demonstration takes no donations at all. It is chosen in the PayPal settings. */
export function isDemonstration(payment: {
  method: keyof typeof PAYMENT_METHODS;
  paypal: { environment: string };
}): boolean {
  return payment.method !== 'cashapp' && payment.paypal.environment === 'demo';
}

/**
 * The page offers PayPal, Cash App or both. Only what it offers is checked, so
 * details kept for the other never stop a build.
 */
const payment = z
  .object({
    method: z.enum(['paypal', 'cashapp', 'both']).default('paypal'),
    paypal: paypal.prefault({}),
    cashapp: cashapp.prefault({}),
  })
  .superRefine((value, ctx) => {
    const problem = (path: [string, string], message: string) => {
      ctx.addIssue({ code: 'custom', path, message });
    };
    if (isDemonstration(value)) return;
    const offered: readonly Provider[] = PAYMENT_METHODS[value.method];

    if (offered.includes('cashapp')) {
      const { url } = value.cashapp;
      if (url === undefined) {
        problem(['cashapp', 'url'], 'Required. Add your Cash App $Cashtag, or choose PayPal only.');
      } else if (!CASH_APP_LINK.test(url)) {
        problem(
          ['cashapp', 'url'],
          'Must be https://cash.app/ followed by your $Cashtag, with nothing after it.',
        );
      }
    }
    if (!offered.includes('paypal')) return;

    const { donationUrl, environment } = value.paypal;
    if (environment === 'demo') return;
    if (donationUrl === undefined) {
      problem(
        ['paypal', 'donationUrl'],
        'Required. Add your PayPal donation URL, or set the PayPal environment to "demo" for a website that accepts no payments.',
      );
      return;
    }
    // The URL is published exactly as written, so it must be clean as written.
    const url = /[\s\p{Cc}]/u.test(donationUrl) ? null : parseUrl(donationUrl);
    const hosts: readonly string[] = PAYPAL_HOSTS[environment];
    if (
      !url ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !hosts.includes(url.hostname)
    ) {
      problem(
        ['paypal', 'donationUrl'],
        `Must be an https:// address on ${hosts.join(' or ')} for the ${environment} environment.`,
      );
    }
  });

export const configSchema = z
  .object({
    mode: z.enum(['basic', 'tracked']).default('basic'),
    site: z
      .object({
        // Optional until the owner has an address; see the warning in load.ts.
        url: siteUrl.optional(),
        name: text(100).optional(),
        language: language.default('en'),
        locale: language.default('en-US'),
        currency: z
          .string()
          .refine(isCurrencyCode, 'Must be an ISO 4217 currency code such as "USD".')
          .default('USD'),
      })
      .prefault({} as never),
    page: z
      .object({
        type: z.enum(['fundraiser', 'general']).default('general'),
        title: text(200),
      })
      .prefault({} as never),
    recipient: z
      .object({
        name: text(100),
        avatar: z.object({ src: photoPath, alt: z.string().max(300).default('') }).optional(),
      })
      .prefault({} as never),
    photos: z
      .array(z.object({ src: photoPath, alt: text(300) }))
      .max(12)
      .default([]),
    goal: z.object({ amount: string(), showRemaining: z.boolean().default(true) }).optional(),
    manual: z
      .object({
        raised: string().optional(),
        donationCount: count().optional(),
        asOf: date.optional(),
        recentDonations: z
          .array(z.object({ name: publicName.optional(), amount: string(), date: date.optional() }))
          .default([]),
      })
      .prefault({}),
    donations: donations.optional(),
    payment: payment.prefault({}),
    sections: z
      .object({
        updates: z.boolean().default(true),
        recentDonations: z.boolean().default(true),
        recentCount: wholeNumber(1, 20, 'Must be a whole number from 1 to 20.').default(5),
        donationCount: z.boolean().default(true),
        share: z.boolean().default(true),
        recognition: z.boolean().default(false),
        attribution: z.boolean().default(false),
      })
      .prefault({}),
    appearance: z
      .object({
        palette: z.enum(PALETTE_IDS).default('botanical'),
        typography: z.enum(TYPOGRAPHY_IDS).default('newsreader-jakarta'),
        titleSize: z.enum(TITLE_SIZE_IDS).default('default'),
        theme: z.enum(['system', 'light', 'dark']).default('system'),
        themeToggle: z.boolean().default(true),
        colorOverrides: z.object({ light: overrides, dark: overrides }).prefault({}),
      })
      .prefault({}),
    links: z
      .object({
        contact: contactUrl.optional(),
        social: z
          .array(z.object({ label: text(60), url: webUrl }))
          .max(10)
          .default([]),
      })
      .prefault({}),
    seo: z
      .object({
        title: text(120).optional(),
        description: text(320).optional(),
        image: photoPath.optional(),
        imageAlt: text(300).optional(),
        favicon: relativeFile(['svg', 'png', 'ico']).optional(),
        noindex: z.boolean().default(false),
      })
      .prefault({}),
    tracking: z.object({ totalsUrl: string().optional() }).optional(),
    // Left out, the page has no analytics and may load nothing from Google for it.
    analytics: z
      .object({
        googleTagManagerId: string()
          .trim()
          .regex(
            /^GTM-[A-Z0-9]{4,12}$/,
            'Must be your Google Tag Manager container ID, which starts with GTM-.',
          )
          .optional(),
      })
      .optional(),
  })
  .superRefine((config, ctx) => {
    const amount = (value: string, path: (string | number)[], positive: boolean) => {
      try {
        const minor = parseAmount(value, config.site.currency);
        if (positive && minor === 0) {
          ctx.addIssue({ code: 'custom', path, message: 'Must be greater than zero.' });
        }
      } catch (error) {
        ctx.addIssue({ code: 'custom', path, message: (error as Error).message });
      }
    };
    if (config.goal) amount(config.goal.amount, ['goal', 'amount'], true);
    if (config.manual.raised !== undefined) {
      amount(config.manual.raised, ['manual', 'raised'], false);
    }
    config.manual.recentDonations.forEach((donation, index) => {
      amount(donation.amount, ['manual', 'recentDonations', index, 'amount'], true);
    });
    const { donations, manual } = config;
    if (donations) {
      // One source for the totals, never two.
      const typed = manual.raised ?? manual.donationCount ?? manual.asOf;
      if (typed !== undefined || manual.recentDonations.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['donations'],
          message:
            'The file has both typed figures ("manual") and donation records ("donations"), so the page cannot tell which to use. Remove one of them.',
        });
      }
      const opening = donations.openingBalance?.amount;
      if (opening !== undefined) {
        amount(opening, ['donations', 'openingBalance', 'amount'], false);
      }
      donations.records.forEach((record, index) => {
        amount(record.amount, ['donations', 'records', index, 'amount'], true);
      });
      try {
        if (calculate(donations, config.site.currency).raisedMinor > MAX_MINOR) {
          ctx.addIssue({
            code: 'custom',
            path: ['donations'],
            message: 'The donations add up to more than this page can show.',
          });
        }
      } catch {
        // An amount that cannot be read is reported above.
      }
    }
    const totals = config.tracking?.totalsUrl;
    const problem = (message: string) => {
      ctx.addIssue({ code: 'custom', path: ['tracking', 'totalsUrl'], message });
    };
    if (totals !== undefined && !isTotalsUrl(totals)) {
      problem(
        'Must be your Google Apps Script web app URL, which starts with https://script.google.com/ and ends in /exec.',
      );
    }
    if (totals === undefined && config.mode === 'tracked') {
      problem(
        'Required for automatic donation tracking. Enter your Google Apps Script web app URL, or turn off automatic tracking.',
      );
    }
  });

export type SiteConfig = z.output<typeof configSchema>;
