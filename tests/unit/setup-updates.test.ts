/**
 * Campaign updates in the setup tool's server code, on a temporary folder: reading
 * files made by hand, adding, editing and deleting, and what must be refused.
 */
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SetupError, listUpdates, readSite, saveSite } from '../../src/setup/server/files.ts';
import {
  checkUpdate,
  isUpdateName,
  newName,
  parseUpdate,
  updateFile,
} from '../../src/setup/server/updates.ts';

let root = '';
let site = '';

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'donation-updates-'));
  site = path.join(root, 'site');
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});
beforeEach(async () => {
  await rm(site, { recursive: true, force: true });
  await mkdir(path.join(site, 'content', 'updates'), { recursive: true });
});

const put = (name: string, text: string) =>
  writeFile(path.join(site, 'content', 'updates', name), text);
const get = (name: string) => readFile(path.join(site, 'content', 'updates', name), 'utf8');
const names = async () => (await readdir(path.join(site, 'content', 'updates'))).toSorted();
const backups = async () =>
  existsSync(path.join(site, '.backups')) ? readdir(path.join(site, '.backups')) : [];

const failure = async (request: Parameters<typeof saveSite>[1]) => {
  try {
    await saveSite(site, request);
  } catch (error) {
    if (error instanceof SetupError) return error;
    throw error;
  }
  throw new Error('The save was expected to fail.');
};

describe('reading', () => {
  it('lists files made by hand, newest first, ties in file name order', async () => {
    await put('2026-01-01-a.md', '---\ntitle: Old\ndate: 2026-01-01\n---\n\nOld text\n');
    await put('b.md', '---\ntitle: B\ndate: 2026-06-01\n---\nB text');
    await put('a.md', '---\ntitle: A\ndate: "2026-06-01"\nauthor: Sam\n---\n\nA text\n');
    const entries = await listUpdates(site);
    expect(entries.map((entry) => [entry.name, entry.title, entry.date])).toEqual([
      ['a.md', 'A', '2026-06-01'],
      ['b.md', 'B', '2026-06-01'],
      ['2026-01-01-a.md', 'Old', '2026-01-01'],
    ]);
    expect(entries[0]).toMatchObject({ body: 'A text', problem: null });
    expect(entries.every((entry) => /^[0-9a-f]{64}$/.test(entry.version))).toBe(true);
  });

  it('ignores hidden files, other types, folders and a missing folder', async () => {
    await put('.hidden.md', '---\ntitle: H\ndate: 2026-01-01\n---\nx');
    await put('notes.txt', 'x');
    await mkdir(path.join(site, 'content', 'updates', 'folder.md'));
    expect(await listUpdates(site)).toEqual([]);
    await rm(path.join(site, 'content'), { recursive: true });
    expect(await listUpdates(site)).toEqual([]);
    expect((await readSite(site)).updates).toEqual([]);
  });

  it('shows a file with a missing or unreadable title or date instead of hiding it', async () => {
    await put('no-date.md', '---\ntitle: No date\n---\n\nText\n');
    await put('broken.md', '---\ntitle: [\n---\n\nStill here\n');
    await put('none.md', 'Just text');
    const entries = await listUpdates(site);
    expect(entries.map((entry) => [entry.name, entry.problem !== null, entry.body])).toEqual([
      ['broken.md', true, 'Still here'],
      ['no-date.md', true, 'Text'],
      ['none.md', true, 'Just text'],
    ]);
  });
});

