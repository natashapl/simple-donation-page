/**
 * Everything the setup tool reads and writes. Write targets are fixed here:
 * the configuration, the story, new photos and backups, inside the site folder.
 * No request chooses a path to write.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { reviewConfig, writeConfigFile, type RawConfig } from '../../core/config/edit.ts';
import { parseConfig, type ConfigIssue } from '../../core/config/load.ts';
import { missingFiles } from '../../integrations/site.ts';

export const LIMITS = {
  saveBytes: 1024 * 1024,
  storyCharacters: 200_000,
  photoBytes: 25 * 1024 * 1024,
  backups: 10,
};

const CONFIG = 'site.config.json';
const STORY = 'content/story.md';
const PHOTO = /^photos\/(?!\.)[^/\\?#*:]+\.(jpe?g|png|webp|avif)$/i;

export class SetupError extends Error {
  readonly status: number;
  readonly details: Record<string, unknown>;

  constructor(status: number, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'SetupError';
    this.status = status;
    this.details = details;
  }
}

export interface TextFile {
  text: string;
  /** Changes whenever the file's bytes do. */
  version: string;
}

export interface Photo {
  src: string;
  width: number;
  height: number;
}

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

async function readText(file: string): Promise<TextFile | null> {
  try {
    const bytes = await readFile(file);
    return {
      text: bytes.toString('utf8').replace(/^﻿/, ''),
      version: createHash('sha256').update(bytes).digest('hex'),
    };
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** Creates a folder of the site if needed and refuses one that leads elsewhere. */
async function folder(siteDir: string, name: string): Promise<string> {
  await mkdir(siteDir, { recursive: true });
  const target = path.join(siteDir, name);
  await mkdir(target, { recursive: true });
  const [root, resolved] = await Promise.all([realpath(siteDir), realpath(target)]);
  if (resolved !== path.join(root, name)) {
    throw new SetupError(409, `"${name}" in the site folder is a link to another place.`);
  }
  return target;
}

/** Replaces a file in one step, so an interruption never leaves half a file. */
async function replace(file: string, content: string): Promise<void> {
  const temporary = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  await writeFile(temporary, content, { flag: 'wx' });
  try {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await rename(temporary, file);
        return;
      } catch (error) {
        // Windows briefly locks files that a scanner or sync tool is reading.
        const { code = '' } = error as NodeJS.ErrnoException;
        if (attempt === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(code)) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 50));
      }
    }
  } finally {
    await rm(temporary, { force: true });
  }
}

async function backUp(siteDir: string, name: string, current: TextFile): Promise<void> {
  const backups = await folder(siteDir, '.backups');
  const { name: stem, ext } = path.parse(name);
  const time = new Date().toISOString().replace(/[:.]/g, '-');
  const unique = randomBytes(2).toString('hex');
  await writeFile(path.join(backups, `${stem}~${time}-${unique}${ext}`), current.text, {
    flag: 'wx',
  });
  const older = (await readdir(backups))
    .filter((file) => file.startsWith(`${stem}~`) && file.endsWith(ext))
    .sort()
    .slice(0, -LIMITS.backups);
  await Promise.all(older.map((file) => rm(path.join(backups, file), { force: true })));
}

/**
 * Opens a photo from memory. Given a path, the image library can keep the file
 * mapped, and Windows then refuses to let the owner replace it.
 */
const openPhoto = async (file: string) => sharp(await readFile(file));

async function photoSize(file: string): Promise<{ width: number; height: number }> {
  const { width, height, orientation = 1 } = await (await openPhoto(file)).metadata();
  // Orientations 5 to 8 turn the picture on its side.
  return orientation >= 5 ? { width: height, height: width } : { width, height };
}

export async function listPhotos(siteDir: string): Promise<Photo[]> {
  let names: string[];
  try {
    names = await readdir(path.join(siteDir, 'photos'));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const photos = await Promise.all(
    names
      .map((name) => `photos/${name}`)
      .filter((src) => PHOTO.test(src))
      .map(async (src) => {
        try {
          return { src, ...(await photoSize(path.join(siteDir, src))) };
        } catch {
          return null;
        }
      }),
  );
  return photos
    .filter((photo) => photo !== null)
    .sort((a, b) => a.src.localeCompare(b.src, 'en', { numeric: true }));
}

export async function readSite(siteDir: string) {
  const [config, story, photos] = await Promise.all([
    readText(path.join(siteDir, CONFIG)),
    readText(path.join(siteDir, STORY)),
    listPhotos(siteDir),
  ]);
  return { config, story, photos };
}

export interface SaveRequest {
  /** Present only when the page changed the settings. */
  config?: unknown;
  configVersion?: string | null;
  /** Present only when the page changed the story. */
  story?: unknown;
  storyVersion?: string | null;
}

function checkConfig(siteDir: string, value: unknown): RawConfig {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new SetupError(400, 'The configuration must be an object.');
  }
  const config = value as RawConfig;
  const issues: ConfigIssue[] = reviewConfig(config).errors;
  if (issues.length === 0) issues.push(...missingFiles(siteDir, parseConfig(config).config));
  if (issues.length > 0) {
    throw new SetupError(422, 'The configuration is not valid.', { issues });
  }
  return config;
}

