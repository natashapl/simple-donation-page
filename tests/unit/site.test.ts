import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadSite, siteModule } from '../../src/integrations/site.ts';
import { exampleConfig } from './helpers.ts';

const root = mkdtempSync(path.join(tmpdir(), 'donation-site-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function site(name: string, config: unknown, files: Record<string, string> = {}) {
  const dir = path.join(root, name);
  for (const [file, content] of Object.entries({
    'site.config.json': JSON.stringify(config),
    ...files,
  })) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return () => loadSite(root, name);
}

const TOTALS = 'https://script.google.com/macros/s/FICTIONAL-totals/exec';

describe('loadSite', () => {
  it('explains a missing configuration', () => {
    expect(() => loadSite(root, 'absent')).toThrow(/No configuration file/);
  });

  it('explains missing images', () => {
    const load = site(
      'missing',
      exampleConfig({
        photos: [{ src: 'photos/none.jpg', alt: 'x' }],
        seo: { favicon: 'none.svg' },
      }),
    );
    expect(load).toThrow(/photos\[0\]\.src[\s\S]*seo\.favicon/);
  });

  it('loads Google Tag Manager only for a named container', () => {
    expect(site('no-analytics', exampleConfig())().analyticsTag).toBeNull();
    const analytics = { googleTagManagerId: 'GTM-EXAMPLE1' };
    const source = site('analytics', exampleConfig({ analytics }))();
    expect(source.analyticsTag?.src).toBe(
      'https://www.googletagmanager.com/gtm.js?id=GTM-EXAMPLE1',
    );
    expect(source.analyticsTag?.script).toContain("gtag('js', new Date());");
    expect(siteModule(source).code).toContain('export const analyticsTag = {"src":');
  });

  it('builds a tracked page once it has a totals address', () => {
    expect(site('no-address', exampleConfig({ mode: 'tracked' }))).toThrow(/tracking\.totalsUrl/);
    const tracking = { totalsUrl: TOTALS };
    expect(site('tracked', exampleConfig({ mode: 'tracked', tracking }))().config.mode).toBe(
      'tracked',
    );
  });
});

describe('siteModule', () => {
  const files = {
    'photos/used.jpg': 'x',
    'photos/unused.jpg': 'x',
    'content/story.md': 'Story',
    'content/updates/old.md': '---\ntitle: Old\ndate: 2026-01-01\n---\nBody',
    'content/updates/new.md': '---\ntitle: New\ndate: "2026-02-01"\n---\nBody',
    'content/updates/.draft.md': 'ignored',
  };
  const config = exampleConfig({
    photos: [{ src: 'photos/used.jpg', alt: 'Used' }],
    tracking: { totalsUrl: TOTALS },
  });

  it('gives the totals address to a tracked page only', () => {
    const tracked = { ...config, mode: 'tracked' };
    expect(siteModule(site('with-totals', tracked, files)()).code).toContain(TOTALS);
  });

  it('imports only referenced files and omits tracking settings', () => {
    const { code } = siteModule(site('module', config, files)());
    expect(code).toContain('used.jpg');
    expect(code).not.toContain('unused.jpg');
    expect(code).not.toContain(TOTALS);
    expect(code).toContain('totalsUrl = null');
    expect(code).not.toContain('.draft.md');
    expect(code.indexOf('"New"')).toBeLessThan(code.indexOf('"Old"'));
  });

  it('leaves out updates when the section is off', () => {
    const off = { ...config, sections: { updates: false } };
    expect(siteModule(site('no-updates', off, files)()).code).toContain('updates = []');
  });

  it('treats an empty story as absent', () => {
    const load = site('empty-story', exampleConfig(), { 'content/story.md': '  \n' });
    expect(siteModule(load()).code).toContain('Story = null');
  });

  it('rejects an update without a title or date', () => {
    const load = site('bad-update', exampleConfig(), { 'content/updates/a.md': 'No front matter' });
    expect(() => siteModule(load())).toThrow(/title/);
  });
});
