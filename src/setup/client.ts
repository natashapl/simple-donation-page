/**
 * The setup form. The configuration object is the source of truth: the form is
 * filled from it, and only the setting being edited is written back. Nothing in
 * the site folder changes until the owner saves, except that added photos are
 * copied into it.
 */
import { PALETTES, PALETTE_IDS, resolveColors, type Token } from '../core/appearance/palettes.ts';
import { TITLE_SIZE_IDS, TITLE_SIZES, titleSizeCss } from '../core/appearance/title.ts';
import { TYPOGRAPHY, TYPOGRAPHY_IDS } from '../core/appearance/typography.ts';
import {
  cashAppLink,
  contactAddress,
  getSetting,
  hasTypedFigures,
  readConfigFile,
  reviewConfig,
  setSetting,
  toCalculatedTotals,
  webAddress,
  writeConfigFile,
  type RawConfig,
  type Review,
} from '../core/config/edit.ts';
import { ConfigError, parseConfig, type ConfigIssue } from '../core/config/load.ts';
import { transferText } from '../core/config/transfer.ts';
import { calculate } from '../core/donations.ts';
import { formatMoney, isCurrencyCode, parseAmount } from '../core/money.ts';
import { formatDate } from '../core/text.ts';
import { ApiError, readState, save } from './api.ts';
import { backToTop } from './back-to-top.ts';
import { updatesEditor } from './campaign-updates.ts';
import { listEditor } from './lists.ts';
import { photoEditor } from './photos.ts';
import { storyEditor } from './story.ts';

type Control = HTMLInputElement | HTMLSelectElement;
type AnyControl = Control | HTMLTextAreaElement;

function find<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`The setup page is missing ${selector}`);
  return element;
}

const form = find<HTMLFormElement>('#settings');
const controls = [...form.querySelectorAll<Control>('[data-path]')];
const problems = find<HTMLElement>('#problems');
const warnings = find<HTMLElement>('#warnings');
const status = find<HTMLElement>('#status');
const importer = find<HTMLInputElement>('#import');
const story = find<HTMLTextAreaElement>('#story');
const saveButton = find<HTMLButtonElement>('#save');

/** What each setting means when the file leaves it out. */
const defaults = {
  ...parseConfig({
    page: { title: 'Default' },
    recipient: { name: 'Default' },
    payment: { paypal: { donationUrl: 'https://www.paypal.com/' } },
  }).config,
  goal: { showRemaining: true },
};

let config: RawConfig = {};
/**
 * Errors appear when the owner saves, downloads, imports or asks for a check.
 * Afterwards only the settings that failed then are checked again while editing,
 * so that a newly added entry is not reported before it has been filled in.
 */
let checked = false;
let watched = new Set<string>();

/** What the site folder held when it was last read or written. */
const disk = {
  folder: 'site',
  config: JSON.stringify({}),
  story: '',
  configVersion: null as string | null,
  storyVersion: null as string | null,
  hasConfig: false,
  unreadableConfig: false,
};

const configChanged = () => JSON.stringify(config) !== disk.config;
const storyChanged = () => story.value !== disk.story;
const isUnsaved = () => configChanged() || storyChanged() || updates.changed();

const storyNote = find<HTMLElement>('#story-unsaved');
const updatesNote = find<HTMLElement>('#updates-unsaved');
const saveBar = find<HTMLElement>('#savebar');
const saveFloating = find<HTMLButtonElement>('#save-floating');
let saveInView = false;
/** Some browsers do not focus a button when it is clicked, so remember it. */
let savedFromBar = false;
/** After saving from the bar, it says so for a moment instead of vanishing. */
let barSaved = false;
const saveBarText = find<HTMLElement>('#savebar p');

/**
 * Says where there are unsaved changes: a note in the story and updates, and a
 * bar with a Save button while the real one is out of view.
 */
function refreshUnsaved() {
  storyNote.hidden = !storyChanged();
  find<HTMLElement>('#publish-unsaved').hidden = !isUnsaved();
  updatesNote.hidden = !updates.changed();
  const unsaved = isUnsaved();
  saveBar.hidden = (!unsaved && !barSaved) || saveInView;
  saveBarText.textContent = barSaved && !unsaved ? 'Saved.' : 'You have unsaved changes.';
  saveFloating.hidden = barSaved && !unsaved;
  saveFloating.disabled = saveButton.disabled;
  document.body.dataset['savebar'] = String(!saveBar.hidden);
}

