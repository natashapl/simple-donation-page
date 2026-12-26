/** The story box: a native text area with buttons that add Markdown symbols. */
import { formatText, linkAddress, linkEdit, pastedText, type Edit } from '../core/story/format.ts';
import type { Format } from '../core/story/format.ts';

/**
 * Makes one change the way typing would, so that Undo reverses it.
 * `execCommand` is deprecated but is still the only way to keep the undo
 * history; where it does nothing, the text is replaced directly.
 */
function apply(box: HTMLTextAreaElement, edit: Edit) {
  const expected = box.value.slice(0, edit.from) + edit.insert + box.value.slice(edit.to);
  box.focus();
  box.setSelectionRange(edit.from, edit.to);
  document.execCommand(edit.insert ? 'insertText' : 'delete', false, edit.insert);
  if (box.value !== expected) {
    box.value = expected;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }
  box.setSelectionRange(edit.select.start, edit.select.end);
}

/** Formatting for one text box: its own buttons, which sit in `toolbar`. */
export function storyEditor(
  box: HTMLTextAreaElement,
  announce: (message: string) => void,
  toolbar: ParentNode,
) {
  const selection = () => ({ start: box.selectionStart, end: box.selectionEnd });

  const addLink = () => {
    const chosen = selection();
    const typed = window.prompt('Web address or email address for the link', 'https://');
    if (typed === null) return;
    const address = linkAddress(typed);
    if (!address) {
      announce('No link was added: that is not a complete web or email address.');
      box.focus();
      return;
    }
    apply(box, linkEdit(box.value, chosen, address));
  };

  for (const button of toolbar.querySelectorAll<HTMLButtonElement>('[data-format]')) {
    button.addEventListener('click', () => {
      const format = button.dataset['format'] as Format | 'link';
      if (format === 'link') addLink();
      else apply(box, formatText(box.value, selection(), format));
    });
  }

  // Ctrl or Command with B or I, as in a word processor.
  box.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    const format = { b: 'bold', i: 'italic' }[event.key.toLowerCase()] as Format | undefined;
    if (!format) return;
    event.preventDefault();
    apply(box, formatText(box.value, selection(), format));
  });

  box.addEventListener('paste', (event) => {
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const plain = clipboard.getData('text/plain');
    const text = pastedText(plain, clipboard.types.includes('text/html'));
    // Leave the browser to paste when nothing needs changing.
    if (text === plain.replace(/\r\n?/g, '\n')) return;
    event.preventDefault();
    const { start, end } = selection();
    const after = start + text.length;
    apply(box, { from: start, to: end, insert: text, select: { start: after, end: after } });
  });
}
