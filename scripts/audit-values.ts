/** What the audit of a tracked page uses. All made up. */
export const AUDIT_PAGE_PORT = 4407;
export const AUDIT_TOTALS_PORT = 4408;
export const AUDIT_TOTALS = {
  currency: 'USD',
  raisedMinor: 147_500,
  donationCount: 23,
  recent: [
    { name: 'Jordan Lee', amountMinor: 5500, date: '2026-11-20' },
    { name: null, amountMinor: 2000, date: '2026-11-17' },
    { name: null, amountMinor: 10_000, date: '2026-11-15' },
  ],
  updatedAt: '2026-11-20T12:00:00.000Z',
  mayBeDelayed: false,
};