function fill() {
  for (const control of controls) {
    const { path = '', kind } = control.dataset;
    const value = getSetting(config, path);
    const effective = value ?? getSetting(defaults, path);
    if (control instanceof HTMLSelectElement) {
      control.value = String(effective);
    } else if (control.type === 'radio') {
      control.checked = effective === control.value;
    } else if (kind === 'boolean') {
      control.checked = effective === true;
    } else if (kind === 'tracked') {
      control.checked = value === 'tracked';
    } else {
      control.value = value === undefined ? '' : String(value);
    }
  }
  photos.render();
  for (const list of lists) list.render();
}

function read(control: Control): unknown {
  const { kind } = control.dataset;
  if (control instanceof HTMLInputElement) {
    if (kind === 'boolean') return control.checked;
    if (kind === 'tracked') return control.checked ? 'tracked' : 'basic';
  }
  const value = control.value.trim();
  if (value === '') return undefined;
  if (kind === 'number' && /^\d+$/.test(value)) return Number(value);
  if (kind === 'contact') return contactAddress(value);
  if (kind === 'cashtag') return cashAppLink(value);
  return value;
}

/** The title as the chosen typography and size would draw it. */
function previewTitle() {
  const typography = getSetting(config, 'appearance.typography');
  const type = TYPOGRAPHY[TYPOGRAPHY_IDS.find((id) => id === typography) ?? 'newsreader-jakarta'];
  const size = getSetting(config, 'appearance.titleSize');
  const chosen = TITLE_SIZE_IDS.find((id) => id === size) ?? 'default';
  const title = getSetting(config, 'page.title');
  const preview = find<HTMLElement>('#title-preview');
  preview.textContent =
    typeof title === 'string' && title.trim() ? title : 'A place to grow together';
  preview.dataset['size'] = TITLE_SIZES[chosen].name;
  Object.assign(preview.style, {
    fontFamily: `'setup-${type.heading}', serif`,
    fontWeight: String(type.headingWeight),
    letterSpacing: type.headingTracking,
    lineHeight: String(type.headingLeading),
    fontSize: `calc(${titleSizeCss(chosen)} * ${String(type.headingScale)})`,
  });
}

/** How the owner's page writes money and dates, or the defaults while unusable. */
function formats() {
  const setting = (key: string) => {
    const value = getSetting(config, `site.${key}`);
    return typeof value === 'string' ? value : '';
  };
  const currency = isCurrencyCode(setting('currency')) ? setting('currency') : 'USD';
  let locale = 'en-US';
  try {
    locale = Intl.getCanonicalLocales(setting('locale'))[0] ?? locale;
  } catch {
    // An unusable locale is reported by the checks.
  }
  return {
    currency,
    money: (minor: number) => formatMoney(minor, currency, locale),
    day: (day: string) => formatDate(day, locale),
  };
}

const isDay = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

function amountIn(value: unknown, currency: string): number | null {
  if (typeof value !== 'string') return null;
  try {
    return parseAmount(value, currency);
  } catch {
    return null;
  }
}

/** Added after a number of donations that the page will not show. */
const countNote = () =>
  getSetting(config, 'sections.donationCount') === false ? ' (hidden on your page)' : '';

/** The totals the page would show, from the entries that can be used so far. */
function showTotals() {
  const { currency, money, day } = formats();
  const opening = getSetting(config, 'donations.openingBalance') as
    { amount?: unknown; count?: unknown; date?: unknown } | undefined;
  const entered = getSetting(config, 'donations.records');
  const all = (Array.isArray(entered) ? entered : []) as {
    amount?: unknown;
    date?: unknown;
    inOpeningBalance?: unknown;
  }[];
  let leftOut = false;

  const records = all.flatMap((record) => {
    const included = record.inOpeningBalance === true;
    const usable = (amountIn(record.amount, currency) ?? 0) > 0;
    if (!usable || (included ? !opening : !isDay(record.date))) {
      leftOut = true;
      return [];
    }
    return [
      {
        amount: record.amount as string,
        inOpeningBalance: included,
        ...(isDay(record.date) ? { date: record.date } : {}),
      },
    ];
  });
  let openingBalance;
  if (opening) {
    const amount = amountIn(opening.amount, currency) === null ? undefined : opening.amount;
    const { count, date } = opening;
    if (!isDay(date) || (opening.amount !== undefined && amount === undefined)) leftOut = true;
    if (isDay(date)) {
      openingBalance = {
        date,
        ...(amount === undefined ? {} : { amount: amount as string }),
        ...(Number.isSafeInteger(count) && (count as number) >= 0
          ? { count: count as number }
          : {}),
      };
    }
  }

  const total = calculate({ openingBalance, records }, currency);
  find<HTMLElement>('#total-raised').textContent = Number.isSafeInteger(total.raisedMinor)
    ? money(total.raisedMinor)
    : 'Too large to show';
  find<HTMLElement>('#total-count').textContent =
    total.donationCount === null
      ? 'Not shown (not known)'
      : `${String(total.donationCount)}${countNote()}`;
  find<HTMLElement>('#total-through').textContent = total.through
    ? day(total.through)
    : 'No date yet';
  find<HTMLElement>('#totals-note').hidden = !leftOut;
}

