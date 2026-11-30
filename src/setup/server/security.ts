/**
 * Protects a local server that can write files. Other websites open in the same
 * browser can send requests to it, so every request is checked.
 */
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const KEY_HEADER = 'x-setup-key';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * The request comes from this computer and is addressed to this computer by
 * name. Checking the name defeats DNS rebinding, where a website's own domain
 * is pointed at the loopback address.
 */
export function isLocalRequest(request: IncomingMessage): boolean {
  const { remoteAddress = '', localPort } = request.socket;
  const port = String(localPort);
  const names = [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`];
  return LOOPBACK.has(remoteAddress) && names.includes(request.headers.host ?? '');
}

/** Stops other sites framing, embedding or reading anything the tool serves. */
export function protectResponse(response: ServerResponse): void {
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
}

function sameKey(received: string | string[] | undefined, key: string): boolean {
  if (typeof received !== 'string') return false;
  const given = Buffer.from(received);
  const expected = Buffer.from(key);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Why a request to read or change files must be refused, or null if it may
 * proceed. `contentType` is the only type a change may use; none of the allowed
 * types can be sent to another site without a permission check that fails here.
 */
export function refusal(
  request: IncomingMessage,
  key: string,
  contentType: string | null,
): string | null {
  const { headers, method } = request;
  const site = headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return 'Requests from other sites are refused.';
  const origin = headers.origin;
  if (origin !== undefined && origin !== `http://${headers.host ?? ''}`) {
    return 'Requests from other addresses are refused.';
  }
  if (contentType !== null) {
    if (method !== 'POST') return 'Changes must be sent with POST.';
    // Browsers always say where a POST comes from.
    if (origin === undefined) return 'The request does not say where it comes from.';
    if (headers['content-type'] !== contentType) return 'Unsupported content type.';
  } else if (method !== 'GET') {
    return 'Unsupported request method.';
  }
  if (!sameKey(headers[KEY_HEADER], key)) {
    return 'The setup tool was restarted. Reload the page.';
  }
  return null;
}
