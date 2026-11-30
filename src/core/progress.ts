export type ProgressState = 'none' | 'under-one' | 'partial' | 'reached' | 'over';

export interface Progress {
  state: ProgressState;
  /** Whole percentage, always rounded down. May exceed 100. */
  percent: number;
  raisedMinor: number;
  goalMinor: number;
  /** Value for the progress bar, never above the goal. */
  barValue: number;
  remainingMinor: number;
  overMinor: number;
}

export function computeProgress(raisedMinor: number, goalMinor: number): Progress {
  if (!Number.isSafeInteger(raisedMinor) || raisedMinor < 0) {
    throw new Error('The amount raised must be a non-negative integer of minor units.');
  }
  if (!Number.isSafeInteger(goalMinor) || goalMinor <= 0) {
    throw new Error('The goal must be a positive integer of minor units.');
  }
  // BigInt keeps the rounding exact for very large amounts.
  const percent = Number((BigInt(raisedMinor) * 100n) / BigInt(goalMinor));
  let state: ProgressState;
  if (raisedMinor === 0) state = 'none';
  else if (raisedMinor > goalMinor) state = 'over';
  else if (raisedMinor === goalMinor) state = 'reached';
  else if (percent < 1) state = 'under-one';
  else state = 'partial';

  return {
    state,
    percent,
    raisedMinor,
    goalMinor,
    barValue: Math.min(raisedMinor, goalMinor),
    remainingMinor: Math.max(goalMinor - raisedMinor, 0),
    overMinor: Math.max(raisedMinor - goalMinor, 0),
  };
}
