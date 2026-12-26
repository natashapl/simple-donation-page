/**
 * The setup tool's requests, served from a temporary folder by a real HTTP
 * server so that headers can be forged the way an attacker could.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, request, type OutgoingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setupHandler } from '../../src/setup/server/handler.ts';

const KEY = randomBytes(32).toString('base64url');
let root = '';
let siteDir = '';
let server: Server;
let port = 0;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'donation-setup-'));
  siteDir = path.join(root, 'site');
  const handler = setupHandler({ root, siteDir, key: KEY });
  server = createServer((incoming, outgoing) => {
    handler(incoming, outgoing, () => {
      outgoing.end('page');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.close();
  await rm(root, { recursive: true, force: true });
});

beforeEach(async () => {
  await rm(siteDir, { recursive: true, force: true });
});

interface Options {
  method?: string;
  headers?: OutgoingHttpHeaders;
  body?: string | Buffer;
}

interface Reply {
  status: number;
  headers: Record<string, unknown>;
  body: Buffer;
  json: Record<string, unknown>;
}

function send(url: string, { method = 'GET', headers = {}, body }: Options = {}) {
  return new Promise<Reply>((resolve, reject) => {
    // A header set to undefined is one the request does not send.
    const sent = Object.fromEntries(
      Object.entries(headers).filter(([, value]) => value !== undefined),
    );
    const outgoing = request(
      { host: '127.0.0.1', port, path: url, method, headers: sent },
      (incoming) => {
        const chunks: Buffer[] = [];
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
        incoming.on('end', () => {
          const data = Buffer.concat(chunks);
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(data.toString()) as Record<string, unknown>;
          } catch {
            // Not every reply is JSON.
          }
          resolve({
            status: incoming.statusCode ?? 0,
            headers: incoming.headers,
            body: data,
            json,
          });
        });
      },
    );
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

/** Headers a browser sends from the setup page itself. */
const own = (extra: OutgoingHttpHeaders = {}): OutgoingHttpHeaders => ({
  host: `localhost:${String(port)}`,
  'x-setup-key': KEY,
  'sec-fetch-site': 'same-origin',
  ...extra,
});

const post = (url: string, type: string, body: string | Buffer, extra: OutgoingHttpHeaders = {}) =>
  send(url, {
    method: 'POST',
    headers: own({
      origin: `http://localhost:${String(port)}`,
      'content-type': type,
      'content-length': Buffer.byteLength(body),
      ...extra,
    }),
    body,
  });

const save = (changes: unknown, extra?: OutgoingHttpHeaders) =>
  post('/setup/api/save', 'application/json', JSON.stringify(changes), extra);
const upload = (body: Buffer, extra?: OutgoingHttpHeaders) =>
  post('/setup/api/photos', 'application/octet-stream', body, extra);
const state = async () => (await send('/setup/api/state', { headers: own() })).json;
const read = (file: string) => readFile(path.join(siteDir, file), 'utf8');
const put = async (file: string, content: string | Buffer) => {
  await mkdir(path.dirname(path.join(siteDir, file)), { recursive: true });
  await writeFile(path.join(siteDir, file), content);
};
const backups = async () =>
  existsSync(path.join(siteDir, '.backups'))
    ? (await readdir(path.join(siteDir, '.backups'))).sort()
    : [];

const config = (extra: Record<string, unknown> = {}) => ({
  page: { title: 'Fictional page' },
  recipient: { name: 'Alex Rivera' },
  payment: { paypal: { environment: 'demo' } },
  ...extra,
});
const version = (reply: Reply | Record<string, unknown>, file: 'config' | 'story') => {
  const body = ('json' in reply ? reply.json : reply) as Record<
    string,
    { version?: string } | null
  >;
  return body[file]?.version;
};

