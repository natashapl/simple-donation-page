/**
 * Turns configuration into exactly what the public page displays. Anything not
 * returned here, such as tracking settings or unapproved names, is never
 * rendered.
 */
import {
  isDemonstration,
  PAYMENT_METHODS,
  type Provider,
  type SiteConfig,
} from './config/schema.ts';
import { calculate, newestFirst } from './donations.ts';
import { figures, type Figures, type FigureSettings, type Totals } from './figures.ts';
import { formatMoney, parseAmount } from './money.ts';
import { strings } from './strings.ts';
import { formatDate } from './text.ts';

export interface ProgressView extends Figures {
  heading: string;
  asOf: string | null;
}

export interface DonationView {
  name: string;
  amount: string;
  date: { iso: string; label: string } | null;
}

/** How totals are shown. Null on general pages, which show none. */
export function figureSettings(config: SiteConfig): FigureSettings | null {
  const { page, goal, site } = config;
  if (page.type !== 'fundraiser') return null;
  return {
    currency: site.currency,
    locale: site.locale,
    goalMinor: goal ? parseAmount(goal.amount, site.currency) : null,
    showRemaining: goal?.showRemaining ?? false,
    showCount: config.sections.donationCount,
  };
}

interface BasicTotals extends Totals {
  /** Says what day the total covers, if known. */
  asOf: string | null;
  /** False when nothing says how much was raised. */
  known: boolean;
}

/** From the donation records, or else from the figures typed into the settings. */
function basicTotals({ donations, manual, site }: SiteConfig): BasicTotals {
  if (donations) {
    const { raisedMinor, donationCount, through, hasTotal } = calculate(donations, site.currency);
    return {
      raisedMinor,
      donationCount,
      asOf: through ? strings.includesThrough(formatDate(through, site.locale)) : null,
      known: hasTotal,
    };
  }
  return {
    raisedMinor: manual.raised === undefined ? 0 : parseAmount(manual.raised, site.currency),
    donationCount: manual.donationCount ?? null,
    asOf: manual.asOf ? strings.asOf(formatDate(manual.asOf, site.locale)) : null,
    known: manual.raised !== undefined,
  };
}

/**
 * The totals of a basic page. Null on general pages, and when there is neither a
 * goal nor a total. A tracked page fetches its totals instead.
 */
export function progressView(config: SiteConfig): ProgressView | null {
  const settings = figureSettings(config);
  if (!settings) return null;
  const { asOf, known, ...totals } = basicTotals(config);
  if (!config.goal && !known) return null;

  return {
    ...figures(totals, settings),
    heading: config.goal ? strings.progressHeading : strings.raisedHeading,
    asOf,
  };
}

export interface PaymentLink {
  provider: Provider;
  url: string;
  label: string;
}

export type DonationAction = { kind: 'links'; links: PaymentLink[] } | { kind: 'demo' };

/** The ways to pay that the page offers, the main one first. */
export function offeredProviders(config: SiteConfig): readonly Provider[] {
  return PAYMENT_METHODS[config.payment.method];
}

/**
 * One link for each way to pay. A demonstration page never links to a payment
 * service, whatever addresses are configured.
 */
export function donationAction(config: SiteConfig): DonationAction {
  if (isDemonstration(config.payment)) return { kind: 'demo' };
  const offered = offeredProviders(config);
  const links = offered.flatMap((provider): PaymentLink[] => {
    const { paypal, cashapp } = config.payment;
    const url = provider === 'cashapp' ? cashapp.url : paypal.donationUrl;
    if (url === undefined) return [];
    const text = strings.providers[provider];
    const own = (provider === 'cashapp' ? cashapp : paypal).buttonLabel;
    let label = own ?? strings.donateButton;
    // With two buttons, each must say which service it opens.
    if (offered.length > 1 && (own === undefined || !text.namesService.test(own))) {
      label = text.buttonLabel;
    }
    return [{ provider, url, label }];
  });
  return links.length > 0 ? { kind: 'links', links } : { kind: 'demo' };
}

/**
 * The recent list. Donation records are shown newest first, those the opening
 * balance includes among them; typed entries keep the order they were listed in.
 */
export function donationViews(config: SiteConfig): DonationView[] {
  const { donations, manual, sections, site } = config;
  if (!sections.recentDonations) return [];
  const entries = donations ? newestFirst(donations.records) : manual.recentDonations;
  return entries.slice(0, sections.recentCount).map((donation) => ({
    name: (sections.recognition && donation.name) || strings.anonymous,
    amount: formatMoney(parseAmount(donation.amount, site.currency), site.currency, site.locale),
    date: donation.date
      ? { iso: donation.date, label: formatDate(donation.date, site.locale) }
      : null,
  }));
}
