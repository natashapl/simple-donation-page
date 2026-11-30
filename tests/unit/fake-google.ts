/**
 * Stand-ins for the Google services the script uses, so that the file an owner
 * pastes (apps-script/Code.gs) runs here. The spreadsheet imitates the habits
 * that matter: text starting with "=" becomes a formula and number-like text
 * becomes a number, unless the cell is formatted as plain text.
 */
import vm from 'node:vm';
import { loadScripts, OWNER, type Message, type Source } from './apps-script-helpers.ts';

export const HOUR = 60 * 60 * 1000;
export const START = Date.parse('2026-02-20T12:00:00Z');

export type Cell = string | number | boolean | Date;

interface Formula {
  formula: string;
}

class Sheet {
  cells: (Cell | Formula)[][] = [];
  formats = new Map<string, string>();
  validations = new Map<string, unknown>();
  notes = new Map<string, string>();
  backgrounds = new Map<string, string | null>();
  protections: Protection[] = [];
  hidden = false;
  frozen = { rows: 0, columns: 0 };
  filter: object | null = null;
  maxRows = 1000;
  maxColumns = 26;
  writes = 0;

  name: string;

  constructor(name: string) {
    this.name = name;
  }

  value(row: number, column: number): Cell {
    const cell = this.cells[row - 1]?.[column - 1] ?? '';
    return typeof cell === 'object' && 'formula' in cell ? '#FORMULA' : (cell as Cell);
  }

  set(row: number, column: number, value: Cell) {
    if (row > this.maxRows || column > this.maxColumns) throw new Error('Outside the sheet');
    this.writes += 1;
    let stored: Cell | Formula = value;
    if (typeof value === 'string') {
      const plain = this.formats.get(`${String(row)}:${String(column)}`) === '@';
      if (value.startsWith("'")) stored = value.slice(1);
      else if (!plain && value.startsWith('=')) stored = { formula: value };
      else if (!plain && /^-?\d+(\.\d+)?([eE]\d+)?$/.test(value)) stored = Number(value);
    }
    (this.cells[row - 1] ??= [])[column - 1] = stored;
  }

  formulas() {
    return this.cells.flat().filter((cell) => typeof cell === 'object' && 'formula' in cell);
  }

  getLastRow() {
    for (let row = this.cells.length; row > 0; row -= 1) {
      if ((this.cells[row - 1] ?? []).some((cell) => cell !== undefined && cell !== '')) return row;
    }
    return 0;
  }

  getLastColumn() {
    return Math.max(
      0,
      ...this.cells.map((row) => {
        for (let column = (row ?? []).length; column > 0; column -= 1) {
          const cell = row[column - 1];
          if (cell !== undefined && cell !== '') return column;
        }
        return 0;
      }),
    );
  }

  getMaxRows() {
    return this.maxRows;
  }
  getMaxColumns() {
    return this.maxColumns;
  }
  insertColumnAfter() {
    this.maxColumns += 1;
  }
  insertRowsAfter(_after: number, count: number) {
    this.maxRows += count;
  }
  setFrozenRows(rows: number) {
    this.frozen.rows = rows;
  }
  setFrozenColumns(columns: number) {
    this.frozen.columns = columns;
  }
  setColumnWidth() {}
  hideSheet() {
    this.hidden = true;
  }
  getFilter() {
    return this.filter;
  }
  appendRow(values: Cell[]) {
    const row = this.getLastRow() + 1;
    if (row > this.maxRows) this.maxRows = row;
    values.forEach((value, index) => {
      this.set(row, index + 1, value);
    });
  }
  getRange(row: number, column: number, rows = 1, columns = 1) {
    return new Range(this, row, column, rows, columns);
  }
  getDataRange() {
    return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1));
  }
  protect() {
    return new Protection(this, 'SHEET');
  }
  getProtections(type: string) {
    return this.protections.filter((protection) => protection.type === type);
  }
}

class Protection {
  description = '';
  warningOnly = false;

  sheet: Sheet;
  type: 'SHEET' | 'RANGE';
  column: number;

  constructor(sheet: Sheet, type: 'SHEET' | 'RANGE', column = 0) {
    this.sheet = sheet;
    this.type = type;
    this.column = column;
    sheet.protections.push(this);
  }
  setDescription(text: string) {
    this.description = text;
    return this;
  }
  setWarningOnly(value: boolean) {
    this.warningOnly = value;
    return this;
  }
  getDescription() {
    return this.description;
  }
  remove() {
    this.sheet.protections = this.sheet.protections.filter((other) => other !== this);
  }
}

class Range {
  sheet: Sheet;
  row: number;
  column: number;
  rows: number;
  columns: number;

