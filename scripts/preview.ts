/**
 * Shows the last production build in a browser:
 *
 *   npm run preview
 *
 * It first checks which site that build was made from, so that a build of the
 * sample is never shown as your page, or the other way round. Build first with
 * "npm run build". For a preview that updates as you edit, use "npm run edit".
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILD_INFO } from '../src/integrations/site.ts';
import { SiteChoiceError, chooseSite, describeSite } from '../src/integrations/site-dir.ts';

export type Verdict = { ok: true; warning?: string } | { ok: false; message: string };

const same = (a: string, b: string) => path.relative(a, b) === '';

/** The newest change to a file of the site folder, in milliseconds; copies in .backups do not count. */
export function newestChange(dir: string): number {
  let newest = 0;
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    if (path.relative(dir, file).split(path.sep).includes('.backups')) continue;
    newest = Math.max(newest, statSync(file).mtimeMs);
  }
  return newest;
}

/** Whether the build in `outDir` is one of the site in `siteDir`. */
export function checkBuild(root: string, siteDir: string, outDir: string): Verdict {
  const rebuild = 'Run "npm run build" first.';
  if (!existsSync(path.join(outDir, 'index.html'))) {
    return { ok: false, message: `There is no build to show yet. ${rebuild}` };
  }
  let record: { site?: string; builtAt?: string } | undefined;
  try {
    const known = JSON.parse(readFileSync(path.join(root, BUILD_INFO), 'utf8')) as Record<
      string,
      { site?: string; builtAt?: string }
    >;
    record = known[path.resolve(outDir)];
  } catch {
    record = undefined;
  }
  if (!record?.site) {
    return {
      ok: false,
      message: `The build in ${outDir} has no record of which site it was made from, so it is not shown. ${rebuild}`,
    };
  }
  if (!same(record.site, siteDir)) {
    return {
      ok: false,
      message: `The build in ${outDir} was made from ${record.site}, but this command is using ${siteDir}, so it is not shown. ${rebuild}`,
    };
  }
  const built = Date.parse(record.builtAt ?? '');
  if (Number.isNaN(built) || newestChange(siteDir) > built) {
    return {
      ok: true,
      warning: `Your files changed after this build was made, so it may be out of date. Run "npm run build" to update it.`,
    };
  }
  return { ok: true };
}

function main(root: string): void {
  const choice = chooseSite(root);
  console.log(describeSite(root, choice));
  const verdict = checkBuild(root, choice.dir, path.join(root, 'dist'));
  if (!verdict.ok) {
    console.error(verdict.message);
    process.exitCode = 1;
    return;
  }
  if (verdict.warning) console.warn(`Warning: ${verdict.warning}`);
  const child = spawn(
    process.execPath,
    [path.join(root, 'node_modules/astro/bin/astro.mjs'), 'preview', ...process.argv.slice(2)],
    {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', SITE_DIR: choice.dir },
    },
  );
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill());
  child.on('exit', (code) => {
    process.exitCode = code ?? 0;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(fileURLToPath(new URL('..', import.meta.url)));
  } catch (error) {
    console.error(error instanceof SiteChoiceError ? error.message : error);
    process.exitCode = 1;
  }
}
