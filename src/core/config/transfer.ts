/**
 * The text that carries donation records from the settings file to the tracking
 * spreadsheet, once. The spreadsheet script reads it, shows the totals and asks
 * before adding anything (apps-script/src/Menu.gs).
 */
import { calculate, newestFirst } from '../donations.ts';
import { toDecimalString } from '../money.ts';
import { hasTypedFigures, type RawConfig } from './edit.ts';
import { configSchema } from './schema.ts';

export type Transfer =
  | { problem: string }
  | {
      /** One record to a line, so a long list pastes into separate cells. */
      text: string;
      records: number;
      raisedMinor: number;
      donationCount: number | null;
      currency: string;
      locale: string;
    };

export function transferText(raw: RawConfig): Transfer {
  if (raw['donations'] === undefined) {
    return {
      problem: hasTypedFigures(raw)
        ? `Your totals were typed in, so there are no records to copy yet. ${
            // The donation settings are hidden while tracking is on.
            raw['mode'] === 'tracked' ? 'Turn off automatic tracking, then choose' : 'Choose'
          } “Switch to calculated totals” under Donations so far, and copy again.`
        : 'There are no donation records to copy. You can enter them in Google Sheets.',
    };
  }
  // Only the parts being copied need to be right.
  const parsed = configSchema.safeParse({
    page: { title: 'Transfer' },
    recipient: { name: 'Transfer' },
    payment: { paypal: { environment: 'demo' } },
    site: raw['site'],
    sections: raw['sections'],
    donations: raw['donations'],
  });
  if (!parsed.success || !parsed.data.donations) {
    return { problem: 'Fix the problems under Donations so far, then copy again.' };
  }
  const { donations, site, sections } = parsed.data;
  const { raisedMinor, donationCount } = calculate(donations, site.currency);
  const records = newestFirst(donations.records);
  const head = JSON.stringify({
    kind: 'donation-page-transfer',
    version: 1,
    currency: site.currency,
    openingBalance: donations.openingBalance ?? null,
    showNames: sections.recognition,
    expected: { raised: toDecimalString(raisedMinor, site.currency), count: donationCount },
    records: [],
  }).slice(0, -2);
  const lines = records.map(
    (record, index) => JSON.stringify(record) + (index < records.length - 1 ? ',' : ''),
  );
  return {
    text: [head, ...lines, ']}'].join('\n'),
    records: records.length,
    raisedMinor,
    donationCount,
    currency: site.currency,
    locale: site.locale,
  };
}
