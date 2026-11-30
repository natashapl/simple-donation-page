/**
 * The setup tool for the browser tests, answering on both loopback addresses.
 *
 * The tool listens on whichever single address "localhost" names first, which on
 * Windows is ::1. Firefox tries 127.0.0.1 first, so each of its connections was
 * refused before it tried the other, and now and then a test failed with
 * NS_ERROR_CONNECTION_REFUSED. This passes the second loopback address on to the
 * tool. It never listens beyond this computer, and the tool's own checks apply.
 *
 *   node scripts/serve-setup-tests.ts <port>     (SITE_DIR names the folder)
 */
import { connect, createServer } from 'node:net';
import { dev } from 'astro';

const port = Number(process.argv[2]);
if (!Number.isInteger(port)) throw new Error('Give the port to listen on.');

await dev({ configFile: './astro.setup.config.ts', server: { port } });

/** Listens on `address`, passing connections to the tool at `target`. */
function forward(address: string, target: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const server = createServer((incoming) => {
      const outgoing = connect({ host: target, port });
      // Either side closing, or failing, closes the other.
      incoming.on('error', () => outgoing.destroy());
      outgoing.on('error', () => incoming.destroy());
      incoming.pipe(outgoing).pipe(incoming);
    });
    server.once('error', (error: NodeJS.ErrnoException) => {
      // The tool itself listens there, or the computer has no such address.
      if (error.code === 'EADDRINUSE' || error.code === 'EADDRNOTAVAIL') resolve(false);
      else reject(error);
    });
    server.listen(port, address, () => {
      resolve(true);
    });
  });
}

if (!(await forward('127.0.0.1', '::1'))) await forward('::1', '127.0.0.1');
