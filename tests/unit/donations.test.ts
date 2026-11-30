/** Basic mode's donation records: totals, the recent list and switching to them. */
import { describe, expect, it } from 'vitest';
import { hasTypedFigures, toCalculatedTotals, type RawConfig } from '../../src/core/config/edit.ts';
import { parseConfig } from '../../src/core/config/load.ts';
import { configSchema } from '../../src/core/config/schema.ts';
import { calculate, donationWarnings, newestFirst } from '../../src/core/donations.ts';
import { donationViews, progressView } from '../../src/core/view.ts';
import { exampleConfig } from './helpers.ts';

const TODAY = '2026-03-01';

const opening = (changes: Record<string, unknown> = {}) => ({
  amount: '400',
  count: 5,
  date: '2026-01-31',
  ...changes,
});

/** A fictional fundraiser whose totals come from records. */
function fundraiser(donations: unknown, changes: Record<string, unknown> = {}): RawConfig {
  const config: RawConfig = {
    ...exampleConfig(changes),
    page: { type: 'fundraiser', title: 'Fictional fundraiser' },
    donations,
  };
  delete config['manual'];
  return config;
}

const parsed = (donations: unknown, changes: Record<string, unknown> = {}) =>
  configSchema.parse(fundraiser(donations, changes));

const problems = (donations: unknown, changes: Record<string, unknown> = {}) => {
  const result = configSchema.safeParse({ ...fundraiser(donations), ...changes });
  return result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
};

describe('calculated totals', () => {
  it('add the records the opening balance does not include to it', () => {
    const total = calculate(
      {
        openingBalance: opening({ amount: '400.10' }),
        records: [
          { amount: '25.20', date: '2026-02-03' },
          { amount: '0.01', date: '2026-02-01' },
          { amount: '10', date: '2026-01-20', inOpeningBalance: true },
        ],
      },
      'USD',
    );
    expect(total).toEqual({
      raisedMinor: 42531,
      donationCount: 7,
      through: '2026-02-03',
      hasTotal: true,
    });
  });

  it('add the records alone without an opening balance', () => {
    expect(
      calculate(
        {
          records: [
            { amount: '0.10', date: '2026-02-03' },
            { amount: '0.20', date: '2026-02-04' },
          ],
        },
        'USD',
      ),
    ).toEqual({ raisedMinor: 30, donationCount: 2, through: '2026-02-04', hasTotal: true });
  });

  it('keep an unknown count unknown, however many records follow', () => {
    const records = [{ amount: '5', date: '2026-02-03' }];
    const total = calculate({ openingBalance: opening({ count: undefined }), records }, 'USD');
    expect(total).toMatchObject({ raisedMinor: 40500, donationCount: null });
  });

  it('count the records after an opening balance with no money and no count', () => {
    const openingBalance = { date: '2026-01-31' };
    expect(calculate({ openingBalance, records: [] }, 'USD')).toMatchObject({
      raisedMinor: 0,
      donationCount: null,
      hasTotal: false,
    });
    const records = [{ amount: '5', date: '2026-02-03' }];
    expect(calculate({ openingBalance, records }, 'USD')).toMatchObject({ donationCount: 1 });
  });

  it('take their date from the balance and what is added, not from included records', () => {
    const included = { amount: '1', date: '2026-02-20', inOpeningBalance: true };
    expect(calculate({ openingBalance: opening(), records: [included] }, 'USD').through).toBe(
      '2026-01-31',
    );
    expect(calculate({ records: [] }, 'USD').through).toBeNull();
  });

  it('use the currency’s own smallest unit', () => {
    const records = [{ amount: '500', date: '2026-02-03' }];
    expect(calculate({ records }, 'JPY').raisedMinor).toBe(500);
  });
});

