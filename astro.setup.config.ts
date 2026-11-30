/**
 * The local setup tool (`npm run setup`). It is a separate Astro project with its
 * own pages, so the published site cannot contain it. It does not load the site
 * folder at start, so it runs even when the current configuration is invalid.
 */
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import { setupHandler } from './src/setup/server/handler.ts';

const root = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(root, process.env['SITE_DIR'] ?? 'site');
// A new key each time the tool starts. The page reads it while being rendered.
const key = randomBytes(32).toString('base64url');
process.env['SETUP_SESSION_KEY'] = key;

export default defineConfig({
  srcDir: './src/setup',
  publicDir: './src/setup/public',
  outDir: './.test-sites/setup-is-never-built',
  cacheDir: './node_modules/.astro-setup',
  devToolbar: { enabled: false },
  markdown: { syntaxHighlight: false },
  // Listens on this computer only.
  server: { port: 4330 },
  vite: {
    // Tests run several of these servers side by side.
    cacheDir: process.env['SETUP_CACHE_DIR'] ?? 'node_modules/.vite-setup',
    optimizeDeps: { include: ['zod'] },
    // No other origin may read anything from this server.
    server: { cors: false },
    plugins: [
      {
        name: 'donation-setup-files',
        configureServer(server) {
          // Registered here so that it runs before the server's own handlers.
          server.middlewares.use(setupHandler({ root, siteDir, key }));
        },
      },
    ],
  },
  integrations: [
    {
      name: 'setup-tool-local-only',
      hooks: {
        'astro:config:setup': ({ command, config }) => {
          if (command !== 'dev') {
            throw new Error(
              'The setup tool only runs on your own computer with "npm run setup". It is never built or published.',
            );
          }
          if (config.server.host) {
            throw new Error(
              'The setup tool can change your files, so it only listens on this computer. Run it without --host.',
            );
          }
        },
      },
    },
  ],
});
