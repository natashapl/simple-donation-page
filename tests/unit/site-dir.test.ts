/** Which site folder the commands work on, and the guard on `npm run preview`. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkBuild } from '../../scripts/preview.ts';
import { SiteChoiceError, chooseSite, describeSite } from '../../src/integrations/site-dir.ts';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'donation-site-dir-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const write = (file: string, content = '{}') => {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
};

describe('chooseSite', () => {
  it('uses the sample in a fresh copy of the template', () => {
    write('site/site.config.json');
    expect(chooseSite(root, {})).toEqual({
      dir: path.join(root, 'site'),
      kind: 'sample',
      reason: 'sample',
    });
  });

  it('uses the personal site as soon as it has a configuration', () => {
    write('site/site.config.json');
    write('private/site/site.config.json');
    expect(chooseSite(root, {})).toEqual({
      dir: path.join(root, 'private', 'site'),
      kind: 'personal',
      reason: 'personal',
    });
  });

  it('never replaces a personal folder that lost its configuration with the sample', () => {
    write('site/site.config.json');
    write('private/site/content/story.md', 'my story');
    expect(() => chooseSite(root, {})).toThrow(SiteChoiceError);
    expect(() => chooseSite(root, {})).toThrow(/no site\.config\.json/);
    // An empty folder is the same case.
    rmSync(path.join(root, 'private/site/content'), { recursive: true });
    expect(() => chooseSite(root, {})).toThrow(/SITE_DIR=site/);
  });

  it('is not confused by other things in private/', () => {
    write('private/spike/index.html', 'x');
    expect(chooseSite(root, {}).kind).toBe('sample');
  });

  it('lets SITE_DIR choose anything, and says what it chose', () => {
    write('private/site/site.config.json');
    expect(chooseSite(root, { SITE_DIR: 'site' })).toMatchObject({
      kind: 'sample',
      reason: 'SITE_DIR',
    });
    expect(chooseSite(root, { SITE_DIR: './site/' }).kind).toBe('sample');
    expect(chooseSite(root, { SITE_DIR: 'private/site' }).kind).toBe('personal');
    const custom = chooseSite(root, { SITE_DIR: '.test-sites/full' });
    expect(custom).toEqual({
      dir: path.join(root, '.test-sites', 'full'),
      kind: 'custom',
      reason: 'SITE_DIR',
    });
    expect(chooseSite(root, { SITE_DIR: path.join(root, 'elsewhere') }).kind).toBe('custom');
  });

  it('treats an empty SITE_DIR as not set', () => {
    write('private/site/site.config.json');
    expect(chooseSite(root, { SITE_DIR: '' }).kind).toBe('personal');
    expect(chooseSite(root, { SITE_DIR: '  ' }).kind).toBe('personal');
  });

  it('names the site in one line', () => {
    write('private/site/site.config.json');
    expect(describeSite(root, chooseSite(root, {}))).toBe(
      'Site folder: private/site (your own page)',
    );
    expect(describeSite(root, chooseSite(root, { SITE_DIR: 'site' }))).toBe(
      'Site folder: site (the fictional sample)',
    );
  });
});

describe('the preview guard', () => {
  const site = () => path.join(root, 'private', 'site');
  const dist = () => path.join(root, 'dist');
  const record = (info: Record<string, unknown>) =>
    write('.astro/build-info.json', JSON.stringify({ [dist()]: info }));

  beforeEach(() => {
    write('private/site/site.config.json');
  });

  it('needs a build', () => {
    expect(checkBuild(root, site(), dist())).toMatchObject({
      ok: false,
      message: expect.stringContaining('no build') as string,
    });
  });

  it('refuses a build with no record of its site', () => {
    write('dist/index.html', 'x');
    expect(checkBuild(root, site(), dist())).toMatchObject({
      ok: false,
      message: expect.stringContaining('no record') as string,
    });
  });

  it('refuses a build made from another site', () => {
    write('dist/index.html', 'x');
    record({ site: path.join(root, 'site'), builtAt: new Date().toISOString() });
    const verdict = checkBuild(root, site(), dist());
    expect(verdict.ok).toBe(false);
    expect(verdict).toMatchObject({ message: expect.stringContaining('was made from') as string });
  });

  it('shows a current build of this site', () => {
    write('dist/index.html', 'x');
    record({ site: site(), builtAt: new Date(Date.now() + 60_000).toISOString() });
    expect(checkBuild(root, site(), dist())).toEqual({ ok: true });
  });

  it('warns when files changed after the build, but not for backups', () => {
    write('dist/index.html', 'x');
    record({ site: site(), builtAt: new Date(Date.now() + 60_000).toISOString() });
    write('private/site/.backups/old.json');
    expect(checkBuild(root, site(), dist())).toEqual({ ok: true });
    record({ site: site(), builtAt: new Date(Date.now() - 60_000).toISOString() });
    expect(checkBuild(root, site(), dist())).toMatchObject({
      ok: true,
      warning: expect.any(String),
    });
  });
});

describe('workflows that must not depend on the default', () => {
  const text = (file: string) => readFileSync(file, 'utf8');

  it('name their site folder themselves', () => {
    for (const script of [
      'scripts/build-demo.ts',
      'scripts/deploy.ts',
      'scripts/build-audit-site.ts',
      'scripts/build-test-sites.ts',
    ]) {
      expect(text(script), script).toMatch(/SITE_DIR:/);
    }
    expect(text('playwright.config.ts')).toMatch(/SITE_DIR:/);
  });

  it('keeps the demonstration workflow on the demonstration script', () => {
    const workflow = text('.github/workflows/demo.yml');
    expect(workflow).toContain('node scripts/build-demo.ts');
    expect(workflow).not.toMatch(/npm run (build|deploy|edit)\b/);
  });
});
