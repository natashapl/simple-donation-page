/**
 * Sizes for the page title. Each grows with the window between a smallest and a
 * largest size. Both ends are in rem, so text enlarged by the visitor still
 * enlarges the title, and no largest size is more than 2.5 times its smallest.
 * The typography preset then scales it, so wider faces take similar space.
 */
export const TITLE_SIZE_IDS = ['small', 'default', 'large', 'extra-large'] as const;
export type TitleSizeId = (typeof TITLE_SIZE_IDS)[number];

export interface TitleSize {
  name: string;
  /** Smallest size, in rem. */
  min: number;
  /** In between: a rem part plus a share of the window's width. */
  base: number;
  fluid: number;
  /** Largest size, in rem. */
  max: number;
}

export const TITLE_SIZES: Record<TitleSizeId, TitleSize> = {
  small: { name: 'Small', min: 1.75, base: 1.05, fluid: 2.1, max: 2.875 },
  default: { name: 'Default', min: 2.0625, base: 1.1, fluid: 2.9, max: 3.625 },
  large: { name: 'Large', min: 2.25, base: 1.15, fluid: 3.6, max: 4.25 },
  'extra-large': { name: 'Extra large', min: 2.4375, base: 1.1, fluid: 4.4, max: 5 },
};

export function titleSizeCss(id: TitleSizeId): string {
  const { min, base, fluid, max } = TITLE_SIZES[id];
  return `clamp(${String(min)}rem, ${String(base)}rem + ${String(fluid)}vw, ${String(max)}rem)`;
}
