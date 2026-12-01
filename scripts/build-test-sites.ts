// Writes the fictional test sites to .test-sites/ and builds each one.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  ANALYTICS_SITE,
  DEFAULT_PAYMENT,
  FIXTURES,
  NO_URL_SITE,
  TEST_ORIGIN,
  TRACKED_SITE,
} from '../tests/fixtures/sites.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const workspace = path.join(root, '.test-sites');
const astro = path.join(root, 'node_modules', 'astro', 'bin', 'astro.mjs');
const only = process.argv.slice(2);

if (only.length === 0) rmSync(workspace, { recursive: true, force: true });

// The extra sites are built for the top of their own origins, with no address set.
const sites = {
  ...FIXTURES,
  analytics: ANALYTICS_SITE,
  'no-url': NO_URL_SITE,
  tracked: TRACKED_SITE,
};
const OWN_ORIGIN = ['no-url', 'tracked'];

for (const [name, fixture] of Object.entries(sites)) {
  if (only.length > 0 && !only.includes(name)) continue;
  const source = path.join(workspace, 'src', name);
  const write = (file: string, content: string | Buffer) => {
    const target = path.join(source, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  const config = {
    ...(OWN_ORIGIN.includes(name) ? {} : { site: { url: `${TEST_ORIGIN}/${name}/` } }),
    payment: DEFAULT_PAYMENT,
    ...fixture.config,
  };
  write('site.config.json', JSON.stringify(config, null, 2));
  for (const [file, content] of Object.entries(fixture.files)) write(file, content);

  for (const [index, [file, [width, height]]] of Object.entries(fixture.images).entries()) {
    const hue = (index * 67) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><rect width="100%" height="100%" fill="hsl(${String(hue)} 35% 75%)"/><circle cx="70%" cy="35%" r="18%" fill="hsl(${String(hue)} 45% 45%)"/></svg>`;
    // Source photos carry metadata that must never be published.
    const image = await sharp(Buffer.from(svg))
      .jpeg()
      .withExif({ IFD0: { Copyright: `PRIVATE-EXIF-MARKER ${name} ${file}` } })
      .toBuffer();
    write(file, image);
  }

  process.stdout.write(`building ${name}\n`);
  try {
    execFileSync(process.execPath, [astro, 'build'], {
      cwd: root,
      stdio: 'pipe',
      env: {
        ...process.env,
        ASTRO_TELEMETRY_DISABLED: '1',
        SITE_DIR: source,
        OUT_DIR: path.join(workspace, 'dist', name),
      },
    });
  } catch (error) {
    const { stdout, stderr } = error as { stdout: Buffer; stderr: Buffer };
    process.stderr.write(`${String(stdout)}\n${String(stderr)}\n`);
    process.exit(1);
  }
}
