/**
 * Reads the owner's `site/` folder and exposes it to the page as `virtual:site`.
 * Only files named in the configuration are imported, so other files in the
 * folder are never published.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { parseFrontmatter } from 'astro/markdown';
import { z } from 'zod';
import { themeCss, themeInitScript } from '../core/appearance/theme.ts';
import { ConfigError, parseConfigText, type ConfigIssue } from '../core/config/load.ts';
import type { SiteConfig } from '../core/config/schema.ts';
import { cleanName } from '../core/text.ts';
import { googleTag, type GoogleTag } from './analytics.ts';
import { earlyRequestScript } from './tracked.ts';

export interface SiteSource {
  dir: string;
  configPath: string;
  config: SiteConfig;
  warnings: string[];
  themeCss: string;
  themeScript: string;
  /** Asks for the totals from the head of a tracked page; null on a basic one. */
  totalsScript: string | null;
  /** Google's tag; null unless the settings name a container. */
  analyticsTag: GoogleTag | null;
}

/** What an update's frontmatter must hold; the setup tool checks its edits against it. */
export const updateFrontmatter = z.object({
  title: z.string().transform(cleanName).pipe(z.string().min(1).max(200)),
  date: z.union([z.iso.date(), z.date().transform((value) => value.toISOString().slice(0, 10))]),
});

/** Files the configuration names that are not in the site folder. */
export function missingFiles(dir: string, config: SiteConfig): ConfigIssue[] {
  const files: [string, string | undefined][] = [
    ['recipient.avatar.src', config.recipient.avatar?.src],
    ...config.photos.map((photo, index): [string, string] => [
      `photos[${String(index)}].src`,
      photo.src,
    ]),
    ['seo.image', config.seo.image],
    ['seo.favicon', config.seo.favicon && `public/${config.seo.favicon}`],
  ];
  return files.flatMap(([setting, file]) => {
    if (file === undefined) return [];
    const full = path.join(dir, file);
    if (existsSync(full) && statSync(full).isFile()) return [];
    return [{ path: setting, message: `no file found at ${full}` }];
  });
}

export function loadSite(root: string, siteDir: string): SiteSource {
  const dir = path.resolve(root, siteDir);
  const configPath = path.join(dir, 'site.config.json');
  if (!existsSync(configPath)) {
    throw new ConfigError([`No configuration file found at ${configPath}`]);
  }
  const { config, warnings } = parseConfigText(readFileSync(configPath, 'utf8'));
  const missing = missingFiles(dir, config);
  if (missing.length > 0) throw new ConfigError(missing);
  const containerId = config.analytics?.googleTagManagerId;
  return {
    dir,
    configPath,
    config,
    warnings,
    themeCss: themeCss(config.appearance),
    themeScript: themeInitScript(config.appearance.themeToggle),
    totalsScript:
      config.mode === 'tracked' && config.tracking?.totalsUrl
        ? earlyRequestScript(config.tracking.totalsUrl)
        : null,
    analyticsTag: containerId === undefined ? null : googleTag(containerId),
  };
}

function readUpdates(dir: string) {
  const folder = path.join(dir, 'content', 'updates');
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.endsWith('.md') && !name.startsWith('.'))
    .map((name) => {
      const file = path.join(folder, name);
      const { frontmatter } = parseFrontmatter(readFileSync(file, 'utf8'));
      const result = updateFrontmatter.safeParse(frontmatter);
      if (!result.success) {
        throw new ConfigError(
          result.error.issues.map((issue) => `${file}: "${issue.path.join('.')}" ${issue.message}`),
        );
      }
      return { file, ...result.data };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.file.localeCompare(b.file));
}

