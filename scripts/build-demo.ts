/**
 * Builds the public demonstration from the fictional sample into dist-demo/.
 * It takes no donations and reads nobody's records.
 *
 *   node scripts/build-demo.ts <the demonstration's address>
 */
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = path.join(root, '.test-sites', 'src', 'demo-site');
const address = process.argv[2];

// Always the sample, whatever folder the environment names.
rmSync(source, { recursive: true, force: true });
cpSync(path.join(root, 'site'), source, { recursive: true });
const file = path.join(source, 'site.config.json');
const config = JSON.parse(readFileSync(file, 'utf8')) as {
  mode?: string;
  site?: Record<string, unknown>;
  payment?: { method?: string; paypal?: { environment?: string; donationUrl?: string } };
  tracking?: unknown;
};

const demonstration =
  (config.mode ?? 'basic') === 'basic' &&
  config.tracking === undefined &&
  (config.payment?.method ?? 'paypal') === 'paypal' &&
  config.payment?.paypal?.environment === 'demo' &&
  config.payment.paypal.donationUrl === undefined;
if (!demonstration) {
  console.error('The sample site is no longer a demonstration, so it was not built.');
  process.exit(1);
}
if (address) config.site = { ...config.site, url: address.replace(/\/?$/, '/') };
writeFileSync(file, JSON.stringify(config, null, 2));

execFileSync(process.execPath, [path.join(root, 'node_modules/astro/bin/astro.mjs'), 'build'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    ASTRO_TELEMETRY_DISABLED: '1',
    SITE_DIR: source,
    OUT_DIR: path.join(root, 'dist-demo'),
  },
});
