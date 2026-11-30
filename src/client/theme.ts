import { THEME_STORAGE_KEY } from '../core/appearance/storage.ts';

const root = document.documentElement;
const button = document.querySelector('[data-theme-toggle]');
const systemDark = matchMedia('(prefers-color-scheme: dark)');

const isDark = () => (root.dataset['theme'] ?? (systemDark.matches ? 'dark' : 'light')) === 'dark';
const sync = () => button?.setAttribute('aria-pressed', String(isDark()));

button?.addEventListener('click', () => {
  const theme = isDark() ? 'light' : 'dark';
  root.dataset['theme'] = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage may be blocked; the choice then lasts for this page view.
  }
  sync();
});

systemDark.addEventListener('change', sync);
sync();
