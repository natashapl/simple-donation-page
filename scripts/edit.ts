/**
 * Edit and preview together:
 *
 *   npm run edit
 *
 * Starts the setup tool and a development preview of the same site folder, opens
 * both in your browser (your page, then the setup tool, which is the tab you land
 * on), and stops both when you press Ctrl+C. Both listen on this computer only.
 * It never publishes anything.
 *
 * `npm run setup` and `npm run dev` still work on their own.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SiteChoiceError, chooseSite, describeSite } from '../src/integrations/site-dir.ts';

const SETUP_PORT = 4330;
const PREVIEW_PORT = 4321;

/** Whether nothing on this computer is listening on the port, on either loopback address. */
export async function isFree(port: number): Promise<boolean> {
  const tries = ['127.0.0.1', '::1'].map(
    (host) =>
      new Promise<boolean>((resolve) => {
        const probe = createServer();
        probe.once('error', (error: NodeJS.ErrnoException) => {
          // A computer without this address cannot be using the port on it.
          resolve(error.code === 'EADDRNOTAVAIL' || error.code === 'EAFNOSUPPORT');
        });
        probe.listen(port, host, () => {
          probe.close(() => {
            resolve(true);
          });
        });
      }),
  );
  return (await Promise.all(tries)).every(Boolean);
}

/** The first free port from `start` that is not in `skip`. */
export async function freePort(start: number, skip: number[] = []): Promise<number> {
  for (let port = start; port < start + 100; port += 1) {
    if (!skip.includes(port) && (await isFree(port))) return port;
  }
  throw new Error(`No free port was found from ${String(start)} upwards.`);
}

/**
 * How to open an address in the browser. `BROWSER` is the usual way to name
 * one; otherwise the system's own opener is used.
 */
export function browserCommand(
  platform: NodeJS.Platform,
  url: string,
  browser = '',
): { command: string; args: string[]; shell: boolean } {
  if (browser) return { command: `${browser} "${url}"`, args: [], shell: true };
  if (platform === 'win32') {
    return { command: 'rundll32', args: ['url.dll,FileProtocolHandler', url], shell: false };
  }
  return { command: platform === 'darwin' ? 'open' : 'xdg-open', args: [url], shell: false };
}

/** Waits until something answers at the address, whatever it answers. */
export async function waitForServer(url: string, timeoutMs = 120_000): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const answered = await fetch(url).then(
      () => true,
      () => false,
    );
    if (answered) return true;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

/** Resolves once the opener has finished, or after a few seconds if it never does. */
function openInBrowser(url: string): Promise<void> {
  const { command, args, shell } = browserCommand(
    process.platform,
    url,
    process.env['BROWSER'] ?? '',
  );
  return new Promise((resolve) => {
    const child = spawn(command, args, { shell, stdio: 'ignore' });
    const giveUp = setTimeout(resolve, 5000);
    const finish = () => {
      clearTimeout(giveUp);
      resolve();
    };
    // No browser to open is not a reason to stop: the addresses are printed too.
    child.on('error', () => {
      console.log(`Could not open a browser. Open ${url} yourself.`);
      finish();
    });
    child.on('exit', finish);
  });
}

/** Your page first, then the setup tool, so the setup tool is the tab you land on. */
async function openBoth(preview: string, setup: string): Promise<void> {
  const [previewReady, setupReady] = await Promise.all([
    waitForServer(preview),
    waitForServer(setup),
  ]);
  if (previewReady) await openInBrowser(preview);
  if (setupReady) {
    // A moment apart, so that browsers keep them in this order.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await openInBrowser(setup);
  }
}

export interface Command {
  name: string;
  args: string[];
  env: Record<string, string>;
}

/** The two servers to start. Both are told the same site folder. */
export function commands(
  root: string,
  siteDir: string,
  ports: { setup: number; preview: number },
): Command[] {
  const astro = path.join(root, 'node_modules/astro/bin/astro.mjs');
  const shared: Record<string, string> = { ASTRO_TELEMETRY_DISABLED: '1', SITE_DIR: siteDir };
  return [
    {
      name: 'setup',
      args: [
        astro,
        'dev',
        '--config',
        'astro.setup.config.ts',
        '--port',
        String(ports.setup),
        '--ignore-lock',
      ],
      env: { ...shared, SETUP_PREVIEW_URL: `http://localhost:${String(ports.preview)}/` },
    },
    {
      name: 'preview',
      args: [astro, 'dev', '--port', String(ports.preview), '--ignore-lock'],
      env: shared,
    },
  ];
}

async function main(root: string): Promise<void> {
  const choice = chooseSite(root);
  console.log(describeSite(root, choice));
  const setup = await freePort(SETUP_PORT);
  const preview = await freePort(PREVIEW_PORT, [setup]);
  const children: ChildProcess[] = [];
  let stopping = false;
  let code = 0;

  const stop = () => {
    stopping = true;
    for (const child of children) if (child.exitCode === null) child.kill();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  // For a program that starts this one and wants a way to stop it on any system.
  if (process.env['EDIT_STOP_ON_STDIN_CLOSE']) process.stdin.on('end', stop).resume();

  const exits = commands(root, choice.dir, { setup, preview }).map(
    ({ name, args, env }) =>
      new Promise<void>((resolve) => {
        const child = spawn(process.execPath, args, {
          cwd: root,
          stdio: ['ignore', 'inherit', 'inherit'],
          env: { ...process.env, ...env },
        });
        children.push(child);
        child.on('exit', (exitCode) => {
          // One stopping means the other has no use: stop it too.
          if (!stopping) {
            console.error(
              `The ${name} server stopped${exitCode ? ` (code ${String(exitCode)})` : ''}.`,
            );
            code = exitCode || 1;
            stop();
          }
          resolve();
        });
      }),
  );
  console.log(
    `\nSetup tool:    http://localhost:${String(setup)}/setup\nPage preview:  http://localhost:${String(preview)}/\nPress Ctrl+C to stop both. Saving never publishes: use "npm run deploy" for that.\n`,
  );
  if (!process.env['EDIT_NO_BROWSER']) {
    void openBoth(
      `http://localhost:${String(preview)}/`,
      `http://localhost:${String(setup)}/setup`,
    );
  }
  await Promise.all(exits);
  // Otherwise a watched standard input keeps this program running.
  process.stdin.destroy();
  process.exitCode = code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(fileURLToPath(new URL('..', import.meta.url))).catch((error: unknown) => {
    console.error(error instanceof SiteChoiceError ? error.message : error);
    process.exitCode = 1;
  });
}
