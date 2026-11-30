export const TYPOGRAPHY_IDS = [
  'newsreader-jakarta',
  'fraunces-dm',
  'playfair-inter',
  'lora-manrope',
] as const;
export type TypographyId = (typeof TYPOGRAPHY_IDS)[number];

export interface Typography {
  name: string;
  /** Font identifiers matching `src/assets/fonts/manifest.json`. */
  heading: string;
  body: string;
  headingWeight: number;
  headingTracking: string;
  headingLeading: number;
  /** Multiplies heading sizes so wider faces occupy similar space. */
  headingScale: number;
  bodyLeading: number;
}

export const TYPOGRAPHY: Record<TypographyId, Typography> = {
  'newsreader-jakarta': {
    name: 'Newsreader + Plus Jakarta Sans',
    heading: 'newsreader',
    body: 'plus-jakarta-sans',
    headingWeight: 500,
    headingTracking: '-0.035em',
    headingLeading: 1.12,
    headingScale: 1,
    bodyLeading: 1.6,
  },
  'fraunces-dm': {
    name: 'Fraunces + DM Sans',
    heading: 'fraunces',
    body: 'dm-sans',
    headingWeight: 500,
    headingTracking: '-0.02em',
    headingLeading: 1.15,
    headingScale: 0.93,
    bodyLeading: 1.6,
  },
  'playfair-inter': {
    name: 'Playfair Display + Inter',
    heading: 'playfair-display',
    body: 'inter',
    headingWeight: 600,
    headingTracking: '-0.015em',
    headingLeading: 1.17,
    headingScale: 0.9,
    bodyLeading: 1.62,
  },
  'lora-manrope': {
    name: 'Lora + Manrope',
    heading: 'lora',
    body: 'manrope',
    headingWeight: 500,
    headingTracking: '-0.02em',
    headingLeading: 1.17,
    headingScale: 0.92,
    bodyLeading: 1.65,
  },
};
