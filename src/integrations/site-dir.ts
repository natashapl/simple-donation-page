/**
 * Which site folder the commands work on. One rule, used by the build, the
 * development server, the setup tool and the deploy command:
 *
 * 1. `SITE_DIR`, when set, always wins. `SITE_DIR=site` chooses the sample.
 * 2. Otherwise `private/site`, when it holds a configuration file.
 * 3. Otherwise `site`, the fictional sample, but only when there is no
 *    `private/site` folder at all (a fresh copy of the template).
 *
 * A `private/site` folder without a configuration is an existing personal
 * installation with something missing. That is an error, never the sample.
 */
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

export type SiteKind = 'personal' | 'sample' | 'custom';

export interface SiteChoice {
  /** Absolute path of the folder. */
  dir: string;
  kind: SiteKind;
  /** Why this folder: the variable, a personal folder found, or the default. */
  reason: 'SITE_DIR' | 'personal' | 'sample';
}

/** A reason that no folder could be chosen, worded for the person running a command. */
export class SiteChoiceError extends Error {}

const isFolder = (dir: string) => existsSync(dir) && statSync(dir).isDirectory();

function kindOf(root: string, dir: string): SiteKind {
  if (path.relative(path.join(root, 'site'), dir) === '') return 'sample';
  if (path.relative(path.join(root, 'private', 'site'), dir) === '') return 'personal';
  return 'custom';
}

export function chooseSite(
  root: string,
  env: Record<string, string | undefined> = process.env,
): SiteChoice {
  const named = env['SITE_DIR']?.trim();
  if (named) {
    const dir = path.resolve(root, named);
    return { dir, kind: kindOf(root, dir), reason: 'SITE_DIR' };
  }
  const personal = path.join(root, 'private', 'site');
  if (existsSync(path.join(personal, 'site.config.json'))) {
    return { dir: personal, kind: 'personal', reason: 'personal' };
  }
  if (isFolder(personal)) {
    throw new SiteChoiceError(
      `Your personal folder ${personal} exists but has no site.config.json, so the sample was not used instead. ` +
        'Restore the file, or choose a folder yourself: SITE_DIR=private/site starts a new configuration there, and SITE_DIR=site uses the fictional sample.',
    );
  }
  return { dir: path.join(root, 'site'), kind: 'sample', reason: 'sample' };
}

/** One line for the terminal: which site a command is about to use. */
export function describeSite(root: string, choice: SiteChoice): string {
  const shown = path.relative(root, choice.dir).replaceAll('\\', '/') || '.';
  const what = {
    personal: 'your own page',
    sample: 'the fictional sample',
    custom: 'a folder you chose',
  }[choice.kind];
  return `Site folder: ${shown} (${what})`;
}
