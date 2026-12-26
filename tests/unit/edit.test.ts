/** `npm run edit`: ports, the two commands, and starting and stopping both servers. */
import { spawn } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { browserCommand, commands, freePort, isFree } from '../../scripts/edit.ts';

const listen = (port: number, host: string) =>
  new Promise<Server>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(port, host, () => {
      resolve(server);
    });
  });

describe('ports', () => {
  it('sees a port in use on either loopback address, and skips it', async () => {
    const taken = await listen(0, '127.0.0.1');
    const port = (taken.address() as { port: number }).port;
    expect(await isFree(port)).toBe(false);
    expect(await freePort(port)).toBeGreaterThan(port);
    expect(await freePort(port, [port + 1])).toBeGreaterThan(port + 1);
    taken.close();
    await expect.poll(() => isFree(port)).toBe(true);
  });
});

describe('commands', () => {
  it('start the tool and the preview on the same site folder, and link them', () => {
    const [setup, preview] = commands('/project', '/project/private/site', {
      setup: 4331,
      preview: 4322,
    });
    expect(setup?.args).toContain('astro.setup.config.ts');
    expect(setup?.args).toContain('4331');
    expect(preview?.args).toContain('4322');
    expect(preview?.args).not.toContain('astro.setup.config.ts');
    for (const command of [setup, preview]) {
      expect(command?.env['SITE_DIR']).toBe('/project/private/site');
      expect(command?.args).toContain('--ignore-lock');
      expect(command?.args).not.toContain('--host');
    }
    expect(setup?.env['SETUP_PREVIEW_URL']).toBe('http://localhost:4322/');
    expect(preview?.env['SETUP_PREVIEW_URL']).toBeUndefined();
  });
});

describe('browserCommand', () => {
  it('uses the system opener, or the browser the person named', () => {
    const url = 'http://localhost:4321/';
    expect(browserCommand('win32', url).command).toBe('rundll32');
    expect(browserCommand('win32', url).args).toEqual(['url.dll,FileProtocolHandler', url]);
    expect(browserCommand('darwin', url).command).toBe('open');
    expect(browserCommand('linux', url).command).toBe('xdg-open');
    expect(browserCommand('linux', url, 'firefox').command).toBe(`firefox "${url}"`);
    expect(browserCommand('linux', url, 'firefox').shell).toBe(true);
  });
});

/** The test runner's own settings, such as NODE_ENV=test, would change how Astro runs. */
const cleanEnvironment = () => {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (name === 'NODE_ENV' || name.startsWith('VITEST') || name.startsWith('VITE_'))
      delete env[name];
  }
  return env;
};

describe('the launcher', () => {
  const folder = '.test-sites/edit-launcher';
  afterAll(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it('works around busy ports, serves both, and stops both', { timeout: 180_000 }, async () => {
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true });
    await cp('site', folder, { recursive: true });
    // The usual ports are taken, so others must be found.
    const busy = await Promise.all(
      [4330, 4321].flatMap((port) =>
        ['127.0.0.1', '::1'].map((host) => listen(port, host).catch(() => null)),
      ),
    );
    const child = spawn(process.execPath, ['scripts/edit.ts'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...cleanEnvironment(),
        SITE_DIR: folder,
        ASTRO_TELEMETRY_DISABLED: '1',
        EDIT_NO_BROWSER: '1',
        EDIT_STOP_ON_STDIN_CLOSE: '1',
      },
    });
    let output = '';
    child.stdout.on('data', (data: Buffer) => (output += data.toString()));
    child.stderr.on('data', (data: Buffer) => (output += data.toString()));
    try {
      await expect
        .poll(() => /Page preview:\s+http\S+/.test(output), { timeout: 30_000 })
        .toBe(true);
      const [, setup, preview] =
        /Setup tool:\s+(http\S+)\s+Page preview:\s+(http\S+)/.exec(output) ?? [];
      expect(setup).toBeDefined();
      expect(new URL(setup ?? '').port).not.toBe('4330');
      expect(new URL(preview ?? '').port).not.toBe('4321');
      const status = (url: string | undefined) =>
        fetch(url ?? '').then(
          (response) => response.status,
          () => 0,
        );
      await expect.poll(() => status(setup), { timeout: 90_000 }).toBe(200);
      await expect.poll(() => status(preview), { timeout: 90_000 }).toBe(200);
      expect(output).toContain('Site folder: .test-sites/edit-launcher (a folder you chose)');
      const page = await (await fetch(preview ?? '')).text();
      expect(page).toContain('<title>');

      child.stdin.end();
      await new Promise((resolve) => child.once('exit', resolve));
      await expect.poll(() => status(setup), { timeout: 15_000 }).toBe(0);
      await expect.poll(() => status(preview), { timeout: 15_000 }).toBe(0);
    } catch (error) {
      console.log(output);
      throw error;
    } finally {
      child.kill();
      for (const server of busy) server?.close();
    }
  });

  it('stops everything when one server cannot start', { timeout: 120_000 }, async () => {
    const child = spawn(process.execPath, ['scripts/edit.ts'], {
      stdio: ['pipe', 'ignore', 'ignore'],
      env: {
        ...cleanEnvironment(),
        SITE_DIR: path.join(folder, 'does-not-exist'),
        ASTRO_TELEMETRY_DISABLED: '1',
        EDIT_NO_BROWSER: '1',
        EDIT_STOP_ON_STDIN_CLOSE: '1',
      },
    });
    const code = await new Promise((resolve) => child.once('exit', resolve));
    // The preview cannot read a missing site, and its failure stops the tool too.
    expect(code).not.toBe(0);
  });

  it('opens your page, then the setup tool, once both answer', { timeout: 180_000 }, async () => {
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true });
    await cp('site', folder, { recursive: true });
    // A stand-in browser that writes down the addresses it is given.
    const log = path.resolve(folder, 'opened.log');
    const opener = path.resolve(folder, 'open.mjs');
    await writeFile(
      opener,
      `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(log)}, process.argv[2] + '\\n');\n`,
    );
    const env: Record<string, string | undefined> = {
      ...cleanEnvironment(),
      SITE_DIR: folder,
      ASTRO_TELEMETRY_DISABLED: '1',
      EDIT_STOP_ON_STDIN_CLOSE: '1',
      BROWSER: `"${process.execPath}" "${opener}"`,
    };
    delete env['EDIT_NO_BROWSER'];
    const child = spawn(process.execPath, ['scripts/edit.ts'], {
      stdio: ['pipe', 'ignore', 'ignore'],
      env,
    });
    try {
      await expect
        .poll(() => readFile(log, 'utf8').catch(() => ''), { timeout: 120_000 })
        .toMatch(/^http:\/\/localhost:\d+\/\nhttp:\/\/localhost:\d+\/setup\n$/);
      const [preview, setup] = (await readFile(log, 'utf8')).trim().split('\n');
      expect(new URL(preview ?? '').port).not.toBe(new URL(setup ?? '').port);
    } finally {
      child.stdin.end();
      child.kill();
    }
  });
});
