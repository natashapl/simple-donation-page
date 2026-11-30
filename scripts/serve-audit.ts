/**
 * Serves the tracked page Lighthouse audits, and made-up totals from a second
 * local address, as the real totals come from another one.
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { AUDIT_PAGE_PORT, AUDIT_TOTALS, AUDIT_TOTALS_PORT } from './audit-values.ts';

const root = fileURLToPath(new URL('../.test-sites/dist/audit-tracked/', import.meta.url));
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
};

createServer((request, response) => {
  void (async () => {
    try {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      let file = path.join(root, decodeURIComponent(pathname));
      if (pathname.endsWith('/')) file = path.join(file, 'index.html');
      if (!file.startsWith(root)) throw new Error('Outside the served folder');
      const body = await readFile(file);
      const type = types[path.extname(file)] ?? 'application/octet-stream';
      // Text is compressed, as web hosts do, so transfer sizes are comparable.
      const compress =
        /^text|svg/.test(type) && String(request.headers['accept-encoding'] ?? '').includes('gzip');
      response.writeHead(200, {
        'content-type': type,
        ...(compress ? { 'content-encoding': 'gzip' } : {}),
      });
      response.end(compress ? gzipSync(body) : body);
    } catch {
      response.writeHead(404, { 'content-type': 'text/plain' });
      response.end('Not found');
    }
  })();
}).listen(AUDIT_PAGE_PORT, 'localhost');

createServer((_request, response) => {
  response.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(AUDIT_TOTALS));
}).listen(AUDIT_TOTALS_PORT, 'localhost', () => {
  console.log('Audit servers ready');
});