describe('the page', () => {
  it('shows the calculated figures and says what day they run through', () => {
    const view = progressView(
      parsed(
        { openingBalance: opening(), records: [{ amount: '25', date: '2026-02-03' }] },
        { goal: { amount: '1000' } },
      ),
    );
    expect(view).toMatchObject({
      amount: '$425',
      count: '6 donations',
      asOf: 'Includes donations through February 3, 2026',
      status: '42% of goal',
    });
  });

  it('can leave out the number of donations, changing nothing else', () => {
    const records = { openingBalance: opening(), records: [{ amount: '25', date: '2026-02-03' }] };
    const shown = progressView(parsed(records));
    const hidden = progressView(parsed(records, { sections: { donationCount: false } }));
    expect(shown?.count).toBe('6 donations');
    expect(hidden).toEqual({ ...shown, count: null });
  });

  it('can leave out a typed number of donations too', () => {
    const config = configSchema.parse(exampleConfig({ sections: { donationCount: false } }));
    expect(progressView(config)).toMatchObject({ amount: '$250', count: null });
  });

  it('shows no totals without a goal until something says what was raised', () => {
    const noGoal = { goal: undefined };
    expect(progressView(parsed({ openingBalance: { date: '2026-01-31' } }, noGoal))).toBeNull();
    const records = [{ amount: '5', date: '2026-02-03' }];
    expect(progressView(parsed({ records }, noGoal))?.amount).toBe('$5');
  });

  it('lists every record newest first, included ones too, up to the limit', () => {
    const config = parsed(
      {
        openingBalance: opening(),
        records: [
          { amount: '1', inOpeningBalance: true },
          { amount: '2', date: '2026-02-01' },
          { amount: '3', date: '2026-02-05' },
          { amount: '4', date: '2026-01-10', inOpeningBalance: true },
          { amount: '5', date: '2026-02-01' },
        ],
      },
      { sections: { recentCount: 4 } },
    );
    expect(donationViews(config).map((donation) => donation.amount)).toEqual([
      '$3',
      '$2',
      '$5',
      '$4',
    ]);
    // The limit changes the list, never the totals.
    expect(progressView(config)?.amount).toBe('$410');
  });

  it('puts records without a date last', () => {
    expect(newestFirst([{ n: 1 }, { n: 2, date: '2026-01-01' }, { n: 3 }])).toEqual([
      { n: 2, date: '2026-01-01' },
      { n: 1 },
      { n: 3 },
    ]);
  });

  it('shows names only with recognition on, and Anonymous otherwise', () => {
    const records = [
      { amount: '5', date: '2026-02-03', name: 'Jordan Example' },
      { amount: '6', date: '2026-02-02' },
    ];
    const names = (recognition: boolean) =>
      donationViews(parsed({ records }, { sections: { recognition } })).map(({ name }) => name);
    expect(names(false)).toEqual(['Anonymous', 'Anonymous']);
    expect(names(true)).toEqual(['Jordan Example', 'Anonymous']);
  });
});

describe('what is refused', () => {
  it('is both typed figures and records', () => {
    const records = { records: [{ amount: '5', date: '2026-02-03' }] };
    for (const manual of [
      { raised: '5' },
      { donationCount: 0 },
      { asOf: '2026-01-01' },
      { recentDonations: [{ amount: '1' }] },
    ]) {
      expect(problems(records, { manual }).join(), JSON.stringify(manual)).toMatch(
        /donations: The file has both/,
      );
    }
    expect(problems(records, { manual: {} })).toEqual([]);
  });

  it('is a record that adds to the total without a date', () => {
    expect(problems({ records: [{ amount: '5' }] })).toEqual([
      'donations.records.0.date: Required for a donation that adds to the total.',
    ]);
    // Reported together with whatever else is missing.
    expect(problems({ records: [{}] })).toEqual([
      'donations.records.0.amount: Required.',
      'donations.records.0.date: Required for a donation that adds to the total.',
    ]);
    expect(
      problems({ openingBalance: opening(), records: [{ amount: '5', inOpeningBalance: true }] }),
    ).toEqual([]);
  });

  it('is inclusion in an opening balance that does not exist', () => {
    expect(problems({ records: [{ amount: '5', inOpeningBalance: true }] })).toEqual([
      'donations.records.0.inOpeningBalance: There is no opening balance to include it. Add one, or untick this.',
    ]);
  });

  it('is a date that does not exist', () => {
    for (const date of ['2026-02-30', '2026-13-01', '02/03/2026', '']) {
      expect(problems({ records: [{ amount: '5', date }] }), date).not.toEqual([]);
      expect(problems({ openingBalance: opening({ date }) }), date).not.toEqual([]);
    }
    expect(problems({ openingBalance: { amount: '5' } })).toEqual([
      'donations.openingBalance.date: Required.',
    ]);
  });

  it('is an amount that cannot be money', () => {
    for (const amount of ['0', '-5', '1,000', '1.005', 'ten']) {
      expect(problems({ records: [{ amount, date: '2026-02-03' }] }), amount).not.toEqual([]);
    }
    expect(problems({ openingBalance: opening({ amount: '0' }) })).toEqual([]);
    expect(problems({ openingBalance: opening({ count: 1.5 }) })).not.toEqual([]);
  });

  it('is a total too large to hold', () => {
    const record = { amount: '9999999999999', date: '2026-02-03' };
    expect(problems({ records: [record, record] }).join()).toMatch(/more than this page/);
  });
});

