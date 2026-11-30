import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../src/core/appearance/contrast.ts';
import {
  PALETTES,
  PALETTE_IDS,
  contrastProblems,
  resolveColors,
} from '../../src/core/appearance/palettes.ts';
import { themeCss, themeInitScript } from '../../src/core/appearance/theme.ts';
import { TYPOGRAPHY, TYPOGRAPHY_IDS } from '../../src/core/appearance/typography.ts';

describe('contrast', () => {
  it('matches known WCAG ratios', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
    expect(contrastRatio('#A3523E', '#EFDED4')).toBeCloseTo(4.19, 1);
  });
});

describe('palettes', () => {
  // The table in PROJECT_SPEC.md section 5.
  it.each([
    ['botanical', '#F7F5EF', '#FFFFFF', '#DCE6DD', '#315B48', '#242B26'],
    ['teal', '#F5F7F6', '#FFFFFF', '#D9EAE7', '#216D69', '#203333'],
    ['navy', '#F7F5F0', '#FFFFFF', '#E0E6EE', '#263E60', '#202A36'],
    ['terracotta', '#FAF5EF', '#FFFFFF', '#EFDED4', '#A3523E', '#392D28'],
  ] as const)('%s uses the specified colors', (id, background, surface, alt, accent, text) => {
    expect(PALETTES[id].light).toMatchObject({
      background,
      surface,
      surfaceAlt: alt,
      accent,
      text,
    });
  });

  it.each(PALETTE_IDS.flatMap((id) => [[id, 'light'] as const, [id, 'dark'] as const]))(
    '%s %s passes every contrast pair',
    (id, mode) => {
      expect(contrastProblems(resolveColors(id, mode))).toEqual([]);
    },
  );

  it('derives dependent colors from an overridden accent', () => {
    const colors = resolveColors('botanical', 'light', { accent: '#102030' });
    expect(colors).toMatchObject({
      accentText: '#102030',
      focus: '#102030',
      progressFill: '#102030',
    });
    const kept = resolveColors('botanical', 'light', { accent: '#102030', focus: '#000000' });
    expect(kept.focus).toBe('#000000');
  });
});

describe('theme output', () => {
  it('defines light, system dark and chosen dark tokens', () => {
    const css = themeCss({
      palette: 'navy',
      typography: 'lora-manrope',
      titleSize: 'default',
      colorOverrides: { light: {}, dark: {} },
    });
    expect(css).toContain('--color-accent:#263E60');
    expect(css).toContain('@media (prefers-color-scheme:dark){:root:not([data-theme=light])');
    expect(css).toContain(':root[data-theme=dark]{color-scheme:dark;');
    expect(css).toContain('--heading-weight:500');
  });

  it('has settings for all four pairs', () => {
    expect(TYPOGRAPHY_IDS.map((id) => TYPOGRAPHY[id].name)).toEqual([
      'Newsreader + Plus Jakarta Sans',
      'Fraunces + DM Sans',
      'Playfair Display + Inter',
      'Lora + Manrope',
    ]);
  });

  function run(script: string, stored: string | null | Error) {
    const attributes: Record<string, string> = {};
    const classes: string[] = [];
    runInNewContext(script, {
      document: {
        documentElement: {
          classList: { add: (name: string) => classes.push(name) },
          setAttribute: (name: string, value: string) => (attributes[name] = value),
        },
      },
      localStorage: {
        getItem: () => {
          if (stored instanceof Error) throw stored;
          return stored;
        },
      },
    });
    return { attributes, classes };
  }

  it('restores only a valid stored choice', () => {
    expect(run(themeInitScript(true), 'dark').attributes).toEqual({ 'data-theme': 'dark' });
    expect(run(themeInitScript(true), 'purple').attributes).toEqual({});
    expect(run(themeInitScript(true), null).classes).toEqual(['js']);
  });

  it('survives blocked storage', () => {
    expect(run(themeInitScript(true), new Error('blocked')).classes).toEqual(['js']);
  });

  it('ignores storage when the toggle is off', () => {
    expect(run(themeInitScript(false), 'dark').attributes).toEqual({});
  });
});
