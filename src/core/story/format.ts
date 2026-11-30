/**
 * Text changes behind the story editor's buttons. Each returns one replacement,
 * so the editor can apply it in a single step that Undo reverses.
 */
export interface Selection {
  start: number;
  end: number;
}

export interface Edit {
  from: number;
  to: number;
  insert: string;
  /** What to select afterwards. */
  select: Selection;
}

export type Format = 'heading' | 'bold' | 'italic' | 'list';

export function applyEdit(text: string, { from, to, insert }: Edit): string {
  return text.slice(0, from) + insert + text.slice(to);
}

const LINE_RULES = {
  heading: { marker: '## ', present: /^#{1,6}\s+/, placeholder: 'Heading' },
  list: { marker: '- ', present: /^[-*+]\s+/, placeholder: 'List item' },
};

/** Adds or removes a marker at the start of each selected line. */
function lineEdit(text: string, { start, end }: Selection, format: 'heading' | 'list'): Edit {
  const { marker, present, placeholder } = LINE_RULES[format];
  const from = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  // A selection ending just after a line break does not include the next line.
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const nextBreak = text.indexOf('\n', last);
  const to = nextBreak === -1 ? text.length : nextBreak;
  const lines = text.slice(from, to).split('\n');
  const used = lines.filter((line) => line.trim() !== '');

  if (used.length === 0) {
    const insert = marker + placeholder;
    return {
      from,
      to,
      insert,
      select: { start: from + marker.length, end: from + insert.length },
    };
  }
  const remove = used.every((line) => present.test(line));
  const insert = lines
    .map((line) => {
      if (line.trim() === '') return line;
      const plain = line.replace(present, '');
      return remove ? plain : marker + plain;
    })
    .join('\n');
  const after = from + insert.length;
  const select = start === end ? { start: after, end: after } : { start: from, end: after };
  return { from, to, insert, select };
}

type Emphasis = 'bold' | 'italic';

/** The marker surrounding a piece of text, if it already has this emphasis. */
function wrapping(value: string, format: Emphasis): string | null {
  const markers = format === 'bold' ? ['**', '__'] : ['_', '*'];
  return (
    markers.find((marker) => {
      if (value.length <= marker.length * 2) return false;
      if (!value.startsWith(marker) || !value.endsWith(marker)) return false;
      // A doubled marker means bold, not italic.
      if (format === 'italic') {
        const double = marker + marker;
        const triple = double + marker;
        if (value.startsWith(double) && !value.startsWith(triple)) return false;
      }
      return true;
    }) ?? null
  );
}

const WORD = /[\p{L}\p{N}]/u;
const LINE = /^(\s*(?:(?:[-*+]|\d+\.|>|#{1,6})\s+)?)(.*?)(\s*)$/;

function emphasisEdit(text: string, { start, end }: Selection, format: Emphasis): Edit {
  const placeholder = format === 'bold' ? 'bold text' : 'italic text';
  // Underscores do not work inside a word, so asterisks are used there.
  const inWord = WORD.test(text[start - 1] ?? '') || WORD.test(text[end] ?? '');
  const marker = format === 'bold' ? '**' : inWord ? '*' : '_';

  if (start === end) {
    return {
      from: start,
      to: end,
      insert: marker + placeholder + marker,
      select: { start: start + marker.length, end: start + marker.length + placeholder.length },
    };
  }

  // Markers just outside the selection are removed along with it.
  if (!text.slice(start, end).includes('\n')) {
    for (const character of ['*', '_']) {
      let around = 0;
      while (text[start - around - 1] === character && text[end + around] === character)
        around += 1;
      // One marker is italic, two are bold, three are both.
      const present = format === 'bold' ? around >= 2 : around % 2 === 1;
      if (!present) continue;
      const length = format === 'bold' ? 2 : 1;
      const from = start - length;
      const inner = text.slice(start, end);
      return {
        from,
        to: end + length,
        insert: inner,
        select: { start: from, end: from + inner.length },
      };
    }
  }

  // Emphasis cannot cross a blank line, so each line is marked on its own.
  const parts = text
    .slice(start, end)
    .split('\n')
    .map((line) => {
      const [, lead = '', body = '', tail = ''] = LINE.exec(line) ?? [];
      return { line, lead, body, tail };
    });
  const used = parts.filter((part) => part.body !== '');
  const remove = used.length > 0 && used.every((part) => wrapping(part.body, format) !== null);
  const insert = parts
    .map(({ line, lead, body, tail }) => {
      if (body === '') return line;
      const present = wrapping(body, format);
      if (remove && present) return lead + body.slice(present.length, -present.length) + tail;
      return present ? line : lead + marker + body + marker + tail;
    })
    .join('\n');
  return { from: start, to: end, insert, select: { start, end: start + insert.length } };
}

export function formatText(text: string, selection: Selection, format: Format): Edit {
  return format === 'heading' || format === 'list'
    ? lineEdit(text, selection, format)
    : emphasisEdit(text, selection, format);
}

/** Turns what someone typed into a safe web or email address, or null. */
export function linkAddress(input: string): string | null {
  let value = input.trim();
  if (value === '' || /\s/.test(value)) return null;
  if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(value)) value = `mailto:${value}`;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const web = ['https:', 'http:'].includes(url.protocol) && url.hostname.includes('.');
  const mail = url.protocol === 'mailto:' && url.pathname.includes('@');
  // Brackets would end the Markdown link early.
  return web || mail ? url.href.replaceAll('(', '%28').replaceAll(')', '%29') : null;
}

export function linkEdit(text: string, { start, end }: Selection, address: string): Edit {
  const chosen = text.slice(start, end).replace(/\s+/g, ' ').trim();
  const label = (chosen || 'link text').replace(/[[\]]/g, '\\$&');
  const insert = `[${label}](${address})`;
  const after = start + insert.length;
  const select = chosen
    ? { start: after, end: after }
    : { start: start + 1, end: start + 1 + label.length };
  return { from: start, to: end, insert, select };
}

const BULLET = /^\s*[•◦▪‣·]\s*/;

/**
 * Word processors copy one line per paragraph, which Markdown would run
 * together. Formatted clipboard text therefore gets a blank line between
 * paragraphs; list items stay together.
 */
export function pastedText(plain: string, formatted: boolean): string {
  const text = plain.replace(/\r\n?/g, '\n');
  if (!formatted) return text;
  const lines = text
    .split('\n')
    .map((line) => line.trimEnd().replace(BULLET, '- '))
    .filter((line) => line.trim() !== '');
  if (lines.length < 2) return text;
  const isItem = (line: string) => /^(?:[-*+]|\d+\.)\s+/.test(line);
  return lines.reduce((result, line, index) => {
    const previous = lines[index - 1] ?? '';
    return result + (isItem(line) && isItem(previous) ? '\n' : '\n\n') + line;
  });
}
