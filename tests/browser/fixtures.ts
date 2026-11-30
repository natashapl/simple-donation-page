import { test as base, expect } from '@playwright/test';
import { LOCAL_ADDRESS } from '../fixtures/sites.ts';

/**
 * Every test blocks all traffic except the local test servers, from the first
 * request, so PayPal or any other third party is never contacted. Any attempt,
 * console error or content security policy violation fails the test.
 */
export const test = base.extend<{ guard: undefined; expectedErrors: RegExp | null }>({
  /** Console messages and responses a test causes on purpose. */
  expectedErrors: [null, { option: true }],
  guard: [
    async ({ context, expectedErrors }, use) => {
      const external: string[] = [];
      const errors: string[] = [];
      await context.route('**/*', async (route) => {
        const url = route.request().url();
        // WebKit also routes in-memory "blob:" addresses made by a local page.
        if (LOCAL_ADDRESS.test(url)) await route.continue();
        else {
          external.push(url);
          await route.abort();
        }
      });
      await context.exposeBinding('__violation', (_source, detail: string) => {
        errors.push(detail);
      });
      await context.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          const report = (window as unknown as { __violation: (detail: string) => void })
            .__violation;
          report(`CSP ${event.violatedDirective}: ${event.blockedURI}`);
        });
      });
      context.on('weberror', (error) => errors.push(error.error().message));
      context.on('console', (message) => {
        // The setup tool's development server also opens a live reload
        // connection. It plays no part in the tool and can fail on a busy machine.
        const liveReload = /ws:\/\/localhost:44\d\d\/\?token=/.test(message.text());
        if (message.type() === 'error' && !liveReload) errors.push(message.text());
      });
      context.on('response', (response) => {
        if (response.status() >= 400) {
          errors.push(`${String(response.status())} ${response.url()}`);
        }
      });
      await use(undefined);
      expect(external, 'requests to other servers').toEqual([]);
      expect(
        errors.filter((error) => !expectedErrors?.test(error)),
        'page errors',
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
