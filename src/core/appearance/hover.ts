/**
 * Background colors for buttons under the pointer, worked out from whatever
 * colors are in use, custom ones included, so they need no settings of their own.
 */
import { contrastRatio, luminance } from './contrast.ts';
import type { Colors } from './palettes.ts';

/** A change smaller than this is hard to notice. */
export const VISIBLE_CHANGE = 1.08;

function mix(color: string, other: string, share: number): string {
  const channel = (hex: string, index: number) => parseInt(hex.slice(index, index + 2), 16);
  return `#${[1, 3, 5]
    .map((index) =>
      Math.round(channel(color, index) * (1 - share) + channel(other, index) * share)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase();
}

/**
 * Moves a background away from its text, which can only raise the contrast. If
 * it is already too close to black or white for that to show, it moves the
 * other way, just far enough to be seen, as long as the text stays as readable
 * as it must be.
 */
export function hoverColor(background: string, text: string, share: number): string {
  const textIsLighter = luminance(text) > luminance(background);
  const away = mix(background, textIsLighter ? '#000000' : '#FFFFFF', share);
  if (contrastRatio(away, background) >= VISIBLE_CHANGE) return away;
  const needed = Math.min(4.5, contrastRatio(background, text));
  const toward = textIsLighter ? '#FFFFFF' : '#000000';
  for (let step = 0.02; step <= share + 0.001; step += 0.02) {
    const color = mix(background, toward, step);
    if (contrastRatio(color, background) < VISIBLE_CHANGE) continue;
    return contrastRatio(color, text) >= needed ? color : away;
  }
  return away;
}

/** [custom property, background token, text token, how far to move]. */
export const HOVER_COLORS = [
  // The main donation button.
  ['--color-accent-hover', 'accent', 'onAccent', 0.16],
  // The second donation button.
  ['--color-surface-alt-hover', 'surfaceAlt', 'accentText', 0.4],
  // Outlined buttons, which sit on the panel's own background.
  ['--color-surface-hover', 'surface', 'text', 0.08],
] as const;

export function hoverDeclarations(colors: Colors): string {
  return HOVER_COLORS.map(
    ([name, background, text, share]) =>
      `${name}:${hoverColor(colors[background], colors[text], share)}`,
  ).join(';');
}
