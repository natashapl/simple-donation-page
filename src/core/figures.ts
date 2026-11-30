/**
 * The words and numbers of the fundraising totals. Used when the page is built,
 * and in the browser by a tracked page, so both show them the same way. Keep it
 * small: it is part of the tracked page's script.
 */
import { formatMoney } from './money.ts';
import { computeProgress, type Progress } from './progress.ts';

export const figureStrings = {
  progressHeading: 'Fundraising progress',
  raisedHeading: 'Raised so far',
  raisedOfGoal: (goal: string) => `raised of ${goal} goal`,
  raised: 'raised',
  progressLabel: 'Progress toward goal',
  percentOfGoal: (percent: string) => `${percent} of goal`,
  underOnePercent: 'Under 1% of goal',
  goalReached: 'Goal reached',
  remaining: (amount: string) => `${amount} to go`,
  aboveGoal: (amount: string) => `${amount} above the goal`,
  donationCount: (count: string, one: boolean) => `${count} ${one ? 'donation' : 'donations'}`,
  anonymous: 'Anonymous',
} as const;

export interface Totals {
  raisedMinor: number;
  /** Null when unknown or not given. */
  donationCount: number | null;
}

export interface FigureSettings {
  currency: string;
  locale: string;
  /** Null for a total without a goal. */
  goalMinor: number | null;
  showRemaining: boolean;
  showCount: boolean;
}

export interface Figures {
  amount: string;
  caption: string;
  bar: { value: number; max: number } | null;
  status: string | null;
  count: string | null;
  difference: string | null;
}

function statusText(progress: Progress, locale: string): string {
  if (progress.state === 'under-one') return figureStrings.underOnePercent;
  if (progress.state === 'reached') return figureStrings.goalReached;
  const percent = new Intl.NumberFormat(locale, { style: 'percent' }).format(
    progress.percent / 100,
  );
  return figureStrings.percentOfGoal(percent);
}

export function figures(totals: Totals, settings: FigureSettings): Figures {
  const { currency, locale, goalMinor } = settings;
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const count =
    !settings.showCount || totals.donationCount === null
      ? null
      : figureStrings.donationCount(
          new Intl.NumberFormat(locale).format(totals.donationCount),
          totals.donationCount === 1,
        );

  if (goalMinor === null) {
    return {
      amount: money(totals.raisedMinor),
      caption: figureStrings.raised,
      bar: null,
      status: null,
      count,
      difference: null,
    };
  }

  const progress = computeProgress(totals.raisedMinor, goalMinor);
  let difference: string | null = null;
  if (progress.overMinor > 0) difference = figureStrings.aboveGoal(money(progress.overMinor));
  else if (settings.showRemaining && progress.remainingMinor > 0) {
    difference = figureStrings.remaining(money(progress.remainingMinor));
  }
  return {
    amount: money(totals.raisedMinor),
    caption: figureStrings.raisedOfGoal(money(goalMinor)),
    bar: { value: progress.barValue, max: goalMinor },
    status: statusText(progress, locale),
    count,
    difference,
  };
}
