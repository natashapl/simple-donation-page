declare module 'virtual:site' {
  type SiteImage = { image: ImageMetadata; alt: string };
  type Content = import('astro/runtime/server/index.js').AstroComponentFactory;

  export const config: Omit<import('./core/config/schema.ts').SiteConfig, 'tracking'>;
  /** Where a tracked page asks for its totals; null on a basic one. */
  export const totalsUrl: string | null;
  export const photos: SiteImage[];
  export const avatar: SiteImage | null;
  export const socialImage: ImageMetadata | null;
  export const Story: Content | null;
  export const updates: { title: string; date: string; Content: Content }[];
  export const themeCss: string;
  export const themeScript: string;
  export const totalsScript: string | null;
  export const analyticsTag: import('./integrations/analytics.ts').GoogleTag | null;
}
