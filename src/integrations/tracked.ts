/**
 * Added only to tracked builds: the script that shows the totals from your
 * Google Sheet. A basic build never loads this, so it publishes none of it.
 */
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { LOOPBACK_HOSTS } from '../core/config/schema.ts';
import { TOTALS_REQUEST, TOTALS_WAIT } from '../core/live.ts';

/**
 * Runs in the head of a tracked page, so the totals are asked for while the rest
 * is still arriving. client/live.ts takes up this same request: there is one for
 * each visit. If this cannot run, that script makes the request itself.
 */
export function earlyRequestScript(totalsUrl: string): string {
  // Nothing in an address may end the script element.
  const address = JSON.stringify(totalsUrl).replaceAll('<', '\\u003c');
  const { credentials, referrerPolicy } = TOTALS_REQUEST;
  const options = `{credentials:'${credentials}',referrerPolicy:'${referrerPolicy}',signal:AbortSignal.timeout(${String(TOTALS_WAIT)})}`;
  // A failure is dealt with by the script that takes the request up.
  return `try{window.donationTotals=fetch(${address},${options});window.donationTotals.catch(function(){})}catch(e){}`;
}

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
