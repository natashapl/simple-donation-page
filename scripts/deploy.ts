/**
 * Builds your page from your private site folder and publishes the built files,
 * and nothing else, to this repository's gh-pages branch for GitHub Pages:
 *
 *   npm run deploy
 *
 * SITE_DIR names another folder than private/site. Your branch, files and staged
 * changes are left as they are. The branch holds only the latest version.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, parseConfigText } from '../src/core/config/load.ts';

const BRANCH = 'gh-pages';

/** A reason not to publish, worded for the person running the command. */
export class DeployError extends Error {}

/** The folder to publish and the page's address, or the reason there is none. */
export function siteToPublish(root: string, siteDir: string): { dir: string; address: string } {
  const dir = path.resolve(root, siteDir);
  if (path.relative(path.join(root, 'site'), dir) === '') {
    throw new DeployError(
      'SITE_DIR names the fictional sample in site/. Keep your own details in private/site, or set SITE_DIR to your folder.',
    );
  }
  const file = path.join(dir, 'site.config.json');
  if (!existsSync(file)) {
    throw new DeployError(
      `There is no page of your own to publish: ${file} was not found. See "Make it yours" in README.md.`,
    );
  }
  const address = parseConfigText(readFileSync(file, 'utf8')).config.site.url;
  if (address === undefined) {
    throw new DeployError(
      'Add your website URL first: run "npm run setup", or set site.url in your configuration file. The page is built for that address.',
    );
  }
  return { dir, address };
}

/**
 * The domain GitHub Pages is told of in a file named CNAME: your own domain,
 * when the page is at the top of it. A github.io address needs none.
 */
export function customDomain(address: string): string | null {
  const { hostname, pathname } = new URL(address);
  return hostname.endsWith('.github.io') || pathname !== '/' ? null : hostname;
}

/** Without this file in each version, GitHub forgets your domain. */
export function addDomainFile(folder: string, address: string): void {
  const domain = customDomain(address);
  if (domain === null) return;
  const file = path.join(folder, 'CNAME');
  if (!existsSync(file)) {
    writeFileSync(file, `${domain}\n`);
  } else if (readFileSync(file, 'utf8').trim().toLowerCase() !== domain) {
    throw new DeployError(
      `public/CNAME in your site folder names a different domain from your website URL (${domain}). Correct one of them, or delete public/CNAME.`,
    );
  }
}

function git(repository: string, args: string[], env: Record<string, string> = {}): string {
  return execFileSync('git', args, {
    cwd: repository,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: ['inherit', 'pipe', 'pipe'],
  }).trim();
}

/**
 * Makes the folder's files the whole content of the remote's gh-pages branch.
 * It works through a temporary index, so nothing checked out or staged changes.
 */
export function publishFolder(repository: string, folder: string, remote = 'origin'): void {
  if (!existsSync(path.join(folder, 'index.html'))) {
    throw new DeployError(`There is no built page in ${folder}.`);
  }
  const ref = `refs/heads/${BRANCH}`;
  const published = git(repository, ['ls-remote', remote, ref]).split(/\s/)[0] ?? '';
  if (published) {
    // Only an earlier published page may be replaced.
    git(repository, ['fetch', '--quiet', '--no-tags', remote, ref]);
    const names = git(repository, ['ls-tree', '--name-only', published]).split('\n');
    const page = names.includes('index.html') && names.includes('.nojekyll');
    if (!page || names.includes('package.json')) {
      throw new DeployError(
        `The ${BRANCH} branch holds something other than a published page, so it was left as it is.`,
      );
    }
  }

  const gitDir = git(repository, ['rev-parse', '--absolute-git-dir']);
  const scratch = mkdtempSync(path.join(tmpdir(), 'deploy-'));
  try {
    const index = { GIT_INDEX_FILE: path.join(scratch, 'index') };
    // The files go in byte for byte: the page's security policy depends on it.
    const exact = [
      '-c',
      'core.autocrlf=false',
      '-c',
      `core.attributesFile=${path.join(scratch, 'none')}`,
    ];
    git(
      folder,
      [...exact, `--git-dir=${gitDir}`, `--work-tree=${folder}`, 'add', '--all', '--force'],
      index,
    );
    const tree = git(repository, ['write-tree'], index);
    const commit = git(repository, ['commit-tree', tree, '-m', 'Publish page']);
    // Refused if the branch changed since it was looked at.
    git(repository, [
      'push',
      '--quiet',
      `--force-with-lease=${ref}:${published}`,
      remote,
      `${commit}:${ref}`,
    ]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function deploy(root: string): void {
  const { dir, address } = siteToPublish(root, process.env['SITE_DIR'] || 'private/site');
  const remote = git(root, ['remote', 'get-url', 'origin']);
  const folder = path.join(root, 'dist');
  console.log(`Building your page from ${dir}`);
  try {
    execFileSync(process.execPath, [path.join(root, 'node_modules/astro/bin/astro.mjs'), 'build'], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', SITE_DIR: dir, OUT_DIR: folder },
    });
  } catch {
    throw new DeployError('The page could not be built. The messages above say why.');
  }
  addDomainFile(folder, address);
  console.log(`Publishing to the ${BRANCH} branch of ${remote}`);
  publishFolder(root, folder);
  console.log(`Done. GitHub usually shows the new page within a few minutes: ${address}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    deploy(fileURLToPath(new URL('..', import.meta.url)));
  } catch (error) {
    if (error instanceof DeployError || error instanceof ConfigError) {
      console.error(error.message);
    } else {
      // Git's own words say more than ours would.
      const { stderr, message } = error as Error & { stderr?: string };
      console.error(stderr?.trim() || message);
    }
    console.error('Nothing was published.');
    process.exitCode = 1;
  }
}
