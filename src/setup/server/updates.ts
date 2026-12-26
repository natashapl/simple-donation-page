/**
 * Campaign updates as files: reading one, checking an edit, naming a new one and
 * writing one back. Pure text work; `files.ts` does the reading and writing.
 *
 * An update is `content/updates/<name>.md`: a title and a date at the top, then
 * the text. The file stays the source of truth. A file made by hand is read the
 * same way, and when one is edited every other line at the top is kept.
 */
import { parseFrontmatter } from 'astro/markdown';
import { z } from 'zod';
import type { ConfigIssue } from '../../core/config/load.ts';
import { cleanName } from '../../core/text.ts';
import { updateFrontmatter } from '../../integrations/site.ts';

export const UPDATES_FOLDER = 'content/updates';
const TITLE_MOST = 200;

/** What the setup page shows and edits. */
export interface UpdateEntry {
  /** The file's name inside the updates folder; the update's identity. */
  name: string;
  /** Changes whenever the file's bytes do. */
  version: string;
  title: string;
  date: string;
  /** The Markdown text below the title and date. */
  body: string;
  /** Why the title or date could not be read, or null. */
  problem: string | null;
}

/** An edit or a new update, as the page sends it. */
export interface UpdateInput {
  /** The file being edited; absent for a new update. */
  name?: unknown;
  version?: unknown;
  title?: unknown;
  date?: unknown;
  body?: unknown;
}

export interface CheckedUpdate {
  title: string;
  date: string;
  body: string;
}

/** Plain file names only: nothing that names a folder, hides a file or needs quoting. */
const NAME = /^(?!\.)[^/\\?#*:"<>|\u0000-\u001f]{1,120}\.md$/i;
export const isUpdateName = (name: unknown): name is string =>
  typeof name === 'string' && NAME.test(name);

const unix = (text: string) => text.replace(/\r\n?/g, '\n');
const HEAD = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

export function parseUpdate(name: string, text: string, version: string): UpdateEntry {
  const head = HEAD.exec(text);
  const body = unix(head ? text.slice(head[0].length) : text)
    .replace(/^\n+/, '')
    .replace(/\n+$/, '');
  let problem: string | null = null;
  let title = '';
  let date = '';
  try {
    const result = updateFrontmatter.safeParse(parseFrontmatter(text).frontmatter);
    if (result.success) ({ title, date } = result.data);
    else problem = 'The title or the date at the top of this update is missing or not valid.';
  } catch {
    problem = 'The title and date at the top of this update could not be read.';
  }
  return { name, version, title, date, body, problem };
}

/** Checks one update from the page. Problems are named after its place in the request. */
export function checkUpdate(
  input: unknown,
  index: number,
  limit: number,
): { value: CheckedUpdate | null; issues: ConfigIssue[] } {
  const issues: ConfigIssue[] = [];
  const at = (field: string, message: string) => {
    issues.push({ path: `updates[${String(index)}].${field}`, message });
  };
  const { title, date, body } = (
    typeof input === 'object' && input !== null ? input : {}
  ) as Record<string, unknown>;
  const cleanTitle = typeof title === 'string' ? cleanName(title) : '';
  if (cleanTitle === '') at('title', 'Enter a title.');
  else if (cleanTitle.length > TITLE_MOST)
    at('title', `Use at most ${String(TITLE_MOST)} characters.`);
  if (typeof date !== 'string' || date === '') at('date', 'Enter a date.');
  else if (!z.iso.date().safeParse(date).success) at('date', 'This is not a real date.');
  const text = typeof body === 'string' ? unix(body).replace(/^\n+/, '').replace(/\s+$/, '') : '';
  if (text === '') at('body', 'Write the update.');
  else if (text.length > limit) at('body', 'This update is too long to save.');
  if (issues.length > 0) return { value: null, issues };
  return { value: { title: cleanTitle, date: date as string, body: text }, issues };
}

/** The title as YAML: plain when that is safe, quoted otherwise. */
function yamlText(title: string): string {
  const plain =
    /^[\p{L}\p{N}][\p{L}\p{N} ,.'!?()&/+-]*$/u.test(title) &&
    !/^(true|false|null|yes|no|on|off|y|n)$/i.test(title) &&
    !/^[\d.+-]+$/.test(title);
  return plain ? title : JSON.stringify(title);
}

/** Replaces one top-level line (and its indented continuation), or adds it at the top. */
function setLine(lines: string[], key: string, value: string): void {
  const start = lines.findIndex((line) => new RegExp(`^${key}[ \\t]*:`).test(line));
  if (start === -1) {
    lines.unshift(`${key}: ${value}`);
    return;
  }
  let end = start + 1;
  while (end < lines.length && /^[ \t]+\S/.test(lines[end] ?? '')) end += 1;
  lines.splice(start, end - start, `${key}: ${value}`);
}

/**
 * The file's new text. Lines at the top the page does not know, such as an
 * author, stay exactly as they were; the title and date change only if they did.
 */
export function updateFile(current: string | null, next: CheckedUpdate): string {
  const was = current === null ? null : parseUpdate('', current, '');
  const head = current === null ? null : HEAD.exec(current);
  const body = `\n${next.body}\n`;
  if (head === null) {
    return `---\ntitle: ${yamlText(next.title)}\ndate: ${next.date}\n---\n${body}`;
  }
  const lines = unix(head[1] ?? '').split('\n');
  if (head[1] === undefined) lines.length = 0;
  if (was?.problem || was?.date !== next.date) setLine(lines, 'date', next.date);
  if (was?.problem || was?.title !== next.title) setLine(lines, 'title', yamlText(next.title));
  return `---\n${lines.join('\n')}\n---\n${body}`;
}

/** Whether saving this edit would change nothing. */
export const sameUpdate = (entry: UpdateEntry, next: CheckedUpdate) =>
  entry.problem === null &&
  entry.title === next.title &&
  entry.date === next.date &&
  entry.body === next.body;

/**
 * A new file's name: the date and a short form of the title. A name already
 * taken, in any letter case, gets a number, so updates never overwrite one another.
 */
export function newName(date: string, title: string, taken: ReadonlySet<string>): string {
  const slug =
    title
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+/, '')
      .slice(0, 50)
      .replace(/-+$/, '') || 'update';
  for (let number = 1; ; number += 1) {
    const name = `${date}-${slug}${number === 1 ? '' : `-${String(number)}`}.md`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** Newest first. Updates on one day stay in file name order, as the page shows them. */
export const inPageOrder = (a: UpdateEntry, b: UpdateEntry) =>
  b.date.localeCompare(a.date) || a.name.localeCompare(b.name);
