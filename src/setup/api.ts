/** Requests to the setup tool's own server, on this computer. */
import type { Photo, TextFile, UpdateEntry } from './server/files.ts';
import type { ConfigIssue } from '../core/config/load.ts';

export type { Photo, UpdateEntry };

export interface SiteState {
  folder: string;
  isProjectSiteFolder: boolean;
  siteKind: 'sample' | 'personal' | 'custom';
  previewUrl: string | null;
  config: TextFile | null;
  story: TextFile | null;
  photos: Photo[];
  updates: UpdateEntry[];
}

export interface Saved {
  saved: string[];
  backedUp: boolean;
  updates: UpdateEntry[];
  updatesSaved: { created: number; edited: number; deleted: number };
  configVersion: string | null;
  storyVersion: string | null;
}

interface Failure {
  error?: string;
  issues?: ConfigIssue[];
  conflicts?: { file: string; version: string | null }[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly details: Failure;

  constructor(status: number, message: string, details: Failure = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

// Created each time the tool starts; the owner never sees or types it.
const key = document.querySelector<HTMLMetaElement>('meta[name="setup-key"]')?.content ?? '';

async function call(path: string, body?: { type: string; data: string | Blob }) {
  let response: Response;
  try {
    response = await fetch(`/setup/api/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-setup-key': key, ...(body ? { 'content-type': body.type } : {}) },
      ...(body ? { body: body.data } : {}),
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(
      0,
      'The setup tool did not answer. Check that "npm run setup" is still running.',
    );
  }
  if (response.ok) return response;
  const details = (await response.json().catch(() => ({}))) as Failure;
  throw new ApiError(
    response.status,
    details.error ?? `The request failed (${String(response.status)}).`,
    details,
  );
}

export const readState = async () => (await (await call('state')).json()) as SiteState;

export const save = async (changes: Record<string, unknown>) =>
  (await (
    await call('save', { type: 'application/json', data: JSON.stringify(changes) })
  ).json()) as Saved;

export const uploadPhoto = async (file: Blob) =>
  (await (await call('photos', { type: 'application/octet-stream', data: file })).json()) as Photo;

export const thumbnail = async (src: string) =>
  URL.createObjectURL(await (await call(`thumbnail?src=${encodeURIComponent(src)}`)).blob());
