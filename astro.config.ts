import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { satteri } from '@astrojs/markdown-satteri';
import { defineConfig } from 'astro/config';
import { TAG_MANAGER_SOURCES } from './src/integrations/analytics.ts';
import { fontFamilies } from './src/integrations/fonts.ts';
import { safeMarkdown } from './src/integrations/markdown.ts';
import { staticHostingIntegration } from './src/integrations/hosting.ts';
import { chooseSite, describeSite } from './src/integrations/site-dir.ts';
import { loadSite, siteIntegration } from './src/integrations/site.ts';
import { totalsSources, trackedIntegration } from './src/integrations/tracked.ts';

const root = path.dirname(fileURLToPath(import.meta.url));
// SITE_DIR and OUT_DIR let the tests build other sites from the same code. Without
// SITE_DIR, your own private/site is used when it exists (src/integrations/site-dir.ts).
const choice = chooseSite(root);
const source = loadSite(root, choice.dir);
// Both kinds of page are plain files. A tracked one also asks for its totals.
const totals = source.config.mode === 'tracked' ? source.config.tracking?.totalsUrl : undefined;
// Without an address yet, the page is built for the top of a domain.
const { url: address } = source.config.site;
const url = address === undefined ? null : new URL(address);

// The policy allows Google's analytics addresses only when the settings turn it on.
const analytics = source.analyticsTag === null ? null : TAG_MANAGER_SOURCES;

const sha256 = (content: string): `sha256-${string}` =>
  `sha256-${createHash('sha256').update(content).digest('base64')}`;

export default defineConfig({
  ...(url ? { site: url.origin, base: url.pathname } : {}),
  outDir: process.env['OUT_DIR'] ?? './dist',
  publicDir: path.join(source.dir, 'public'),
  devToolbar: { enabled: false },
  build: { inlineStylesheets: 'always' },
  fonts: fontFamilies(source.config.appearance.typography),
  security: {
    csp: {
      directives: [
        "default-src 'none'",
        `img-src ${["'self'", 'data:', ...(analytics?.image ?? [])].join(' ')}`,
        "font-src 'self'",
        `connect-src ${[
          "'self'",
          ...(totals ? totalsSources(totals) : []),
          ...(analytics?.connect ?? []),
        ].join(' ')}`,
        "base-uri 'none'",
        "form-action 'none'",
      ],
      scriptDirective: {
        ...(analytics ? { resources: ["'self'", ...analytics.script] } : {}),
        hashes: [source.themeScript, source.totalsScript, source.analyticsTag?.script].flatMap(
          (script) => (script ? [sha256(script)] : []),
        ),
      },
      styleDirective: { hashes: [sha256(source.themeCss)] },
    },
  },
  markdown: {
    processor: satteri({ hastPlugins: [safeMarkdown] }),
    syntaxHighlight: false,
  },
  integrations: [
    siteIntegration(source, describeSite(root, choice)),
    staticHostingIntegration(),
    ...(totals ? [trackedIntegration()] : []),
  ],
});