/** Typed figures or donation records: a file uses one of the two. */
function adjustDonations() {
  const tracked = config['mode'] === 'tracked';
  find<HTMLElement>('#donations-tracked').hidden = !tracked;
  find<HTMLElement>('#donation-settings').hidden = tracked;

  const typed = find<HTMLElement>('#typed');
  const records = config['donations'] !== undefined;
  // Emptying the last typed figure must not take the field away mid-edit.
  const showTyped = hasTypedFigures(config) || (!records && typed.contains(document.activeElement));
  typed.hidden = !showTyped;
  find<HTMLElement>('#calculated').hidden = showTyped && !records;
  find<HTMLElement>('.switch').hidden = records;
  if (!records) find<HTMLElement>('#switched').hidden = true;

  const off = getSetting(config, 'sections.recentDonations') !== false;
  find<HTMLElement>('#recent-off').hidden = off;
  find<HTMLElement>('#records-off').hidden = off;
  showTotals();
}

/** Shows what depends on other settings. */
function adjust() {
  const general = getSetting(config, 'page.type') !== 'fundraiser';
  const hasGoal = getSetting(config, 'goal') !== undefined;
  find<HTMLElement>('#goal').hidden = general && !hasGoal;
  find<HTMLElement>('#goal-ignored').hidden = !(general && hasGoal);
  find<HTMLElement>('[data-section="goal"]').hidden = general && !hasGoal;

  const method = getSetting(config, 'payment.method');
  find<HTMLElement>('#paypal-fields').hidden = method === 'cashapp';
  find<HTMLElement>('#cashapp-fields').hidden = method !== 'cashapp' && method !== 'both';

  find<HTMLElement>('#figures-ignored').hidden = !general;
  adjustDonations();
  previewTitle();

  const chosen = getSetting(config, 'appearance.palette');
  const palette = PALETTE_IDS.find((id) => id === chosen) ?? 'botanical';
  for (const mode of ['light', 'dark'] as const) {
    const entered = getSetting(config, `appearance.colorOverrides.${mode}`) ?? {};
    const valid = Object.fromEntries(
      Object.entries(entered as Record<string, unknown>).filter(
        ([, value]) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
      ),
    );
    const colors = resolveColors(palette, mode, valid);
    for (const swatch of form.querySelectorAll<HTMLElement>(`[data-swatch^="${mode}."]`)) {
      const token = swatch.dataset['swatch']?.split('.')[1] as Token;
      swatch.style.background = colors[token];
      const input = form.querySelector<HTMLInputElement>(
        `[data-path="appearance.colorOverrides.${mode}.${token}"]`,
      );
      if (input) input.placeholder = PALETTES[palette][mode][token];
    }
  }
}

function labelFor(field: Element): string {
  const label = field.querySelector(':scope > legend, :scope > label, :scope > p > strong');
  return label?.textContent.replace('(required)', '').trim() ?? '';
}

const inputsIn = (container: Element) => [
  ...container.querySelectorAll<AnyControl>('input, select, textarea'),
];

function clearReview() {
  for (const element of form.querySelectorAll<HTMLElement>('.field__error')) {
    element.hidden = true;
    element.textContent = '';
  }
  for (const control of inputsIn(form)) {
    control.removeAttribute('aria-invalid');
    const describedBy = (control.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .filter((id) => id && !id.endsWith('-error'));
    if (describedBy.length > 0) control.setAttribute('aria-describedby', describedBy.join(' '));
    else control.removeAttribute('aria-describedby');
  }
  problems.hidden = true;
  warnings.hidden = true;
}

function listItem(text: string, target?: Element): HTMLLIElement {
  const item = document.createElement('li');
  if (!target) {
    item.textContent = text;
    return item;
  }
  const link = document.createElement('a');
  link.href = `#${target.id}`;
  link.textContent = text;
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const section = target.closest('details');
    if (section) section.open = true;
    (target as HTMLElement).focus();
  });
  item.append(link);
  return item;
}

const fieldFor = (path: string) =>
  path ? form.querySelector(`[data-field="${CSS.escape(path)}"]`) : null;

