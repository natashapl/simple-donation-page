import { pathToFileURL } from 'node:url';
import { satteri } from '@astrojs/markdown-satteri';
import { describe, expect, it } from 'vitest';
import { isLocalImage, isSafeLink, safeMarkdown } from '../../src/integrations/markdown.ts';

async function render(markdown: string, file = '/site/content/story.md') {
  const renderer = await satteri({ hastPlugins: [safeMarkdown] }).createRenderer({
    syntaxHighlight: false,
  });
  return (await renderer.render(markdown, { fileURL: pathToFileURL(file) })).code;
}

describe('safe Markdown', () => {
  it('removes raw HTML', async () => {
    const html = await render(
      [
        '<script>alert(1)</script>',
        '',
        'Hello <img src=x onerror=alert(2)> <b onclick="x()">there</b>',
        '',
        '<iframe src="https://example.org"></iframe>',
        '',
        '<!-- private note -->',
      ].join('\n'),
    );
    expect(html).not.toMatch(/<script|<img|<iframe|<b |onerror|onclick|private note/);
    expect(html).toContain('Hello');
  });

  it('drops script links but keeps ordinary ones', async () => {
    const html = await render(
      [
        '[a](javascript:alert(1))',
        '[b](JaVaScRiPt:alert(1))',
        '[c](data:text/html,x)',
        '[d](vbscript:x)',
        '[e](https://example.org/ok)',
        '[f](mailto:a@example.org)',
        '[g](#our-story)',
      ].join('\n\n'),
    );
    expect(html).not.toMatch(/javascript:|data:text|vbscript:/i);
    expect(html.match(/<a /g)).toHaveLength(3);
    expect(html).toContain('<span>a</span>');
    expect(html).toContain('href="https://example.org/ok"');
    expect(html).toContain('href="mailto:a@example.org"');
    expect(html).toContain('href="#our-story"');
  });

  it('removes images from other servers', async () => {
    const html = await render(
      '![a](https://tracker.example/p.gif)\n\n![b](//tracker.example/p.gif)',
    );
    expect(html).not.toContain('tracker.example');
  });

  it('keeps story headings below the page title', async () => {
    const html = await render('# One\n\n## Two\n\n### Three');
    expect(html).not.toContain('<h1');
    expect(html.match(/<h2/g)).toHaveLength(2);
    expect(html).toContain('<h3');
  });

  it('keeps update headings below the update title', async () => {
    const html = await render('# One\n\n## Two\n\n### Three', '/site/content/updates/a.md');
    expect(html).not.toMatch(/<h[123]/);
    expect(html.match(/<h4/g)).toHaveLength(3);
  });

  it('removes task checkboxes and makes code blocks focusable', async () => {
    const html = await render('- [x] done\n\n```\ncode\n```');
    expect(html).not.toContain('<input');
    expect(html).toMatch(/<pre[^>]*tabindex="0"/i);
  });
});

describe('hostile Markdown', () => {
  const BLOCKED = /^(script|iframe|object|embed|svg|style|form|button|meta|link|base)$/i;
  const ATTRIBUTE = /\s([^\s=<>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

  /** Elements and attributes that could run script or load something unsafe. */
  function dangers(html: string): string[] {
    return [...html.matchAll(/<([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi)].flatMap(
      ([, tag = '', attributes = '']) => [
        ...(BLOCKED.test(tag) ? [`<${tag}>`] : []),
        ...[...attributes.matchAll(ATTRIBUTE)]
          .filter(([, name = '', double, single, bare]) => {
            const value = (double ?? single ?? bare ?? '').replace(/[\p{Cc}\s]/gu, '');
            return (
              /^on/i.test(name) ||
              (/^(href|src)$/i.test(name) && /^(javascript|vbscript|data|file):/i.test(value))
            );
          })
          .map(([attribute]) => attribute.trim()),
      ],
    );
  }

  it('would notice unsafe markup', () => {
    expect(dangers('<a href="javascript:x" onclick="y">a</a><script></script>')).toHaveLength(3);
    expect(dangers('<a title="x&quot; onmouseover=&quot;y">a</a>')).toEqual([]);
  });

  it.each([
    ['autolink', '<javascript:alert(1)>'],
    ['reference link', '[a][r]\n\n[r]: javascript:alert(1)'],
    ['reference image', '![a][r]\n\n[r]: data:image/svg+xml,x'],
    ['encoded colon', '[a](javascript&#x3A;alert(1))'],
    ['encoded letter', '[a](&#106;avascript:alert(1))'],
    ['encoded tab', '[a](java&#9;script:alert(1))'],
    ['mixed case', '[a](  JAVASCRIPT:alert(1)  )'],
    ['angle brackets', '[a](<javascript:alert(1)>)'],
    ['file link', '[a](file:///etc/passwd)'],
    ['data image', '![a](data:image/svg+xml;base64,PHN2Zz4=)'],
    ['script image', '![a](javascript:alert(1))'],
    ['upper case script', '<ScRiPt>alert(1)</sCrIpT>'],
    ['inline anchor', 'x <a href="javascript:alert(1)">y</a> z'],
    ['html in a heading', '## Title <img src=x onerror=alert(1)>'],
    ['html in a table', '| a |\n|---|\n| <iframe src=//x></iframe> |'],
    ['html in a list', '- <svg onload=alert(1)>'],
    ['html in a quote', '> <form action=//x><button>go</button></form>'],
    ['style block', '<style>body{display:none}</style>'],
    ['document tags', '<meta http-equiv=refresh content=0>\n\n<base href=//x>'],
    ['link in a footnote', 'a[^1]\n\n[^1]: [b](javascript:alert(1))'],
    ['title attribute', '[a](https://example.org "x\\" onmouseover=\\"alert(1)")'],
  ])('neutralises %s', async (_name, markdown) => {
    for (const file of ['/site/content/story.md', '/site/content/updates/a.md']) {
      expect(dangers(await render(markdown, file))).toEqual([]);
    }
  });

  it('keeps ordinary formatting', async () => {
    const html = await render(
      '## Title\n\n**bold** [link](https://example.org) ![photo](./photo.jpg)',
    );
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('href="https://example.org"');
    expect(html).toContain('photo.jpg');
  });
});

describe('URL checks', () => {
  it('sees through whitespace and control characters', () => {
    expect(isSafeLink('java\tscript:alert(1)')).toBe(false);
    expect(isSafeLink(' \u0000javascript:alert(1)')).toBe(false);
    expect(isSafeLink('page.html?x=a:b')).toBe(true);
  });

  it('treats only relative paths as local images', () => {
    expect(isLocalImage('../photos/a.jpg')).toBe(true);
    expect(isLocalImage('data:image/png;base64,x')).toBe(false);
    expect(isLocalImage('//host/a.png')).toBe(false);
  });
});