describe('warnings', () => {
  const warnings = (records: Record<string, unknown>[], balance = opening()) =>
    donationWarnings({ openingBalance: balance, records: records as never }, 'USD', TODAY).join(
      '\n',
    );

  it('are silent for ordinary records', () => {
    expect(
      warnings([
        { amount: '25', date: '2026-02-03' },
        { amount: '25', date: '2026-02-04' },
        { amount: '30', date: '2026-02-04' },
        { amount: '25', date: '2026-01-02', inOpeningBalance: true },
      ]),
    ).toBe('');
  });

  it('point out dates that are real but unlikely', () => {
    expect(warnings([{ amount: '5', date: '2026-03-02' }])).toMatch(/1 is dated in the future/);
    expect(warnings([{ amount: '5', date: '0206-02-03' }])).toMatch(/dated long ago/);
    expect(warnings([], opening({ date: '2027-01-01' }))).toMatch(/opening balance is dated in/);
  });

  it('point out a record that may be counted twice with the opening balance', () => {
    for (const date of ['2026-01-31', '2026-01-02']) {
      expect(warnings([{ amount: '5', date }])).toMatch(/dated on or before the opening balance/);
    }
    expect(warnings([{ amount: '5', date: '2026-02-02', inOpeningBalance: true }])).toMatch(
      /but is dated after it/,
    );
  });

  it('point out entries that may be one donation, without leaving either out', () => {
    const twice = [
      { amount: '25', date: '2026-02-03', name: 'Jordan Example' },
      { amount: '25.00', date: '2026-02-03' },
    ];
    expect(warnings(twice)).toMatch(/Donations 1 and 2 have the same amount and date/);
    expect(calculate({ records: twice }, 'USD').raisedMinor).toBe(5000);
    expect(
      warnings([
        { amount: '25', date: '2026-02-03', name: 'Jordan Example' },
        { amount: '25', date: '2026-02-03', name: 'Sam Example' },
      ]),
    ).toBe('');
    expect(
      warnings([
        { amount: '25', date: '2026-02-01' },
        { amount: '25', date: '2026-01-31', inOpeningBalance: true },
      ]),
    ).toMatch(/only one is marked as included/);
  });

  it('reach the owner when the settings are checked', () => {
    const { warnings: notes } = parseConfig(
      fundraiser({ records: [{ amount: '5', date: '2026-03-02', name: 'Jordan Example' }] }),
      TODAY,
    );
    expect(notes.join()).toMatch(/dated in the future/);
    expect(notes.join()).toMatch(/recognition is off/);
  });

  it('cover typed figures too', () => {
    const { warnings: notes } = parseConfig(
      exampleConfig({
        manual: { asOf: '2026-04-01', recentDonations: [{ amount: '5', date: '1926-01-01' }] },
      }),
      TODAY,
    );
    expect(notes.join()).toMatch(/"Figures as of" is dated in the future/);
    expect(notes.join()).toMatch(/Recent donation 1 is dated long ago/);
  });

  it('say that tracked mode uses neither kind of figure', () => {
    const { warnings: notes } = parseConfig(
      fundraiser(
        { records: [{ amount: '5', date: '2026-02-03' }] },
        {
          mode: 'tracked',
          tracking: { totalsUrl: 'https://script.google.com/macros/s/FICTIONAL-id/exec' },
        },
      ),
      TODAY,
    );
    expect(notes.join()).toMatch(/not shown while automatic tracking is enabled/);
  });
});

