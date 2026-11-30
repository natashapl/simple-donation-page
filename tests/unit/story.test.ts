import { describe, expect, it } from 'vitest';
import {
  applyEdit,
  formatText,
  linkAddress,
  linkEdit,
  pastedText,
  type Format,
} from '../../src/core/story/format.ts';

/** Text with the selection marked by square-ish brackets: "a «b» c". */
function parse(marked: string) {
  const start = marked.indexOf('«');
  const end = marked.indexOf('»') - 1;
  return { text: marked.replace('«', '').replace('»', ''), selection: { start, end } };
}

function run(marked: string, format: Format) {
  const { text, selection } = parse(marked);
  const edit = formatText(text, selection, format);
  const result = applyEdit(text, edit);
  const { start, end } = edit.select;
  return `${result.slice(0, start)}«${result.slice(start, end)}»${result.slice(end)}`;
}

describe('bold and italic', () => {
  it.each([
    ['a «word» here', 'bold', 'a «**word**» here'],
    ['a «word» here', 'italic', 'a «_word_» here'],
    ['a «word » here', 'bold', 'a «**word** » here'],
    ['un«believ»able', 'italic', 'un«*believ*»able'],
    ['a «»', 'bold', 'a **«bold text»**'],
    ['«»', 'italic', '_«italic text»_'],
  ] as const)('%s with %s', (input, format, output) => {
    expect(run(input, format)).toBe(output);
  });

  it.each([
    ['a «**word**» here', 'bold', 'a «word» here'],
    ['a **«word»** here', 'bold', 'a «word» here'],
    ['a «_word_» here', 'italic', 'a «word» here'],
    ['a _«word»_ here', 'italic', 'a «word» here'],
    ['«***both***»', 'italic', '«**both**»'],
  ] as const)('removes it again: %s', (input, format, output) => {
    expect(run(input, format)).toBe(output);
  });

  it('adds italic to bold text instead of removing the bold', () => {
    expect(run('«**word**»', 'italic')).toBe('«_**word**_»');
    expect(run('**«word»**', 'italic')).toBe('**«_word_»**');
    expect(run('**«_word_»**', 'italic')).toBe('**«word»**');
  });

  it('marks each line, keeping blank lines and list or heading markers', () => {
    expect(run('«one\n\n- two\n## three»', 'bold')).toBe('«**one**\n\n- **two**\n## **three**»');
    expect(run('«**one**\n- **two**»', 'bold')).toBe('«one\n- two»');
  });
});

describe('headings and lists', () => {
  it.each([
    ['Our st«»ory', 'heading', '## Our story«»'],
    ['### Our st«»ory', 'heading', 'Our story«»'],
    ['intro\n\n«»\n\nmore', 'heading', 'intro\n\n## «Heading»\n\nmore'],
    ['a\n«b\nc»\nd', 'list', 'a\n«- b\n- c»\nd'],
    ['«- b\n- c»', 'list', '«b\nc»'],
    ['«b\n\nc»', 'list', '«- b\n\n- c»'],
    ['«b\n»c', 'list', '«- b»\nc'],
    ['«»', 'list', '- «List item»'],
  ] as const)('%j with %s', (input, format, output) => {
    expect(run(input, format)).toBe(output);
  });
});

describe('links', () => {
  it.each([
    ['example.org', 'https://example.org/'],
    [' https://example.org/a?b=c ', 'https://example.org/a?b=c'],
    ['http://example.org', 'http://example.org/'],
    ['hello@example.org', 'mailto:hello@example.org'],
    ['mailto:hello@example.org', 'mailto:hello@example.org'],
    ['https://example.org/a_(b)', 'https://example.org/a_%28b%29'],
  ])('accepts %s', (input, address) => {
    expect(linkAddress(input)).toBe(address);
  });

  it.each([
    '',
    'https://',
    'javascript:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    'two words',
    'localhost',
  ])('refuses %j', (input) => {
    expect(linkAddress(input)).toBeNull();
  });

  it('wraps the selection and escapes brackets', () => {
    const text = 'see [the] list';
    const edit = linkEdit(text, { start: 4, end: 14 }, 'https://example.org/');
    expect(applyEdit(text, edit)).toBe('see [\\[the\\] list](https://example.org/)');
  });

  it('selects placeholder text when nothing was selected', () => {
    const edit = linkEdit('', { start: 0, end: 0 }, 'https://example.org/');
    const result = applyEdit('', edit);
    expect(result.slice(edit.select.start, edit.select.end)).toBe('link text');
  });
});

describe('pasting', () => {
  it('separates paragraphs copied from a word processor', () => {
    expect(pastedText('First.\r\nSecond.\r\n\r\nThird.', true)).toBe('First.\n\nSecond.\n\nThird.');
  });

  it('keeps list items together and turns bullets into list markers', () => {
    expect(pastedText('Needs:\n•\tSoil\n•\tSeeds\nThanks.', true)).toBe(
      'Needs:\n\n- Soil\n- Seeds\n\nThanks.',
    );
  });

  it('leaves plain text and single lines alone', () => {
    expect(pastedText('a wrapped\r\nline', false)).toBe('a wrapped\nline');
    expect(pastedText(' words ', true)).toBe(' words ');
  });
});