describe('adding', () => {
  it('creates a file named from the date and title, with plain front matter', async () => {
    const result = await saveSite(site, {
      updates: [
        { title: '  Garden   is ready!  ', date: '2026-12-25', body: 'Hello **there**\r\n' },
      ],
    });
    expect(result.updatesSaved).toEqual({ created: 1, edited: 0, deleted: 0 });
    expect(await names()).toEqual(['2026-12-25-garden-is-ready.md']);
    expect(await get('2026-12-25-garden-is-ready.md')).toBe(
      '---\ntitle: Garden is ready!\ndate: 2026-12-25\n---\n\nHello **there**\n',
    );
    expect(result.updates).toHaveLength(1);
  });

  it('quotes a title that YAML would misread', async () => {
    await saveSite(site, {
      updates: [
        { title: 'Goal: 50%', date: '2026-01-01', body: 'a' },
        { title: 'true', date: '2026-01-02', body: 'b' },
        { title: '2026', date: '2026-01-03', body: 'c' },
        { title: '# not a comment', date: '2026-01-04', body: 'd' },
      ],
    });
    const entries = await listUpdates(site);
    expect(entries.map((entry) => entry.title).toSorted()).toEqual([
      '# not a comment',
      '2026',
      'Goal: 50%',
      'true',
    ]);
    expect(entries.every((entry) => entry.problem === null)).toBe(true);
  });

  it('never overwrites: the same date and title get numbers, in any request', async () => {
    const same = { title: 'Update', date: '2026-05-05', body: 'x' };
    await saveSite(site, { updates: [same, { ...same, body: 'y' }] });
    await saveSite(site, { updates: [{ ...same, body: 'z' }] });
    expect(await names()).toEqual([
      '2026-05-05-update-2.md',
      '2026-05-05-update-3.md',
      '2026-05-05-update.md',
    ]);
    expect(await get('2026-05-05-update.md')).toContain('\nx\n');
  });

  it('does not reuse a name taken in another letter case or by a file of another kind', async () => {
    await put('2026-05-05-update.MD', '---\ntitle: T\ndate: 2026-05-05\n---\nx');
    await saveSite(site, { updates: [{ title: 'Update', date: '2026-05-05', body: 'x' }] });
    expect(await names()).toContain('2026-05-05-update-2.md');
  });

  it('names a title with no letters or numbers sensibly', async () => {
    await saveSite(site, { updates: [{ title: '🎉🎉', date: '2026-05-05', body: 'x' }] });
    expect(await names()).toEqual(['2026-05-05-update.md']);
    expect(newName('2026-01-01', 'Ünïcode  Tïtle', new Set())).toBe('2026-01-01-unicode-title.md');
    expect(newName('2026-01-01', 'x'.repeat(200), new Set()).length).toBeLessThan(70);
  });
});

describe('editing', () => {
  const hand =
    '---\ntitle: Original\ndate: 2026-02-02\nauthor: Sam\ntags:\n  - one\n  - two\n---\n\nOld body\n';

  it('keeps the file name and every other line at the top', async () => {
    await put('my note.md', hand);
    const [entry] = await listUpdates(site);
    await saveSite(site, {
      updates: [
        {
          name: 'my note.md',
          version: entry?.version,
          title: 'Renamed',
          date: '2026-03-03',
          body: 'New body',
        },
      ],
    });
    expect(await names()).toEqual(['my note.md']);
    expect(await get('my note.md')).toBe(
      '---\ntitle: Renamed\ndate: 2026-03-03\nauthor: Sam\ntags:\n  - one\n  - two\n---\n\nNew body\n',
    );
    expect(await backups()).toHaveLength(1);
    expect((await backups())[0]).toMatch(/^update-my note~/);
  });

  it('changes only the text when the title and date are the same', async () => {
    await put('n.md', '---\ntitle:   "Original"   # kept\ndate: 2026-02-02\n---\n\nOld\n');
    const [entry] = await listUpdates(site);
    await saveSite(site, {
      updates: [
        {
          name: 'n.md',
          version: entry?.version,
          title: 'Original',
          date: '2026-02-02',
          body: 'New',
        },
      ],
    });
    expect(await get('n.md')).toBe(
      '---\ntitle:   "Original"   # kept\ndate: 2026-02-02\n---\n\nNew\n',
    );
  });

  it('keeps Windows line endings', async () => {
    await put('w.md', hand.replaceAll('\n', '\r\n'));
    const [entry] = await listUpdates(site);
    await saveSite(site, {
      updates: [
        {
          name: 'w.md',
          version: entry?.version,
          title: 'Original',
          date: '2026-02-02',
          body: 'A\n\nB',
        },
      ],
    });
    const text = await get('w.md');
    expect(text.replaceAll('\r\n', '')).not.toContain('\n');
    expect(text).toContain('\r\n\r\nA\r\n\r\nB\r\n');
  });

  it('writes nothing, and makes no backup, when nothing changed', async () => {
    await put('same.md', hand);
    const [entry] = await listUpdates(site);
    const result = await saveSite(site, {
      updates: [
        {
          name: 'same.md',
          version: entry?.version,
          title: 'Original',
          date: '2026-02-02',
          body: 'Old body',
        },
      ],
    });
    expect(result.updatesSaved).toEqual({ created: 0, edited: 0, deleted: 0 });
    expect(await backups()).toEqual([]);
    expect(await get('same.md')).toBe(hand);
  });

  it('repairs a file whose title or date was unreadable', async () => {
    await put('bad.md', '---\ntitle: [\nauthor: Sam\n---\n\nText\n');
    const [entry] = await listUpdates(site);
    expect(entry?.problem).not.toBeNull();
    await saveSite(site, {
      updates: [
        {
          name: 'bad.md',
          version: entry?.version,
          title: 'Fixed',
          date: '2026-04-04',
          body: 'Text',
        },
      ],
    });
    expect((await listUpdates(site))[0]).toMatchObject({
      title: 'Fixed',
      date: '2026-04-04',
      problem: null,
    });
    expect(await get('bad.md')).toContain('author: Sam');
  });

  it('reports a file changed elsewhere, and saves nothing else, until it is accepted', async () => {
    await put('c.md', hand);
    const [entry] = await listUpdates(site);
    await put('c.md', hand.replace('Old body', 'Changed elsewhere'));
    const refused = await failure({
      story: 'Story text',
      storyVersion: null,
      updates: [
        {
          name: 'c.md',
          version: entry?.version,
          title: 'Original',
          date: '2026-02-02',
          body: 'Mine',
        },
      ],
    });
    expect(refused.status).toBe(409);
    expect(refused.details['conflicts']).toEqual([
      { file: 'content/updates/c.md', version: expect.any(String) as string },
    ]);
    expect(existsSync(path.join(site, 'content', 'story.md'))).toBe(false);
    expect(await get('c.md')).toContain('Changed elsewhere');

    const [now] = await listUpdates(site);
    await saveSite(site, {
      updates: [
        {
          name: 'c.md',
          version: now?.version,
          title: 'Original',
          date: '2026-02-02',
          body: 'Mine',
        },
      ],
    });
    expect(await get('c.md')).toContain('Mine');
    expect((await backups()).some((name) => name.startsWith('update-c~'))).toBe(true);
  });
});

