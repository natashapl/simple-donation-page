import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../src/core/appearance/contrast.ts';
import { HOVER_COLORS, hoverColor, VISIBLE_CHANGE } from '../../src/core/appearance/hover.ts';
import { PALETTE_IDS, resolveColors, type Overrides } from '../../src/core/appearance/palettes.ts';
import { themeCss } from '../../src/core/appearance/theme.ts';
import { TITLE_SIZE_IDS, TITLE_SIZES, titleSizeCss } from '../../src/core/appearance/title.ts';
import { parseConfig } from '../../src/core/config/load.ts';
import { exampleConfig } from './helpers.ts';

describe('title size', () => {
  const size = (appearance: object) =>
    parseConfig(exampleConfig({ appearance })).config.appearance.titleSize;

  it('is the original size unless chosen, so existing files are unchanged', () => {
    expect(size({})).toBe('default');
    expect(titleSizeCss('default')).toBe('clamp(2.0625rem, 1.1rem + 2.9vw, 3.625rem)');
  });

  it('accepts the four presets only', () => {
    for (const id of TITLE_SIZE_IDS) expect(size({ titleSize: id })).toBe(id);
    for (const titleSize of ['huge', 48, '3rem']) {
      expect(() => size({ titleSize })).toThrow(/appearance\.titleSize/);
    }
  });

  it('grows from preset to preset, and can still be doubled by enlarging text', () => {
    const presets = TITLE_SIZE_IDS.map((id) => TITLE_SIZES[id]);
    for (const key of ['min', 'fluid', 'max'] as const) {
      const values = presets.map((preset) => preset[key]);
      expect(values).toEqual([...values].sort((a, b) => a - b));
    }
    for (const { min, max } of presets) expect(max / min).toBeLessThanOrEqual(2.5);
  });

  it('reaches the page as a custom property', () => {
    const css = themeCss({
      palette: 'teal',
      typography: 'playfair-inter',
      titleSize: 'large',
      colorOverrides: { light: {}, dark: {} },
    });
    expect(css).toContain(`--title-size:${titleSizeCss('large')}`);
  });
});

/** Custom color choices, including the awkward ends of the range. */
const CUSTOM: [string, Overrides][] = [
  ['black buttons', { accent: '#000000', onAccent: '#FFFFFF' }],
  ['white buttons', { accent: '#FFFFFF', onAccent: '#000000' }],
  ['a black panel', { surface: '#000000', text: '#FFFFFF' }],
  ['a white secondary surface', { surfaceAlt: '#FFFFFF' }],
  ['a black secondary surface', { surfaceAlt: '#000000', accentText: '#FFFFFF' }],
  ['a bright accent', { accent: '#FFD400', onAccent: '#1A1A1A' }],
];

describe('hover colors', () => {
  const cases = PALETTE_IDS.flatMap((palette) =>
    (['light', 'dark'] as const).flatMap((mode) => [
      [`${palette} ${mode}`, resolveColors(palette, mode)] as const,
      ...CUSTOM.map(
        ([name, overrides]) =>
          [`${palette} ${mode} with ${name}`, resolveColors(palette, mode, overrides)] as const,
      ),
    ]),
  );

  it.each(cases)('change visibly and keep text readable: %s', (_name, colors) => {
    for (const [property, background, text, share] of HOVER_COLORS) {
      const before = colors[background];
      const after = hoverColor(before, colors[text], share);
      const readable = contrastRatio(before, colors[text]);
      // Only combinations that are readable to begin with are expected to stay so.
      if (readable < 4.5) continue;
      expect(contrastRatio(after, before), property).toBeGreaterThanOrEqual(VISIBLE_CHANGE);
      expect(contrastRatio(after, colors[text]), property).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('are published for the colors in use, custom ones included', () => {
    const css = themeCss({
      palette: 'navy',
      typography: 'lora-manrope',
      titleSize: 'default',
      colorOverrides: { light: { accent: '#000000' }, dark: {} },
    });
    const expected = hoverColor('#000000', '#FFFFFF', 0.16);
    expect(css).toContain(`--color-accent-hover:${expected}`);
    expect(css.match(/--color-surface-hover:/g)).toHaveLength(3);
  });
});
