/**
 * Markdown safety for owner-written stories and updates: no raw HTML, no script
 * URLs, no images loaded from other servers, and headings that fit the page.
 */
import type { SatteriProcessorOptions } from '@astrojs/markdown-satteri';

type Plugin = NonNullable<SatteriProcessorOptions['hastPlugins']>[number];

const SCHEME = /^([a-z][a-z0-9+.-]*):/i;

// Browsers ignore control characters and whitespace inside a URL scheme.
function normalise(url: string): string {
  return url.replace(/[\p{Cc}\s]/gu, '');
}

export function isSafeLink(url: string): boolean {
  const scheme = SCHEME.exec(normalise(url))?.[1]?.toLowerCase();
  return scheme === undefined || ['http', 'https', 'mailto'].includes(scheme);
}

export function isLocalImage(url: string): boolean {
  const value = normalise(url);
  return !SCHEME.test(value) && !value.startsWith('//') && !value.startsWith('\\\\');
}

/** The highest heading level an author may use: the page owns the levels above. */
function headingFloor(fileURL: URL | undefined): number {
  return fileURL?.pathname.includes('/updates/') ? 4 : 2;
}

export const safeMarkdown: Plugin = ({ fileURL }) => {
  const floor = headingFloor(fileURL);
  return {
    name: 'safe-markdown',
    raw(node, ctx) {
      ctx.removeNode(node);
    },
    element: {
      filter: ['a', 'img', 'input', 'pre', 'h1', 'h2', 'h3'],
      visit(node, ctx) {
        const { tagName, properties } = node;
        if (tagName === 'a') {
          const href = properties['href'];
          if (typeof href === 'string' && !isSafeLink(href)) {
            // Without its address it must not look or act like a link.
            ctx.setProperty(node, 'href', undefined);
            ctx.setField(node, 'tagName', 'span');
          }
        } else if (tagName === 'img') {
          const src = properties['src'];
          if (typeof src !== 'string' || !isLocalImage(src)) {
            ctx.report({
              message: `Removed an image that is not a local file: ${String(src)}`,
              severity: 'warning',
            });
            ctx.removeNode(node);
          }
        } else if (tagName === 'input') {
          // Task list checkboxes would be unlabelled, inactive controls.
          ctx.removeNode(node);
        } else if (tagName === 'pre') {
          // A horizontally scrolling block must be reachable by keyboard.
          ctx.setProperty(node, 'tabIndex', 0);
        } else if (Number(tagName.slice(1)) < floor) {
          ctx.setField(node, 'tagName', `h${String(floor)}`);
        }
      },
    },
  };
};