  constructor(sheet: Sheet, row: number, column: number, rows: number, columns: number) {
    if (rows < 1 || columns < 1) throw new Error('An empty range');
    this.sheet = sheet;
    this.row = row;
    this.column = column;
    this.rows = rows;
    this.columns = columns;
  }

  private each(visit: (row: number, column: number) => void) {
    for (let r = this.row; r < this.row + this.rows; r += 1) {
      for (let c = this.column; c < this.column + this.columns; c += 1) visit(r, c);
    }
    return this;
  }

  getValue() {
    return this.sheet.value(this.row, this.column);
  }
  getValues() {
    return Array.from({ length: this.rows }, (_, r) =>
      Array.from({ length: this.columns }, (_, c) =>
        this.sheet.value(this.row + r, this.column + c),
      ),
    );
  }
  setValue(value: Cell) {
    return this.each((r, c) => {
      this.sheet.set(r, c, value);
    });
  }
  setValues(values: Cell[][]) {
    if (values.length !== this.rows || values.some((row) => row.length !== this.columns)) {
      throw new Error('The values do not fit the range');
    }
    return this.each((r, c) => {
      this.sheet.set(r, c, values[r - this.row]![c - this.column]!);
    });
  }
  clearContent() {
    return this.each((r, c) => {
      const row = this.sheet.cells[r - 1];
      if (row && row[c - 1] !== undefined) row[c - 1] = '';
    });
  }
  setNumberFormat(format: string) {
    return this.each((r, c) => this.sheet.formats.set(`${String(r)}:${String(c)}`, format));
  }
  setDataValidation(rule: unknown) {
    return this.each((r, c) => this.sheet.validations.set(`${String(r)}:${String(c)}`, rule));
  }
  setNote(note: string) {
    return this.each((r, c) => this.sheet.notes.set(`${String(r)}:${String(c)}`, note));
  }
  setBackground(color: string | null) {
    return this.each((r, c) => this.sheet.backgrounds.set(`${String(r)}:${String(c)}`, color));
  }
  setFontWeight() {
    return this;
  }
  setWrap() {
    return this;
  }
  createFilter() {
    this.sheet.filter = {};
    return this;
  }
  protect() {
    return new Protection(this.sheet, 'RANGE', this.column);
  }
}

class Book {
  sheets: Sheet[] = [new Sheet('Sheet1')];

  zone: string;

  constructor(zone: string) {
    this.zone = zone;
  }

  getSheetByName(name: string) {
    return this.sheets.find((sheet) => sheet.name === name) ?? null;
  }
  insertSheet(name: string) {
    const sheet = new Sheet(name);
    this.sheets.push(sheet);
    return sheet;
  }
  getSpreadsheetTimeZone() {
    return this.zone;
  }
  getName() {
    return 'Fictional donations';
  }
}

const rule = () => {
  const made: Record<string, unknown> = {};
  const builder: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_target, name: string) =>
        name === 'build'
          ? () => made
          : (...args: unknown[]) => {
              made[name] = args;
              return builder;
            },
    },
  );
  return builder;
};

function formatDate(date: Date, zone: string, pattern: string) {
  if (pattern !== 'yyyy-MM-dd') throw new Error(`Unexpected pattern ${pattern}`);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** Midnight of a day in a time zone. */
function parseDate(day: string, zone: string) {
  const utc = Date.parse(`${day}T00:00:00Z`);
  const local = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(utc);
  const part = (type: string) => Number(local.find((item) => item.type === type)?.value);
  const shown = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
  );
  return new Date(utc - (shown - utc));
}

export interface Mail {
  source: Source;
  message: Message;
  time: number;
  labels?: string[];
}

export const mail = (source: Source, message: Message, time = START - HOUR): Mail => ({
  source,
  message: { ...message, headers: withDate(message, time) },
  time,
});

const withDate = (message: Message, time: number) =>
  message.headers.map((header) =>
    header.name === 'Date' ? { name: 'Date', value: new Date(time).toUTCString() } : header,
  );

const encode = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

/** The message as the Gmail service describes it. */
function gmailMessage({ message, time, labels = ['INBOX'] }: Mail) {
  const part = (mimeType: string, text: string) => ({
    mimeType,
    filename: '',
    headers: [{ name: 'Content-Type', value: `${mimeType}; charset=UTF-8` }],
    body: { data: encode(text) },
  });
  const parts = [
    ...(message.plain === null ? [] : [part('text/plain', message.plain)]),
    ...(message.html === null ? [] : [part('text/html', message.html)]),
  ];
  return {
    id: message.id,
    internalDate: String(time),
    labelIds: labels,
    payload: { mimeType: 'multipart/alternative', headers: message.headers, parts },
  };
}

