// Builds the two sites Lighthouse audits from the sample content, with both
// donation links: a basic page, and a tracked page that fetches its totals. The
// links and totals are made up.
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOTH_PAYMENT } from '../tests/fixtures/sites.ts';
import { AUDIT_TOTALS_PORT } from './audit-values.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const tracked = {
  mode: 'tracked',
  tracking: { totalsUrl: `http://localhost:${String(AUDIT_TOTALS_PORT)}/totals/exec` },
};

for (const [name, changes] of [
  ['audit', {}],
  ['audit-tracked', tracked],
] as const) {
  const source = path.join(root, '.test-sites', 'src', name);
  rmSync(source, { recursive: true, force: true });
  cpSync(path.join(root, 'site'), source, { recursive: true });
  const file = path.join(source, 'site.config.json');
  const config = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  writeFileSync(file, JSON.stringify({ ...config, payment: BOTH_PAYMENT, ...changes }, null, 2));

  execFileSync(process.execPath, [path.join(root, 'node_modules/astro/bin/astro.mjs'), 'build'], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: '1',
      SITE_DIR: source,
      OUT_DIR: path.join(root, '.test-sites', 'dist', name),
    },
  });
}
