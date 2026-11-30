import { describe, expect, it } from 'vitest';
import { figures, type FigureSettings } from '../../src/core/figures.ts';
import { readStored, readSummary, toStore } from '../../src/core/live.ts';

const answer = (changes: Record<string, unknown> = {}) => ({
  currency: 'USD',
  raisedMinor: 147_500,
  donationCount: 23,
  recent: [{ name: null, amountMinor: 2600, date: '2026-02-01' }],
  updatedAt: '2026-02-01T10:00:00.000Z',
  mayBeDelayed: false,
  ...changes,
});

describe('figures', () => {
  const goal: FigureSettings = {
    currency: 'USD',
    locale: 'en-US',
    goalMinor: 6_000_000,
    showRemaining: true,
    showCount: true,
  };

  it('describes fetched totals as the built page would', () => {
    expect(figures({ raisedMinor: 147_500, donationCount: 23 }, goal)).toEqual({
      amount: '$1,475',
      caption: 'raised of $60,000 goal',
      bar: { value: 147_500, max: 6_000_000 },
      status: '2% of goal',
      count: '23 donations',
      difference: '$58,525 to go',
    });
  });

  it('leaves out a number the page hides, even one the browser kept', () => {
    const hidden = { ...goal, showCount: false };
    expect(figures({ raisedMinor: 100, donationCount: 23 }, hidden).count).toBeNull();
  });

  it('shows a total without a goal, and hides an unknown count', () => {
    expect(
      figures({ raisedMinor: 100, donationCount: null }, { ...goal, goalMinor: null }),
    ).toEqual({
      amount: '$1',
      caption: 'raised',
      bar: null,
      status: null,
      count: null,
      difference: null,
    });
  });
});

describe('the server’s answer', () => {
  it('is accepted, and only its expected fields are carried on', () => {
    const donation = { name: 'Sam', amountMinor: 100, date: null };
    const sent = answer({
      recent: [{ ...donation, email: 'sam@example.org' }],
      secret: 'x',
    });
    const read = readSummary(sent, 'USD');
    expect(read?.recent).toEqual([donation]);
    expect(JSON.stringify(read)).not.toMatch(/secret|email/);
  });

  it.each([
    ['nothing', null],
    ['text', 'unavailable'],
    ['an error', { error: 'unavailable' }],
    ['another currency', answer({ currency: 'EUR' })],
    ['a negative total', answer({ raisedMinor: -1 })],
    ['a fraction', answer({ raisedMinor: 1.5 })],
    ['a total as text', answer({ raisedMinor: '100' })],
    ['a bad count', answer({ donationCount: -2 })],
    ['a bad time', answer({ updatedAt: 'yesterday' })],
    ['no delay flag', answer({ mayBeDelayed: undefined })],
    ['a bad donation', answer({ recent: [{ name: 5, amountMinor: 1, date: '2026-02-01' }] })],
    ['a bad date', answer({ recent: [{ name: null, amountMinor: 1, date: '2026-13-45' }] })],
  ])('is refused when it holds %s', (_name, data) => {
    expect(readSummary(data, 'USD')).toBeNull();
  });
});

describe('what the browser keeps', () => {
  const now = new Date('2026-02-02T00:00:00Z');

  it('is only totals, never names or donations', () => {
    const summary = readSummary(
      answer({ recent: [{ name: 'Sam Rivers', amountMinor: 1, date: '2026-02-01' }] }),
      'USD',
    )!;
    const stored = toStore(summary, now);
    expect(Object.keys(stored).sort()).toEqual(['at', 'currency', 'donationCount', 'raisedMinor']);
    expect(JSON.stringify(stored)).not.toContain('Sam');
    expect(readStored(JSON.stringify(stored), 'USD')).toEqual(stored);
  });

  it('is dated by the server, or else by the visit', () => {
    const summary = readSummary(answer({ updatedAt: null }), 'USD')!;
    expect(toStore(summary, now).at).toBe(now.toISOString());
  });

  it.each([
    ['nothing', null],
    ['damaged text', '{'],
    ['another currency', '{"currency":"EUR","raisedMinor":1,"donationCount":1,"at":"2026-02-01"}'],
    ['a bad total', '{"currency":"USD","raisedMinor":-1,"donationCount":1,"at":"2026-02-01"}'],
    ['no time', '{"currency":"USD","raisedMinor":1,"donationCount":1}'],
  ])('is discarded when it holds %s', (_name, text) => {
    expect(readStored(text, 'USD')).toBeNull();
  });
});
