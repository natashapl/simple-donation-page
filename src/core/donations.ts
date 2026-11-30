/**
 * Basic mode's donation records. The amount raised, the count and the date are
 * worked out from them, so nothing is typed twice. Used when the page is built
 * and by the setup tool.
 */
import { parseAmount } from './money.ts';

export interface OpeningBalanceEntry {
  /** Left out, the balance adds no money. */
  amount?: string | undefined;
  /** Left out, the number of donations in the balance is not known. */
  count?: number | undefined;
  /** Money up to and including this day is in the balance. */
  date: string;
}

export interface DonationRecord {
  amount: string;
  /** Needed unless the opening balance already includes the donation. */
  date?: string | undefined;
  name?: string | undefined;
  /** Shown in the recent list, and added to nothing. */
  inOpeningBalance?: boolean | undefined;
}

export interface DonationRecords {
  openingBalance?: OpeningBalanceEntry | undefined;
  records: DonationRecord[];
}

export interface Calculated {
  raisedMinor: number;
  /** Null when it is not known. */
  donationCount: number | null;
  /** The latest day among the opening balance and the donations added to it. */
  through: string | null;
  /** False when nothing says how much was raised. */
  hasTotal: boolean;
}

/** Expects records that have passed the settings checks. */
export function calculate(donations: DonationRecords, currency: string): Calculated {
  const { openingBalance: opening, records } = donations;
  const added = records.filter((record) => record.inOpeningBalance !== true);
  const openingMinor = opening?.amount === undefined ? 0 : parseAmount(opening.amount, currency);
  const raisedMinor = added.reduce(
    (total, record) => total + parseAmount(record.amount, currency),
    openingMinor,
  );

  let donationCount: number | null = null;
  if (opening?.count !== undefined) donationCount = opening.count + added.length;
  // Money of unknown number hides the count. So does having nothing to count.
  else if (openingMinor === 0 && added.length > 0) donationCount = added.length;

  const days = [opening?.date, ...added.map((record) => record.date)].filter(
    (day) => day !== undefined,
  );
  return {
    raisedMinor,
    donationCount,
    through: days.toSorted().at(-1) ?? null,
    hasTotal: opening?.amount !== undefined || added.length > 0,
  };
}

/**
 * Newest first. Entries of one day keep their order in the file, where new ones
 * go at the top. Entries without a date come last.
 */
export function newestFirst<T extends { date?: string | undefined }>(records: T[]): T[] {
  return records.toSorted((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}

/** Dates are compared as text, which orders YYYY-MM-DD correctly. */
const EARLIEST_LIKELY = '2000-01-01';

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** A date that is real but probably mistyped, described for the owner. */
export function unlikelyDate(what: string, day: string | undefined, today: string): string[] {
  if (day === undefined) return [];
  if (day > today) return [`${what} is dated in the future (${day}). Check the date.`];
  if (day < EARLIEST_LIKELY) return [`${what} is dated long ago (${day}). Check the year.`];
  return [];
}

function sameName(a: string | undefined, b: string | undefined): boolean {
  return a === undefined || b === undefined || a.toLowerCase() === b.toLowerCase();
}

/**
 * Entries that are allowed, but may be mistyped or counted twice. Nothing is
 * left out because of them: the owner decides. Donations are numbered from 1 in
 * the order of the file, as the setup tool labels them.
 */
export function donationWarnings(
  donations: DonationRecords,
  currency: string,
  today: string,
): string[] {
  const { openingBalance: opening, records } = donations;
  const warnings: string[] = [];
  if (opening) {
    warnings.push(...unlikelyDate('The opening balance', opening.date, today));
    if (opening.amount === undefined && opening.count !== undefined) {
      warnings.push('The opening balance has no amount, so it adds no money.');
    }
  }
  const entries = records.map((record, index) => ({
    ...record,
    number: String(index + 1),
    minor: parseAmount(record.amount, currency),
    included: record.inOpeningBalance === true,
  }));
  for (const { number, date, included } of entries) {
    warnings.push(...unlikelyDate(`Donation ${number}`, date, today));
    if (!opening || date === undefined) continue;
    if (!included && date <= opening.date) {
      warnings.push(
        `Donation ${number} is dated on or before the opening balance. If the balance already includes it, tick “Already included in the opening balance”, or it is counted twice.`,
      );
    }
    if (included && date > opening.date) {
      warnings.push(
        `Donation ${number} is marked as included in the opening balance but is dated after it. Check the date, or untick the box so that it is counted.`,
      );
    }
  }
  // Compared only with entries of the same amount.
  const byAmount = new Map<number, typeof entries>();
  for (const entry of entries) {
    const earlier = byAmount.get(entry.minor) ?? [];
    for (const other of earlier) {
      if (entry.date === undefined || other.date === undefined) continue;
      if (!sameName(entry.name, other.name)) continue;
      const apart = Math.abs(dayNumber(entry.date) - dayNumber(other.date));
      const pair = `Donations ${other.number} and ${entry.number}`;
      if (!entry.included && !other.included && apart === 0) {
        warnings.push(
          `${pair} have the same amount and date. If they are one donation, remove one.`,
        );
      } else if (entry.included !== other.included && apart <= 1) {
        warnings.push(
          `${pair} have the same amount and nearly the same date, and only one is marked as included in the opening balance. If they are one donation, remove the one that is not marked.`,
        );
      }
    }
    byAmount.set(entry.minor, [...earlier, entry]);
  }
  return warnings;
}