/** The order the fields appear in; problems that have no field come last. */
function inPageOrder(a: ConfigIssue, b: ConfigIssue): number {
  const [first, second] = [fieldFor(a.path), fieldFor(b.path)];
  if (!first || !second) return Number(!first) - Number(!second);
  return first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/** Marks the field an error belongs to, and describes it in the summary. */
function showError({ path, message }: ConfigIssue): HTMLLIElement {
  const field = fieldFor(path);
  if (!field) {
    if (path === 'donations') {
      return listItem(`Donations so far: ${message}`, find<HTMLElement>('#section-donations'));
    }
    return listItem(path ? `${path}: ${message} (edit this in the configuration file)` : message);
  }
  const error = field.querySelector<HTMLElement>(':scope > .field__error');
  if (error) {
    error.textContent = message;
    error.hidden = false;
  }
  const inputs = inputsIn(field);
  for (const input of inputs) {
    input.setAttribute('aria-invalid', 'true');
    if (!error) continue;
    const described = input.getAttribute('aria-describedby');
    input.setAttribute('aria-describedby', [described, error.id].filter(Boolean).join(' '));
  }
  // A setting with an error is never hidden.
  for (
    let hidden = field.closest<HTMLElement>('[hidden]');
    hidden;
    hidden = field.closest<HTMLElement>('[hidden]')
  ) {
    hidden.hidden = false;
  }
  const closed = field.closest('details');
  if (closed) closed.open = true;
  const target = inputs[0] ?? field.querySelector('[tabindex]') ?? undefined;
  return listItem(`${labelFor(field)}: ${message}`, target);
}

function show({ errors, warnings: notes }: Review) {
  clearReview();
  problems.querySelector('ul')?.replaceChildren(...errors.toSorted(inPageOrder).map(showError));
  problems.hidden = errors.length === 0;
  warnings.querySelector('ul')?.replaceChildren(...notes.map((note) => listItem(note)));
  warnings.hidden = notes.length === 0;
}

/** Brings the list of problems into view and moves the keyboard to it. */
function goToProblems() {
  problems.scrollIntoView({ block: 'start' });
  problems.focus({ preventScroll: true });
}

function summary({ errors }: Review): string {
  if (errors.length === 0) return 'Your settings are valid.';
  return errors.length === 1
    ? '1 setting needs attention.'
    : `${String(errors.length)} settings need attention.`;
}

/** Only changes are announced, so typing is not interrupted. */
function announce(message: string) {
  if (status.textContent !== message) status.textContent = message;
}

const BAD_DATE = 'This is not a real date. Enter it again, or clear the field.';

/**
 * A browser gives no value for a date it cannot read, such as 30 February, so
 * the settings alone would treat it as left empty.
 */
function badDates(): ConfigIssue[] {
  return [...form.querySelectorAll<HTMLInputElement>('input[type="date"]')]
    .filter((input) => input.validity.badInput)
    .map((input) => ({
      path:
        input.dataset['path'] ?? input.closest<HTMLElement>('[data-field]')?.dataset['field'] ?? '',
      message: BAD_DATE,
    }));
}

/** Everything wrong with the form as it stands. */
function checkForm(): Review {
  const { errors: settingErrors, warnings: notes } = reviewConfig(config);
  // An open update is checked with the settings, so that Save cannot skip it.
  const errors = [...settingErrors, ...updates.issues()];
  const unreadable = badDates();
  const paths = new Set(unreadable.map((issue) => issue.path));
  return {
    errors: [...errors.filter((error) => !paths.has(error.path)), ...unreadable],
    warnings: notes,
  };
}

/** Remembers what failed, so that only those settings are checked while editing. */
function report(result: Review) {
  checked = true;
  watched = new Set(result.errors.map((error) => error.path));
  show(result);
}

/** A deliberate check of everything. */
function review(): Review {
  const result = checkForm();
  report(result);
  announce(summary(result));
  return result;
}

/** After an edit: what failed before is cleared once it is put right. */
function revalidate(announceResult: boolean) {
  if (!checked) return;
  const { errors, warnings: notes } = checkForm();
  const shown = errors.filter((error) => watched.has(error.path));
  show({ errors: shown, warnings: notes });
  if (!announceResult) return;
  if (shown.length > 0) announce(summary({ errors: shown, warnings: notes }));
  else if (errors.length === 0) announce('Your settings are valid.');
  else announce('The problems listed are fixed. Save to check the rest.');
}

/** Follows a list entry when entries above it are added, removed or moved. */
function reindex(list: string, to: (index: number) => number | null) {
  const next = new Set<string>();
  for (const path of watched) {
    const entry = path.startsWith(`${list}[`)
      ? /^\[(\d+)\](.*)$/.exec(path.slice(list.length))
      : null;
    if (!entry) {
      next.add(path);
      continue;
    }
    const index = to(Number(entry[1]));
    if (index !== null) next.add(`${list}[${String(index)}]${entry[2] ?? ''}`);
  }
  watched = next;
}

/** Writes one setting into the configuration. */
function set(path: string, value: unknown) {
  config = setSetting(config, path, value);
  adjust();
}

const photos = photoEditor({
  config: () => config,
  change(path, value) {
    set(path, value);
    // Typing a description updates the errors; a redraw does so afterwards.
    if (document.activeElement?.id.startsWith('photo-')) revalidate(true);
  },
  announce,
  redrawn() {
    revalidate(false);
  },
  reindexed(to) {
    reindex('photos', to);
  },
});

const listHost = {
  config: () => config,
  change: set,
  announce,
  typed() {
    revalidate(true);
  },
  redrawn() {
    revalidate(false);
  },
  reindexed: reindex,
};

const lists = [
  listEditor(listHost, {
    path: 'donations.records',
    noun: 'donation',
    id: 'record',
    list: '#record-list',
    add: '#add-record',
    at: 'start',
    earlier: {
      after: 10,
      details: '#earlier-records',
      list: '#earlier-record-list',
      title: (count) => `Earlier donation records (${String(count)})`,
    },
    columns: [
      { key: 'amount', label: (n) => `Amount of donation ${n}` },
      { key: 'date', label: (n) => `Date of donation ${n}`, type: 'date' },
      { key: 'name', label: (n) => `Name for donation ${n} (optional)` },
      {
        key: 'inOpeningBalance',
        label: (n) => `Donation ${n} is already included in the opening balance`,
        type: 'checkbox',
      },
    ],
  }),
  listEditor(listHost, {
    path: 'manual.recentDonations',
    noun: 'recent donation',
    list: '#donation-list',
    add: '#add-donation',
    // The page lists these in this order, so the newest goes first.
    at: 'start',
    columns: [
      { key: 'amount', label: (n) => `Amount of recent donation ${n}` },
      { key: 'name', label: (n) => `Name for recent donation ${n} (optional)` },
      { key: 'date', label: (n) => `Date of recent donation ${n} (optional)`, type: 'date' },
    ],
  }),
  listEditor(listHost, {
    path: 'links.social',
    noun: 'social link',
    list: '#social-list',
    add: '#add-social',
    most: 10,
    at: 'end',
    columns: [
      { key: 'label', label: (n) => `Name of social link ${n}`, short: 'Name' },
      { key: 'url', label: (n) => `URL of social link ${n}`, short: 'URL', complete: webAddress },
    ],
  }),
];

/** Settings tidied once complete, whose field then shows the tidied value. */
const CONVERTED = ['contact', 'cashtag'];

function change(control: Control) {
  const { path = '', kind = '' } = control.dataset;
  const value = read(control);
  set(path, value);
  if (CONVERTED.includes(kind)) control.value = typeof value === 'string' ? value : '';
  revalidate(true);
}

for (const control of controls) {
  // Text is stored as it is typed. An address is converted once it is complete.
  const typed =
    control instanceof HTMLInputElement &&
    !['checkbox', 'radio', 'date'].includes(control.type) &&
    !CONVERTED.includes(control.dataset['kind'] ?? '');
  control.addEventListener(typed ? 'input' : 'change', () => {
    change(control);
  });
}

storyEditor(story, announce, find<HTMLElement>('[data-field="story"]'));

/** Campaign updates: a list and an editor; saved with everything else. */
const updates = updatesEditor({
  announce,
  locale: () => {
    const locale = getSetting(config, 'site.locale');
    return typeof locale === 'string' && locale ? locale : 'en-US';
  },
  // Shows the problems of fields just checked, and keeps watching them.
  attempt: (paths) => {
    attempt(paths);
  },
  revalidate: () => {
    revalidate(false);
  },
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
});

const mayDiscard = (question: string) => !isUnsaved() || window.confirm(question);

importer.addEventListener('change', async () => {
  const file = importer.files?.[0];
  // Allows the same file to be chosen again after it has been corrected.
  const source = file ? await file.text() : '';
  importer.value = '';
  if (!file) return;
  let imported: RawConfig;
  try {
    imported = readConfigFile(source);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    // About the file, not the form, so nothing is watched afterwards.
    show({ errors: error.issues, warnings: [] });
    announce(`${file.name} could not be imported. Your configuration is unchanged.`);
    goToProblems();
    return;
  }
  // Only a usable file is worth asking about.
  if (!mayDiscard('Replace your unsaved changes with this file?')) return;
  config = imported;
  find<HTMLElement>('#switched').hidden = true;
  fill();
  adjust();
  const result = review();
  announce(`Imported ${file.name}. ${summary(result)} Save to use it.`);
});

find<HTMLButtonElement>('#reset').addEventListener('click', () => {
  const empty = Object.keys(config).length === 0;
  if (
    !empty &&
    !window.confirm('Reset the configuration to defaults? Your files change only when you save.')
  ) {
    return;
  }
  config = {};
  find<HTMLElement>('#switched').hidden = true;
  checked = false;
  watched = new Set();
  clearReview();
  fill();
  adjust();
  announce('Configuration reset to defaults. Nothing has been saved.');
});

/** What the page says about the figures, to compare before and after. */
function summaryRows(raw: RawConfig): [label: string, value: string][] {
  const { currency, money, day } = formats();
  const records = raw['donations'] !== undefined;
  const get = (path: string) => getSetting(raw, records ? `donations.${path}` : `manual.${path}`);
  const list = get(records ? 'records' : 'recentDonations');
  const date = get(records ? 'openingBalance.date' : 'asOf');
  const amount = amountIn(get(records ? 'openingBalance.amount' : 'raised'), currency);
  const count = get(records ? 'openingBalance.count' : 'donationCount');
  // Just after switching, every listed donation is inside the opening balance.
  return [
    ['Amount raised', amount === null ? 'Not given' : money(amount)],
    ['Donation count', typeof count === 'number' ? `${String(count)}${countNote()}` : 'Not shown'],
    [
      'Date shown',
      isDay(date) ? `${records ? 'Includes donations through' : 'Figures as of'} ${day(date)}` : '',
    ],
    ['Donations listed', String(Array.isArray(list) ? list.length : 0)],
  ];
}

const listedOrder = (raw: RawConfig, path: string) => {
  const list = getSetting(raw, path);
  return JSON.stringify(
    (Array.isArray(list) ? (list as Record<string, unknown>[]) : []).map((entry) => [
      entry['amount'],
      entry['date'],
      entry['name'],
    ]),
  );
};

find<HTMLButtonElement>('#switch').addEventListener('click', () => {
  const result = checkForm();
  const errors = result.errors.filter(
    (error) => error.path === 'manual' || error.path.startsWith('manual.'),
  );
  if (errors.length === 0 && getSetting(config, 'manual.asOf') === undefined) {
    errors.push({
      path: 'manual.asOf',
      message: 'Enter the date these figures run through, then switch.',
    });
  }
  if (errors.length > 0) {
    report({ errors, warnings: result.warnings });
    announce('Nothing was changed. Fix the problems listed, then switch.');
    goToProblems();
    return;
  }
  const before = config;
  config = toCalculatedTotals(config);
  fill();
  adjust();
  revalidate(false);
  const previous = summaryRows(before);
  const next = summaryRows(config);
  find<HTMLElement>('#switched tbody').replaceChildren(
    ...previous.map(([label, value], index) => {
      const row = document.createElement('tr');
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = label;
      row.append(heading);
      for (const text of [value, next[index]?.[1] ?? '']) {
        const cell = document.createElement('td');
        cell.textContent = text;
        row.append(cell);
      }
      return row;
    }),
  );
  const reordered =
    listedOrder(before, 'manual.recentDonations') !== listedOrder(config, 'donations.records');
  find<HTMLElement>('#switched-note').textContent = [
    'Every listed donation is marked as included in the opening balance, so none is added again.',
    reordered ? 'The list is now newest date first, so its order has changed.' : '',
    ...reviewConfig(config).warnings.filter((warning) => warning.includes(' dated ')),
  ]
    .filter(Boolean)
    .join(' ');
  const panel = find<HTMLElement>('#switched');
  panel.hidden = false;
  panel.scrollIntoView({ block: 'start' });
  panel.focus({ preventScroll: true });
  announce('Switched to calculated totals. Nothing has been saved.');
});

/** Copies the donation records for the spreadsheet, and shows what was copied. */
find<HTMLButtonElement>('#copy-transfer').addEventListener('click', async () => {
  const made = transferText(config);
  const summaryLine = find<HTMLElement>('#transfer-summary');
  const field = find<HTMLElement>('#transfer-field');
  const text = find<HTMLTextAreaElement>('#transfer-text');
  summaryLine.hidden = false;
  if ('problem' in made) {
    field.hidden = true;
    text.value = '';
    summaryLine.textContent = made.problem;
    announce(`Nothing was copied. ${made.problem}`);
    return;
  }
  const { money } = formats();
  const number = made.donationCount === null ? '' : ` from ${String(made.donationCount)} donations`;
  const records = `${String(made.records)} donation ${made.records === 1 ? 'record' : 'records'}`;
  summaryLine.textContent = `Copied data: ${records}. Your website shows ${money(made.raisedMinor)}${number}. Check that Google Sheets shows the same totals before you confirm.`;
  field.hidden = false;
  text.value = made.text;
  try {
    await navigator.clipboard.writeText(made.text);
    announce('Donation records copied. Paste them into cell A3 of the Transfer tab.');
  } catch {
    // The browser would not copy: the text is selected for the owner to copy.
    text.select();
    announce('Select the text below and copy it, then paste it into the Transfer tab.');
  }
});

find<HTMLButtonElement>('#check').addEventListener('click', () => {
  if (review().errors.length > 0) goToProblems();
});

find<HTMLButtonElement>('#download').addEventListener('click', () => {
  if (review().errors.length > 0) {
    goToProblems();
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([writeConfigFile(config)], { type: 'application/json' }),
  );
  link.download = 'site.config.json';
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(link.href);
  }, 0);
  announce('Configuration downloaded.');
});