describe('switching typed figures to records', () => {
  const typed = (manual: Record<string, unknown>, goal = true): RawConfig => ({
    ...exampleConfig({ goal: goal ? { amount: '1000' } : undefined }),
    page: { type: 'fundraiser', title: 'Fictional fundraiser' },
    manual,
    sections: { recognition: true, recentCount: 5 },
  });

  /** Everything a visitor sees of the figures, apart from the date's wording. */
  const shown = (raw: RawConfig) => {
    const config = configSchema.parse(raw);
    const progress = progressView(config);
    return {
      progress: progress && {
        ...progress,
        asOf: progress.asOf?.replace(/^.*?(?=[A-Z][a-z]+ \d)/, ''),
      },
      donations: donationViews(config),
    };
  };

  const figures = {
    raised: '812.50',
    donationCount: 11,
    asOf: '2026-02-10',
    recentDonations: [
      { amount: '25', date: '2026-02-10', name: 'Jordan Example', note: 'kept' },
      { amount: '140', date: '2026-02-08' },
      { amount: '8' },
    ],
  };

  it('changes no figure and no listed donation', () => {
    const before = typed(figures);
    const after = toCalculatedTotals(before);
    expect(shown(after)).toEqual(shown(before));
    expect(after['manual']).toBeUndefined();
    expect(after['donations']).toEqual({
      openingBalance: { amount: '812.50', count: 11, date: '2026-02-10' },
      records: figures.recentDonations.map((entry) => ({ ...entry, inOpeningBalance: true })),
    });
    expect(progressView(configSchema.parse(after))?.asOf).toBe(
      'Includes donations through February 10, 2026',
    );
  });

  it('keeps a difference between the total and the list, correcting neither', () => {
    const after = toCalculatedTotals(typed({ ...figures, raised: '9000', donationCount: 2 }));
    expect(progressView(configSchema.parse(after))).toMatchObject({
      amount: '$9,000',
      count: '2 donations',
    });
  });

  it('leaves the file it was given untouched', () => {
    const before = typed(figures);
    const copy = structuredClone(before);
    toCalculatedTotals(before);
    expect(before).toEqual(copy);
  });

  it.each([
    ['no amount', { donationCount: 3, asOf: '2026-02-10' }],
    ['no count', { raised: '12', asOf: '2026-02-10' }],
    ['a zero amount', { raised: '0', asOf: '2026-02-10' }],
    ['only a date', { asOf: '2026-02-10' }],
    ['only a list', { asOf: '2026-02-10', recentDonations: [{ amount: '5' }] }],
  ])('keeps the figures with %s, with and without a goal', (_, manual) => {
    for (const goal of [true, false]) {
      const before = typed(manual, goal);
      expect(shown(toCalculatedTotals(before))).toEqual(shown(before));
    }
  });

  it('then adds each new donation once', () => {
    const after = toCalculatedTotals(typed(figures));
    const donations = after['donations'] as { records: unknown[] };
    donations.records.unshift({ amount: '10', date: '2026-02-12' });
    expect(progressView(configSchema.parse(after))).toMatchObject({
      amount: '$822.50',
      count: '12 donations',
    });
  });

  it('puts the list in date order', () => {
    const after = toCalculatedTotals(
      typed({
        asOf: '2026-02-10',
        recentDonations: [
          { amount: '1', date: '2026-02-01' },
          { amount: '2' },
          { amount: '3', date: '2026-02-09' },
        ],
      }),
    );
    const { records } = after['donations'] as { records: { amount: string }[] };
    expect(records.map((record) => record.amount)).toEqual(['3', '1', '2']);
  });

  it('keeps other settings under "manual" and never invents a date', () => {
    const after = toCalculatedTotals(typed({ ...figures, comment: 'mine' }));
    expect(after['manual']).toEqual({ comment: 'mine' });
    expect(parseConfig(after, TODAY).warnings.join()).toMatch(/manual\.comment/);
    expect(() => toCalculatedTotals(typed({ raised: '5' }))).toThrow(/cannot be switched/);
    expect(() => toCalculatedTotals(after)).toThrow(/cannot be switched/);
  });

  it('knows whether there is anything to switch', () => {
    expect(hasTypedFigures({})).toBe(false);
    expect(hasTypedFigures({ manual: { comment: 'x' } })).toBe(false);
    expect(hasTypedFigures({ manual: { donationCount: 0 } })).toBe(true);
    expect(hasTypedFigures(toCalculatedTotals(typed(figures)))).toBe(false);
  });
});