const image = (format: 'jpeg' | 'png' | 'webp' | 'avif' | 'gif' | 'tiff', size = [40, 30]) =>
  sharp({
    create: {
      width: size[0] ?? 40,
      height: size[1] ?? 30,
      channels: 3,
      background: '#336699',
    },
  })
    .toFormat(format)
    .toBuffer();

describe('who may ask', () => {
  const ATTEMPTS: [string, OutgoingHttpHeaders][] = [
    ['no key', { 'x-setup-key': undefined }],
    ['a wrong key', { 'x-setup-key': `${KEY.slice(1)}a` }],
    ['a short key', { 'x-setup-key': 'a' }],
    ['another website', { origin: 'https://evil.example' }],
    ['another local program', { origin: 'http://localhost:1' }],
    ['a null origin', { origin: 'null' }],
    ['a cross-site fetch', { 'sec-fetch-site': 'cross-site' }],
    ['a same-site fetch', { 'sec-fetch-site': 'same-site' }],
  ];

  it.each(ATTEMPTS)('refuses a save with %s and writes nothing', async (_name, headers) => {
    const reply = await save({ config: config() }, headers);
    expect(reply.status).toBe(403);
    expect(existsSync(siteDir)).toBe(false);
  });

  it.each(ATTEMPTS)('refuses an upload with %s', async (_name, headers) => {
    expect((await upload(await image('png'), headers)).status).toBe(403);
    expect(existsSync(siteDir)).toBe(false);
  });

  it.each(ATTEMPTS.filter(([name]) => !name.includes('origin') && !name.includes('local')))(
    'refuses to show files with %s',
    async (_name, headers) => {
      await put('site.config.json', '{"secretish":true}');
      for (const url of ['/setup/api/state', '/setup/api/thumbnail?src=photos/a.png']) {
        const reply = await send(url, { headers: own(headers) });
        expect(reply.status).toBe(403);
        expect(reply.body.toString()).not.toContain('secretish');
      }
    },
  );

  it.each([
    ['a rebound domain name', 'evil.example'],
    ['a rebound name with the port', 'evil.example:PORT'],
    ['another port', 'localhost:1'],
    ['no port', 'localhost'],
    ['a look-alike', 'localhost.evil.example:PORT'],
  ])('refuses every address under %s', async (_name, host) => {
    const headers = { host: host.replace('PORT', String(port)) };
    for (const url of ['/setup', '/setup/api/state', '/@fs/anything']) {
      const reply = await send(url, { headers: own(headers) });
      expect(reply.status).toBe(403);
      expect(reply.body.toString()).not.toBe('page');
    }
  });

  it('requires the browser to say where a change comes from', async () => {
    const reply = await save({ config: config() }, { origin: undefined });
    expect(reply.status).toBe(403);
  });

  it.each([
    'text/plain',
    'application/x-www-form-urlencoded',
    'multipart/form-data; boundary=x',
    'application/json; charset=utf-8',
  ])('refuses the content type %s', async (type) => {
    const reply = await post('/setup/api/save', type, JSON.stringify({ config: config() }));
    expect(reply.status).toBe(403);
    expect(existsSync(siteDir)).toBe(false);
  });

  it.each(['OPTIONS', 'PUT', 'DELETE', 'GET'])('refuses %s for a change', async (method) => {
    const reply = await send('/setup/api/save', { method, headers: own() });
    expect(reply.status).toBe(403);
    expect(reply.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('forbids framing and cross-origin reading of everything', async () => {
    for (const url of ['/setup', '/setup/api/state', '/src/anything.ts']) {
      const { headers } = await send(url, { headers: own() });
      expect(headers).toMatchObject({
        'x-frame-options': 'DENY',
        'content-security-policy': "frame-ancestors 'none'",
        'cross-origin-resource-policy': 'same-origin',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      });
      expect(headers['access-control-allow-origin']).toBeUndefined();
    }
  });
});

describe('saving', () => {
  it('describes an empty folder', async () => {
    expect(await state()).toEqual({
      folder: 'site',
      isProjectSiteFolder: true,
      siteKind: 'sample',
      previewUrl: null,
      config: null,
      story: null,
      photos: [],
      updates: [],
    });
  });

  it('creates the files, then replaces them keeping backups', async () => {
    const first = await save({ config: config(), configVersion: null, story: 'One' });
    expect(first.json).toMatchObject({
      saved: ['site.config.json', 'content/story.md'],
      backedUp: false,
    });
    expect(JSON.parse(await read('site.config.json'))).toEqual(config());
    expect(await read('content/story.md')).toBe('One\n');
    expect(await backups()).toEqual([]);

    const now = await state();
    const second = await save({
      config: config({ somethingNew: [1] }),
      configVersion: version(now, 'config'),
      story: 'Two',
      storyVersion: version(now, 'story'),
    });
    expect(second.status).toBe(200);
    expect(second.json['backedUp']).toBe(true);
    const kept = await backups();
    expect(kept).toHaveLength(2);
    expect(await read(`.backups/${kept[0] ?? ''}`)).toContain('Fictional page');
    expect(await read(`.backups/${kept[1] ?? ''}`)).toBe('One\n');
  });

  it('leaves unchanged files exactly as they are', async () => {
    const compact = JSON.stringify(config());
    await put('site.config.json', compact);
    await put('content/story.md', 'Same\r\ntext\r\n');
    const reply = await save({
      config: config(),
      configVersion: 'anything',
      story: 'Same\ntext',
      storyVersion: 'anything',
    });
    expect(reply.json['saved']).toEqual([]);
    expect(await read('site.config.json')).toBe(compact);
    expect(await read('content/story.md')).toBe('Same\r\ntext\r\n');
  });

  it('keeps the line endings a file already uses', async () => {
    await put('content/story.md', 'Old\r\n');
    const now = await state();
    await save({ story: 'New\n\nlines', storyVersion: version(now, 'story') });
    expect(await read('content/story.md')).toBe('New\r\n\r\nlines\r\n');
  });

  it('writes nothing when a file changed since it was opened', async () => {
    await save({ config: config(), story: 'Mine' });
    const opened = await state();
    await put('content/story.md', 'Edited elsewhere\n');
    const changes = {
      config: config({ somethingNew: 1 }),
      configVersion: version(opened, 'config'),
      story: 'Mine again',
      storyVersion: version(opened, 'story'),
    };
    const reply = await save(changes);
    expect(reply.status).toBe(409);
    const conflicts = reply.json['conflicts'] as { file: string; version: string }[];
    expect(conflicts.map((conflict) => conflict.file)).toEqual(['content/story.md']);
    expect(await read('content/story.md')).toBe('Edited elsewhere\n');
    expect(await read('site.config.json')).not.toContain('somethingNew');

    // After the owner agrees, the newer version is replaced and kept.
    expect((await save({ ...changes, storyVersion: conflicts[0]?.version })).status).toBe(200);
    expect(await read('content/story.md')).toBe('Mine again\n');
    const kept = await Promise.all((await backups()).map((file) => read(`.backups/${file}`)));
    expect(kept).toContain('Edited elsewhere\n');
  });

  it('does not overwrite a file that appeared meanwhile', async () => {
    await put('content/story.md', 'Already here\n');
    const reply = await save({ story: 'New', storyVersion: null });
    expect(reply.status).toBe(409);
    expect(await read('content/story.md')).toBe('Already here\n');
  });

  it('touches only the part that was sent', async () => {
    await put('site.config.json', 'not valid');
    const reply = await save({ story: 'Only the story' });
    expect(reply.json['saved']).toEqual(['content/story.md']);
    expect(await read('site.config.json')).toBe('not valid');
  });

  it('does not create an empty story', async () => {
    expect((await save({ story: '  \n' })).json['saved']).toEqual([]);
    expect(existsSync(path.join(siteDir, 'content/story.md'))).toBe(false);
  });

  it('keeps the newest ten backups of each file', async () => {
    for (let index = 0; index < 14; index += 1) {
      const now = await state();
      await save({
        story: `Version ${String(index)}`,
        storyVersion: version(now, 'story') ?? null,
      });
    }
    const kept = await backups();
    expect(kept).toHaveLength(10);
    expect(await read(`.backups/${kept.at(-1) ?? ''}`)).toBe('Version 12\n');
  });

  it.each([
    ['an invalid setting', config({ page: { title: '' } }), 'page.title'],
    ['a secret', config({ apiToken: 'x' }), 'apiToken'],
    ['tracking without an address', config({ mode: 'tracked' }), 'tracking.totalsUrl'],
    [
      'a photo that is missing',
      config({ photos: [{ src: 'photos/a.jpg', alt: 'a' }] }),
      'photos[0].src',
    ],
    [
      'a path outside the folder',
      config({ photos: [{ src: '../../a.jpg', alt: 'a' }] }),
      'photos[0].src',
    ],
  ])('refuses %s and writes nothing, not even the story', async (_name, value, setting) => {
    const reply = await save({ config: value, story: 'Story' });
    expect(reply.status).toBe(422);
    const issues = reply.json['issues'] as { path: string }[];
    expect(issues.map((issue) => issue.path)).toContain(setting);
    expect(existsSync(path.join(siteDir, 'site.config.json'))).toBe(false);
    expect(existsSync(path.join(siteDir, 'content/story.md'))).toBe(false);
  });

  it.each(['[]', '"x"', 'null', '{ nope'])('refuses the request body %s', async (body) => {
    expect((await post('/setup/api/save', 'application/json', body)).status).toBe(400);
  });

  it('ignores any file name in the request', async () => {
    await save({ story: 'x', file: '../escape.txt', path: '/escape.txt', storyPath: '../a' });
    expect(await readdir(root)).toEqual(['site']);
    expect(await readdir(siteDir)).toEqual(['content']);
  });

  it('refuses requests that are too large', async () => {
    const huge = await save({ story: 'x'.repeat(1024 * 1024 + 1) });
    expect(huge.status).toBe(413);
    expect((await save({ story: 'x'.repeat(200_001) })).status).toBe(413);
    expect(existsSync(path.join(siteDir, 'content/story.md'))).toBe(false);
  });

  it('will not write through a folder that leads elsewhere', async () => {
    const outside = path.join(root, 'outside');
    await mkdir(outside, { recursive: true });
    await mkdir(siteDir, { recursive: true });
    // A junction needs no special permission on Windows.
    await symlink(outside, path.join(siteDir, 'content'), 'junction');
    const reply = await save({ story: 'x' });
    expect(reply.status).toBe(409);
    expect(await readdir(outside)).toEqual([]);
    await rm(outside, { recursive: true, force: true });
  });
});

describe('photos', () => {
  it.each([
    ['jpeg', 'jpg'],
    ['png', 'png'],
    ['webp', 'webp'],
    ['avif', 'avif'],
  ] as const)('saves a %s under a neutral name', async (format, extension) => {
    const reply = await upload(await image(format));
    expect(reply.json).toEqual({ src: `photos/photo-1.${extension}`, width: 40, height: 30 });
    expect(await readdir(path.join(siteDir, 'photos'))).toEqual([`photo-1.${extension}`]);
  });

  it('removes metadata after turning the picture upright', async () => {
    const original = await sharp(await image('jpeg', [40, 30]))
      .withExif({
        IFD0: { Copyright: 'PRIVATE-MARKER', Orientation: '6' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1' },
      })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(original).metadata()).orientation).toBe(6);
    expect(original.includes('PRIVATE-MARKER')).toBe(true);

    const reply = await upload(original);
    expect(reply.json).toMatchObject({ width: 30, height: 40 });
    const stored = await readFile(path.join(siteDir, 'photos/photo-1.jpg'));
    const metadata = await sharp(stored).metadata();
    expect(stored.includes('PRIVATE-MARKER')).toBe(false);
    expect(metadata.exif).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
    expect([metadata.width, metadata.height]).toEqual([30, 40]);
  });

  it('numbers photos without replacing any', async () => {
    await put('photos/photo-7.png', await image('png'));
    await upload(await image('jpeg'));
    await Promise.all([upload(await image('png')), upload(await image('png'))]);
    expect((await readdir(path.join(siteDir, 'photos'))).sort()).toEqual([
      'photo-10.png',
      'photo-7.png',
      'photo-8.jpg',
      'photo-9.png',
    ]);
  });

  it.each([
    ['text', Buffer.from('not a photo'), /not a photo/],
    ['a script', Buffer.from('<script>alert(1)</script>'), /not a photo/],
    [
      'an SVG',
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>'),
      /SVG files are not supported/,
    ],
    ['an empty file', Buffer.alloc(0), /not a photo|too large/],
  ])('refuses %s', async (_name, bytes, message) => {
    const reply = await upload(bytes);
    expect(reply.status).toBe(415);
    expect(reply.json['error']).toMatch(message);
    expect(existsSync(path.join(siteDir, 'photos'))).toBe(false);
  });

  it.each(['gif', 'tiff'] as const)('refuses %s and says how to convert it', async (format) => {
    const reply = await upload(await image(format));
    expect(reply.status).toBe(415);
    expect(reply.json['error']).toMatch(/not supported.*JPEG, PNG or WebP/);
  });

  it('refuses a damaged photo', async () => {
    const whole = await image('jpeg', [400, 300]);
    const reply = await upload(whole.subarray(0, Math.floor(whole.length / 2)));
    expect(reply.status).toBe(415);
  });

  it('refuses a file over the limit', async () => {
    const reply = await upload(Buffer.alloc(25 * 1024 * 1024 + 1));
    expect(reply.status).toBe(413);
    expect(reply.json['error']).toMatch(/25 MB/);
  });

  it('leaves listed and previewed photos free to be replaced or deleted', async () => {
    await put('photos/a.jpg', await image('jpeg', [640, 400]));
    await state();
    await send('/setup/api/thumbnail?src=photos%2Fa.jpg', { headers: own() });
    await put('photos/a.jpg', await image('png', [10, 10]));
    expect((await state())['photos']).toEqual([{ src: 'photos/a.jpg', width: 10, height: 10 }]);
    await send('/setup/api/thumbnail?src=photos%2Fa.jpg', { headers: own() });
    await rm(path.join(siteDir, 'photos/a.jpg'));
    expect((await state())['photos']).toEqual([]);
  });

  it('lists the folder and previews only photos inside it', async () => {
    await put('photos/b.png', await image('png', [800, 600]));
    await put('photos/a photo.jpg', await image('jpeg'));
    await put('photos/notes.txt', 'x');
    await put('secret.png', await image('png'));
    expect((await state())['photos']).toEqual([
      { src: 'photos/a photo.jpg', width: 40, height: 30 },
      { src: 'photos/b.png', width: 800, height: 600 },
    ]);
    const preview = await send('/setup/api/thumbnail?src=photos%2Fb.png', { headers: own() });
    expect(preview.headers['content-type']).toBe('image/webp');
    expect((await sharp(preview.body).metadata()).width).toBe(240);
    for (const src of [
      'secret.png',
      'photos/../secret.png',
      'photos%2F..%2Fsecret.png',
      '../site.config.json',
      'photos/notes.txt',
      'photos/.hidden.png',
      'photos/missing.png',
      '',
    ]) {
      const reply = await send(`/setup/api/thumbnail?src=${src}`, { headers: own() });
      expect(reply.status, src).toBe(404);
    }
  });
});