export interface Options {
  mailbox?: Mail[];
  zone?: string;
  /** Milliseconds the clock advances each time an email is opened. */
  slowness?: number;
}

export function google(options: Options = {}) {
  const mailbox = options.mailbox ?? [];
  const book = new Book(options.zone ?? 'America/New_York');
  const properties = new Map<string, string>();
  const cache = new Map<string, string>();
  const log: string[] = [];
  const alerts: string[] = [];
  const queries: string[] = [];
  const opened: string[] = [];
  const triggers: { handler: string; kind: string }[] = [];
  const menus: string[][] = [];
  const state = {
    clock: START,
    locked: false,
    /** The button the owner presses on a yes or no question. */
    answer: 'YES',
    /** Runs while a question is open, as other runs can: Google drops the lock. */
    whileAsked: null as null | (() => void),
    scopesRequired: 0,
    gmailFails: null as Source | null,
    /** Throws after this many further cell writes, as an interrupted run would. */
    failAfterWrites: null as number | null,
    uuid: 0,
  };

  const FakeDate = class extends Date {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(state.clock);
      else super(...(args as [number]));
    }
    static override now() {
      return state.clock;
    }
  };

  const SpreadsheetApp = {
    getActive: () => book,
    newDataValidation: rule,
    ProtectionType: { RANGE: 'RANGE', SHEET: 'SHEET' },
    getUi: () => ({
      alert: (...args: string[]) => {
        alerts.push(args.slice(0, 2).join('\n'));
        if (args.length > 1 && state.whileAsked) {
          const meanwhile = state.whileAsked;
          state.whileAsked = null;
          meanwhile();
        }
        return state.answer;
      },
      ButtonSet: { YES_NO: 'YES_NO' },
      Button: { YES: 'YES', NO: 'NO' },
      createMenu: (name: string) => {
        const items = [name];
        menus.push(items);
        const menu = {
          addItem: (label: string, handler: string) => {
            items.push(`${label}:${handler}`);
            return menu;
          },
          addSeparator: () => menu,
          addToUi: () => undefined,
        };
        return menu;
      },
    }),
  };

  const trigger = (handler: string) => {
    const create = (kind: string) => ({ create: () => triggers.push({ handler, kind }) });
    return {
      timeBased: () => ({
        everyMinutes: (minutes: number) => create(`every ${String(minutes)} minutes`),
      }),
      forSpreadsheet: () => ({ onEdit: () => create('edit'), onChange: () => create('change') }),
    };
  };

  const globals = {
    Date: FakeDate,
    console: { log: (text: string) => log.push(text) },
    SpreadsheetApp,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key: string) => properties.get(key) ?? null,
        setProperty: (key: string, value: string) => {
          if (value.length > 9000) throw new Error('A property is limited to 9 KB');
          properties.set(key, value);
        },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (key: string) => cache.get(key) ?? null,
        put: (key: string, value: string) => cache.set(key, value),
        remove: (key: string) => cache.delete(key),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => !state.locked,
        releaseLock: () => undefined,
      }),
    },
    ScriptApp: {
      AuthMode: { FULL: 'FULL' },
      requireAllScopes: () => (state.scopesRequired += 1),
      getProjectTriggers: () =>
        triggers.map((item) => ({ item, getHandlerFunction: () => item.handler })),
      deleteTrigger: ({ item }: { item: (typeof triggers)[number] }) => {
        triggers.splice(triggers.indexOf(item), 1);
      },
      newTrigger: trigger,
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (content: string) => ({
        content,
        type: '',
        setMimeType(type: string) {
          this.type = type;
          return this;
        },
      }),
    },
    Utilities: {
      base64DecodeWebSafe: (text: string) => [...Buffer.from(text, 'base64url')],
      newBlob: (bytes: number[]) => ({
        getDataAsString: (charset: string) =>
          new TextDecoder(charset).decode(Uint8Array.from(bytes)),
      }),
      formatDate,
      parseDate,
      getUuid: () => `uuid-${String((state.uuid += 1)).padStart(4, '0')}`,
    },
    Gmail: {
      Users: {
        getProfile: () => ({ emailAddress: OWNER }),
        Messages: {
          list: (_user: string, request: { q: string; pageToken?: string }) => {
            queries.push(request.q);
            const after = Number(/after:(\d+)/.exec(request.q)?.[1] ?? 0) * 1000;
            const source: Source = request.q.includes('paypal')
              ? 'paypal'
              : request.q.includes('square')
                ? 'cashapp'
                : 'gofundme';
            if (state.gmailFails === source) throw new Error('Gmail is unavailable.');
            // Newest first, two to a page.
            const found = mailbox
              .filter((item) => item.source === source && item.time >= after)
              .sort((a, b) => b.time - a.time);
            const from = Number(request.pageToken ?? 0);
            return {
              messages: found.slice(from, from + 2).map((item) => ({ id: item.message.id })),
              ...(found.length > from + 2 ? { nextPageToken: String(from + 2) } : {}),
            };
          },
          get: (_user: string, id: string) => {
            state.clock += options.slowness ?? 0;
            opened.push(id);
            return gmailMessage(mailbox.find((item) => item.message.id === id)!);
          },
        },
      },
    },
  };

  const scripts = loadScripts(['Code.gs'], globals);
  const run = (name: string, ...args: unknown[]) =>
    (scripts[name] as (...values: unknown[]) => unknown)(...args);

  const sheet = (name: string) => {
    const found = book.getSheetByName(name);
    if (!found) throw new Error(`No ${name} tab`);
    return found;
  };
  /** The column number of a title in a tab. */
  const column = (tab: string, title: string) => {
    const titles = sheet(tab).getDataRange().getValues()[0] ?? [];
    const index = titles.indexOf(title);
    if (index < 0) throw new Error(`No ${title} column`);
    return index + 1;
  };
  /** Rows below the titles, as objects by title. */
  const table = (tab: string) => {
    const [titles = [], ...rows] = sheet(tab).getDataRange().getValues();
    return rows
      .filter((row) => row.some((cell) => cell !== ''))
      .map((row) => Object.fromEntries(titles.map((title, index) => [String(title), row[index]!])));
  };
  const donations = () => table('Donations');
  /** The date cell an owner gets by typing a day. */
  const day = (text: string) => parseDate(text, book.zone);

  /** Changes a setting as the owner would, then lets the edit trigger run. */
  function setting(title: string, value: Cell, edit = true) {
    const settings = sheet('Settings');
    const row = settings
      .getDataRange()
      .getValues()
      .findIndex((cells) => cells[0] === title);
    if (row < 0) throw new Error(`No ${title} setting`);
    settings.set(row + 1, 2, value);
    if (edit) run('onSheetEdit');
  }

  /** Changes cells of one donation row (2 is the first), then runs the trigger. */
  function edit(row: number, values: Record<string, Cell>) {
    for (const [title, value] of Object.entries(values)) {
      sheet('Donations').set(row, column('Donations', title), value);
    }
    run('onSheetEdit');
  }

  /** Types a new donation on the next free row, then runs the trigger. */
  function type(values: Record<string, Cell>) {
    const row = sheet('Donations').getLastRow() + 1;
    const typed = { ...values };
    if (typeof typed['Date'] === 'string') typed['Date'] = day(typed['Date']);
    state.clock += 1000;
    edit(row, typed);
    return row;
  }

  /** The public answer, exactly as a visitor receives it. */
  function visit(request?: unknown) {
    const output = run('doGet', request) as { content: string; type: string };
    return { text: output.content, type: output.type, body: JSON.parse(output.content) };
  }

  const status = () =>
    Object.fromEntries(
      sheet('Status')
        .getDataRange()
        .getValues()
        .filter((row) => row[0] !== '')
        .map((row) => [String(row[0]), String(row[1] ?? '')]),
    );

  return {
    book,
    sheet,
    column,
    table,
    donations,
    setting,
    edit,
    type,
    day,
    visit,
    status,
    run,
    state,
    properties,
    cache,
    log,
    alerts,
    queries,
    opened,
    triggers,
    menus,
    mailbox,
    /** Runs code inside the script's own context. */
    evaluate: (code: string) => vm.runInContext(code, scripts) as unknown,
  };
}

export type Google = ReturnType<typeof google>;

/** A spreadsheet that has been set up, with the sources and mode given. */
export function ready(options: Options & { automatic?: boolean; sources?: Source[] } = {}) {
  const fake = google(options);
  fake.run('setUp');
  const sources = options.sources ?? ['paypal', 'cashapp', 'gofundme'];
  fake.setting('Import PayPal emails', sources.includes('paypal') ? 'Yes' : 'No', false);
  fake.setting('Import Cash App emails', sources.includes('cashapp') ? 'Yes' : 'No', false);
  if (sources.includes('gofundme')) {
    fake.setting('Import GoFundMe emails', 'Yes', false);
    fake.setting(
      'GoFundMe campaign address',
      'https://www.gofundme.com/f/fictional-campaign',
      false,
    );
  }
  if (options.automatic !== false) fake.setting('New imports', 'Count automatically', false);
  fake.setting('Count donations from', fake.day('2026-01-10'), false);
  fake.run('onSheetEdit');
  return fake;
}