function fail(message: string, issues: ConfigIssue[] = []) {
  report({
    errors: issues.length > 0 ? issues : [{ path: '', message }],
    warnings: issues.length > 0 ? reviewConfig(config).warnings : [],
  });
  announce(`Nothing was saved. ${message}`);
  goToProblems();
}

/** Shows the errors of fields that were just checked, and keeps watching them. */
function attempt(paths: string[]) {
  checked = true;
  for (const path of paths) watched.add(path);
  revalidate(false);
}

/** Saves what changed. `versions` replaces the expected ones after a conflict. */
async function write() {
  if (!updates.commitOpen()) {
    // An update still open is part of this save, so it must be complete.
    const found = updates.issues();
    attempt(found.map((issue) => issue.path));
    announce('Nothing was saved. The update you are editing needs attention.');
    goToProblems();
    return;
  }
  const withConfig = configChanged() || !disk.hasConfig;
  const withStory = storyChanged();
  const pending = updates.changes();
  const withUpdates = pending.updates.length + pending.deletions.length > 0;
  if (withConfig || badDates().length > 0) {
    const result = review();
    if (result.errors.length > 0) {
      goToProblems();
      return;
    }
    if (
      disk.unreadableConfig &&
      !window.confirm(
        'Your existing configuration file could not be read. Replace it? A copy is kept.',
      )
    ) {
      announce('Nothing was saved.');
      return;
    }
  }
  if (!withConfig && !withStory && !withUpdates) {
    announce('There is nothing new to save.');
    return;
  }
  const sent = { config: JSON.stringify(config), story: story.value };
  const changes = {
    ...(withConfig ? { config, configVersion: disk.configVersion } : {}),
    ...(withStory ? { story: sent.story, storyVersion: disk.storyVersion } : {}),
    ...(withUpdates ? pending : {}),
  };
  let result;
  try {
    result = await save(changes);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const { conflicts, issues } = error.details;
    if (!conflicts) {
      // After a restart only a reload helps, and a reload discards the form.
      const keep =
        error.status === 403
          ? ' Before reloading, copy your story and download your configuration.'
          : '';
      // Problems found by the server are about updates the page already checked.
      const named = issues?.map((issue) => {
        const found = /^updates\[(\d+)\]\.(\w+)$/.exec(issue.path);
        if (!found) return issue;
        const title = updates.titleAt(Number(found[1]));
        return { path: '', message: `Update${title ? ` “${title}”` : ''}: ${issue.message}` };
      });
      fail(error.message + keep, named);
      return;
    }
    const files = [
      ...new Set(
        conflicts.map((conflict) =>
          conflict.file.startsWith('content/updates/') ? 'Campaign updates' : conflict.file,
        ),
      ),
    ].join(' and ');
    if (
      !window.confirm(
        `${files} changed since this page opened. Replace with what is on this page? The newer file is kept in the .backups folder.`,
      )
    ) {
      announce('Nothing was saved. Reload the page to see the newer files.');
      return;
    }
    for (const { file, version } of conflicts) {
      if (file.endsWith('.json')) disk.configVersion = version;
      else if (file.startsWith('content/updates/')) updates.accept(file, version);
      else disk.storyVersion = version;
    }
    await write();
    return;
  }
  disk.configVersion = result.configVersion;
  disk.storyVersion = result.storyVersion;
  if (withConfig) {
    disk.config = sent.config;
    disk.hasConfig = true;
    disk.unreadableConfig = false;
  }
  if (withStory) disk.story = sent.story;
  if (withUpdates) updates.load(result.updates);
  if (!withConfig) clearReview();
  const { created, edited, deleted } = result.updatesSaved;
  const counted = [
    created > 0 ? `${String(created)} added` : '',
    edited > 0 ? `${String(edited)} changed` : '',
    deleted > 0 ? `${String(deleted)} deleted` : '',
  ].filter(Boolean);
  const saved = [
    ...result.saved,
    ...(counted.length > 0 ? [`campaign updates (${counted.join(', ')})`] : []),
  ];
  announce(
    saved.length === 0
      ? 'Your files already match. There was nothing to change.'
      : `Saved ${saved.join(' and ')} in ${disk.folder}.${result.backedUp ? ' The previous version is in the .backups folder.' : ''}`,
  );
}

