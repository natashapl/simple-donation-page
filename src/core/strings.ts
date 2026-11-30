import { figureStrings } from './figures.ts';

/** Interface text, kept in one place so translations can be added later. */
export const strings = {
  skipToContent: 'Skip to content',
  fundraiserBy: 'A fundraiser by',
  support: 'Support',
  themeToggle: 'Dark theme',
  ...figureStrings,
  asOf: (date: string) => `Figures as of ${date}`,
  includesThrough: (date: string) => `Includes donations through ${date}`,
  donate: 'Donate',
  /** Button text when the owner has not written their own. */
  donateButton: 'Make a donation',
  demoNotice: 'This is a demonstration page. Donations are turned off.',
  linksOpen: 'Payment links open in a new tab or app.',
  noCardData: 'This website does not receive or store your card details.',
  privacyHeading: 'Donor privacy',
  namesNotShown: 'This page does not show donor names.',
  nameInvite:
    'Donations are anonymous to the public by default. To share your name publicly, include the following in your payment note, where available:',
  nameWithBoth: 'In Cash App, start the note with “Donation.”',
  namesReviewed: 'Names are reviewed before publication.',
  /** Text that differs with the way to pay. */
  providers: {
    paypal: {
      /** Names the service, for a page that offers both. */
      buttonLabel: 'Donate with PayPal',
      namesService: /paypal/i,
      opens: 'Opens PayPal in a new tab or app',
      /** What a donor may pay with, shown under the button. */
      options: 'PayPal, Venmo or credit/debit card, where available',
      /** Something to ask of every donor, shown under the button. */
      paymentNote: null,
      /** What to copy into the payment, to be named. */
      namePhrase: 'Display my name publicly as [your name]',
      paymentMethods:
        'PayPal processes payments. Options vary by donor and location and may include PayPal, Venmo, or a credit or debit card, sometimes without a PayPal account.',
      privacyLink:
        'This page does not contact PayPal until you open the donation link. PayPal’s own terms and privacy statement then apply.',
      privacyOrganizer:
        'The organizer may receive details of your donation from PayPal, such as your name, email address, the amount and any message.',
    },
    cashapp: {
      buttonLabel: 'Donate with Cash App',
      namesService: /cash ?app/i,
      opens: 'Opens Cash App in a new tab or app',
      options: null,
      // The word lets a donation be told apart from a personal payment.
      paymentNote: 'When Cash App asks for a note, please include “Donation.”',
      // A note holds both requests, so the name request starts with the word.
      namePhrase: 'Donation. Display my name publicly as [your name]',
      paymentMethods:
        'Cash App processes payments, in US dollars. Cash App decides who can pay and how; it is generally limited to people in the United States.',
      privacyLink:
        'This page does not contact Cash App until you open the donation link. Cash App’s own terms and privacy notice then apply.',
      privacyOrganizer:
        'The organizer may receive details of your payment from Cash App, such as your name, the amount and any note.',
    },
  },
  privacySummary: 'Privacy and payments',
  privacyNoTracking: 'This website uses no analytics, advertising or tracking cookies.',
  privacyListed: 'The organizer may list donation amounts and dates on this page.',
  privacyNames: 'A name appears only if the donor asked for it and the organizer approved it.',
  privacyTheme:
    'If you choose a light or dark theme, your browser remembers that choice on this device. The page stores nothing else there.',
  privacyRecords:
    'The organizer keeps a private spreadsheet of donations, including donor names, to calculate the totals.',
  privacyGoogle:
    'When this page opens, your browser asks Google for the current totals, without cookies. Google receives your IP address and browser details, and its privacy policy applies.',
  privacyTotals:
    'Your browser keeps on this device the last totals this page showed, so they can still be shown if newer ones cannot be loaded. The page stores nothing else there.',
  privacyTotalsAndTheme:
    'Your browser keeps on this device the last totals this page showed, so they can still be shown if newer ones cannot be loaded, and your light or dark theme if you choose one. The page stores nothing else there.',
  privacyHost:
    'The company hosting this website may keep standard server logs, such as IP addresses and browser details.',
  shareFundraiser: 'Share fundraiser',
  sharePage: 'Share this page',
  linkCopied: 'Link copied.',
  copyManually: 'Copy this link:',
  pageLink: 'Page link',
  recentDonations: 'Recent donations',
  updates: 'Updates',
  photos: 'Photos',
  previousPhoto: 'Previous photo',
  nextPhoto: 'Next photo',
  photoPosition: (number: string, total: string) => `Photo ${number} of ${total}`,
  contact: 'Contact',
  footerLinks: 'Contact and social links',
  attribution: 'Built with an open-source donation page',
} as const;
