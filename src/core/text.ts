// Control characters and bidirectional formatting characters, which can reorder
// or hide surrounding text. Joiners used by emoji and some scripts are kept.
const UNSAFE = /[\p{Cc}؜‎‏‪-‮⁦-⁩]/gu;

/** Normalises text that will be shown as a person's public name. */
export function cleanName(value: string): string {
  return value.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim();
}

/** Up to two initials, used when no avatar image is configured. */
export function initials(name: string, locale: string): string {
  const words = cleanName(name).split(' ').filter(Boolean);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return picked
    .map((word) => Array.from(word ?? '')[0] ?? '')
    .join('')
    .toLocaleUpperCase(locale);
}

/** Formats a YYYY-MM-DD calendar date without time zone drift. */
export function formatDate(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );
}
