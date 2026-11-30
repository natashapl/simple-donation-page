import { contrastRatio } from './contrast.ts';

export const TOKENS = [
  'background',
  'surface',
  'surfaceAlt',
  'text',
  'mutedText',
  'divider',
  'border',
  'accent',
  'accentText',
  'onAccent',
  'focus',
  'progressTrack',
  'progressFill',
  'success',
  'danger',
] as const;

export type Token = (typeof TOKENS)[number];
export type Colors = Record<Token, string>;
export type Mode = 'light' | 'dark';
export type Overrides = Partial<Record<Token, string>>;

export const PALETTE_IDS = ['botanical', 'teal', 'navy', 'terracotta'] as const;
export type PaletteId = (typeof PALETTE_IDS)[number];

interface Base {
  background: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  mutedText: string;
  divider: string;
  border: string;
  accent: string;
  accentText?: string;
  onAccent: string;
  success: string;
  danger: string;
}

function build(base: Base): Colors {
  return {
    ...base,
    accentText: base.accentText ?? base.accent,
    focus: base.accent,
    progressTrack: base.surfaceAlt,
    progressFill: base.accent,
  };
}

const lightStatus = { success: '#1E6B3A', danger: '#A3261B' };
const darkStatus = { success: '#9FDBB0', danger: '#FFB4A9' };

export const PALETTES: Record<PaletteId, { name: string } & Record<Mode, Colors>> = {
  botanical: {
    name: 'Refined Botanical',
    light: build({
      background: '#F7F5EF',
      surface: '#FFFFFF',
      surfaceAlt: '#DCE6DD',
      text: '#242B26',
      mutedText: '#566158',
      divider: '#DCE1D8',
      border: '#7C877E',
      accent: '#315B48',
      onAccent: '#FFFFFF',
      ...lightStatus,
    }),
    dark: build({
      background: '#1B201F',
      surface: '#262D2B',
      surfaceAlt: '#39463F',
      text: '#F5F1E9',
      mutedText: '#C0C5BE',
      divider: '#46504A',
      border: '#7F8C84',
      accent: '#A9D6B9',
      onAccent: '#172C20',
      ...darkStatus,
    }),
  },
  teal: {
    name: 'Contemporary Teal',
    light: build({
      background: '#F5F7F6',
      surface: '#FFFFFF',
      surfaceAlt: '#D9EAE7',
      text: '#203333',
      mutedText: '#4E6161',
      divider: '#D8E2E0',
      border: '#728785',
      accent: '#216D69',
      accentText: '#1B5C59',
      onAccent: '#FFFFFF',
      ...lightStatus,
    }),
    dark: build({
      background: '#172120',
      surface: '#212E2D',
      surfaceAlt: '#2F4644',
      text: '#EDF5F3',
      mutedText: '#B8CAC7',
      divider: '#3B504E',
      border: '#76908D',
      accent: '#93D4CD',
      onAccent: '#0F2B29',
      ...darkStatus,
    }),
  },
  navy: {
    name: 'Sophisticated Navy',
    light: build({
      background: '#F7F5F0',
      surface: '#FFFFFF',
      surfaceAlt: '#E0E6EE',
      text: '#202A36',
      mutedText: '#525D6C',
      divider: '#DCE0E6',
      border: '#7B8493',
      accent: '#263E60',
      onAccent: '#FFFFFF',
      ...lightStatus,
    }),
    dark: build({
      background: '#171C25',
      surface: '#222936',
      surfaceAlt: '#333E52',
      text: '#F0F2F7',
      mutedText: '#BAC3D3',
      divider: '#404A5E',
      border: '#7D89A0',
      accent: '#AFC6EC',
      onAccent: '#142440',
      ...darkStatus,
    }),
  },
  terracotta: {
    name: 'Muted Terracotta',
    light: build({
      background: '#FAF5EF',
      surface: '#FFFFFF',
      surfaceAlt: '#EFDED4',
      text: '#392D28',
      mutedText: '#6B564C',
      divider: '#E9DDD4',
      border: '#94796B',
      accent: '#A3523E',
      // The accent itself is only 4.19:1 on the secondary surface.
      accentText: '#8A4331',
      onAccent: '#FFFFFF',
      ...lightStatus,
    }),
    dark: build({
      background: '#261E1A',
      surface: '#332823',
      surfaceAlt: '#4A382F',
      text: '#FDF1E8',
      mutedText: '#D3BCAD',
      divider: '#584438',
      border: '#9C8072',
      accent: '#F0B39C',
      onAccent: '#42200F',
      ...darkStatus,
    }),
  },
};

/** Tokens that follow an overridden color unless they are overridden themselves. */
const FOLLOWS: Partial<Record<Token, Token>> = {
  accentText: 'accent',
  focus: 'accent',
  progressFill: 'accent',
  progressTrack: 'surfaceAlt',
};

export function resolveColors(palette: PaletteId, mode: Mode, overrides: Overrides = {}): Colors {
  const colors: Colors = { ...PALETTES[palette][mode], ...overrides };
  for (const [token, source] of Object.entries(FOLLOWS) as [Token, Token][]) {
    const inherited = overrides[source];
    if (inherited !== undefined && overrides[token] === undefined) colors[token] = inherited;
  }
  return colors;
}

/** [foreground, background, minimum ratio]. 4.5 for text, 3 for controls. */
export const CONTRAST_PAIRS: readonly (readonly [Token, Token, number])[] = [
  ['text', 'background', 4.5],
  ['text', 'surface', 4.5],
  ['text', 'surfaceAlt', 4.5],
  ['mutedText', 'background', 4.5],
  ['mutedText', 'surface', 4.5],
  ['accentText', 'background', 4.5],
  ['accentText', 'surface', 4.5],
  ['accentText', 'surfaceAlt', 4.5],
  ['onAccent', 'accent', 4.5],
  ['success', 'surface', 4.5],
  ['danger', 'surface', 4.5],
  ['border', 'background', 3],
  ['border', 'surface', 3],
  ['focus', 'background', 3],
  ['focus', 'surface', 3],
  ['progressFill', 'progressTrack', 3],
];

export function contrastProblems(colors: Colors): string[] {
  const problems: string[] = [];
  for (const [foreground, background, minimum] of CONTRAST_PAIRS) {
    const ratio = contrastRatio(colors[foreground], colors[background]);
    if (ratio < minimum) {
      problems.push(
        `${foreground} (${colors[foreground]}) on ${background} (${colors[background]}) is ${ratio.toFixed(2)}:1; needs ${String(minimum)}:1`,
      );
    }
  }
  return problems;
}