saveButton.addEventListener('click', async () => {
  const fromBar = savedFromBar;
  savedFromBar = false;
  saveButton.disabled = true;
  refreshUnsaved();
  try {
    await write();
  } finally {
    saveButton.disabled = false;
    refreshUnsaved();
    if (fromBar && !isUnsaved()) {
      // Say so where you are, and keep your place; the full message is beside Save.
      barSaved = true;
      refreshUnsaved();
      saveButton.focus({ preventScroll: true });
      setTimeout(() => {
        barSaved = false;
        refreshUnsaved();
      }, 3000);
    }
  }
});

saveFloating.addEventListener('click', () => {
  savedFromBar = true;
  saveButton.click();
});

// Any edit, click or reset may change what is unsaved; look once it has been handled.
for (const type of ['input', 'change', 'click']) {
  document.addEventListener(type, () => setTimeout(refreshUnsaved, 0));
}
new IntersectionObserver(([entry]) => {
  saveInView = entry?.isIntersecting ?? false;
  refreshUnsaved();
}).observe(find<HTMLElement>('#section-save'));

window.addEventListener('beforeunload', (event) => {
  if (isUnsaved()) event.preventDefault();
});

const SITE_LABELS = {
  personal: 'Editing your own page:',
  sample: 'Editing the fictional sample:',
  custom: 'Editing a folder you chose:',
};