function sameJson(text: string, value: unknown): boolean {
  try {
    return JSON.stringify(JSON.parse(text)) === JSON.stringify(value);
  } catch {
    return false;
  }
}

const unix = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');

interface Write {
  name: string;
  content: string;
  current: TextFile | null;
}

async function save(siteDir: string, request: SaveRequest) {
  const writes: Write[] = [];
  const conflicts: { file: string; version: string | null }[] = [];

  const plan = async (
    name: string,
    expected: unknown,
    content: Write['content'] | null,
    unchanged: (current: TextFile | null) => boolean,
  ) => {
    const current = await readText(path.join(siteDir, name));
    if (content === null || unchanged(current)) return;
    const version = current?.version ?? null;
    if (version !== (expected ?? null)) conflicts.push({ file: name, version });
    // Keep the line endings the file already uses.
    const ending = current?.text.includes('\r\n') ? '\r\n' : '\n';
    writes.push({ name, content: content.replace(/\r\n?|\n/g, ending), current });
  };

  if (request.config !== undefined) {
    const config = checkConfig(siteDir, request.config);
    await plan(CONFIG, request.configVersion, writeConfigFile(config), (current) =>
      current ? sameJson(current.text, config) : false,
    );
  }
  if (request.story !== undefined) {
    const { story } = request;
    if (typeof story !== 'string' || story.length > LIMITS.storyCharacters) {
      throw new SetupError(413, 'The story is too long to save.');
    }
    const text = unix(story);
    await plan(STORY, request.storyVersion, text ? `${text}\n` : '', (current) =>
      current ? unix(current.text) === text : text.trim() === '',
    );
  }

  // Nothing is written unless everything can be.
  if (conflicts.length > 0) {
    throw new SetupError(409, 'Files changed since they were opened.', { conflicts });
  }
  for (const { name, content, current } of writes) {
    const parent = await folder(siteDir, path.dirname(name) === '.' ? '' : path.dirname(name));
    if (current) await backUp(siteDir, path.basename(name), current);
    await replace(path.join(parent, path.basename(name)), content);
  }
  const after = await readSite(siteDir);
  return {
    saved: writes.map((write) => write.name),
    backedUp: writes.some((write) => write.current !== null),
    configVersion: after.config?.version ?? null,
    storyVersion: after.story?.version ?? null,
  };
}

let queue: Promise<unknown> = Promise.resolve();

/** Runs file changes one at a time. */
function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => undefined);
  return result;
}

export const saveSite = (siteDir: string, request: SaveRequest) =>
  inTurn(() => save(siteDir, request));

const CONVERT = 'Save or export it as JPEG, PNG or WebP, then add it again.';

async function add(siteDir: string, bytes: Buffer): Promise<Photo> {
  let metadata;
  try {
    metadata = await sharp(bytes).metadata();
  } catch {
    throw new SetupError(415, `That file is not a photo this tool can read. ${CONVERT}`);
  }
  const { format, compression } = metadata;
  if (format === 'heif' && compression !== 'av1') {
    throw new SetupError(415, `iPhone HEIC photos are not supported. ${CONVERT}`);
  }
  const type = format === 'heif' ? 'avif' : format;
  if (type !== 'jpeg' && type !== 'png' && type !== 'webp' && type !== 'avif') {
    throw new SetupError(
      415,
      `${String(format).toUpperCase()} files are not supported. ${CONVERT}`,
    );
  }
  // Orientation is applied to the pixels; no metadata is carried over.
  const upright = sharp(bytes).rotate();
  const encoded = {
    jpeg: () => upright.jpeg({ quality: 92 }),
    png: () => upright.png(),
    webp: () => upright.webp({ quality: 92 }),
    avif: () => upright.avif({ quality: 80 }),
  }[type]();
  let result;
  try {
    result = await encoded.toBuffer({ resolveWithObject: true });
  } catch {
    throw new SetupError(415, `That photo appears to be damaged. ${CONVERT}`);
  }
  const photos = await folder(siteDir, 'photos');
  // Neutral names: an original file name could reveal a person or a place.
  const taken = (await readdir(photos)).flatMap((name) => {
    const number = /^photo-(\d+)\./.exec(name)?.[1];
    return number ? [Number(number)] : [];
  });
  const name = `photo-${String(Math.max(0, ...taken) + 1)}.${type === 'jpeg' ? 'jpg' : type}`;
  await writeFile(path.join(photos, name), result.data, { flag: 'wx' });
  return { src: `photos/${name}`, width: result.info.width, height: result.info.height };
}

export const addPhoto = (siteDir: string, bytes: Buffer) => inTurn(() => add(siteDir, bytes));

/** A small preview of a photo already in the folder. */
export async function thumbnail(siteDir: string, src: string): Promise<Buffer> {
  const missing = new SetupError(404, 'No such photo.');
  if (!PHOTO.test(src)) throw missing;
  try {
    const [photos, file] = await Promise.all([
      realpath(path.join(siteDir, 'photos')),
      realpath(path.join(siteDir, src)),
    ]);
    if (path.dirname(file) !== photos) throw missing;
    return await (
      await openPhoto(file)
    )
      .rotate()
      .resize({ width: 240, height: 240, fit: 'inside', withoutEnlargement: true })
      .webp()
      .toBuffer();
  } catch {
    throw missing;
  }
}
