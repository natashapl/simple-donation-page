/** Fictional sites built for the browser tests. */
export const TEST_ORIGIN = 'http://localhost:4400';
/** The setup tool's development server, started by Playwright. */
export const SETUP_ORIGIN = 'http://localhost:4401';
/**
 * Setup servers that write files use one port and folder per test worker, from
 * here upwards, so that tests running side by side never share files.
 */
export const SAVE_PORT = 4420;
/** A site without a website address yet, served at the top of its own origin. */
export const NO_URL_ORIGIN = 'http://localhost:4405';
/** A tracked site. */
export const TRACKED_ORIGIN = 'http://localhost:4406';

/** A made-up totals address. Tests answer it themselves. */
export const TOTALS_URL = 'https://script.google.com/macros/s/FICTIONAL-totals/exec';

/** The only addresses tests may reach: this computer's test ports. */
export const LOCAL_ADDRESS = /^(blob:)?http:\/\/localhost:44\d\d\//;

// Fictional donation addresses. Tests stub PayPal and never contact it.
export const SANDBOX_URL =
  'https://www.sandbox.paypal.com/donate/?hosted_button_id=FICTIONALSANDBOX01';
export const LIVE_URL =
  'https://www.paypal.com/donate/?hosted_button_id=FICTIONALLIVE01&currency_code=USD';

export const CASH_URL = 'https://cash.app/$FICTIONALTAG';

/** Used by every site that does not set its own payment. */
export const DEFAULT_PAYMENT = { paypal: { environment: 'sandbox', donationUrl: SANDBOX_URL } };

export const BOTH_PAYMENT = {
  method: 'both',
  paypal: { environment: 'sandbox', donationUrl: SANDBOX_URL },
  cashapp: { url: CASH_URL },
};

const WORDS =
  'Neighbours share tools, seeds and time so that everyone on the street can grow something. ';
const paragraphs = (count: number) =>
  Array.from({ length: count }, () => WORDS.repeat(3).trim()).join('\n\n');

export interface Fixture {
  config: Record<string, unknown>;
  files: Record<string, string>;
  /** Source images to generate: path inside the site folder and size. */
  images: Record<string, [number, number]>;
}

const photo = (name: string) => ({ src: `photos/${name}.jpg`, alt: `Test illustration ${name}` });

function full(palette: string, typography: string): Fixture {
  return {
    config: {
      page: { type: 'fundraiser', title: 'Help Rebuild the Maple Street Community Garden' },
      recipient: { name: 'Alex Rivera', avatar: { src: 'photos/avatar.jpg' } },
      photos: [photo('hero'), photo('second'), photo('third')],
      goal: { amount: '60000' },
      manual: {
        raised: '477',
        donationCount: 6,
        asOf: '2026-11-20',
        recentDonations: [
          { name: 'Jordan Lee', amount: '26', date: '2026-11-19' },
          { amount: '300', date: '2026-11-18' },
          { amount: '100' },
          { name: 'Beyond The Limit', amount: '1' },
        ],
      },
      sections: { recognition: true, recentCount: 3, attribution: true },
      appearance: { palette, typography },
      links: {
        contact: 'mailto:hello@example.org',
        social: [{ label: 'News', url: 'https://example.org/news' }],
      },
      seo: {
        description: 'Fictional test fundraiser.',
        image: 'photos/card.jpg',
        imageAlt: 'Test card',
        favicon: 'favicon.svg',
      },
      // Kept in the file while tracking is off, and never published.
      tracking: { totalsUrl: TOTALS_URL },
    },
    files: {
      'content/story.md': [
        '## Our story',
        paragraphs(3),
        'Read [more](https://example.org/more) with *emphasis*.',
        '[unsafe](javascript:alert(1))',
        '![Illustration inside the story](../photos/story.jpg)',
        '<script>window.injected = true</script>',
      ].join('\n\n'),
      'content/updates/first.md':
        '---\ntitle: First update\ndate: 2026-10-01\n---\n\nThe older update.',
      'content/updates/second.md':
        '---\ntitle: Second update\ndate: 2026-11-01\n---\n\n## Detail\n\nThe newer update.',
      'public/favicon.svg':
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"/></svg>',
    },
    images: {
      'photos/hero.jpg': [1600, 940],
      'photos/second.jpg': [1200, 900],
      'photos/third.jpg': [600, 900],
      'photos/avatar.jpg': [200, 200],
      'photos/story.jpg': [800, 500],
      'photos/unused-private.jpg': [640, 480],
      'photos/card.jpg': [1200, 630],
    },
  };
}

