/** Fictional configuration used as a starting point by several tests. */
export function exampleConfig(overrides: Record<string, unknown> = {}) {
  return {
    site: { url: 'https://example.org/' },
    page: { type: 'fundraiser', title: 'Fictional fundraiser' },
    recipient: { name: 'Alex Rivera' },
    goal: { amount: '1000' },
    manual: { raised: '250', donationCount: 4 },
    payment: { paypal: { environment: 'demo' } },
    ...overrides,
  };
}
