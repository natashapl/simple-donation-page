import { describe, expect, it } from 'vitest';
import { computeProgress } from '../../src/core/progress.ts';

describe('computeProgress', () => {
  it.each([
    [0, 'none', 0],
    [1, 'under-one', 0],
    [47_700, 'under-one', 0],
    [60_000, 'partial', 1],
    [5_999_999, 'partial', 99],
    [6_000_000, 'reached', 100],
    [6_000_001, 'over', 100],
    [9_000_000, 'over', 150],
  ])('classifies %i of 6000000 as %s', (raised, state, percent) => {
    expect(computeProgress(raised, 6_000_000)).toMatchObject({ state, percent });
  });

  it('caps the bar and never reports a negative remainder', () => {
    expect(computeProgress(900, 600)).toMatchObject({
      barValue: 600,
      remainingMinor: 0,
      overMinor: 300,
    });
    expect(computeProgress(100, 600)).toMatchObject({
      barValue: 100,
      remainingMinor: 500,
      overMinor: 0,
    });
  });

  it('stays exact with very large amounts', () => {
    expect(computeProgress(999_999_999_999_999, 1_000_000_000_000_000).percent).toBe(99);
  });

  it.each([
    [-1, 100],
    [1.5, 100],
    [1, 0],
    [1, -5],
  ])('rejects raised %d with goal %d', (raised, goal) => {
    expect(() => computeProgress(raised, goal)).toThrow();
  });
});