const longName = 'Maximiliana-Alexandrina Featherstonehaugh-Worthington de la Rivera';

export const FIXTURES: Record<string, Fixture> = {
  full: full('botanical', 'newsreader-jakarta'),
  teal: full('teal', 'fraunces-dm'),
  navy: full('navy', 'playfair-inter'),
  terracotta: full('terracotta', 'lora-manrope'),

  general: {
    config: {
      page: { type: 'general', title: 'Support my community work' },
      recipient: { name: 'Sam Okafor' },
      payment: { paypal: { donationUrl: LIVE_URL, buttonLabel: 'Give with PayPal' } },
      photos: [photo('hero')],
      goal: { amount: '500' },
      manual: { raised: '20', recentDonations: [{ name: 'Hidden Donor Name', amount: '20' }] },
    },
    files: { 'content/story.md': 'Thank you for considering a contribution.' },
    images: { 'photos/hero.jpg': [1600, 940] },
  },

  // A fundraiser with nothing optional at all.
  minimal: {
    config: {
      page: { type: 'fundraiser', title: 'A small fundraiser' },
      recipient: { name: 'Kit' },
      sections: { share: false },
    },
    files: {},
    images: {},
  },

  single: {
    config: {
      page: { type: 'general', title: 'Just a story' },
      recipient: { name: 'Kit Moreau' },
      sections: { share: false },
    },
    files: { 'content/story.md': paragraphs(2) },
    images: {},
  },

  'recent-only': {
    config: {
      page: { type: 'general', title: 'Recent gifts and a photo' },
      recipient: { name: 'Kit Moreau' },
      photos: [photo('hero')],
      sections: { share: false },
      manual: { recentDonations: [{ amount: '5' }] },
    },
    files: { 'content/story.md': paragraphs(4) },
    images: { 'photos/hero.jpg': [1600, 940] },
  },

  'no-photo': {
    config: {
      page: { type: 'fundraiser', title: 'A fundraiser without a photo' },
      recipient: { name: 'Kit Moreau' },
      goal: { amount: '1000' },
      manual: { raised: '1000', recentDonations: [{ amount: '1000' }] },
    },
    files: { 'content/story.md': paragraphs(6) },
    images: {},
  },

  long: {
    config: {
      page: {
        type: 'fundraiser',
        title:
          'Help Our Extraordinarily Long-Named Neighbourhood Rebuild Everything Supercalifragilisticexpialidocious Before the Season Ends',
      },
      recipient: { name: longName },
      photos: Array.from({ length: 6 }, (_, index) => photo(`p${String(index)}`)),
      goal: { amount: '1000000000' },
      manual: {
        raised: '9876543210.99',
        donationCount: 1234567,
        recentDonations: Array.from({ length: 20 }, () => ({
          name: 'A'.repeat(60),
          amount: '1234567890.12',
          date: '2026-09-30',
        })),
      },
      sections: { recognition: true, recentCount: 20 },
      links: {
        social: Array.from({ length: 10 }, (_, index) => ({
          label: `A rather long social link label number ${String(index)}`,
          url: 'https://example.org/',
        })),
      },
    },
    files: {
      'content/story.md': [
        '## Story',
        paragraphs(30),
        `https://example.org/${'path'.repeat(60)}`,
        '| One | Two | Three | Four |\n|---|---|---|---|\n| alpha | beta | gamma | delta |',
        `\`\`\`\n${'x'.repeat(200)}\n\`\`\``,
      ].join('\n\n'),
    },
    images: Object.fromEntries(
      Array.from({ length: 6 }, (_, index) => [`photos/p${String(index)}.jpg`, [900, 530]]),
    ),
  },

  // Takes Cash App. The PayPal address it also holds must not be published.
  cashapp: {
    config: {
      page: { type: 'general', title: 'Support with Cash App' },
      recipient: { name: 'Sam Okafor' },
      payment: {
        method: 'cashapp',
        cashapp: { url: CASH_URL },
        paypal: { donationUrl: LIVE_URL },
      },
      sections: { recognition: true },
      links: { contact: 'mailto:hello@example.org' },
    },
    files: {},
    images: {},
  },

  // Offers both ways to pay, as a fundraiser with names.
  both: {
    config: {
      page: { type: 'fundraiser', title: 'A fundraiser with two ways to give' },
      recipient: { name: 'Sam Okafor' },
      goal: { amount: '60000' },
      manual: { raised: '1475', donationCount: 23, asOf: '2026-11-20' },
      payment: {
        method: 'both',
        paypal: { donationUrl: LIVE_URL },
        cashapp: { url: CASH_URL },
      },
      sections: { recognition: true },
      links: { contact: 'mailto:hello@example.org' },
    },
    files: {},
    images: {},
  },

  // Totals worked out from donation records.
  records: {
    config: {
      page: { type: 'fundraiser', title: 'A fundraiser that adds up its donations' },
      recipient: { name: 'Sam Okafor' },
      goal: { amount: '1000' },
      donations: {
        openingBalance: { amount: '400', count: 5, date: '2026-10-31' },
        records: [
          { amount: '30', date: '2026-10-15', name: 'Earlier Donor', inOpeningBalance: true },
          { amount: '25.50', date: '2026-11-03', name: 'Jordan Lee' },
          { amount: '10', date: '2026-11-05' },
        ],
      },
      payment: DEFAULT_PAYMENT,
      sections: { recognition: true },
    },
    files: {},
    images: {},
  },

  // A fundraiser that keeps its number of donations to itself.
  'no-count': {
    config: {
      page: { type: 'fundraiser', title: 'A fundraiser without a donation number' },
      recipient: { name: 'Sam Okafor' },
      goal: { amount: '1000' },
      donations: { openingBalance: { amount: '400', count: 5873, date: '2026-10-31' } },
      payment: DEFAULT_PAYMENT,
      sections: { donationCount: false },
    },
    files: {},
    images: {},
  },

  // A demonstration page must not publish even a configured address.
  demo: {
    config: {
      page: { type: 'general', title: 'Demonstration only' },
      recipient: { name: 'Kit Moreau' },
      payment: { paypal: { environment: 'demo', donationUrl: LIVE_URL } },
    },
    files: {},
    images: {},
  },

  'fixed-dark': {
    config: {
      page: { type: 'general', title: 'Always dark' },
      recipient: { name: 'Kit Moreau' },
      appearance: { theme: 'dark', themeToggle: false },
    },
    files: {},
    images: {},
  },
};

