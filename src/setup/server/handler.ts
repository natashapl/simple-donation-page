/** The setup tool's local requests, run as middleware of its development server. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { LIMITS, SetupError, addPhoto, readSite, saveSite, thumbnail } from './files.ts';
import { isLocalRequest, protectResponse, refusal } from './security.ts';

export interface SetupContext {
  /** The project folder, used to describe where the site folder is. */
  root: string;
  siteDir: string;
  /** Created when the tool starts and placed in its page. */
  key: string;
  /** Where the page preview runs, when `npm run edit` started one beside the tool. */
  previewUrl?: string;
}

const API = '/setup/api/';

function reply(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

/** Reads a request body, keeping no more than the limit. */
async function readBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Keep draining, so that the refusal can still be delivered.
    if (size <= limit) chunks.push(chunk);
  }
  if (size > limit) {
    throw new SetupError(
      413,
      `That is too large. The limit is ${String(Math.round(limit / 1024 / 1024))} MB.`,
    );
  }
  return Buffer.concat(chunks);
}

function describeFolder({ root, siteDir, previewUrl }: SetupContext) {
  const relative = path.relative(root, siteDir);
  const inside = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  const shown = relative.replaceAll('\\', '/');
  return {
    folder: inside ? shown : siteDir,
    isProjectSiteFolder: relative === 'site',
    /** Which site this is: the fictional sample, the owner's page or another folder. */
    siteKind: shown === 'site' ? 'sample' : shown === 'private/site' ? 'personal' : 'custom',
    previewUrl: previewUrl ?? null,
  };
}

async function route(
  request: IncomingMessage,
  response: ServerResponse,
  context: SetupContext,
  url: URL,
): Promise<void> {
  const action = url.pathname.slice(API.length);
  const check = (contentType: string | null) => {
    const reason = refusal(request, context.key, contentType);
    if (reason) throw new SetupError(403, reason);
  };

  if (action === 'state') {
    check(null);
    reply(response, 200, { ...describeFolder(context), ...(await readSite(context.siteDir)) });
  } else if (action === 'thumbnail') {
    check(null);
    const image = await thumbnail(context.siteDir, url.searchParams.get('src') ?? '');
    response.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'no-store' });
    response.end(image);
  } else if (action === 'save') {
    check('application/json');
    const body = await readBody(request, LIMITS.saveBytes);
    let value: unknown;
    try {
      value = JSON.parse(body.toString('utf8'));
    } catch {
      throw new SetupError(400, 'The request is not valid JSON.');
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new SetupError(400, 'The request is not valid.');
    }
    reply(response, 200, await saveSite(context.siteDir, value));
  } else if (action === 'photos') {
    check('application/octet-stream');
    const bytes = await readBody(request, LIMITS.photoBytes);
    reply(response, 200, await addPhoto(context.siteDir, bytes));
  } else {
    throw new SetupError(404, 'Unknown request.');
  }
}

export function setupHandler(context: SetupContext) {
  return (request: IncomingMessage, response: ServerResponse, next: () => void): void => {
    // Applies to every file the server offers, not only the requests below.
    if (!isLocalRequest(request)) {
      response.writeHead(403, { 'Content-Type': 'text/plain' });
      response.end('The setup tool only answers this computer, at http://localhost.');
      return;
    }
    protectResponse(response);
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith(API)) {
      next();
      return;
    }
    route(request, response, context, url).catch((error: unknown) => {
      request.resume();
      if (error instanceof SetupError) {
        reply(response, error.status, { error: error.message, ...error.details });
        return;
      }
      console.error(error);
      reply(response, 500, {
        error: `The file could not be read or saved. ${(error as Error).message}`,
      });
    });
  };
}
