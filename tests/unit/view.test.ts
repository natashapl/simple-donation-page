import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config/load.ts';
import { cleanName, formatDate, initials } from '../../src/core/text.ts';
import { donationAction, donationViews, progressView } from '../../src/core/view.ts';
import { exampleConfig } from './helpers.ts';

const config = (overrides: Record<string, unknown> = {}) =>
  parseConfig(exampleConfig(overrides)).config;

describe('progressView', () => {
  it('describes partial progress', () => {
    expect(progressView(config({ manual: { raised: '250', donationCount: 1 } }))).toMatchObject({
      amount: '$250',
      caption: 'raised of $1,000 goal',
      bar: { value: 25_000, max: 100_000 },
      status: '25% of goal',
      count: '1 donation',
      difference: '$750 to go',
      asOf: null,
    });
  });

  it('shows zero and hides an unknown count', () => {
    expect(progressView(config({ manual: {} }))).toMatchObject({
      amount: '$0',
      status: '0% of goal',
      count: null,
    });
  });

  it('describes under one percent, the exact goal and beyond it', () => {
    expect(progressView(config({ manual: { raised: '1' } }))?.status).toBe('Under 1% of goal');
    expect(progressView(config({ manual: { raised: '1000' } }))).toMatchObject({
      status: 'Goal reached',
      difference: null,
    });
    expect(progressView(config({ manual: { raised: '1500.50' } }))).toMatchObject({
      amount: '$1,500.50',
      bar: { value: 100_000, max: 100_000 },
      status: '150% of goal',
      difference: '$500.50 above the goal',
    });
  });

  it('can hide the remaining amount', () => {
    const view = progressView(config({ goal: { amount: '1000', showRemaining: false } }));
    expect(view?.difference).toBeNull();
  });

  it('shows a total without a bar when there is no goal', () => {
    expect(progressView(config({ goal: undefined }))).toMatchObject({ bar: null, status: null });
    expect(progressView(config({ goal: undefined, manual: {} }))).toBeNull();
  });

  it('is absent from general pages', () => {
    expect(progressView(config({ page: { type: 'general', title: 'x' } }))).toBeNull();
  });
});

describe('donationAction with Cash App', () => {
  const url = 'https://cash.app/$FICTIONALTAG';

  it('links to Cash App only, with its own button text', () => {
    const chosen = config({
      payment: {
        method: 'cashapp',
        cashapp: { url, buttonLabel: 'Give today' },
        paypal: { environment: 'demo' },
      },
    });
    expect(donationAction(chosen)).toEqual({
      kind: 'links',
      links: [{ provider: 'cashapp', url, label: 'Give today' }],
    });
  });

  it('ignores a Cash App link while PayPal is chosen', () => {
    const demo = config({ payment: { cashapp: { url }, paypal: { environment: 'demo' } } });
    expect(donationAction(demo)).toEqual({ kind: 'demo' });
  });
});

describe('donationAction with both', () => {
  const url = 'https://cash.app/$FICTIONALTAG';
  const donationUrl = 'https://www.paypal.com/donate/?hosted_button_id=FICTIONAL01';
  const both = (paypal: object = {}, cashapp: object = {}) =>
    config({
      payment: {
        method: 'both',
        paypal: { donationUrl, ...paypal },
        cashapp: { url, ...cashapp },
      },
    });

  it('puts PayPal first, each button naming its service', () => {
    expect(donationAction(both())).toEqual({
      kind: 'links',
      links: [
        { provider: 'paypal', url: donationUrl, label: 'Donate with PayPal' },
        { provider: 'cashapp', url, label: 'Donate with Cash App' },
      ],
    });
  });

  it('keeps own wording only where it names the service', () => {
    const action = donationAction(
      both({ buttonLabel: 'Give by PayPal' }, { buttonLabel: 'Make a donation' }),
    );
    expect(action.kind === 'links' && action.links.map((link) => link.label)).toEqual([
      'Give by PayPal',
      'Donate with Cash App',
    ]);
  });

  it('offers nothing on a demonstration page', () => {
    expect(donationAction(both({ environment: 'demo' }))).toEqual({ kind: 'demo' });
  });
});

describe('donationAction', () => {
  const donationUrl = 'https://www.paypal.com/donate/?hosted_button_id=FICTIONAL01&x=a%20b';

  it('links to the configured URL unchanged', () => {
    expect(donationAction(config({ payment: { paypal: { donationUrl } } }))).toEqual({
      kind: 'links',
      links: [{ provider: 'paypal', url: donationUrl, label: 'Make a donation' }],
    });
  });

  it('never links from a demonstration page, even with a URL configured', () => {
    const demo = config({ payment: { paypal: { donationUrl, environment: 'demo' } } });
    expect(donationAction(demo)).toEqual({ kind: 'demo' });
  });
});

describe('donationViews', () => {
  const recentDonations = [
    { name: 'Sam Doe', amount: '5', date: '2026-01-02' },
    { amount: '10' },
    { name: 'Kit Lee', amount: '15' },
  ];

  it('is anonymous unless recognition is on', () => {
    const views = donationViews(config({ manual: { recentDonations } }));
    expect(views.map((view) => view.name)).toEqual(['Anonymous', 'Anonymous', 'Anonymous']);
    expect(JSON.stringify(views)).not.toContain('Sam');
  });

  it('shows approved names and respects the count', () => {
    const views = donationViews(
      config({
        manual: { recentDonations },
        sections: { recognition: true, recentCount: 2 },
      }),
    );
    expect(views).toEqual([
      { name: 'Sam Doe', amount: '$5', date: { iso: '2026-01-02', label: 'January 2, 2026' } },
      { name: 'Anonymous', amount: '$10', date: null },
    ]);
  });

  it('can be turned off', () => {
    const off = config({ manual: { recentDonations }, sections: { recentDonations: false } });
    expect(donationViews(off)).toEqual([]);
  });
});

describe('text', () => {
  it('removes control and direction characters from names', () => {
    expect(cleanName('  Sam‮\u0000\n  Doe⁦ ')).toBe('Sam Doe');
    expect(cleanName('Zoë 李小龙')).toBe('Zoë 李小龙');
  });

  it('builds initials', () => {
    expect(initials('alex maria rivera', 'en')).toBe('AR');
    expect(initials('Cher', 'en')).toBe('C');
    expect(initials('李 小龙', 'zh')).toBe('李小');
  });

  it('formats dates without shifting the day', () => {
    expect(formatDate('2026-01-01', 'en-US')).toBe('January 1, 2026');
    expect(formatDate('2026-12-31', 'fr-FR')).toBe('31 décembre 2026');
  });
});
