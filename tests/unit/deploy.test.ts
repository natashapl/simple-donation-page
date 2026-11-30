/**
 * "npm run deploy", against a folder on this computer standing in for GitHub.
 * Nothing is sent anywhere.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDomainFile, customDomain, publishFolder, siteToPublish } from '../../scripts/deploy.ts';

let scratch: string;
let remote: string;
let project: string;
let built: string;

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function write(folder: string, file: string, content: string): void {
  const full = path.join(folder, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function start(folder: string): void {
  mkdirSync(folder, { recursive: true });
  git(folder, 'init', '--quiet', '--initial-branch=main');
  git(folder, 'config', 'user.name', 'Example');
  git(folder, 'config', 'user.email', 'example@example.org');
}

const published = () => git(remote, 'ls-tree', '-r', '--name-only', 'gh-pages').split('\n').sort();

beforeEach(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'deploy-test-'));
  remote = path.join(scratch, 'remote.git');
  project = path.join(scratch, 'project');
  built = path.join(project, 'dist');
  mkdirSync(remote);
  git(remote, 'init', '--quiet', '--bare');
  start(project);
  git(project, 'config', 'core.autocrlf', 'true');
  git(project, 'remote', 'add', 'origin', remote);
  write(project, '.gitignore', 'dist/\nprivate/\n');
  write(project, 'package.json', '{}\n');
  write(project, 'private/site/secret.txt', 'private\n');
  git(project, 'add', '--all');
  git(project, 'commit', '--quiet', '-m', 'Project');
  write(built, 'index.html', '<p>one</p>\r\n<p>two</p>\r\n');
  write(built, '.nojekyll', '');
  write(built, '_astro/photo.webp', 'picture');
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('publishing the built page', () => {
  it('sends exactly the built files, byte for byte', () => {
    publishFolder(project, built);
    expect(published()).toEqual(['.nojekyll', '_astro/photo.webp', 'index.html']);
    expect(
      execFileSync('git', ['cat-file', 'blob', 'gh-pages:index.html'], { cwd: remote }),
    ).toEqual(readFileSync(path.join(built, 'index.html')));
  });

  it('leaves the branch, staged changes and files as they were', () => {
    write(project, 'staged.txt', 'staged\n');
    git(project, 'add', 'staged.txt');
    write(project, 'package.json', '{ "changed": true }\n');
    const state = () => [
      git(project, 'rev-parse', 'HEAD'),
      git(project, 'branch', '--show-current'),
      git(project, 'status', '--porcelain'),
      git(project, 'branch', '--list'),
    ];
    const before = state();
    publishFolder(project, built);
    expect(state()).toEqual(before);
  });

  it('replaces the earlier version, keeping no history', () => {
    publishFolder(project, built);
    rmSync(path.join(built, '_astro'), { recursive: true });
    write(built, 'index.html', '<p>new</p>\n');
    publishFolder(project, built);
    expect(published()).toEqual(['.nojekyll', 'index.html']);
    expect(git(remote, 'rev-list', '--count', 'gh-pages')).toBe('1');
  });

  it('replaces a page to which GitHub added its domain file', () => {
    publishFolder(project, built);
    const other = path.join(scratch, 'other');
    git(scratch, 'clone', '--quiet', '--branch=gh-pages', remote, other);
    git(other, 'config', 'user.name', 'Example');
    git(other, 'config', 'user.email', 'example@example.org');
    write(other, 'CNAME', 'give.example.org\n');
    git(other, 'add', 'CNAME');
    git(other, 'commit', '--quiet', '-m', 'Create CNAME');
    git(other, 'push', '--quiet');
    publishFolder(project, built);
    expect(git(remote, 'rev-list', '--count', 'gh-pages')).toBe('1');
  });

  it('does not overwrite a branch holding something else', () => {
    git(project, 'push', '--quiet', 'origin', 'main:gh-pages');
    const before = git(remote, 'rev-parse', 'gh-pages');
    expect(() => {
      publishFolder(project, built);
    }).toThrow(/something other than a published page/);
    expect(git(remote, 'rev-parse', 'gh-pages')).toBe(before);
  });

  it('publishes nothing without a built page', () => {
    rmSync(path.join(built, 'index.html'));
    expect(() => {
      publishFolder(project, built);
    }).toThrow(/no built page/);
    expect(git(remote, 'branch', '--list')).toBe('');
  });
});

describe('choosing what to publish', () => {
  const config = (url?: string) =>
    JSON.stringify({
      ...(JSON.parse(readFileSync('site/site.config.json', 'utf8')) as object),
      site: { name: 'Example', url },
    });

  it('never publishes the sample, however its folder is named', () => {
    for (const name of ['site', './site/', path.resolve('site')]) {
      expect(() => siteToPublish(process.cwd(), name)).toThrow(/fictional sample/);
    }
  });

  it('needs a folder of your own, with a website address', () => {
    expect(() => siteToPublish(project, 'private/site')).toThrow(/no page of your own/);
    write(project, 'private/site/site.config.json', config());
    expect(() => siteToPublish(project, 'private/site')).toThrow(/website URL first/);
    write(project, 'private/site/site.config.json', config('https://give.example.org/'));
    expect(siteToPublish(project, 'private/site').address).toBe('https://give.example.org/');
  });

  it('names your own domain only when the page is at its top', () => {
    expect(customDomain('https://give.example.org')).toBe('give.example.org');
    expect(customDomain('https://Give.Example.org/')).toBe('give.example.org');
    expect(customDomain('https://someone.github.io/give/')).toBeNull();
    expect(customDomain('https://someone.github.io/')).toBeNull();
    expect(customDomain('https://example.org/give/')).toBeNull();
  });

  it('adds the domain file, and refuses one that disagrees', () => {
    addDomainFile(built, 'https://give.example.org/');
    expect(readFileSync(path.join(built, 'CNAME'), 'utf8')).toBe('give.example.org\n');
    addDomainFile(built, 'https://give.example.org/');
    expect(() => {
      addDomainFile(built, 'https://other.example.org/');
    }).toThrow(/different domain/);
  });
});
