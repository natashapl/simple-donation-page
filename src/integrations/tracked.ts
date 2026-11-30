/**
 * Added only to tracked builds: the script that shows the totals from your
 * Google Sheet. A basic build never loads this, so it publishes none of it.
 */
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { LOOPBACK_HOSTS } from '../core/config/schema.ts';

/** Where a tracked page's one request may go, for its security policy. */
export function totalsSources(totalsUrl: string): string[] {
  const url = new URL(totalsUrl);
  // Google answers from a second address of its own, after redirecting.
  return LOOPBACK_HOSTS.includes(url.hostname)
    ? [url.origin]
    : [url.origin, 'https://script.googleusercontent.com'];
}

export function trackedIntegration(): AstroIntegration {
  return {
    name: 'donation-tracking',
    hooks: {
      'astro:config:setup': ({ injectScript }) => {
        const live = fileURLToPath(new URL('../client/live.ts', import.meta.url));
        injectScript('page', `import ${JSON.stringify(live.replaceAll('\\', '/'))};`);
      },
    },
  };
}