/** Says which site this is, and where its preview is, if there is one. */
function showSite(state: Awaited<ReturnType<typeof readState>>) {
  const kind = state.siteKind ?? (state.isProjectSiteFolder ? 'sample' : 'custom');
  find<HTMLElement>('#site-banner').dataset['kind'] = kind;
  find<HTMLElement>('#site-label').textContent = SITE_LABELS[kind];
  find<HTMLElement>('#folder').textContent = state.folder;
  find<HTMLElement>('#folder-note').hidden = kind !== 'sample';
  find<HTMLElement>('#site-dir').textContent = state.folder;
  find<HTMLElement>('#site-dir-note').hidden = kind !== 'custom';
  for (const which of ['personal', 'sample', 'custom'] as const) {
    find<HTMLElement>(`#publish-folder-${which}`).hidden = kind !== which;
  }
  find<HTMLElement>('#publish-folder-name').textContent = state.folder;
  find<HTMLElement>('#publish-folder-custom-name').textContent = state.folder;
  // Only this computer's own preview address is ever linked.
  const preview = state.previewUrl && /^http:\/\/localhost:\d+\/?$/.test(state.previewUrl);
  find<HTMLElement>('#preview-open').hidden = !preview;
  find<HTMLElement>('#preview-start').hidden = Boolean(preview);
  find<HTMLElement>('#preview-top').hidden = !preview;
  if (preview) {
    find<HTMLAnchorElement>('#preview-link').href = state.previewUrl ?? '';
    find<HTMLAnchorElement>('#preview-top-link').href = state.previewUrl ?? '';
  }
}

