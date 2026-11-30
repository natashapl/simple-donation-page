/** Declares only the selected font pair, so no other font reaches the build. */
import { fontProviders } from 'astro/config';
import { TYPOGRAPHY, type TypographyId } from '../core/appearance/typography.ts';
import manifest from '../assets/fonts/manifest.json' with { type: 'json' };

type FontId = keyof typeof manifest;

function family(id: string, cssVariable: string, fallback: 'serif' | 'sans-serif') {
  const entry = manifest[id as FontId];
  const [first, ...rest] = entry.variants.map((variant) => ({
    weight: variant.weight,
    style: variant.style as 'normal' | 'italic',
    src: [`./src/assets/fonts/${id}/${variant.file}`] as [string],
    unicodeRange: variant.unicodeRange as [string, ...string[]],
  }));
  if (!first) throw new Error(`No font files are listed for ${id}.`);
  return {
    provider: fontProviders.local(),
    name: entry.name,
    cssVariable,
    fallbacks: [fallback],
    options: { variants: [first, ...rest] as [typeof first, ...(typeof first)[]] },
  };
}

export function fontFamilies(typography: TypographyId) {
  const { heading, body } = TYPOGRAPHY[typography];
  return [family(heading, '--font-heading', 'serif'), family(body, '--font-body', 'sans-serif')];
}
