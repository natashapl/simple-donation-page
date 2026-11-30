/**
 * Settings that hold a list, such as social links and recent donations. Each
 * entry is a small group of fields; keys the page does not show are kept.
 */
import { getSetting, type RawConfig } from '../core/config/edit.ts';
import { element, find } from './dom.ts';

export interface Column {
  key: string;
  /** The field's label, given the entry's number. */
  label: (number: string) => string;
  /**
   * The part of the label to show, when the entry's grouping makes the rest
   * clear. The label must begin with it; the rest is still read aloud.
   */
  short?: string;
  type?: 'text' | 'date' | 'checkbox';
  /** Tidies a completed value, for example by adding "https://". */
  complete?: (value: string) => string;
}

export interface ListSettings {
  /** The setting that holds the list. */
  path: string;
  /** One entry, such as "donation". */
  noun: string;
  list: string;
  add: string;
  most?: number;
  /** Where a new entry goes. */
  at: 'start' | 'end';
  /** Begins each field's id; the noun by default. */
  id?: string;
  /** Entries after the first few go in a list under a closed heading. */
  earlier?: {
    after: number;
    details: string;
    list: string;
    title: (count: number) => string;
  };
  columns: Column[];
}

interface Host {
  config(): RawConfig;
  change(path: string, value: unknown): void;
  announce(message: string): void;
  /** A value was typed into an entry. */
  typed(): void;
  /** Shows current errors again after the list has been redrawn. */
  redrawn(): void;
  /** Entries are about to change places: where each old position goes, if anywhere. */
  reindexed(list: string, to: (index: number) => number | null): void;
}

type Entry = Record<string, unknown>;

export function listEditor(host: Host, settings: ListSettings) {
  const { path, noun, columns, most, at, earlier } = settings;
  const prefix = settings.id ?? noun.replaceAll(' ', '-');
  const list = find<HTMLOListElement>(settings.list);
  const adder = find<HTMLButtonElement>(settings.add);
  const Noun = noun.charAt(0).toUpperCase() + noun.slice(1);

  const entries = (): Entry[] => {
    const value = getSetting(host.config(), path);
    if (!Array.isArray(value)) return [];
    return value.map((entry: unknown) =>
      typeof entry === 'object' && entry !== null ? (entry as Entry) : {},
    );
  };
  const store = (next: Entry[]) => {
    host.change(path, next.length > 0 ? next : undefined);
  };

  function labelText({ label, short }: Column, number: string): (Node | string)[] {
    const full = label(number);
    if (!short) return [full];
    const rest = element('span', { className: 'visually-hidden' }, full.slice(short.length));
    return [short, rest];
  }

  function field(entry: Entry, index: number, column: Column): HTMLDivElement {
    const number = String(index + 1);
    const id = `${prefix}-${String(index)}-${column.key}`;
    const value = entry[column.key];
    const checkbox = column.type === 'checkbox';
    const input = element('input', {
      id,
      type: column.type ?? 'text',
      autocomplete: 'off',
      spellcheck: false,
    });
    if (checkbox) input.checked = value === true;
    else input.value = typeof value === 'string' ? value : '';
    const set = (next: string | boolean) => {
      store(
        entries().map((current, i) => {
          if (i !== index) return current;
          const changed: Entry = { ...current, [column.key]: next };
          // An empty field or box is left out of the file.
          if (next === '' || next === false) delete changed[column.key];
          return changed;
        }),
      );
      host.typed();
    };
    input.addEventListener(checkbox ? 'change' : 'input', () => {
      set(checkbox ? input.checked : input.value.trim());
    });
    const { complete } = column;
    if (complete) {
      input.addEventListener('change', () => {
        input.value = complete(input.value);
        set(input.value);
      });
    }
    const error = element('p', { className: 'field__error', id: `${id}-error`, hidden: true });
    const wrapper = checkbox
      ? element(
          'div',
          { className: 'field field--check' },
          element(
            'label',
            { className: 'choice', htmlFor: id },
            input,
            element('span', {}, column.label(number)),
          ),
          error,
        )
      : element(
          'div',
          { className: 'field' },
          element('label', { htmlFor: id }, ...labelText(column, number)),
          input,
          error,
        );
    wrapper.dataset['field'] = `${path}[${String(index)}].${column.key}`;
    return wrapper;
  }

  /** Moves the keyboard to an entry, opening the heading it is under. */
  function focusEntry(index: number): boolean {
    const input = document.getElementById(`${prefix}-${String(index)}-${columns[0]?.key ?? ''}`);
    if (!input) return false;
    const closed = input.closest('details');
    if (closed) closed.open = true;
    input.focus();
    return true;
  }

  function remove(index: number) {
    host.reindexed(path, (i) => (i === index ? null : i > index ? i - 1 : i));
    store(entries().filter((_, i) => i !== index));
    render();
    if (!focusEntry(Math.min(index, entries().length - 1))) adder.focus();
    host.announce(`${Noun} removed.`);
  }

  function render() {
    const items = entries().map((entry, index) => {
      const button = element('button', { type: 'button', className: 'button' }, 'Remove');
      button.setAttribute('aria-label', `Remove: ${noun} ${String(index + 1)}`);
      button.addEventListener('click', () => {
        remove(index);
      });
      return element(
        'li',
        { className: 'entry' },
        ...columns.map((column) => field(entry, index, column)),
        button,
      );
    });
    list.replaceChildren(...items.slice(0, earlier?.after));
    if (earlier) {
      const rest = items.slice(earlier.after);
      const details = find<HTMLDetailsElement>(earlier.details);
      details.hidden = rest.length === 0;
      find<HTMLElement>(`${earlier.details} > summary`).textContent = earlier.title(rest.length);
      const later = find<HTMLOListElement>(earlier.list);
      later.start = earlier.after + 1;
      later.replaceChildren(...rest);
    }
    host.redrawn();
  }

  adder.addEventListener('click', () => {
    const current = entries();
    if (most !== undefined && current.length >= most) {
      host.announce(`You can add up to ${String(most)}. Remove one first.`);
      return;
    }
    const index = at === 'start' ? 0 : current.length;
    host.reindexed(path, (i) => (i >= index ? i + 1 : i));
    store(current.toSpliced(index, 0, {}));
    render();
    focusEntry(index);
    host.announce(`${Noun} ${String(index + 1)} added. Fill it in, then save.`);
  });

  return { render };
}