/** A tracked page. Tests answer its totals request themselves. */
export const TRACKED_SITE: Fixture = {
  config: {
    mode: 'tracked',
    page: { type: 'fundraiser', title: 'A tracked fundraiser' },
    recipient: { name: 'Sam Okafor' },
    photos: [{ src: 'photos/hero.jpg', alt: 'Test illustration' }],
    goal: { amount: '60000' },
    // Never shown: a tracked page takes its figures from the spreadsheet.
    manual: { raised: '999.99', recentDonations: [{ name: 'Typed Donor', amount: '7' }] },
    payment: BOTH_PAYMENT,
    sections: { recognition: true },
    tracking: { totalsUrl: TOTALS_URL },
  },
  files: { 'content/story.md': 'A story for the tracked page.' },
  images: { 'photos/hero.jpg': [1600, 940] },
};

/** A made-up Tag Manager container. Tests answer Google's addresses themselves. */
export const CONTAINER_ID = 'GTM-EXAMPLE1';

/** A site with analytics. Kept apart from FIXTURES: only its own tests open it. */
export const ANALYTICS_SITE: Fixture = {
  config: {
    page: { type: 'general', title: 'A page with analytics' },
    recipient: { name: 'Kit Moreau' },
    analytics: { googleTagManagerId: CONTAINER_ID },
  },
  files: { 'content/story.md': 'Thank you for visiting.' },
  images: {},
};

export const NO_URL_SITE: Fixture = {
  config: {
    page: { type: 'general', title: 'No address yet' },
    recipient: { name: 'Kit Moreau' },
    photos: [{ src: 'photos/hero.jpg', alt: 'Test illustration' }],
    seo: { image: 'photos/hero.jpg' },
  },
  files: {},
  images: { 'photos/hero.jpg': [1600, 940] },
};