describe('deleting', () => {
  it('keeps a copy, and only after the version matches', async () => {
    await put('d.md', '---\ntitle: D\ndate: 2026-01-01\n---\n\nBody D\n');
    await put('e.md', '---\ntitle: E\ndate: 2026-01-02\n---\n\nBody E\n');
    const entries = await listUpdates(site);
    const d = entries.find((entry) => entry.name === 'd.md');
    const stale = await failure({ deletions: [{ name: 'd.md', version: 'not-the-version' }] });
    expect(stale.status).toBe(409);
    expect(await names()).toEqual(['d.md', 'e.md']);

    const result = await saveSite(site, { deletions: [{ name: 'd.md', version: d?.version }] });
    expect(result.updatesSaved.deleted).toBe(1);
    expect(await names()).toEqual(['e.md']);
    const [copy] = await backups();
    expect(copy).toMatch(/^update-d~/);
    expect(await readFile(path.join(site, '.backups', copy ?? ''), 'utf8')).toContain('Body D');
  });

  it('treats an update already gone as done', async () => {
    const result = await saveSite(site, { deletions: [{ name: 'gone.md', version: 'x' }] });
    expect(result.updatesSaved.deleted).toBe(0);
  });

  it('does not let updates push the story backups out', async () => {
    await saveSite(site, { story: 'one', storyVersion: null });
    for (let round = 0; round < 12; round += 1) {
      const [entry] = await listUpdates(site);
      await saveSite(site, {
        updates: [
          entry
            ? {
                name: entry.name,
                version: entry.version,
                title: 'T',
                date: '2026-01-01',
                body: `v${String(round)}`,
              }
            : { title: 'T', date: '2026-01-01', body: 'v' },
        ],
      });
    }
    await saveSite(site, {
      story: 'two',
      storyVersion: (await readSite(site)).story?.version ?? null,
    });
    const all = await backups();
    expect(all.filter((name) => name.startsWith('story~'))).toHaveLength(1);
    expect(all.filter((name) => name.startsWith('update-')).length).toBeLessThanOrEqual(10);
  });
});

