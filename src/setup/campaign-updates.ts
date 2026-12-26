/**
 * Campaign updates: a compact list and one editor that opens in place. Nothing
 * is written until the page's own Save: adding, editing and deleting only mark
 * what will change, and the list says so.
 */
import type { ConfigIssue } from '../core/config/load.ts';
import { cleanName, formatDate } from '../core/text.ts';
import type { UpdateEntry } from './api.ts';
import { element, find } from './dom.ts';
import { storyEditor } from './story.ts';

const TITLE_MOST = 200;

type Pending = 'same' | 'new' | 'edited' | 'deleted';

interface Row {
  key: number;
  /** The file this update was read from; null until it is saved. */
  name: string | null;
  version: string | null;
  title: string;
  date: string;
  body: string;
  problem: string | null;
  pending: Pending;
  /** What was read from the file, to tell whether an edit changed anything. */
  was: { title: string; date: string; body: string } | null;
}

interface Host {
  announce(message: string): void;
  /** The locale dates are shown in. */
  locale(): string;
  /** Shows the errors of these fields, and keeps checking them while they are fixed. */
  attempt(paths: string[]): void;
  /** Checks the errors already shown again after a change. */
  revalidate(): void;
}

/** Today's date where the owner is, as the date field writes it. */
export function today(now = new Date()): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** A short plain-text start of the update's text. */
export function excerpt(body: string, most = 140): string {
  const plain = body
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*(?:#{1,6}|[-*+]|\d+\.|>)[ \t]+/gm, '')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > most ? `${plain.slice(0, most - 1).trimEnd()}…` : plain;
}

/** Newest first; the file name settles a tie, as it does on the page. Unsaved ones come last. */
const inOrder = (a: Row, b: Row) =>
  b.date.localeCompare(a.date) ||
  (a.name === null || b.name === null
    ? Number(a.name === null) - Number(b.name === null)
    : a.name.localeCompare(b.name));

const PENDING_TEXT: Record<Pending, string> = {
  same: '',
  new: 'New. Not saved yet.',
  edited: 'Changed. Not saved yet.',
  deleted: 'Will be deleted when you save.',
};

export function updatesEditor(host: Host) {
  const list = find<HTMLUListElement>('#update-list');
  const empty = find<HTMLElement>('#updates-empty');
  const addButton = find<HTMLButtonElement>('#add-update');
  const editor = find<HTMLElement>('#update-editor');
  const heading = find<HTMLElement>('#update-editor-heading');
  const titleBox = find<HTMLInputElement>('#update-title');
  const dateBox = find<HTMLInputElement>('#update-date');
  const bodyBox = find<HTMLTextAreaElement>('#update-body');
  const dialog = find<HTMLDialogElement>('#update-delete');
  const dialogText = find<HTMLElement>('#update-delete-text');

  let rows: Row[] = [];
  let nextKey = 1;
  /** The update being edited; null for a new one. Undefined when no editor is open. */
  let editing: Row | null | undefined;

  storyEditor(bodyBox, host.announce, editor);

  const heard = (row: Row) => row.title || 'Untitled update';
  const shownDate = (date: string) => {
    if (!date) return '';
    try {
      return formatDate(date, host.locale());
    } catch {
      return date;
    }
  };

  function select(key: number | null, then: 'edit' | 'delete' = 'edit') {
    const target =
      key === null
        ? null
        : list.querySelector<HTMLElement>(`[data-key="${String(key)}"] .update__${then}`);
    (target ?? addButton).focus();
  }

  function summary(row: Row): HTMLElement {
    const text = element('div', { className: 'update__text' });
    const head = element('p', { className: 'update__title' });
    head.append(
      element('strong', {}, heard(row)),
      row.date ? element('span', { className: 'update__date' }, ` ${shownDate(row.date)}`) : '',
    );
    text.append(head);
    if (row.problem) {
      text.append(
        element('p', { className: 'update__problem' }, `${row.problem} Edit it to fix this.`),
      );
    }
    const brief = excerpt(row.body);
    if (brief) text.append(element('p', { className: 'update__excerpt' }, brief));
    if (row.pending !== 'same') {
      text.append(element('p', { className: 'update__state' }, PENDING_TEXT[row.pending]));
    }
    const actions = element('div', { className: 'update__actions' });
    const named = (label: string) => [
      label,
      element('span', { className: 'sr-only' }, ` update: ${heard(row)}`),
    ];
    if (row.pending === 'deleted') {
      const undo = element('button', { type: 'button', className: 'button update__undo' });
      undo.append(...named('Undo delete'));
      undo.addEventListener('click', () => {
        row.pending = row.was && sameAsWas(row) ? 'same' : 'edited';
        render();
        select(row.key);
        host.announce(`Deletion undone for ${heard(row)}.`);
      });
      actions.append(undo);
    } else {
      const edit = element('button', { type: 'button', className: 'button update__edit' });
      edit.append(...named('Edit'));
      edit.disabled = editing !== undefined;
      edit.addEventListener('click', () => {
        open(row);
      });
      const del = element('button', { type: 'button', className: 'button update__delete' });
      del.append(...named('Delete'));
      del.disabled = editing !== undefined;
      del.addEventListener('click', () => void remove(row));
      actions.append(edit, del);
    }
    return element('div', { className: 'update__summary' }, text, actions);
  }

  function render() {
    // The editor is kept out of the list while it is redrawn.
    editor.remove();
    rows.sort(inOrder);
    list.replaceChildren(
      ...rows.map((row) => {
        const item = element('li', { className: 'update' });
        item.dataset['key'] = String(row.key);
        if (row.pending === 'deleted') item.classList.add('update--deleted');
        if (editing === row) {
          item.append(editor);
        } else {
          item.append(summary(row));
        }
        return item;
      }),
    );
    // A new update's editor sits below the list; an edited one sits in its own entry.
    if (editing === null || editing === undefined) addButton.after(editor);
    editor.hidden = editing === undefined;
    empty.hidden = rows.length > 0 || editing !== undefined;
    addButton.disabled = editing !== undefined;
  }

  const sameAsWas = (row: Row) =>
    row.was !== null &&
    row.was.title === row.title &&
    row.was.date === row.date &&
    row.was.body === row.body;

  const draft = () => ({
    title: cleanName(titleBox.value),
    date: dateBox.value,
    body: bodyBox.value.replace(/\r\n?/g, '\n').replace(/^\n+/, '').replace(/\s+$/, ''),
  });

  function base() {
    return editing
      ? { title: editing.title, date: editing.date || today(), body: editing.body }
      : { title: '', date: today(), body: '' };
  }

  const dirty = () => {
    if (editing === undefined) return false;
    const now = draft();
    const was = base();
    return now.title !== was.title || now.date !== was.date || now.body !== was.body;
  };

  /** What is wrong with the open editor. Nothing is reported while it is closed. */
  function issues(): ConfigIssue[] {
    if (editing === undefined) return [];
    const { title, date, body } = draft();
    const found: ConfigIssue[] = [];
    if (title === '') found.push({ path: 'updates.title', message: 'Enter a title.' });
    else if (title.length > TITLE_MOST) {
      found.push({
        path: 'updates.title',
        message: `Use at most ${String(TITLE_MOST)} characters.`,
      });
    }
    if (date === '') found.push({ path: 'updates.date', message: 'Enter a date.' });
    if (body === '') found.push({ path: 'updates.body', message: 'Write the update.' });
    return found;
  }

  function open(row: Row | null) {
    editing = row;
    const start = base();
    titleBox.value = start.title;
    dateBox.value = start.date;
    bodyBox.value = start.body;
    heading.textContent = row ? `Edit update: ${heard(row)}` : 'New update';
    render();
    titleBox.focus();
  }

  function close(focus: number | null) {
    editing = undefined;
    render();
    select(focus);
  }

  /** Applies the open editor to the list. The editor must be valid. */
  function apply(): Row {
    const now = draft();
    let row = editing;
    if (row) {
      Object.assign(row, now, { problem: null });
      row.pending = row.pending === 'new' ? 'new' : sameAsWas(row) ? 'same' : 'edited';
    } else {
      row = {
        key: nextKey++,
        name: null,
        version: null,
        ...now,
        problem: null,
        pending: 'new',
        was: null,
      };
      rows.push(row);
    }
    return row;
  }

  find<HTMLButtonElement>('#update-done').addEventListener('click', () => {
    const found = issues();
    if (found.length > 0) {
      host.attempt(found.map((issue) => issue.path));
      const boxes: Record<string, HTMLElement> = {
        'updates.title': titleBox,
        'updates.date': dateBox,
        'updates.body': bodyBox,
      };
      const first = boxes[found[0]?.path ?? ''];
      first?.focus();
      host.announce(`Not added yet. ${found.map((issue) => issue.message).join(' ')}`);
      return;
    }
    const added = editing === null || editing === undefined;
    const row = apply();
    close(row.key);
    host.announce(
      row.pending === 'same'
        ? 'No changes to the update.'
        : `${added ? 'Update added' : 'Update changed'}. It is not saved yet: choose Save.`,
    );
  });

  find<HTMLButtonElement>('#update-cancel').addEventListener('click', () => {
    const key = editing?.key ?? null;
    close(key);
    host.announce('Changes to the update were discarded.');
  });

  editor.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      find<HTMLButtonElement>('#update-cancel').click();
    }
  });

  for (const box of [titleBox, dateBox, bodyBox]) {
    box.addEventListener('input', () => {
      host.revalidate();
    });
  }

  addButton.addEventListener('click', () => {
    open(null);
  });

  function confirmDelete(row: Row): Promise<boolean> {
    dialogText.textContent =
      row.pending === 'new'
        ? `“${heard(row)}” has not been saved. Remove it?`
        : `“${heard(row)}” is deleted from your site folder when you save. A copy is kept in the .backups folder.`;
    dialog.returnValue = '';
    return new Promise((resolve) => {
      dialog.addEventListener(
        'close',
        () => {
          resolve(dialog.returnValue === 'delete');
        },
        { once: true },
      );
      dialog.showModal();
    });
  }

  async function remove(row: Row) {
    if (!(await confirmDelete(row))) {
      select(row.key, 'delete');
      return;
    }
    const at = rows.toSorted(inOrder).indexOf(row);
    const next = rows.toSorted(inOrder).filter((other) => other !== row)[at]?.key ?? null;
    if (row.pending === 'new') {
      rows = rows.filter((other) => other !== row);
      render();
      select(next);
      host.announce(`Removed ${heard(row)}.`);
      return;
    }
    row.pending = 'deleted';
    render();
    select(row.key);
    host.announce(`${heard(row)} will be deleted when you save.`);
  }

  return {
    /** Replaces the list with what the folder holds. */
    load(entries: UpdateEntry[]) {
      editing = undefined;
      rows = entries.map((entry) => ({
        key: nextKey++,
        name: entry.name,
        version: entry.version,
        title: entry.title,
        date: entry.date,
        body: entry.body,
        problem: entry.problem,
        pending: 'same',
        was: { title: entry.title, date: entry.date, body: entry.body },
      }));
      render();
    },
    /** Something is waiting to be saved, including an editor with typing in it. */
    changed: () => rows.some((row) => row.pending !== 'same') || dirty(),
    isOpen: () => editing !== undefined,
    issues,
    /**
     * Applies the open editor before saving. False when it is incomplete, in
     * which case the caller reports the editor's problems.
     */
    commitOpen(): boolean {
      if (editing === undefined) return true;
      if (issues().length > 0) return false;
      if (dirty()) apply();
      editing = undefined;
      render();
      return true;
    },
    /** What to send: the new and changed updates, and the ones to delete. */
    changes() {
      const pick = ({ name, version, title, date, body }: Row) => ({
        name,
        version,
        title,
        date,
        body,
      });
      return {
        updates: rows.filter((row) => row.pending === 'new' || row.pending === 'edited').map(pick),
        deletions: rows
          .filter((row) => row.pending === 'deleted' && row.name !== null)
          .map(({ name, version }) => ({ name, version })),
      };
    },
    /** After a conflict was accepted: the newer file's version replaces the old one. */
    accept(file: string, version: string | null) {
      const row = rows.find((other) => other.name !== null && file.endsWith(`/${other.name}`));
      if (row) row.version = version;
    },
    /** The title of the update at this place in the last request, for messages. */
    titleAt(index: number): string | null {
      const sent = rows.filter((row) => row.pending === 'new' || row.pending === 'edited');
      const row = sent[index];
      return row ? heard(row) : null;
    },
  };
}
