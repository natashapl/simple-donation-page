/**
 * Photos: adding files, describing and ordering them, and choosing the avatar
 * and sharing image. The configuration records which photos the page shows;
 * removing one never deletes its file.
 */
import { getSetting, type RawConfig } from '../core/config/edit.ts';
import { ApiError, thumbnail, uploadPhoto, type Photo } from './api.ts';
import { element, find } from './dom.ts';

const MOST = 12;
const LARGEST = 25 * 1024 * 1024;

interface Host {
  config(): RawConfig;
  change(path: string, value: unknown): void;
  announce(message: string): void;
  /** Shows current errors again after the list has been redrawn. */
  redrawn(): void;
  /** Photos are about to change places: where each old position goes, if anywhere. */
  reindexed(to: (index: number) => number | null): void;
}

type Entry = Record<string, unknown>;

export function photoEditor(host: Host) {
  const list = find<HTMLOListElement>('#photo-list');
  const none = find<HTMLElement>('#no-photos');
  const fromFolder = find<HTMLSelectElement>('#folder-photo');
  const useButton = find<HTMLButtonElement>('#use-photo');
  const previews = new Map<string, Promise<string>>();
  let folder: Photo[] = [];

  const entries = (): Entry[] => {
    const value = getSetting(host.config(), 'photos');
    if (!Array.isArray(value)) return [];
    return value.map((entry: unknown) =>
      typeof entry === 'object' && entry !== null ? (entry as Entry) : {},
    );
  };
  const source = (entry: Entry) => (typeof entry['src'] === 'string' ? entry['src'] : '');

  function preview(src: string, label: string): HTMLImageElement {
    const image = element('img', { className: 'photo__preview', alt: label });
    if (!folder.some((photo) => photo.src === src)) {
      image.alt = `${label}: the file is not in the folder`;
      return image;
    }
    let url = previews.get(src);
    if (!url) {
      url = thumbnail(src);
      previews.set(src, url);
    }
    url.then(
      (address) => (image.src = address),
      () => (image.alt = `${label}: no preview`),
    );
    return image;
  }

  const size = (src: string) => {
    const photo = folder.find((candidate) => candidate.src === src);
    return photo ? ` (${String(photo.width)} × ${String(photo.height)} pixels)` : '';
  };

  function store(photos: Entry[]) {
    host.change('photos', photos.length > 0 ? photos : undefined);
    render();
  }

  function move(from: number, to: number, action: string) {
    const photos = [...entries()];
    const [entry] = photos.splice(from, 1);
    if (!entry) return;
    photos.splice(to, 0, entry);
    host.reindexed((i) => {
      if (i === from) return to;
      if (from < to) return i > from && i <= to ? i - 1 : i;
      return i >= to && i < from ? i + 1 : i;
    });
    store(photos);
    // Keep the keyboard on the photo that moved.
    const buttons = list.children[to]?.querySelectorAll<HTMLButtonElement>('button') ?? [];
    const same = [...buttons].find((b) => b.dataset['action'] === action && !b.disabled);
    (same ?? [...buttons].find((button) => !button.disabled))?.focus();
    host.announce(`Photo moved to position ${String(to + 1)}.`);
  }

  function remove(index: number) {
    host.reindexed((i) => (i === index ? null : i > index ? i - 1 : i));
    store(entries().filter((_, i) => i !== index));
    const next = list.children[Math.min(index, list.children.length - 1)];
    (next?.querySelector('input') ?? find<HTMLInputElement>('#add-photos')).focus();
    host.announce('Photo removed from the page. Its file is still in your folder.');
  }

  function item(entry: Entry, index: number, count: number): HTMLLIElement {
    const number = String(index + 1);
    const src = source(entry);
    const id = `photo-${String(index)}-alt`;
    const path = `photos[${String(index)}]`;

    const description = element('input', {
      id,
      type: 'text',
      value: typeof entry['alt'] === 'string' ? entry['alt'] : '',
      autocomplete: 'off',
    });
    description.addEventListener('input', () => {
      const photos = entries().map((photo, i) =>
        i === index ? { ...photo, alt: description.value } : photo,
      );
      host.change('photos', photos);
    });

    const button = (action: string, text: string, disabled: boolean, run: () => void) => {
      const node = element('button', { type: 'button', className: 'button', disabled }, text);
      node.dataset['action'] = action;
      node.setAttribute('aria-label', `${text}: photo ${number}`);
      node.addEventListener('click', run);
      return node;
    };

    const name = element(
      'p',
      { className: 'photo__name', id: `photo-${String(index)}-file`, tabIndex: -1 },
      element('strong', {}, `Photo ${number}${index === 0 ? ' (main photo)' : ''}`),
      ` ${src}${size(src)}`,
    );
    const nameField = element(
      'div',
      {},
      name,
      element('p', { className: 'field__error', id: `${name.id}-error`, hidden: true }),
    );
    nameField.dataset['field'] = `${path}.src`;

    const described = element(
      'div',
      { className: 'field' },
      element('label', { htmlFor: id }, `Description of photo ${number} (required)`),
      description,
      element('p', { className: 'field__error', id: `${id}-error`, hidden: true }),
    );
    described.dataset['field'] = `${path}.alt`;

    return element(
      'li',
      { className: 'photo' },
      preview(src, `Preview of photo ${number}`),
      element(
        'div',
        { className: 'photo__details' },
        nameField,
        described,
        element(
          'div',
          { className: 'photo__actions' },
          button('up', 'Move up', index === 0, () => {
            move(index, index - 1, 'up');
          }),
          button('down', 'Move down', index === count - 1, () => {
            move(index, index + 1, 'down');
          }),
          button('main', 'Set as main photo', index === 0, () => {
            move(index, 0, 'main');
          }),
          button('remove', 'Remove from page', false, () => {
            remove(index);
          }),
        ),
      ),
    );
  }

  /** The avatar and sharing image: one file chosen from the folder, or none. */
  function single(path: 'recipient.avatar.src' | 'seo.image') {
    const id = `f-${path.replaceAll('.', '-')}`;
    const chosen = getSetting(host.config(), path);
    const current = typeof chosen === 'string' ? chosen : '';
    const sources = folder.map((photo) => photo.src);
    if (current && !sources.includes(current)) sources.push(current);
    const select = find<HTMLSelectElement>(`#${id}`);
    select.replaceChildren(
      element('option', { value: '' }, 'None'),
      ...sources.map((src) => element('option', { value: src }, src)),
    );
    select.value = current;
    find<HTMLElement>(`#${id}-preview`).replaceChildren(
      ...(current ? [preview(current, 'Preview of the chosen photo')] : []),
    );
  }

  function render() {
    const photos = entries();
    list.replaceChildren(...photos.map((entry, index) => item(entry, index, photos.length)));
    none.hidden = photos.length > 0;

    const used = new Set(photos.map(source));
    const unused = folder.filter((photo) => !used.has(photo.src));
    // Starts at "None", so that nothing looks chosen until the owner chooses.
    fromFolder.replaceChildren(
      element('option', { value: '' }, 'None'),
      ...unused.map((photo) => element('option', { value: photo.src }, photo.src)),
    );
    find<HTMLElement>('#from-folder').hidden = unused.length === 0;

    single('recipient.avatar.src');
    single('seo.image');
    const description = getSetting(host.config(), 'recipient.avatar.alt');
    find<HTMLInputElement>('#f-recipient-avatar-alt').value =
      typeof description === 'string' ? description : '';
    const avatar = getSetting(host.config(), 'recipient.avatar.src') !== undefined;
    find<HTMLElement>('#avatar-description').hidden = !avatar;
    find<HTMLElement>('#sharing-description').hidden =
      getSetting(host.config(), 'seo.image') === undefined;
    host.redrawn();
  }

  /** Uploads one file and returns where it was saved, or explains why not. */
  async function upload(file: File): Promise<Photo | string> {
    if (file.size > LARGEST) return `${file.name} is larger than 25 MB.`;
    try {
      const photo = await uploadPhoto(file);
      folder = [...folder, photo];
      return photo;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return `${file.name} was not added. ${error.message}`;
    }
  }

  const report = find<HTMLElement>('#photo-problems');

  async function receive(input: HTMLInputElement, use: (photo: Photo) => string | undefined) {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length === 0) return;
    host.announce('Adding photos…');
    const problems: string[] = [];
    const added: string[] = [];
    for (const file of files) {
      const result = await upload(file);
      if (typeof result === 'string') problems.push(result);
      else {
        const note = use(result);
        if (note) problems.push(note);
        added.push(result.src);
      }
    }
    render();
    report.replaceChildren(...problems.map((problem) => element('li', {}, problem)));
    report.hidden = problems.length === 0;
    const summary =
      added.length > 0 ? `Saved ${added.join(', ')} to your folder, without metadata.` : '';
    host.announce(
      [summary, ...problems, added.length > 0 ? 'Save to update your website.' : '']
        .filter(Boolean)
        .join(' '),
    );
  }

  const append = (src: string): string | undefined => {
    if (entries().length >= MOST) {
      return `The page can show ${String(MOST)} photos. ${src} is saved in your folder but not shown.`;
    }
    host.change('photos', [...entries(), { src, alt: '' }]);
    return undefined;
  };

  const adder = find<HTMLInputElement>('#add-photos');
  adder.addEventListener('change', () => {
    const first = entries().length;
    void receive(adder, (photo) => append(photo.src)).then(() => {
      list.children[first]?.querySelector('input')?.focus();
    });
  });

  useButton.addEventListener('click', () => {
    const src = fromFolder.value;
    if (!src) {
      host.announce('Choose a photo from the list first.');
      fromFolder.focus();
      return;
    }
    const note = append(src);
    render();
    host.announce(note ?? `${src} added to the page. Describe it, then save.`);
    list.lastElementChild?.querySelector('input')?.focus();
  });

  for (const [path, input] of [
    ['recipient.avatar.src', '#add-avatar'],
    ['seo.image', '#add-sharing'],
  ] as const) {
    const file = find<HTMLInputElement>(input);
    file.addEventListener('change', () => {
      void receive(file, (photo) => {
        host.change(path, photo.src);
        return undefined;
      });
    });
    const select = find<HTMLSelectElement>(`#f-${path.replaceAll('.', '-')}`);
    select.addEventListener('change', () => {
      // Choosing no avatar removes its description too.
      const target = !select.value && path === 'recipient.avatar.src' ? 'recipient.avatar' : path;
      host.change(target, select.value || undefined);
      render();
    });
  }

  return {
    setFolder(photos: Photo[]) {
      folder = photos;
    },
    render,
  };
}
