// Serves the built test sites on the loopback interface for Playwright.
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../.test-sites/dist/', import.meta.url));
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
};

function serve(root: string, request: IncomingMessage, response: ServerResponse) {
  void (async () => {
    try {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      let file = path.join(root, decodeURIComponent(pathname));
      if (pathname.endsWith('/')) file = path.join(file, 'index.html');
      if (!file.startsWith(root)) throw new Error('Outside the served folder');
      const body = await readFile(file);
      response.writeHead(200, {
        'content-type': types[path.extname(file)] ?? 'application/octet-stream',
      });
      response.end(body);
    } catch {
      response.writeHead(404, { 'content-type': 'text/plain' });
      response.end('Not found');
    }
  })();
}

// Listen on both loopback addresses: a browser may try either for "localhost".
// The other ports serve sites that expect to be at the top of a domain. Tests
// answer the tracked site's totals request themselves.
for (const [port, folder] of [
  [4400, root],
  [4405, path.join(root, 'no-url/')],
  [4406, path.join(root, 'tracked/')],
] as const) {
  for (const host of ['127.0.0.1', '::1']) {
    createServer((request, response) => {
      serve(folder, request, response);
    })
      .on('error', (error) => {
        // Not every machine has an IPv6 loopback address.
        if (host === '127.0.0.1') throw error;
      })
      .listen(port, host);
  }
}
