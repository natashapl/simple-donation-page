/**
 * Writes a copy of the project for a public repository into public-export/,
 * without history and without the maintainer's planning notes:
 *
 *   node scripts/export-public.ts
 *
 * It takes the files Git tracks or would add, as they are now. Ignored folders,
 * such as private/ and references/, are never copied. Nothing is published.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const target = path.join(root, 'public-export');

/** Planning notes about this installation and its owner. */
export const PRIVATE_DOCUMENTS =
  /^(?:PROJECT_SPEC|IMPLEMENTATION_PLAN|CLAUDE|START_HERE)\.md$|^docs\/(?:phase-\d+-report|[a-z-]+-proposal)\.md$/;

/** Sentences that point at those notes, removed from the public copy. */
const REMOVED: Record<string, RegExp> = {
  'README.md': /^\[PROJECT_SPEC\.md\]\(PROJECT_SPEC\.md\)[^\n]*\n/m,
  'docs/development.md': / Read \[PROJECT_SPEC\.md\]\(\.\.\/PROJECT_SPEC\.md\) first:[^\n]*/,
};

const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

// Tracked files and new ones that Git would add, never ignored ones.
const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard')
  .split('\0')
  .filter((file) => file && existsSync(path.join(root, file)) && !PRIVATE_DOCUMENTS.test(file));
const changes = git('status', '--porcelain').trim();

rmSync(target, { recursive: true, force: true });
for (const file of files) {
  const to = path.join(target, file);
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(path.join(root, file), to);
  const unwanted = REMOVED[file];
  if (!unwanted) continue;
  const text = readFileSync(to, 'utf8').replaceAll('\r\n', '\n');
  if (!unwanted.test(text)) {
    throw new Error(`${file} no longer holds the sentence to remove. Update this script.`);
  }
  writeFileSync(to, text.replace(unwanted, ''));
}

// Links to files left behind would be broken.
const broken = files
  .filter((file) => file.endsWith('.md'))
  .flatMap((file) =>
    [
      // Examples inside code are not links.
      ...readFileSync(path.join(target, file), 'utf8')
        .replace(/```[\s\S]*?```|`[^`\n]*`/g, '')
        .matchAll(/\]\((?!https?:|mailto:|#)([^)#\s]+)/g),
    ]
      .map((match) => path.posix.join(path.posix.dirname(file), match[1] ?? ''))
      .filter((link) => !existsSync(path.join(target, link)))
      .map((link) => `${file} -> ${link}`),
  );

console.log(`Copied ${String(files.length)} files to public-export/.`);
if (changes) console.log('Note: this includes changes that are not committed yet.');
if (broken.length > 0) {
  console.error(`Broken links:\n  ${broken.join('\n  ')}`);
  process.exitCode = 1;
}
console.log(
  'Before publishing: check it for your own details, then create the repository from this folder, with a fresh history.',
);
