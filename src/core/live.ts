/**
 * What a tracked page does with the totals it fetches. Nothing here touches the
 * page, so it is tested on its own. Only totals are ever kept in the browser:
 * never a name or a list of donations, so a withdrawn name cannot reappear.
 */
/** One recent donation, as the totals address sends it. */
export interface PublicDonation {
  /** Null for an anonymous donation. */
  name: string | null;
  amountMinor: number;
  /** YYYY-MM-DD, or null for an undated one the opening balance holds. */
  date: string | null;
}

/** The whole answer of the totals address. It holds nothing private. */
export interface PublicSummary {
  currency: string;
  raisedMinor: number;
  /** Null when unknown, or not sent. */
  donationCount: number | null;
  recent: PublicDonation[];
  /** When the totals were last known to be current, if ever. */
  updatedAt: string | null;
  mayBeDelayed: boolean;
}

/** How the totals are asked for: no cookies, not even the page's address. */
export const TOTALS_REQUEST = { credentials: 'omit', referrerPolicy: 'no-referrer' } as const;
/** How long an answer is waited for, in milliseconds. */
export const TOTALS_WAIT = 10_000;

export const liveStrings = {
  /** Read aloud while shapes stand where the figures will be. */
  loading: 'Loading fundraising totals',
  /** Read aloud when they arrive, before the date shown. */
  loaded: 'Fundraising totals loaded. ',
  unavailable: 'Totals are temporarily unavailable.',
  needsScript: 'Totals need JavaScript, which is turned off in this browser.',
  /** Followed by the date, which carries the exact time for software. */
  updated: 'Updated ',
  delayed: 'Recent donations may not be included yet.',
  stale: (when: string) =>
    `Showing the total as of ${when}. We couldn’t check for newer donations.`,
  about:
    'This total is updated from donation notifications and records kept by the organizer. It may be delayed or corrected later, for example after a refund.',
} as const;

/** What the browser keeps from the last successful visit. */
export interface StoredTotals {
  currency: string;
  raisedMinor: number;
  donationCount: number | null;
  /** When these totals were current. */
  at: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isAmount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;
const isTime = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value));

function isDonation(value: unknown): value is PublicDonation {
  if (!isObject(value)) return false;
  const { name, amountMinor, date } = value;
  return (
    (name === null || typeof name === 'string') &&
    isAmount(amountMinor) &&
    (date === null || (typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) && isTime(date)))
  );
}

/** The server's answer, or null if it is not one this page can show. */
export function readSummary(data: unknown, currency: string): PublicSummary | null {
  if (!isObject(data) || data['currency'] !== currency) return null;
  const { raisedMinor, donationCount, recent, updatedAt, mayBeDelayed } = data;
  if (!isAmount(raisedMinor)) return null;
  if (donationCount !== null && !isAmount(donationCount)) return null;
  if (!Array.isArray(recent) || !recent.every(isDonation)) return null;
  if (updatedAt !== null && !isTime(updatedAt)) return null;
  if (typeof mayBeDelayed !== 'boolean') return null;
  // Only the expected fields are carried on, whatever else was sent.
  return {
    currency,
    raisedMinor,
    donationCount,
    recent: recent.map(({ name, amountMinor, date }) => ({ name, amountMinor, date })),
    updatedAt,
    mayBeDelayed,
  };
}

/** The part of an answer worth keeping, dated by the server or else by now. */
export function toStore(summary: PublicSummary, now: Date): StoredTotals {
  return {
    currency: summary.currency,
    raisedMinor: summary.raisedMinor,
    donationCount: summary.donationCount,
    at: summary.updatedAt ?? now.toISOString(),
  };
}

/** Stored totals, unless they are damaged or in another currency. */
export function readStored(text: string | null, currency: string): StoredTotals | null {
  if (text === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(data) || data['currency'] !== currency) return null;
  const { raisedMinor, donationCount, at } = data;
  if (!isAmount(raisedMinor) || !isTime(at)) return null;
  if (donationCount !== null && !isAmount(donationCount)) return null;
  return { currency, raisedMinor, donationCount, at };
}
