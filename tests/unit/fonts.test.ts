import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '../../src/assets/fonts/manifest.json' with { type: 'json' };
import { TYPOGRAPHY, TYPOGRAPHY_IDS } from '../../src/core/appearance/typography.ts';
import { fontFamilies } from '../../src/integrations/fonts.ts';

const folder = new URL('../../src/assets/fonts/', import.meta.url);

describe('self-hosted fonts', () => {
  it('ships all eight families as WOFF2 with their licences', () => {
    expect(Object.keys(manifest)).toHaveLength(8);
    for (const [id, family] of Object.entries(manifest)) {
      expect(readFileSync(new URL(`${id}/LICENSE`, folder), 'utf8')).toContain(
        'SIL Open Font License',
      );
      for (const { file } of family.variants) {
        const bytes = readFileSync(new URL(`${id}/${file}`, folder));
        expect(bytes.subarray(0, 4).toString('latin1'), file).toBe('wOF2');
      }
      expect(family.variants.some((variant) => variant.subset === 'latin-ext')).toBe(true);
    }
  });

  it.each(TYPOGRAPHY_IDS)('declares only the %s pair', (id) => {
    const families = fontFamilies(id);
    expect(families.map((family) => family.cssVariable)).toEqual(['--font-heading', '--font-body']);
    const sources = families.flatMap((family) =>
      family.options.variants.flatMap((variant) => variant.src),
    );
    const { heading, body } = TYPOGRAPHY[id];
    for (const source of sources) {
      expect(existsSync(new URL(`../../${source}`, import.meta.url)), source).toBe(true);
      expect(source).toMatch(new RegExp(`/fonts/(${heading}|${body})/`));
    }
  });
});
