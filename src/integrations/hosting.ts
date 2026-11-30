/**
 * Makes the built folder ready for ordinary static hosts. GitHub Pages leaves
 * out folders that begin with "_" unless a file named ".nojekyll" is present,
 * and the page keeps its files in one.
 */
import { writeFile } from 'node:fs/promises';
import type { AstroIntegration } from 'astro';

export function staticHostingIntegration(): AstroIntegration {
  return {
    name: 'donation-static-hosting',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        await writeFile(new URL('.nojekyll', dir), '');
      },
    },
  };
}
