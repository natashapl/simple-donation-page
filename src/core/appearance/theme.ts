import { TOKENS, resolveColors, type Colors, type Overrides, type PaletteId } from './palettes.ts';
import { hoverDeclarations } from './hover.ts';
import { THEME_STORAGE_KEY } from './storage.ts';
import { titleSizeCss, type TitleSizeId } from './title.ts';
import { TYPOGRAPHY, type TypographyId } from './typography.ts';

export interface Appearance {
  palette: PaletteId;
  typography: TypographyId;
  titleSize: TitleSizeId;
  colorOverrides: { light: Overrides; dark: Overrides };
}

function kebab(token: string): string {
  return token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function declarations(colors: Colors): string {
  const chosen = TOKENS.map((token) => `--color-${kebab(token)}:${colors[token]}`).join(';');
  return `${chosen};${hoverDeclarations(colors)}`;
}

/** The custom properties for the configured palette, themes and typography. */
export function themeCss({ palette, typography, titleSize, colorOverrides }: Appearance): string {
  const light = declarations(resolveColors(palette, 'light', colorOverrides.light));
  const dark = declarations(resolveColors(palette, 'dark', colorOverrides.dark));
  const type = TYPOGRAPHY[typography];
  const fonts = [
    `--heading-weight:${String(type.headingWeight)}`,
    `--heading-tracking:${type.headingTracking}`,
    `--heading-leading:${String(type.headingLeading)}`,
    `--heading-scale:${String(type.headingScale)}`,
    `--body-leading:${String(type.bodyLeading)}`,
    `--title-size:${titleSizeCss(titleSize)}`,
  ].join(';');
  return [
    `:root{color-scheme:light;${light};${fonts}}`,
    `@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;${dark}}}`,
    `:root[data-theme=dark]{color-scheme:dark;${dark}}`,
  ].join('');
}

/**
 * Runs in the document head before anything is painted, so a stored choice
 * never flashes. Only an explicit choice made with the toggle is ever stored.
 */
export function themeInitScript(toggleEnabled: boolean): string {
  const mark = "var r=document.documentElement;r.classList.add('js');";
  if (!toggleEnabled) return `(function(){${mark}})()`;
  const restore = `try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t==='light'||t==='dark')r.setAttribute('data-theme',t)}catch(e){}`;
  return `(function(){${mark}${restore}})()`;
}