/** Source of the virtual module. Paths use forward slashes for import specifiers. */
export function siteModule(source: SiteSource): { code: string; files: string[] } {
  const { dir, config } = source;
  const imports: string[] = [];
  const files: string[] = [];
  const load = (file: string, namespace = false) => {
    const name = `file${String(imports.length)}`;
    const specifier = JSON.stringify(file.replaceAll('\\', '/'));
    imports.push(`import ${namespace ? '* as ' : ''}${name} from ${specifier};`);
    files.push(file);
    return name;
  };
  const image = ({ src, alt }: { src: string; alt: string }) =>
    `{ image: ${load(path.join(dir, src))}, alt: ${JSON.stringify(alt)} }`;

  const photos = config.photos.map(image);
  const avatar = config.recipient.avatar ? image(config.recipient.avatar) : 'null';
  // Processed like every photo, so its metadata is not published.
  const socialImage = config.seo.image ? load(path.join(dir, config.seo.image)) : 'null';

  const storyFile = path.join(dir, 'content', 'story.md');
  const hasStory = existsSync(storyFile) && readFileSync(storyFile, 'utf8').trim() !== '';
  const story = hasStory ? `${load(storyFile, true)}.Content` : 'null';

  const updates = (config.sections.updates ? readUpdates(dir) : []).map(
    ({ file, title, date }) =>
      `{ title: ${JSON.stringify(title)}, date: ${JSON.stringify(date)}, Content: ${load(file, true)}.Content }`,
  );

  // The totals address reaches only a tracked page.
  const publicConfig: SiteConfig = { ...config };
  delete publicConfig.tracking;
  const totalsUrl = config.mode === 'tracked' ? config.tracking?.totalsUrl : undefined;

  const code = [
    ...imports,
    `export const config = ${JSON.stringify(publicConfig)};`,
    `export const totalsUrl = ${JSON.stringify(totalsUrl ?? null)};`,
    `export const photos = [${photos.join(', ')}];`,
    `export const avatar = ${avatar};`,
    `export const socialImage = ${socialImage};`,
    `export const Story = ${story};`,
    `export const updates = [${updates.join(', ')}];`,
    `export const themeCss = ${JSON.stringify(source.themeCss)};`,
    `export const themeScript = ${JSON.stringify(source.themeScript)};`,
    `export const totalsScript = ${JSON.stringify(source.totalsScript)};`,
    `export const analyticsTag = ${JSON.stringify(source.analyticsTag)};`,
  ].join('\n');
  return { code, files };
}

const ID = 'virtual:site';
const RESOLVED = `\0${ID}`;

/**
 * Where each build says which site it was made from, so that `npm run preview`
 * never shows a build of another site. It stays outside the built folder.
 */
export const BUILD_INFO = path.join('.astro', 'build-info.json');

export function siteIntegration(source: SiteSource, note?: string): AstroIntegration {
  return {
    name: 'donation-site',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const file = path.resolve(BUILD_INFO);
        let known: Record<string, unknown> = {};
        try {
          known = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
        } catch {
          // No record yet, or an unreadable one: start again.
        }
        known[path.resolve(fileURLToPath(dir))] = {
          site: source.dir,
          builtAt: new Date().toISOString(),
        };
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(known, null, 2));
      },
      'astro:config:setup': ({ updateConfig, addWatchFile, logger }) => {
        if (note) logger.info(note);
        for (const warning of source.warnings) logger.warn(warning);
        // A configuration change restarts the development server.
        addWatchFile(source.configPath);
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'donation-site-content',
                resolveId: (id: string) => (id === ID ? RESOLVED : undefined),
                load(id: string) {
                  if (id !== RESOLVED) return undefined;
                  const { code, files } = siteModule(source);
                  for (const file of files) this.addWatchFile(file);
                  return code;
                },
                configureServer(server) {
                  // Added or removed content files change what the module imports, and
                  // so does a changed update: its title and date are read into the module.
                  const updates = path.join(source.dir, 'content', 'updates');
                  const refresh = (file: string) => {
                    if (!path.resolve(file).startsWith(path.join(source.dir, 'content'))) return;
                    for (const environment of Object.values(server.environments)) {
                      const module = environment.moduleGraph.getModuleById(RESOLVED);
                      if (module) environment.moduleGraph.invalidateModule(module);
                    }
                    server.ws.send({ type: 'full-reload' });
                  };
                  server.watcher.on('add', refresh).on('unlink', refresh);
                  server.watcher.on('change', (file) => {
                    if (path.resolve(file).startsWith(updates)) refresh(file);
                  });
                },
              },
            ],
          },
        });
      },
    },
  };
}