/** Reads the site folder and fills the form from it. */
async function load() {
  let state;
  try {
    state = await readState();
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    fill();
    adjust();
    // Save stays off: writing without having read could discard files.
    fail(`Your files could not be read, so saving is turned off. ${error.message}`);
    return;
  }
  disk.folder = state.folder;
  showSite(state);
  disk.configVersion = state.config?.version ?? null;
  disk.storyVersion = state.story?.version ?? null;
  photos.setFolder(state.photos);
  updates.load(state.updates ?? []);
  story.value = state.story?.text ?? '';
  disk.story = story.value;

  let unreadable = '';
  if (state.config) {
    try {
      config = readConfigFile(state.config.text);
      disk.config = JSON.stringify(config);
      disk.hasConfig = true;
    } catch (error) {
      if (!(error instanceof ConfigError)) throw error;
      disk.unreadableConfig = true;
      unreadable = error.problems.join(' ');
    }
  }
  fill();
  adjust();
  saveButton.disabled = false;
  if (unreadable) {
    show({
      errors: [{ path: '', message: `Your configuration file could not be read. ${unreadable}` }],
      warnings: [],
    });
    announce('Your configuration file could not be read. Saving replaces it and keeps a copy.');
  } else {
    announce(
      state.config
        ? `Configuration loaded from ${state.folder}.`
        : `No configuration found in ${state.folder} yet. Complete the form, then save.`,
    );
  }
}

const contentsNav = document.querySelector<HTMLElement>('#contents');
const backLink = document.querySelector<HTMLElement>('#back-to-top');
if (contentsNav && backLink) backToTop(contentsNav, backLink);

void load().then(() => {
  refreshUnsaved();
  form.inert = false;
  document.documentElement.dataset['ready'] = 'true';
});