describe('refusing', () => {
  const ok = { title: 'T', date: '2026-01-01', body: 'x' };

  it('names every problem, by place, and writes nothing', async () => {
    const error = await failure({
      story: 'Not saved either',
      updates: [
        ok,
        { title: '  ', date: '2026-02-30', body: '   ' },
        { title: 5, date: 7, body: null },
      ],
    });
    expect(error.status).toBe(422);
    expect(error.details['issues']).toEqual([
      { path: 'updates[1].title', message: 'Enter a title.' },
      { path: 'updates[1].date', message: 'This is not a real date.' },
      { path: 'updates[1].body', message: 'Write the update.' },
      { path: 'updates[2].title', message: 'Enter a title.' },
      { path: 'updates[2].date', message: 'Enter a date.' },
      { path: 'updates[2].body', message: 'Write the update.' },
    ]);
    expect(await names()).toEqual([]);
    expect(existsSync(path.join(site, 'content', 'story.md'))).toBe(false);
  });

  it('refuses names that leave the updates folder or hide a file', async () => {
    await writeFile(path.join(site, 'content', 'story.md'), 'story');
    await writeFile(path.join(root, 'outside.md'), 'outside');
    for (const name of [
      '../story.md',
      '..\\story.md',
      '../../outside.md',
      'sub/x.md',
      'sub\\x.md',
      '.hidden.md',
      'x.txt',
      'x.md\u0000.txt',
      'C:\\x.md',
      'a:b.md',
      '',
      '.md',
      `${'a'.repeat(200)}.md`,
      42,
      {},
    ]) {
      const asEdit = await failure({ updates: [{ ...ok, name, version: null }] });
      expect(asEdit.status, String(name)).toBe(400);
      const asDelete = await failure({ deletions: [{ name, version: null }] });
      expect(asDelete.status, String(name)).toBe(400);
    }
    expect(await readFile(path.join(site, 'content', 'story.md'), 'utf8')).toBe('story');
    expect(await readFile(path.join(root, 'outside.md'), 'utf8')).toBe('outside');
  });

  it('refuses the same file twice in one save', async () => {
    await put('x.md', '---\ntitle: X\ndate: 2026-01-01\n---\nx');
    const error = await failure({
      updates: [{ ...ok, name: 'x.md', version: null }],
      deletions: [{ name: 'X.md', version: null }],
    });
    expect(error.status).toBe(400);
  });

  it('refuses malformed requests and too many changes', async () => {
    expect((await failure({ updates: 'nope' })).status).toBe(400);
    expect((await failure({ deletions: { name: 'x.md' } })).status).toBe(400);
    expect((await failure({ updates: Array.from({ length: 101 }, () => ok) })).status).toBe(413);
    expect((await failure({ updates: [{ ...ok, body: 'x'.repeat(200_001) }] })).status).toBe(422);
    expect(await names()).toEqual([]);
  });
});

describe('the file text', () => {
  it('reads front matter written several ways', () => {
    for (const head of ['title: T\ndate: 2026-01-01', 'date: "2026-01-01"\ntitle: "T"']) {
      expect(parseUpdate('f.md', `---\n${head}\n---\n\nBody\n`, 'v')).toMatchObject({
        title: 'T',
        date: '2026-01-01',
        problem: null,
      });
    }
  });

  it('checks a title, date and text the way the page does', () => {
    expect(
      checkUpdate({ title: 'x'.repeat(201), date: '2026-01-01', body: 'b' }, 0, 100).issues,
    ).toHaveLength(1);
    expect(checkUpdate({ title: 'T', date: '2026-13-01', body: 'b' }, 0, 100).issues).toHaveLength(
      1,
    );
    expect(
      checkUpdate({ title: 'T', date: '2026-01-01', body: 'b'.repeat(101) }, 0, 100).issues,
    ).toHaveLength(1);
    expect(
      checkUpdate({ title: 'T\u202e', date: '2026-01-01', body: '\n\nb \n\n' }, 0, 100).value,
    ).toEqual({
      title: 'T',
      date: '2026-01-01',
      body: 'b',
    });
  });

  it('accepts only plain file names', () => {
    expect(['a.md', '2026-01-01-x.md', 'My Note.md', 'ünï.md'].every(isUpdateName)).toBe(true);
    expect(['', '.md', '../a.md', 'a/b.md', '.a.md', 'a.txt', 'a.md.txt'].some(isUpdateName)).toBe(
      false,
    );
  });

  it('adds front matter to a file that had none', () => {
    expect(updateFile('Just text\n', { title: 'T', date: '2026-01-01', body: 'New' })).toBe(
      '---\ntitle: T\ndate: 2026-01-01\n---\n\nNew\n',
    );
  });
});
